
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function generatePairingCode(): string {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);

  return (random[0] % 100_000_000)
    .toString()
    .padStart(8, "0");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({
      success: false,
      error: "Method not allowed.",
    }, 405);
  }

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({
        success: false,
        error: "Authentication required.",
      }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error("Pairing function environment is incomplete.");

      return jsonResponse({
        success: false,
        error: "Service configuration is incomplete.",
      }, 503);
    }

    // Verify the customer using their actual access token.
    const token = authorization.slice(7);

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: authData, error: authError } =
      await userClient.auth.getUser(token);

    if (authError || !authData.user) {
      return jsonResponse({
        success: false,
        error: "Your session is invalid or expired. Please sign in again.",
      }, 401);
    }

    const userId = authData.user.id;

    // Privileged database operations remain server-side.
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // Limit code generation to once every 60 seconds.
    const cutoff = new Date(Date.now() - 60_000).toISOString();

    const { data: recentCode, error: rateError } = await admin
      .from("whatsapp_link_pairing_codes")
      .select("id")
      .eq("user_id", userId)
      .gte("created_at", cutoff)
      .limit(1)
      .maybeSingle();

    if (rateError) {
      console.error("Pairing rate-limit check failed:", rateError.message);

      return jsonResponse({
        success: false,
        error: "Could not generate a pairing code. Please try again.",
      }, 503);
    }

    if (recentCode) {
      return jsonResponse({
        success: false,
        error: "Please wait 60 seconds before requesting another code.",
      }, 429);
    }

    // Invalidate any previously unused code for this customer.
    const { error: invalidateError } = await admin
      .from("whatsapp_link_pairing_codes")
      .update({ consumed_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("consumed_at", null);

    if (invalidateError) {
      console.error(
        "Previous pairing-code invalidation failed:",
        invalidateError.message,
      );

      return jsonResponse({
        success: false,
        error: "Could not prepare a new pairing code.",
      }, 503);
    }

    const code = generatePairingCode();
    const codeHash = await sha256Hex(code);

    const expiresAt = new Date(
      Date.now() + 5 * 60 * 1000,
    ).toISOString();

    const { error: insertError } = await admin
      .from("whatsapp_link_pairing_codes")
      .insert({
        user_id: userId,
        code_hash: codeHash,
        expires_at: expiresAt,
      });

    if (insertError) {
      console.error("Pairing-code storage failed:", insertError.message);

      return jsonResponse({
        success: false,
        error: "Could not create your pairing code. Please try again.",
      }, 503);
    }

    return jsonResponse({
      success: true,
      code,
      expires_at: expiresAt,
      expires_in_seconds: 300,
      message: "Your WhatsApp pairing code is ready.",
    });

  } catch (error) {
    console.error("WhatsApp pairing-code error:", error);

    return jsonResponse({
      success: false,
      error: "An unexpected error occurred.",
    }, 500);
  }
});
