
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
  action?: string;
  screen?: string;
  flow_token?: string;
  data?: {
    pin?: string;
    [key: string]: unknown;
  };
};

function jsonError(message: string, status: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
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

function pemToDer(pem: string): Uint8Array {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");

  return base64ToBytes(base64);
}

async function loadPrivateKey(): Promise<CryptoKey> {
  const encodedSecret = Deno.env.get("WHATSAPP_FLOW_PRIVATE_KEY_B64");

  if (!encodedSecret) {
    throw new Error("Flow encryption configuration is missing.");
  }

  let pem: string;

  try {
    pem = atob(encodedSecret.trim());
  } catch {
    throw new Error("Flow encryption configuration is invalid.");
  }

  const keyBytes = pemToDer(pem);

  return await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    {
      name: "RSA-OAEP",
      hash: "SHA-256",
    },
    false,
    ["decrypt"],
  );
}

async function decryptFlowRequest(
  envelope: FlowEnvelope,
): Promise<{
  body: DecryptedFlowRequest;
  aesKey: CryptoKey;
  iv: Uint8Array;
}> {
  if (
    !envelope.encrypted_aes_key ||
    !envelope.encrypted_flow_data ||
    !envelope.initial_vector
  ) {
    throw new Error("Invalid encrypted Flow request.");
  }

  const privateKey = await loadPrivateKey();

  const encryptedAesKey = base64ToBytes(envelope.encrypted_aes_key);
  const encryptedFlowData = base64ToBytes(envelope.encrypted_flow_data);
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

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let result = 0;

  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return result === 0;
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

  return constantTimeEqual(expected, signature);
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

type IntentRecord = {
  id: string;
  whatsapp_id: string;
  status: string;
  flow_token_expires_at: string | null;
};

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
    .select("id, whatsapp_id, status, flow_token_expires_at")
    .eq("flow_token_hash", tokenHash)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const intent = data as IntentRecord;

  if (intent.status !== "pending") {
    return null;
  }

  if (
    !intent.flow_token_expires_at ||
    new Date(intent.flow_token_expires_at).getTime() <= Date.now()
  ) {
    return null;
  }

  return intent;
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

function getRpcErrorType(message: string): "invalid" | "locked" | "expired" | "error" {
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
) {
  const action = body.action?.toUpperCase();

  if (action === "PING") {
    return {
      data: {
        status: "active",
      },
    };
  }

  if (!body.flow_token) {
    return flowScreen(
      "PIN_RESULT",
      "error",
      "This session is invalid. Please start again.",
    );
  }

  const intent = await getValidIntent(body.flow_token);

  if (!intent) {
    return flowScreen(
      "PIN_RESULT",
      "expired",
      "This transaction session has expired. Please start again.",
    );
  }

  if (action === "INIT") {
    return {
      screen: "PIN_ENTRY",
      data: {},
    };
  }

  if (action === "BACK") {
    return {
      screen: "PIN_ENTRY",
      data: {},
    };
  }

  if (action !== "DATA_EXCHANGE") {
    return flowScreen(
      "PIN_RESULT",
      "error",
      "Unsupported request. Please start again.",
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
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonError("Method not allowed.", 405);
  }

  let rawBody = "";

  try {
    rawBody = await req.text();

    if (!rawBody || rawBody.length > 1_000_000) {
      return jsonError("Invalid request.", 400);
    }

    const signature = req.headers.get("x-hub-signature-256");

    const signatureValid = await verifyMetaSignature(
      rawBody,
      signature,
    );

    if (!signatureValid) {
      return jsonError("Unauthorized request.", 401);
    }

    const envelope = JSON.parse(rawBody) as FlowEnvelope;

    let decrypted: Awaited<ReturnType<typeof decryptFlowRequest>>;

    try {
      decrypted = await decryptFlowRequest(envelope);
    } catch {
      // Meta uses 421 when it cannot decrypt a Flow request.
      return new Response("Unable to decrypt Flow request.", {
        status: 421,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/plain",
        },
      });
    }

    let response: Record<string, unknown>;

    try {
      response = await processFlowRequest(decrypted.body);
    } catch {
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
    // Do not log request bodies, decrypted data, or PIN values.
    return jsonError("Unable to process Flow request.", 400);
  }
});
