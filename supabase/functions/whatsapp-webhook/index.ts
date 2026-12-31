
import { adminClient } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

const APP_URL = "https://iyanjupay.vercel.app";

const SERVICES = [
  { key: "1", type: "airtime", label: "Airtime" },
  { key: "2", type: "data", label: "Data" },
  { key: "3", type: "electricity", label: "Electricity" },
  { key: "4", type: "cable", label: "Cable TV" },
  { key: "5", type: "education", label: "Education PINs" },
  { key: "6", type: "recharge-card", label: "Recharge Cards" },
  { key: "7", type: "send-money", label: "Send Money" },
] as const;

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "text/plain",
    },
  });
}

function safeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);

  if (aBytes.length !== bBytes.length) return false;

  let difference = 0;

  for (let i = 0; i < aBytes.length; i++) {
    difference |= aBytes[i] ^ bBytes[i];
  }

  return difference === 0;
}

async function verifyMetaSignature(
  rawBody: string,
  signature: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!signature || !signature.startsWith("sha256=")) {
    return false;
  }

  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(rawBody),
  );

  const expected =
    "sha256=" +
    Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

  return safeEqual(signature, expected);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function sendWhatsAppText(
  recipient: string,
  message: string,
): Promise<void> {
  const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const graphVersion =
    Deno.env.get("WHATSAPP_GRAPH_API_VERSION") || "v23.0";

  if (!accessToken || !phoneNumberId) {
    throw new Error("WhatsApp API credentials are not configured.");
  }

  const response = await fetch(
    `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient,
        type: "text",
        text: {
          preview_url: false,
          body: message,
        },
      }),
    },
  );

  const result = await response.json();

  if (!response.ok) {
    console.error("WhatsApp message sending failed:", result);

    throw new Error(
      result?.error?.message ||
        "WhatsApp message could not be sent.",
    );
  }

  console.log(
    "WhatsApp reply accepted:",
    result?.messages?.[0]?.id,
  );
}

async function handlePairingCode(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
  code: string,
): Promise<string> {
  const codeHash = await sha256Hex(code);

  const { data, error } = await supabase.rpc(
    "consume_whatsapp_pairing_code",
    {
      p_code_hash: codeHash,
      p_whatsapp_id: whatsappId,
    },
  );

  if (error) {
    console.error(
      "WhatsApp pairing verification failed:",
      error.message,
    );

    throw new Error("Pairing verification could not be completed.");
  }

  const result = Array.isArray(data)
    ? data[0]?.result
    : undefined;

  switch (result) {
    case "linked":
      return (
        "🎉 *Your WhatsApp account is connected!*\n\n" +
        "Your WhatsApp number has been successfully linked to IyanjuPay.\n\n" +
        "You can now access the WhatsApp Banking menu.\n\n" +
        "Reply MENU to see available services.\n\n" +
        "For your security, linking WhatsApp does not authorise payments or wallet transactions."
      );

    case "expired":
      return (
        "⏰ This pairing code has expired.\n\n" +
        "Open your IyanjuPay app, generate a new WhatsApp pairing code and send it here."
      );

    case "used":
      return (
        "This pairing code has already been used.\n\n" +
        "Generate a new code from your IyanjuPay app if you still need to link your account."
      );

    case "locked":
      return (
        "This pairing code has reached its attempt limit.\n\n" +
        "Please generate a new code from your IyanjuPay app."
      );

    case "number_already_linked":
      return (
        "This WhatsApp number is already linked to another IyanjuPay account.\n\n" +
        "Please contact IyanjuPay support if you need assistance."
      );

    case "account_already_linked":
      return (
        "Your IyanjuPay account is already linked to another WhatsApp number.\n\n" +
        "Please contact IyanjuPay support if you need to change the linked number."
      );

    case "invalid":
    default:
      return (
        "❌ Invalid pairing code.\n\n" +
        "Check the code in your IyanjuPay app and try again. " +
        "Make sure it has not expired."
      );
  }
}

async function getWhatsAppCustomer(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
): Promise<{ user_id: string } | null> {
  const { data, error } = await supabase
    .from("whatsapp_customer_links")
    .select("user_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error) {
    console.error(
      "WhatsApp customer lookup failed:",
      error.message,
    );

    throw new Error("Account lookup is temporarily unavailable.");
  }

  return data ?? null;
}

function mainMenu(linked: boolean): string {
  return (
    "👋 *Welcome to IyanjuPay Banking*\n\n" +
    "Your digital banking and payments assistant.\n\n" +
    "*AVAILABLE SERVICES*\n\n" +
    "1️⃣ Airtime\n" +
    "2️⃣ Data\n" +
    "3️⃣ Electricity\n" +
    "4️⃣ Cable TV\n" +
    "5️⃣ Education PINs\n" +
    "6️⃣ Recharge Cards\n" +
    "7️⃣ Send Money\n\n" +
    "*ACCOUNT SERVICES*\n\n" +
    "BALANCE — View wallet balance\n" +
    "HISTORY — Recent transactions\n" +
    "HELP — Help and support\n" +
    "LINK — Connect your account\n" +
    "MENU — Show this menu\n\n" +
    (linked
      ? "✅ Your WhatsApp number is connected to IyanjuPay."
      : "⚠️ Your WhatsApp number is not connected yet. Send LINK to connect.") +
    "\n\nReply with a number or service name to continue."
  );
}

function getServiceSelection(command: string) {
  const aliases: Record<string, string> = {
    airtime: "airtime",
    "buy airtime": "airtime",

    data: "data",
    "buy data": "data",

    electricity: "electricity",
    power: "electricity",
    "electricity bill": "electricity",

    cable: "cable",
    "cable tv": "cable",
    dstv: "cable",
    gotv: "cable",
    startimes: "cable",

    education: "education",
    "education pin": "education",
    "education pins": "education",
    waec: "education",
    jamb: "education",
    neco: "education",

    "recharge-card": "recharge-card",
    "recharge card": "recharge-card",
    "recharge cards": "recharge-card",
    "airtime pin": "recharge-card",

    "send-money": "send-money",
    "send money": "send-money",
    transfer: "send-money",
    "bank transfer": "send-money",
  };

  const serviceType =
    aliases[command] ??
    SERVICES.find((service) => service.key === command)?.type;

  return SERVICES.find((service) => service.type === serviceType);
}

function serviceHandoffMessage(
  label: string,
  serviceType: string,
): string {
  return (
    `*${label}*\n\n` +
    `You selected ${label}.\n\n` +
    "To continue, open your IyanjuPay app and select this service from your dashboard.\n\n" +
    "You will be able to review the service details, amount and applicable charges before authorising payment.\n\n" +
    `Open IyanjuPay: ${APP_URL}\n\n` +
    `Service: ${serviceType}\n\n` +
    "Your wallet will not be charged by this WhatsApp message.\n\n" +
    "Reply MENU to return to the main menu."
  );
}

async function handleIncomingText(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
  incomingText: string,
): Promise<string> {
  const command = incomingText
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  // Pairing codes are always checked before ordinary commands.
  if (/^\d{8}$/.test(incomingText)) {
    return await handlePairingCode(
      supabase,
      whatsappId,
      incomingText,
    );
  }

  if (
    [
      "hi",
      "hello",
      "hey",
      "start",
      "menu",
      "services",
    ].includes(command)
  ) {
    const customer = await getWhatsAppCustomer(
      supabase,
      whatsappId,
    );

    return mainMenu(Boolean(customer));
  }

  if (
    [
      "link",
      "connect",
      "link account",
      "connect account",
    ].includes(command)
  ) {
    const customer = await getWhatsAppCustomer(
      supabase,
      whatsappId,
    );

    if (customer) {
      return (
        "✅ *Your account is already connected.*\n\n" +
        "Your WhatsApp number is linked to IyanjuPay.\n\n" +
        "Reply MENU to view available services."
      );
    }

    return (
      "🔐 *Connect your IyanjuPay account*\n\n" +
      "1. Open your IyanjuPay app.\n" +
      "2. Go to Me → WhatsApp Banking.\n" +
      "3. Generate your secure 8-digit pairing code.\n" +
      "4. Send the code here.\n\n" +
      "The pairing code expires after five minutes.\n\n" +
      "Never send your wallet PIN, password or OTP through WhatsApp."
    );
  }

  if (
    ["help", "support"].includes(command)
  ) {
    return (
      "*IyanjuPay WhatsApp Help*\n\n" +
      "MENU — View available services\n" +
      "LINK — Connect your account\n" +
      "BALANCE — Wallet information\n" +
      "HISTORY — Recent transactions\n" +
      "1 — Airtime\n" +
      "2 — Data\n" +
      "3 — Electricity\n" +
      "4 — Cable TV\n" +
      "5 — Education PINs\n" +
      "6 — Recharge Cards\n" +
      "7 — Send Money\n\n" +
      "For account or transaction support, open the IyanjuPay app and contact customer support.\n\n" +
      "Never share your wallet PIN, password or OTP."
    );
  }

  if (
    ["balance", "wallet", "my balance"].includes(command)
  ) {
    const customer = await getWhatsAppCustomer(
      supabase,
      whatsappId,
    );

    if (!customer) {
      return (
        "Your WhatsApp number is not linked to an IyanjuPay account.\n\n" +
        "Send LINK to connect your account first."
      );
    }

    return (
      "💰 *IyanjuPay Wallet*\n\n" +
      "For account security, open your IyanjuPay app to view your current wallet balance and wallet activity.\n\n" +
      `${APP_URL}\n\n` +
      "Reply MENU to continue."
    );
  }

  if (
    ["history", "transactions", "transaction history"].includes(command)
  ) {
    const customer = await getWhatsAppCustomer(
      supabase,
      whatsappId,
    );

    if (!customer) {
      return (
        "Your WhatsApp number is not linked to an IyanjuPay account.\n\n" +
        "Send LINK to connect your account first."
      );
    }

    return (
      "📄 *Transaction History*\n\n" +
      "Open your IyanjuPay app to view your recent transactions, payment references and transaction statuses.\n\n" +
      `${APP_URL}\n\n` +
      "Reply MENU to continue."
    );
  }

  if (
    ["disconnect", "unlink", "unlink account"].includes(command)
  ) {
    return (
      "For your account security, WhatsApp disconnection must be completed from your signed-in IyanjuPay app.\n\n" +
      "Open Me → WhatsApp Banking to manage your connection.\n\n" +
      "Reply MENU to continue."
    );
  }

  const selectedService = getServiceSelection(command);

  if (selectedService) {
    const customer = await getWhatsAppCustomer(
      supabase,
      whatsappId,
    );

    if (!customer) {
      return (
        "⚠️ Your WhatsApp number is not connected to an IyanjuPay account.\n\n" +
        "Send LINK to connect your account before accessing banking services."
      );
    }

    return serviceHandoffMessage(
      selectedService.label,
      selectedService.type,
    );
  }

  const customer = await getWhatsAppCustomer(
    supabase,
    whatsappId,
  );

  return (
    "I couldn't recognise that command.\n\n" +
    "Reply MENU to see all available IyanjuPay services." +
    (customer
      ? ""
      : "\n\nSend LINK to connect your account.")
  );
}

async function processIncomingMessages(
  payload: Record<string, any>,
  supabase: ReturnType<typeof adminClient>,
): Promise<number> {
  let repliesSent = 0;

  const entries = Array.isArray(payload.entry)
    ? payload.entry
    : [];

  const configuredPhoneNumberId =
    Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes)
      ? entry.changes
      : [];

    for (const change of changes) {
      if (change?.field !== "messages") continue;

      const value = change?.value ?? {};

      // Only accept messages delivered to our configured WhatsApp number.
      const incomingPhoneNumberId =
        value?.metadata?.phone_number_id;

      if (
        configuredPhoneNumberId &&
        incomingPhoneNumberId &&
        incomingPhoneNumberId !== configuredPhoneNumberId
      ) {
        console.error(
          "Ignoring webhook event for an unexpected WhatsApp phone number.",
        );
        continue;
      }

      const messages = Array.isArray(value.messages)
        ? value.messages
        : [];

      for (const message of messages) {
        const recipient = message?.from;

        if (
          typeof recipient !== "string" ||
          !/^\d{7,15}$/.test(recipient)
        ) {
          continue;
        }

        let reply: string;

        if (
          message.type === "text" &&
          typeof message.text?.body === "string"
        ) {
          reply = await handleIncomingText(
            supabase,
            recipient,
            message.text.body.trim(),
          );
        } else {
          reply =
            "Thank you for contacting IyanjuPay.\n\n" +
            "Please send a text message to use WhatsApp Banking.\n\n" +
            "Reply MENU to view available services.";
        }

        await sendWhatsAppText(recipient, reply);
        repliesSent++;
      }
    }
  }

  return repliesSent;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  // Meta webhook verification.
  if (req.method === "GET") {
    const url = new URL(req.url);

    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");

    if (!verifyToken) {
      console.error("WHATSAPP_VERIFY_TOKEN is not configured.");
      return textResponse("Webhook configuration error", 500);
    }

    if (
      mode === "subscribe" &&
      token &&
      challenge &&
      safeEqual(token, verifyToken)
    ) {
      return textResponse(challenge, 200);
    }

    return textResponse("Forbidden", 403);
  }

  if (req.method !== "POST") {
    return jsonResponse({
      success: false,
      error: "Method not allowed",
    }, 405);
  }

  try {
    const appSecret = Deno.env.get("META_APP_SECRET");

    if (!appSecret) {
      console.error("META_APP_SECRET is not configured.");

      return jsonResponse({
        success: false,
        error: "Webhook verification is unavailable",
      }, 503);
    }

    const rawBody = await req.text();

    if (!rawBody) {
      return jsonResponse({
        success: false,
        error: "Empty webhook payload",
      }, 400);
    }

    // Verify the request came from Meta.
    const signature = req.headers.get("x-hub-signature-256");

    const validSignature = await verifyMetaSignature(
      rawBody,
      signature,
      appSecret,
    );

    if (!validSignature) {
      return jsonResponse({
        success: false,
        error: "Invalid webhook signature",
      }, 401);
    }

    let payload: Record<string, any>;

    try {
      const parsed = JSON.parse(rawBody);

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        throw new Error("Invalid payload structure");
      }

      payload = parsed;
    } catch {
      return jsonResponse({
        success: false,
        error: "Invalid JSON payload",
      }, 400);
    }

    const payloadHash = await sha256Hex(rawBody);
    const supabase = adminClient();

    // Persist the original Meta event.
    const { data: inserted, error: insertError } = await supabase
      .from("whatsapp_webhook_events")
      .upsert(
        {
          provider: "meta_whatsapp",
          payload_hash: payloadHash,
          payload,
          processing_status: "pending",
        },
        {
          onConflict: "payload_hash",
          ignoreDuplicates: true,
        },
      )
      .select("id");

    if (insertError) {
      console.error(
        "Webhook event persistence failed:",
        insertError.message,
      );

      return jsonResponse({
        success: false,
        error: "Webhook event could not be stored",
      }, 503);
    }

    let eventId: string | undefined;
    let currentStatus: string | undefined;

    if (inserted && inserted.length > 0) {
      eventId = inserted[0].id;
      currentStatus = "pending";
    } else {
      const { data: existing, error: lookupError } = await supabase
        .from("whatsapp_webhook_events")
        .select("id, processing_status")
        .eq("payload_hash", payloadHash)
        .maybeSingle();

      if (lookupError || !existing) {
        console.error(
          "Existing webhook event lookup failed:",
          lookupError?.message,
        );

        return jsonResponse({
          success: false,
          error: "Webhook event status could not be checked",
        }, 503);
      }

      eventId = existing.id;
      currentStatus = existing.processing_status;
    }

    if (currentStatus === "processed") {
      return jsonResponse({
        success: true,
        duplicate_delivery: true,
        message: "This event has already been processed.",
      });
    }

    if (!eventId) {
      return jsonResponse({
        success: false,
        error: "Webhook event ID is unavailable",
      }, 503);
    }

    const { error: processingUpdateError } = await supabase
      .from("whatsapp_webhook_events")
      .update({
        processing_status: "processing",
        last_error: null,
      })
      .eq("id", eventId);

    if (processingUpdateError) {
      console.error(
        "Webhook processing status update failed:",
        processingUpdateError.message,
      );

      return jsonResponse({
        success: false,
        error: "Webhook event could not be marked for processing",
      }, 503);
    }

    try {
      const repliesSent = await processIncomingMessages(
        payload,
        supabase,
      );

      const { error: updateError } = await supabase
        .from("whatsapp_webhook_events")
        .update({
          processing_status: "processed",
          processed_at: new Date().toISOString(),
          last_error: null,
        })
        .eq("id", eventId);

      if (updateError) {
        console.error(
          "Webhook completion update failed:",
          updateError.message,
        );

        return jsonResponse({
          success: false,
          error: "Message was handled but event status could not be updated",
        }, 503);
      }

      return jsonResponse({
        success: true,
        stored: true,
        replies_sent: repliesSent,
        processing_status: "processed",
      });
    } catch (processingError) {
      const errorMessage =
        processingError instanceof Error
          ? processingError.message
          : "Unknown message-processing error";

      console.error(
        "WhatsApp message processing failed:",
        errorMessage,
      );

      await supabase
        .from("whatsapp_webhook_events")
        .update({
          processing_status: "failed",
          last_error: errorMessage,
        })
        .eq("id", eventId);

      return jsonResponse({
        success: false,
        error: "WhatsApp message processing failed",
      }, 503);
    }
  } catch (error) {
    console.error("WhatsApp webhook receiver error:", error);

    return jsonResponse({
      success: false,
      error: "Webhook receiver failed",
    }, 503);
  }
});
