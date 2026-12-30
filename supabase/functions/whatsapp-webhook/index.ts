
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  // ---------------------------------------------------------
  // META WEBHOOK SUBSCRIPTION VERIFICATION
  // ---------------------------------------------------------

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
    // -------------------------------------------------------
    // VERIFY META SIGNATURE
    // -------------------------------------------------------

    const appSecret = Deno.env.get("META_APP_SECRET");

    if (!appSecret) {
      console.error("META_APP_SECRET is not configured.");

      return jsonResponse({
        success: false,
        error: "Webhook verification is unavailable",
      }, 503);
    }

    // Read the original body before parsing.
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

    // -------------------------------------------------------
    // VALIDATE PAYLOAD
    // -------------------------------------------------------

    let payload: unknown;

    try {
      payload = JSON.parse(rawBody);
    } catch {
      return jsonResponse({
        success: false,
        error: "Invalid JSON payload",
      }, 400);
    }

    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload)
    ) {
      return jsonResponse({
        success: false,
        error: "Invalid webhook payload structure",
      }, 400);
    }

    // -------------------------------------------------------
    // GENERATE IDEMPOTENCY HASH
    // -------------------------------------------------------

    const payloadHash = await sha256Hex(rawBody);

    // -------------------------------------------------------
    // PERSIST EVENT
    // -------------------------------------------------------

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );

    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Supabase server configuration is missing.");

      return jsonResponse({
        success: false,
        error: "Event storage is unavailable",
      }, 503);
    }

    const supabase = adminClient();

    const { data, error } = await supabase
      .from("whatsapp_webhook_events")
      .upsert(
        {
          provider: "meta_whatsapp",
          payload_hash: payloadHash,
          payload,
        },
        {
          onConflict: "payload_hash",
          ignoreDuplicates: true,
        },
      )
      .select("id");

    if (error) {
      console.error(
        "WhatsApp event persistence failed:",
        error.message,
      );

      return jsonResponse({
        success: false,
        error: "Webhook event could not be safely stored",
      }, 503);
    }

    // An empty result means the unique payload hash already existed.
    const duplicateDelivery = !data || data.length === 0;

    // -------------------------------------------------------
    // ACKNOWLEDGE META
    // -------------------------------------------------------

    return jsonResponse({
      success: true,
      stored: !duplicateDelivery,
      duplicate_delivery: duplicateDelivery,
      message: duplicateDelivery
        ? "Duplicate delivery already recorded"
        : "Webhook event safely recorded",
    }, 200);

  } catch (error) {
    console.error("WhatsApp webhook receiver error:", error);

    return jsonResponse({
      success: false,
      error: "Webhook receiver failed",
    }, 503);
  }
});
