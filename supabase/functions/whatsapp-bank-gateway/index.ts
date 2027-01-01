
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { flw } from "../_shared/auth.ts";

type Body = Record<string, unknown>;

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "content-type, x-whatsapp-internal-secret",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
  });
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

async function constantTimeEqual(a: string, b: string) {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);

  if (!left.length || left.length !== right.length) return false;

  let difference = 0;
  for (let i = 0; i < left.length; i++) {
    difference |= left[i] ^ right[i];
  }

  return difference === 0;
}

async function getLinkedCustomer(whatsappId: string) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !key) {
    throw new Error("Server configuration is incomplete.");
  }

  const admin = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data, error } = await admin
    .from("whatsapp_customer_links")
    .select("user_id, whatsapp_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error) {
    throw new Error("Account verification is temporarily unavailable.");
  }

  if (!data?.user_id) {
    throw new Error("This WhatsApp number is not linked to an IyanjuPay account.");
  }

  return data;
}

async function getNigerianBanks() {
  const result = await flw("/banks/NG", { method: "GET" });

  if (!result.ok || result.body?.status !== "success") {
    throw new Error("Bank list is temporarily unavailable. Please try again.");
  }

  const source = Array.isArray(result.body?.data)
    ? result.body.data
    : [];

  const unique = new Map<string, { code: string; name: string }>();

  for (const bank of source) {
    const code = text(bank?.code ?? bank?.id);
    const name = text(bank?.name);

    if (!code || !name || !/^\d+$/.test(code)) continue;

    unique.set(code, { code, name });
  }

  const banks = [...unique.values()].sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  if (!banks.length) {
    throw new Error("No Nigerian banks are currently available.");
  }

  return banks;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return response({ success: true });
  }

  if (req.method !== "POST") {
    return response({ success: false, error: "Method not allowed." }, 405);
  }

  const configuredSecret = Deno.env.get("WHATSAPP_INTERNAL_SECRET") ?? "";
  const suppliedSecret =
    req.headers.get("x-whatsapp-internal-secret") ?? "";

  if (!await constantTimeEqual(configuredSecret, suppliedSecret)) {
    return response({ success: false, error: "Unauthorized." }, 401);
  }

  let body: Body;

  try {
    body = await req.json();
  } catch {
    return response({ success: false, error: "Invalid request body." }, 400);
  }

  const whatsappId = text(body.whatsapp_id);
  const action = text(body.action).toLowerCase();

  if (!/^\d{7,15}$/.test(whatsappId)) {
    return response({ success: false, error: "Invalid WhatsApp number." }, 400);
  }

  if (!["banks", "resolve_account"].includes(action)) {
    return response({ success: false, error: "Unsupported action." }, 400);
  }

  try {
    // Resolve the customer from the verified WhatsApp link.
    // Never accept a user_id supplied by the caller.
    const linkedCustomer = await getLinkedCustomer(whatsappId);

    if (action === "banks") {
      const banks = await getNigerianBanks();

      return response({
        success: true,
        banks,
        count: banks.length,
      });
    }

    const accountNumber = text(body.account_number).replace(/\D/g, "");
    const bankCode = text(body.bank_code);

    if (!/^\d{10}$/.test(accountNumber)) {
      return response({
        success: false,
        error: "Enter a valid 10-digit bank account number.",
      }, 400);
    }

    if (!/^\d+$/.test(bankCode)) {
      return response({
        success: false,
        error: "Select a valid bank.",
      }, 400);
    }

    // Confirm that the supplied bank code exists in Flutterwave's
    // current Nigerian bank catalogue.
    const banks = await getNigerianBanks();
    const selectedBank = banks.find((bank) => bank.code === bankCode);

    if (!selectedBank) {
      return response({
        success: false,
        error: "That bank is not currently available. Select another bank.",
      }, 400);
    }

    const result = await flw("/accounts/resolve", {
      method: "POST",
      body: JSON.stringify({
        account_number: accountNumber,
        account_bank: bankCode,
      }),
    });

    if (
      !result.ok ||
      result.body?.status !== "success" ||
      !result.body?.data?.account_name
    ) {
      return response({
        success: false,
        error: "We could not verify this account. Check the bank and account number.",
      }, 400);
    }

    const verifiedAccount = result.body.data;
    const verifiedNumber = text(verifiedAccount.account_number);

    if (verifiedNumber !== accountNumber) {
      return response({
        success: false,
        error: "The bank returned an inconsistent account verification result.",
      }, 400);
    }

    return response({
      success: true,
      verified: true,
      account: {
        account_number: accountNumber,
        account_name: text(verifiedAccount.account_name),
        bank_code: bankCode,
        bank_name: selectedBank.name,
      },
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "The bank request could not be completed.";

    return response({
      success: false,
      error: message,
    }, 400);
  }
});
