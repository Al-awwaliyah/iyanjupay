import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);

  if (!left.length || left.length !== right.length) return false;

  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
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

function createFlowToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));

  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json({ success: false, error: "Method not allowed." }, 405);
  }

  try {
    const configuredSecret = Deno.env.get("WHATSAPP_INTERNAL_SECRET");
    const suppliedSecret = req.headers.get("x-whatsapp-internal-secret");

    if (
      !configuredSecret ||
      !suppliedSecret ||
      !constantTimeEqual(configuredSecret, suppliedSecret)
    ) {
      return json({ success: false, error: "Unauthorized." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      return json({
        success: false,
        error: "Server configuration is incomplete.",
      }, 503);
    }

    const body = await req.json();

    const whatsappId = String(body.whatsapp_id ?? "").trim();
    const serviceType = String(body.service_type ?? "").trim();
    const amount = Number(body.amount);
    const payload = body.transaction_payload;

    if (!/^\d{7,15}$/.test(whatsappId)) {
      return json({ success: false, error: "Invalid WhatsApp number." }, 400);
    }

    // This first implementation is deliberately limited to
    // IyanjuPay wallet transfers. Other services get their own executors.
    if (serviceType !== "send-money") {
      return json({ success: false, error: "Unsupported transaction type." }, 400);
    }

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 100000000 ||
      Math.round(amount * 100) !== amount * 100
    ) {
      return json({ success: false, error: "Invalid transfer amount." }, 400);
    }

    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload)
    ) {
      return json({ success: false, error: "Invalid transfer details." }, 400);
    }

    const recipientWalletId = String(
      payload.recipient_wallet_id ?? "",
    ).trim();

    const recipientName = String(payload.recipient_name ?? "").trim();
    const narration = String(payload.narration ?? "").trim();

    if (!/^\d{8}$/.test(recipientWalletId) || !recipientName) {
      return json({ success: false, error: "Recipient details are invalid." }, 400);
    }

    if (narration.length > 100) {
      return json({ success: false, error: "Narration is too long." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // Resolve the customer from the verified WhatsApp link.
    // Never accept a user_id supplied by the caller.
    const { data: link, error: linkError } = await admin
      .from("whatsapp_customer_links")
      .select("user_id")
      .eq("whatsapp_id", whatsappId)
      .maybeSingle();

    if (linkError || !link?.user_id) {
      return json({
        success: false,
        error: "This WhatsApp number is not linked to an IyanjuPay account.",
      }, 403);
    }

    // Recheck recipient identity and wallet status at intent creation.
    const { data: recipientWallet, error: recipientError } = await admin
      .from("wallets")
      .select("user_id, wallet_id, currency, status")
      .eq("wallet_id", recipientWalletId)
      .maybeSingle();

    if (
      recipientError ||
      !recipientWallet ||
      recipientWallet.user_id === link.user_id ||
      recipientWallet.wallet_id !== recipientWalletId ||
      String(recipientWallet.currency ?? "").toUpperCase() !== "NGN" ||
      String(recipientWallet.status ?? "").toLowerCase() !== "active"
    ) {
      return json({
        success: false,
        error: "The recipient wallet could not be verified.",
      }, 400);
    }

    const flowToken = createFlowToken();
    const flowTokenHash = await sha256Hex(flowToken);
    const now = Date.now();

    const expiresAt = new Date(now + 5 * 60 * 1000).toISOString();

    const transactionPayload = {
      destination: "iyanjupay",
      recipient_wallet_id: recipientWalletId,
      recipient_name: recipientName.slice(0, 100),
      narration,
    };

    const { data: intent, error: insertError } = await admin
      .from("whatsapp_transaction_intents")
      .insert({
        user_id: link.user_id,
        whatsapp_id: whatsappId,
        service_type: "send-money",
        transaction_payload: transactionPayload,
        amount,
        request_key: `wa-${crypto.randomUUID()}`,
        status: "pending",
        expires_at: expiresAt,
        flow_token_hash: flowTokenHash,
        flow_token_expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (insertError || !intent) {
      console.error(
        "WhatsApp transfer intent creation failed:",
        insertError?.message ?? "No intent returned",
      );

      return json({
        success: false,
        error: "The transfer could not be prepared. Please try again.",
      }, 503);
    }

    return json({
      success: true,
      intent_id: intent.id,
      flow_token: flowToken,
      expires_at: expiresAt,
    });
  } catch (error) {
    console.error(
      "WhatsApp intent error:",
      error instanceof Error ? error.message : "Unknown error",
    );

    return json({
      success: false,
      error: "Unable to prepare this transfer.",
    }, 500);
  }
});
