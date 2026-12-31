
import { adminClient } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

function textResponse(body: string, status = 200) {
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
    console.error("WhatsApp pairing verification failed:", error.message);
    throw new Error("Pairing verification could not be completed.");
  }

  const result = Array.isArray(data) ? data[0]?.result : undefined;

  switch (result) {
    case "linked":
      return (
        "🎉 Your WhatsApp account has been successfully linked to IyanjuPay!\n\n" +
        "You can now continue using your WhatsApp account for IyanjuPay services.\n\n" +
        "For your security, linking your WhatsApp does not authorize payments or wallet transactions."
      );

    case "expired":
      return (
        "⏰ This pairing code has expired.\n\n" +
        "Open your IyanjuPay app, generate a new WhatsApp pairing code, and send it here."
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

async function processIncomingMessages(
  payload: Record<string, any>,
  supabase: ReturnType<typeof adminClient>,
): Promise<number> {
  let repliesSent = 0;

  const entries = Array.isArray(payload.entry)
    ? payload.entry
    : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes)
      ? entry.changes
      : [];

    for (const change of changes) {
      if (change?.field !== "messages") continue;

      const messages = Array.isArray(change?.value?.messages)
        ? change.value.messages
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
          const incomingText = message.text.body.trim();

          if (/^\d{8}$/.test(incomingText)) {
            reply = await handlePairingCode(
              supabase,
              recipient,
              incomingText,
            );
          } else {
            reply =
              "Welcome to IyanjuPay! 👋\n\n" +
              "Your WhatsApp banking experience is being set up.\n\n" +
              "To link your IyanjuPay account:\n\n" +
              "1. Open your IyanjuPay app.\n" +
              "2. Go to Me → Security & Notifications.\n" +
              "3. Select Link WhatsApp.\n" +
              "4. Generate your 8-digit pairing code.\n" +
              "5. Send that code here.\n\n" +
              "Your pairing code expires after 5 minutes.\n\n" +
              "Never share your wallet PIN, password, or OTP with anyone.";
          }
        } else {
          reply =
            "Thank you for contacting IyanjuPay.\n\n" +
            "Please send text messages here. To link your account, " +
            "send the 8-digit pairing code generated inside your IyanjuPay app.";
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
