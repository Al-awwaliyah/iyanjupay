
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function response(
  body: string,
  status = 200,
  contentType = "text/plain",
) {
  return new Response(body, {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": contentType,
    },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);

  if (aBytes.length !== bBytes.length) return false;

  let difference = 0;

  for (let i = 0; i < aBytes.length; i++) {
    difference |= aBytes[i] ^ bBytes[i];
  }

  return difference === 0;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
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

  const expected = `sha256=${toHex(new Uint8Array(digest))}`;

  return constantTimeEqual(signature, expected);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Meta webhook subscription verification.
  if (req.method === "GET") {
    const url = new URL(req.url);

    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");

    if (!verifyToken) {
      console.error("WHATSAPP_VERIFY_TOKEN is not configured.");
      return response("Webhook configuration error", 500);
    }

    if (
      mode === "subscribe" &&
      token &&
      challenge &&
      constantTimeEqual(token, verifyToken)
    ) {
      return response(challenge);
    }

    return response("Forbidden", 403);
  }

  if (req.method === "POST") {
    const appSecret = Deno.env.get("META_APP_SECRET");

    if (!appSecret) {
      console.error("META_APP_SECRET is not configured.");
      return response("Webhook configuration error", 500);
    }

    // Read the raw body before parsing so the signature is verified correctly.
    const rawBody = await req.text();

    const signature = req.headers.get("x-hub-signature-256");

    const validSignature = await verifyMetaSignature(
      rawBody,
      signature,
      appSecret,
    );

    if (!validSignature) {
      return response("Invalid signature", 401);
    }

    // Validate JSON, but do not process or discard events yet.
    try {
      JSON.parse(rawBody);
    } catch {
      return response("Invalid JSON", 400);
    }

    // Intentionally unavailable until durable event storage is implemented.
    // Do not register this endpoint for production message processing yet.
    return response(
      "Webhook signature verified, but event storage is not configured yet.",
      503,
    );
  }

  return response("Method not allowed", 405);
});
