
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { assertWhatsAppServiceEnabled } from "../_shared/whatsapp-admin.ts";
import { flw } from "../_shared/auth.ts";

type Body = Record<string, unknown>;

type Bank = {
  code: string;
  name: string;
};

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

function constantTimeEqual(a: string, b: string): boolean {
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

function createAdminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !key) {
    throw new Error("Server configuration is incomplete.");
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function getLinkedCustomer(
  admin: ReturnType<typeof createAdminClient>,
  whatsappId: string,
) {
  const { data, error } = await admin
    .from("whatsapp_customer_links")
    .select("user_id, whatsapp_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error) {
    throw new Error("Account verification is temporarily unavailable.");
  }

  if (!data?.user_id) {
    throw new Error(
      "This WhatsApp number is not linked to an IyanjuPay account.",
    );
  }

  return data;
}

async function getNigerianBanks(): Promise<Bank[]> {
  const result = await flw("/banks/NG", { method: "GET" });

  if (!result.ok || result.body?.status !== "success") {
    throw new Error(
      "Bank list is temporarily unavailable. Please try again.",
    );
  }

  const source = Array.isArray(result.body?.data)
    ? result.body.data
    : [];

  const unique = new Map<string, Bank>();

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

async function resolveBankAccount(
  accountNumber: string,
  bankCode: string,
) {
  if (!/^\d{10}$/.test(accountNumber)) {
    throw new Error("Enter a valid 10-digit bank account number.");
  }

  if (!/^\d+$/.test(bankCode)) {
    throw new Error("Select a valid bank.");
  }

  const banks = await getNigerianBanks();
  const selectedBank = banks.find(
    (bank) => bank.code === bankCode,
  );

  if (!selectedBank) {
    throw new Error(
      "That bank is not currently available. Select another bank.",
    );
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
    throw new Error(
      "We could not verify this account. Check the bank and account number.",
    );
  }

  const verified = result.body.data;

  if (text(verified.account_number) !== accountNumber) {
    throw new Error(
      "The bank returned an inconsistent account verification result.",
    );
  }

  return {
    account_number: accountNumber,
    account_name: text(verified.account_name),
    bank_code: bankCode,
    bank_name: selectedBank.name,
  };
}

async function resolveIyanjuPayRecipient(
  admin: ReturnType<typeof createAdminClient>,
  senderUserId: string,
  walletId: string,
) {
  if (!/^\d{8}$/.test(walletId)) {
    throw new Error("Wallet ID must contain exactly 8 digits.");
  }

  const { data: wallet, error: walletError } = await admin
    .from("wallets")
    .select("id, user_id, wallet_id, currency, status")
    .eq("wallet_id", walletId)
    .maybeSingle();

  if (walletError) {
    console.error(
      "WhatsApp recipient wallet lookup failed:",
      walletError.message,
    );

    throw new Error("Unable to verify this IyanjuPay Wallet ID.");
  }

  if (!wallet) {
    throw new Error("IyanjuPay Wallet ID not found.");
  }

  if (wallet.user_id === senderUserId) {
    throw new Error("You cannot transfer money to your own wallet.");
  }

  if (wallet.status !== "active") {
    throw new Error("Recipient wallet is not active.");
  }

  if (String(wallet.currency ?? "").toUpperCase() !== "NGN") {
    throw new Error("Only active NGN wallets can receive this transfer.");
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("full_name, nickname")
    .eq("id", wallet.user_id)
    .maybeSingle();

  if (profileError) {
    console.error(
      "WhatsApp recipient profile lookup failed:",
      profileError.message,
    );

    throw new Error("Unable to retrieve recipient information.");
  }

  if (!profile) {
    throw new Error("Recipient profile could not be found.");
  }

  const fullName = text(profile.full_name);
  const nickname = text(profile.nickname);
  const displayName = fullName || nickname;

  if (!displayName) {
    throw new Error("Recipient name is not available.");
  }

  return {
    wallet_id: text(wallet.wallet_id),
    name: displayName,
    full_name: fullName || null,
    nickname: nickname || null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return response({ success: true });
  }

  if (req.method !== "POST") {
    return response(
      { success: false, error: "Method not allowed." },
      405,
    );
  }

  const configuredSecret =
    Deno.env.get("WHATSAPP_INTERNAL_SECRET") ?? "";

  const suppliedSecret =
    req.headers.get("x-whatsapp-internal-secret") ?? "";

  if (!constantTimeEqual(configuredSecret, suppliedSecret)) {
    return response(
      { success: false, error: "Unauthorized." },
      401,
    );
  }

  let body: Body;

  try {
    body = await req.json();
  } catch {
    return response(
      { success: false, error: "Invalid request body." },
      400,
    );
  }

  const whatsappId = text(body.whatsapp_id);
  const action = text(body.action).toLowerCase();

  if (!/^\d{7,15}$/.test(whatsappId)) {
    return response(
      { success: false, error: "Invalid WhatsApp number." },
      400,
    );
  }

  const supportedActions = [
    "banks",
    "resolve_account",
    "resolve_iyanjupay_recipient",
  ];

  if (!supportedActions.includes(action)) {
    return response(
      { success: false, error: "Unsupported action." },
      400,
    );
  }

  try {
    const admin = createAdminClient();

    // Resolve the sender from the verified WhatsApp link.
    // Never accept a sender user_id supplied by the request.
    const linkedCustomer = await getLinkedCustomer(
      admin,
      whatsappId,
    );

    // All WhatsApp bank lookup actions are part of Send Money.
    await assertWhatsAppServiceEnabled(admin, "send-money");

    if (action === "banks") {
      const banks = await getNigerianBanks();

      return response({
        success: true,
        banks,
        count: banks.length,
      });
    }

    if (action === "resolve_account") {
      const accountNumber = text(body.account_number).replace(
        /\s/g,
        "",
      );

      const bankCode = text(body.bank_code);

      const account = await resolveBankAccount(
        accountNumber,
        bankCode,
      );

      return response({
        success: true,
        verified: true,
        account,
      });
    }

    if (action === "resolve_iyanjupay_recipient") {
      const walletId = text(body.wallet_id);

      const recipient = await resolveIyanjuPayRecipient(
        admin,
        linkedCustomer.user_id,
        walletId,
      );

      return response({
        success: true,
        verified: true,
        recipient,
      });
    }

    return response(
      { success: false, error: "Unsupported action." },
      400,
    );
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "The banking request could not be completed.";

    return response({
      success: false,
      error: message,
    }, 400);
  }
});
