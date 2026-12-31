
import { adminClient, getUser, corsHeaders } from "../_shared/auth.ts";

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse({
      success: false,
      error: "Method not allowed.",
    }, 405);
  }

  try {
    const user = await getUser(req);

    if (!user) {
      return jsonResponse({
        success: false,
        error: "Authentication required. Please sign in again.",
      }, 401);
    }

    const supabase = adminClient();

    const { data, error } = await supabase
      .from("whatsapp_customer_links")
      .select("whatsapp_id, linked_at, updated_at")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      console.error(
        "WhatsApp link status lookup failed:",
        error.message,
      );

      return jsonResponse({
        success: false,
        error: "Unable to retrieve WhatsApp connection status.",
      }, 503);
    }

    return jsonResponse({
      success: true,
      linked: Boolean(data),
      whatsapp_last_four: data?.whatsapp_id
        ? data.whatsapp_id.slice(-4)
        : null,
      linked_at: data?.linked_at ?? null,
      updated_at: data?.updated_at ?? null,
    });
  } catch (error) {
    console.error("WhatsApp link status error:", error);

    return jsonResponse({
      success: false,
      error: "An unexpected error occurred.",
    }, 500);
  }
});
