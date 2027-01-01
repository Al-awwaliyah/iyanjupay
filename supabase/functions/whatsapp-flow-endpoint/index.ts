
import { adminClient } from "../_shared/auth.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type FlowEnvelope = {
  encrypted_flow_data?: string;
  encrypted_aes_key?: string;
  initial_vector?: string;
};

type DecryptedFlowRequest = {
  version?: string;
  action?: string;
  screen?: string;
  flow_token?: string;
  flow_token_signature?: string;
  data?: {
    pin?: string;
    error?: string;
    error_key?: string;
    error_message?: string;
    [key: string]: unknown;
  };
};

type IntentRecord = {
  id: string;
  whatsapp_id: string;
  status: string;
  flow_token_expires_at: string | null;
  service_type: string;
  amount: number;
  transaction_payload: Record<string, unknown>;
};

class InvalidFlowTokenError extends Error {}

function jsonError(message: string, status: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  return btoa(binary);
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  return base64ToBytes(
    normalized + "=".repeat((4 - normalized.length % 4) % 4),
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function pemToDer(pem: string): Uint8Array {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");

  return base64ToBytes(base64);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let result = 0;

  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return result === 0;
}

async function loadPrivateKey(): Promise<CryptoKey> {
  const encodedSecret = Deno.env.get(
    "WHATSAPP_FLOW_PRIVATE_KEY_B64",
  );

  if (!encodedSecret) {
    throw new Error("Flow encryption configuration is missing.");
  }

  let pem: string;

  try {
    pem = atob(encodedSecret.trim());
  } catch {
    throw new Error("Flow encryption configuration is invalid.");
  }

  return await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(pem),
    {
      name: "RSA-OAEP",
      hash: "SHA-256",
    },
    false,
    ["decrypt"],
  );
}

async function decryptFlowRequest(envelope: FlowEnvelope) {
  if (
    !envelope.encrypted_aes_key ||
    !envelope.encrypted_flow_data ||
    !envelope.initial_vector
  ) {
    throw new Error("Invalid encrypted Flow request.");
  }

  const privateKey = await loadPrivateKey();

  const encryptedAesKey = base64ToBytes(
    envelope.encrypted_aes_key,
  );

  const encryptedFlowData = base64ToBytes(
    envelope.encrypted_flow_data,
  );

  const iv = base64ToBytes(envelope.initial_vector);

  if (iv.length !== 16) {
    throw new Error("Invalid Flow initialization vector.");
  }

  const aesKeyBytes = await crypto.subtle.decrypt(
    { name: "RSA-OAEP" },
    privateKey,
    encryptedAesKey,
  );

  if (aesKeyBytes.byteLength !== 16) {
    throw new Error("Invalid Flow encryption key.");
  }

  const aesKey = await crypto.subtle.importKey(
    "raw",
    aesKeyBytes,
    { name: "AES-GCM" },
    false,
    ["decrypt", "encrypt"],
  );

  const decryptedBytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      tagLength: 128,
    },
    aesKey,
    encryptedFlowData,
  );

  const body = JSON.parse(
    decoder.decode(decryptedBytes),
  ) as DecryptedFlowRequest;

  return { body, aesKey, iv };
}

async function encryptFlowResponse(
  response: Record<string, unknown>,
  aesKey: CryptoKey,
  originalIv: Uint8Array,
): Promise<string> {
  const flippedIv = new Uint8Array(originalIv.length);

  for (let i = 0; i < originalIv.length; i++) {
    flippedIv[i] = originalIv[i] ^ 0xff;
  }

  const encrypted = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: flippedIv,
      tagLength: 128,
    },
    aesKey,
    encoder.encode(JSON.stringify(response)),
  );

  return bytesToBase64(new Uint8Array(encrypted));
}

async function verifyMetaSignature(
  rawBody: string,
  signature: string | null,
): Promise<boolean> {
  const appSecret = Deno.env.get("META_APP_SECRET");

  if (!appSecret || !signature?.startsWith("sha256=")) {
    return false;
  }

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

  const expected = "sha256=" +
    Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

  return constantTimeEqual(
    expected.toLowerCase(),
    signature.toLowerCase(),
  );
}

async function verifyFlowTokenSignature(
  flowToken: string,
  tokenSignature?: string,
): Promise<boolean> {
  if (!tokenSignature) return true;

  const appSecret = Deno.env.get("META_APP_SECRET");

  if (!appSecret) return false;

  const parts = tokenSignature.split(".");

  if (parts.length !== 3) return false;

  try {
    const header = JSON.parse(
      decoder.decode(base64UrlToBytes(parts[0])),
    );

    const payload = JSON.parse(
      decoder.decode(base64UrlToBytes(parts[1])),
    );

    if (header.alg !== "HS256") return false;

    if (payload.flow_token !== flowToken) return false;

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
      encoder.encode(`${parts[0]}.${parts[1]}`),
    );

    const expected = bytesToBase64Url(
      new Uint8Array(digest),
    );

    return constantTimeEqual(expected, parts[2]);
  } catch {
    return false;
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(value),
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function getValidIntent(
  flowToken: string,
): Promise<IntentRecord | null> {
  if (
    typeof flowToken !== "string" ||
    flowToken.length < 32 ||
    flowToken.length > 512
  ) {
    return null;
  }

  const tokenHash = await sha256Hex(flowToken);
  const supabase = adminClient();

  const { data, error } = await supabase
    .from("whatsapp_transaction_intents")
    .select(`
      id,
      whatsapp_id,
      status,
      flow_token_expires_at,
      service_type,
      amount,
      transaction_payload
    `)
    .eq("flow_token_hash", tokenHash)
    .maybeSingle();

  if (error || !data) return null;

  const intent = data as IntentRecord;

  if (intent.status !== "pending") return null;

  if (
    !intent.flow_token_expires_at ||
    new Date(intent.flow_token_expires_at).getTime() <= Date.now()
  ) {
    return null;
  }

  if (
    !intent.transaction_payload ||
    typeof intent.transaction_payload !== "object" ||
    Array.isArray(intent.transaction_payload)
  ) {
    return null;
  }

  if (
    !Number.isFinite(Number(intent.amount)) ||
    Number(intent.amount) <= 0
  ) {
    return null;
  }

  return intent;
}

function buildReviewData(intent: IntentRecord) {
  const payload = intent.transaction_payload ?? {};

  const serviceNames: Record<string, string> = {
    airtime: "Airtime purchase",
    data: "Data purchase",
    electricity: "Electricity payment",
    cable: "Cable TV subscription",
    education: "Education payment",
    "recharge-card": "Recharge card",
    "send-money": "Money transfer",
  };

  const recipientKeys = [
    "recipient",
    "phone_number",
    "phone",
    "meter_number",
    "smartcard_number",
    "account_number",
    "customer_id",
    "beneficiary",
  ];

  let recipient = "";

  for (const key of recipientKeys) {
    const value = payload[key];

    if (
      typeof value === "string" ||
      typeof value === "number"
    ) {
      recipient = String(value).trim();

      if (recipient) break;
    }
  }

  const amount = Number(intent.amount);

  const feeKeys = [
    "fee",
    "transaction_fee",
    "service_fee",
  ];

  let fee: number | null = null;

  for (const key of feeKeys) {
    const value = payload[key];

    if (
      typeof value === "number" ||
      (typeof value === "string" && value.trim() !== "")
    ) {
      const parsed = Number(value);

      if (Number.isFinite(parsed) && parsed >= 0) {
        fee = parsed;
        break;
      }
    }
  }

  const money = (value: number) =>
    `₦${value.toLocaleString("en-NG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return {
    service_label:
      serviceNames[intent.service_type] ??
      "IyanjuPay transaction",

    recipient_label:
      recipient.slice(0, 80) || "Recipient details",

    amount_label: money(amount),

    fee_label:
      fee === null
        ? "Not separately itemized"
        : money(fee),

    total_label: money(amount),
  };
}

function flowScreen(
  screen: string,
  result: string,
  message: string,
) {
  return {
    screen,
    data: {
      result,
      message,
    },
  };
}

function getRpcErrorType(
  message: string,
): "invalid" | "locked" | "expired" | "error" {
  const normalized = message.toLowerCase();

  if (
    normalized.includes("locked") ||
    normalized.includes("too many") ||
    normalized.includes("attempt")
  ) {
    return "locked";
  }

  if (
    normalized.includes("expired") ||
    normalized.includes("not pending")
  ) {
    return "expired";
  }

  if (
    normalized.includes("invalid pin") ||
    normalized.includes("incorrect pin") ||
    normalized.includes("wrong pin")
  ) {
    return "invalid";
  }

  return "error";
}

async function processFlowRequest(
  body: DecryptedFlowRequest,
): Promise<Record<string, unknown>> {
  const action = body.action?.toUpperCase();

  // Meta endpoint health check.
  if (action === "PING") {
    return {
      data: {
        status: "active",
      },
    };
  }

  // Acknowledge Flow error notifications.
  if (
    (action === "DATA_EXCHANGE" || action === "INIT") &&
    (
      body.data?.error ||
      body.data?.error_key ||
      body.data?.error_message
    )
  ) {
    return {
      data: {
        acknowledged: true,
      },
    };
  }

  if (!body.flow_token) {
    throw new InvalidFlowTokenError("Missing Flow token.");
  }

  const tokenSignatureValid = await verifyFlowTokenSignature(
    body.flow_token,
    body.flow_token_signature,
  );

  if (!tokenSignatureValid) {
    throw new InvalidFlowTokenError(
      "Invalid Flow token signature.",
    );
  }

  const intent = await getValidIntent(body.flow_token);

  if (!intent) {
    throw new InvalidFlowTokenError(
      "Invalid or expired Flow token.",
    );
  }

  const reviewData = buildReviewData(intent);

  // Open transaction review.
  if (action === "INIT" || action === "BACK") {
    return {
      screen: "REVIEW",
      data: reviewData,
    };
  }

  if (action !== "DATA_EXCHANGE") {
    return flowScreen(
      "PIN_RESULT",
      "error",
      "Unsupported request. Please start again.",
    );
  }

  // Move from transaction review to PIN entry.
  if (body.screen === "REVIEW") {
    return {
      screen: "PIN_ENTRY",
      data: reviewData,
    };
  }

  if (body.screen !== "PIN_ENTRY") {
    return flowScreen(
      "PIN_RESULT",
      "error",
      "Invalid transaction screen. Please start again.",
    );
  }

  const pin = body.data?.pin;

  if (
    typeof pin !== "string" ||
    !/^\d{4,6}$/.test(pin)
  ) {
    return flowScreen(
      "PIN_RESULT",
      "invalid",
      "Enter a valid transaction PIN.",
    );
  }

  const supabase = adminClient();

  const { error } = await supabase.rpc(
    "authorize_whatsapp_transaction",
    {
      p_whatsapp_id: intent.whatsapp_id,
      p_intent_id: intent.id,
      p_pin: pin,
    },
  );

  if (error) {
    const errorType = getRpcErrorType(error.message);

    if (errorType === "invalid") {
      return flowScreen(
        "PIN_RESULT",
        "invalid",
        "Incorrect PIN. Please try again.",
      );
    }

    if (errorType === "locked") {
      return flowScreen(
        "PIN_RESULT",
        "locked",
        "PIN attempts are temporarily locked. Please try again later.",
      );
    }

    if (errorType === "expired") {
      return flowScreen(
        "PIN_RESULT",
        "expired",
        "This transaction has expired. Please start again.",
      );
    }

    return flowScreen(
      "PIN_RESULT",
      "error",
      "We could not authorize this transaction. Please try again.",
    );
  }

  return flowScreen(
    "PIN_RESULT",
    "authorized",
    "PIN verified. Your transaction is authorized for processing.",
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  if (req.method !== "POST") {
    return jsonError("Method not allowed.", 405);
  }

  try {
    const rawBody = await req.text();

    if (!rawBody || rawBody.length > 1_000_000) {
      return jsonError("Invalid request.", 400);
    }

    // Verify Meta's HMAC signature.
    const signature = req.headers.get(
      "x-hub-signature-256",
    );

    const signatureValid = await verifyMetaSignature(
      rawBody,
      signature,
    );

    if (!signatureValid) {
      return jsonError("Unauthorized request.", 432);
    }

    const envelope = JSON.parse(rawBody) as FlowEnvelope;

    let decrypted: Awaited<
      ReturnType<typeof decryptFlowRequest>
    >;

    try {
      decrypted = await decryptFlowRequest(envelope);
    } catch {
      return new Response(
        "Unable to decrypt Flow request.",
        {
          status: 421,
          headers: {
            ...corsHeaders,
            "Content-Type": "text/plain",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    let response: Record<string, unknown>;

    try {
      response = await processFlowRequest(decrypted.body);
    } catch (error) {
      if (error instanceof InvalidFlowTokenError) {
        return new Response(
          "Invalid or expired Flow token.",
          {
            status: 427,
            headers: {
              ...corsHeaders,
              "Content-Type": "text/plain",
              "Cache-Control": "no-store",
            },
          },
        );
      }

      response = flowScreen(
        "PIN_RESULT",
        "error",
        "Something went wrong. Please start again.",
      );
    }

    const encryptedResponse = await encryptFlowResponse(
      response,
      decrypted.aesKey,
      decrypted.iv,
    );

    return new Response(encryptedResponse, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/plain",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    // Never log PINs, decrypted payloads or request bodies.
    return jsonError(
      "Unable to process Flow request.",
      400,
    );
  }
});
