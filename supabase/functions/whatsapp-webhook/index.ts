
import { adminClient } from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

const SERVICES = [
  { key: "1", type: "send-money", label: "Send Money" },
  { key: "2", type: "airtime", label: "Airtime" },
  { key: "3", type: "data", label: "Data" },
  { key: "4", type: "electricity", label: "Electricity" },
  { key: "5", type: "cable", label: "Cable TV" },
  { key: "6", type: "education", label: "Education PINs" },
  { key: "7", type: "recharge-card", label: "Recharge Cards" },
] as const;

type WhatsAppBank = {
  code: string;
  name: string;
};

type SessionData = Record<string, any>;

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "text/plain",
    },
  });
}

function safeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);

  if (left.length !== right.length) return false;

  let difference = 0;
  for (let i = 0; i < left.length; i++) {
    difference |= left[i] ^ right[i];
  }

  return difference === 0;
}

async function verifyMetaSignature(
  rawBody: string,
  signature: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!signature?.startsWith("sha256=")) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody),
  );

  const expected = "sha256=" +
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
    console.error(
      "WhatsApp send failed:",
      result?.error?.code ?? "unknown",
    );
    throw new Error(
      result?.error?.message || "WhatsApp message could not be sent.",
    );
  }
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
    console.error("Pairing verification failed:", error.message);
    throw new Error("Pairing verification could not be completed.");
  }

  const result = Array.isArray(data) ? data[0]?.result : undefined;

  switch (result) {
    case "linked":
      return (
        "🎉 *Your WhatsApp account is connected!*\n\n" +
        "Your WhatsApp number has been successfully linked to IyanjuPay.\n\n" +
        "Reply MENU to see available services.\n\n" +
        "Linking your account does not authorise payments or wallet transactions."
      );
    case "expired":
      return (
        "⏰ This pairing code has expired.\n\n" +
        "Open your IyanjuPay app, generate a new WhatsApp pairing code and send it here."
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
    default:
      return (
        "❌ Invalid pairing code.\n\n" +
        "Check the code in your IyanjuPay app and try again. Make sure it has not expired."
      );
  }
}

async function getWhatsAppCustomer(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
): Promise<{ user_id: string } | null> {
  const { data, error } = await supabase
    .from("whatsapp_customer_links")
    .select("user_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error) {
    console.error("Customer lookup failed:", error.message);
    throw new Error("Account lookup is temporarily unavailable.");
  }

  return data ?? null;
}

function mainMenu(linked: boolean): string {
  return (
    "👋 *Welcome to IyanjuPay Banking*\n\n" +
    "Your digital banking and payments assistant.\n\n" +
    "*AVAILABLE SERVICES*\n\n" +
    "1️⃣ Send Money\n" +
    "2️⃣ Airtime\n" +
    "3️⃣ Data\n" +
    "4️⃣ Electricity\n" +
    "5️⃣ Cable TV\n" +
    "6️⃣ Education PINs\n" +
    "7️⃣ Recharge Cards\n\n" +
    "*ACCOUNT SERVICES*\n\n" +
    "BALANCE — View wallet balance\n" +
    "HISTORY — Recent transactions\n" +
    "HELP — Help and support\n" +
    "LINK — Connect your account\n" +
    "MENU — Show this menu\n\n" +
    (linked
      ? "✅ Your WhatsApp number is connected to IyanjuPay."
      : "⚠️ Your WhatsApp number is not connected yet. Send LINK to connect.") +
    "\n\nReply with a number or service name to continue."
  );
}

function getServiceSelection(command: string) {
  const aliases: Record<string, string> = {
    airtime: "airtime",
    "buy airtime": "airtime",
    data: "data",
    "buy data": "data",
    electricity: "electricity",
    power: "electricity",
    "electricity bill": "electricity",
    cable: "cable",
    "cable tv": "cable",
    dstv: "cable",
    gotv: "cable",
    startimes: "cable",
    education: "education",
    "education pin": "education",
    "education pins": "education",
    waec: "education",
    jamb: "education",
    neco: "education",
    "recharge-card": "recharge-card",
    "recharge card": "recharge-card",
    "recharge cards": "recharge-card",
    "airtime pin": "recharge-card",
    "send-money": "send-money",
    "send money": "send-money",
    transfer: "send-money",
    "bank transfer": "send-money",
  };

  const serviceType = aliases[command] ??
    SERVICES.find((service) => service.key === command)?.type;

  return SERVICES.find((service) => service.type === serviceType);
}

function serviceHandoffMessage(label: string, serviceType: string): string {
  return (
    `*${label}*\n\n` +
    `You selected ${label}.\n\n` +
    "This service's complete WhatsApp transaction flow is still being connected. " +
    "No money will be charged through this message.\n\n" +
    `Service: ${serviceType}\n\n` +
    "Reply MENU to return to the main menu."
  );
}

async function callWhatsAppBankGateway(
  whatsappId: string,
  action: "banks" | "resolve_account" | "resolve_iyanjupay_recipient",
  extra: Record<string, unknown> = {},
): Promise<any> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const internalSecret = Deno.env.get("WHATSAPP_INTERNAL_SECRET");

  if (!supabaseUrl || !internalSecret) {
    throw new Error("Banking service configuration is incomplete.");
  }

  const response = await fetch(
    `${supabaseUrl}/functions/v1/whatsapp-bank-gateway`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-whatsapp-internal-secret": internalSecret,
      },
      body: JSON.stringify({
        whatsapp_id: whatsappId,
        action,
        ...extra,
      }),
    },
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.error || "The banking service is temporarily unavailable.",
    );
  }

  return result;
}

async function saveWhatsAppSession(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
  userId: string,
  step: string,
  transactionData: SessionData,
): Promise<void> {
  const { error } = await supabase
    .from("whatsapp_conversation_sessions")
    .upsert(
      {
        whatsapp_id: whatsappId,
        user_id: userId,
        service_type: "send-money",
        current_step: step,
        transaction_data: transactionData,
        expires_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
      },
      { onConflict: "whatsapp_id" },
    );

  if (error) {
    console.error("Session save failed:", error.message);
    throw new Error("Your banking session could not be saved.");
  }
}

async function getWhatsAppSession(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
) {
  const { data, error } = await supabase
    .from("whatsapp_conversation_sessions")
    .select("user_id, service_type, current_step, transaction_data, expires_at")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error) {
    throw new Error("Your banking session could not be retrieved.");
  }

  if (!data) return null;

  if (new Date(data.expires_at).getTime() <= Date.now()) {
    await supabase
      .from("whatsapp_conversation_sessions")
      .delete()
      .eq("whatsapp_id", whatsappId);
    return null;
  }

  return data;
}

async function deleteWhatsAppSession(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
): Promise<void> {
  const { error } = await supabase
    .from("whatsapp_conversation_sessions")
    .delete()
    .eq("whatsapp_id", whatsappId);

  if (error) {
    console.error("Session deletion failed:", error.message);
    throw new Error("Your session could not be closed.");
  }
}

function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function getWhatsAppBalance(
  supabase: ReturnType<typeof adminClient>,
  userId: string,
): Promise<string> {
  const { data: wallet, error } = await supabase
    .from("wallets")
    .select("balance, held_balance, currency, status")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("WhatsApp wallet lookup failed:", error.message);
    throw new Error("Your wallet balance is temporarily unavailable.");
  }

  if (!wallet) {
    return (
      "We couldn't find an IyanjuPay wallet linked to your account.\n\n" +
      "Please contact IyanjuPay support."
    );
  }

  const currency = wallet.currency || "NGN";
  const available = Number(wallet.balance ?? 0);
  const held = Number(wallet.held_balance ?? 0);

  if (
    !Number.isFinite(available) ||
    !Number.isFinite(held) ||
    available < 0 ||
    held < 0
  ) {
    throw new Error("Wallet balance information is invalid.");
  }

  const formatAmount = (value: number) =>
    currency === "NGN"
      ? formatNaira(value)
      : `${currency} ${value.toLocaleString("en-NG", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`;

  return (
    "💰 *IYANJUPAY WALLET BALANCE*\n\n" +
    `Available balance: *${formatAmount(available)}*\n` +
    `Held balance: ${formatAmount(held)}\n` +
    `Wallet status: ${String(wallet.status || "unknown").toUpperCase()}\n\n` +
    "Reply MENU to continue."
  );
}

async function getWhatsAppHistory(
  supabase: ReturnType<typeof adminClient>,
  userId: string,
): Promise<string> {
  const { data: transactions, error } = await supabase
    .from("transactions")
    .select(
      "amount, transaction_type, description, status, reference_number, created_at, currency, category",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) {
    console.error("WhatsApp transaction history lookup failed:", error.message);
    throw new Error("Your transaction history is temporarily unavailable.");
  }

  if (!transactions || transactions.length === 0) {
    return (
      "📄 *TRANSACTION HISTORY*\n\n" +
      "You don't have any transactions to display yet.\n\n" +
      "Reply MENU to continue."
    );
  }

  const entries = transactions.map((transaction, index) => {
    const amount = Number(transaction.amount ?? 0);
    const currency = transaction.currency || "NGN";

    const formattedAmount = currency === "NGN"
      ? formatNaira(amount)
      : `${currency} ${amount.toLocaleString("en-NG", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`;

    const type = String(
      transaction.category || transaction.transaction_type || "Transaction",
    )
      .replace(/[-_]/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());

    const status = String(transaction.status || "unknown").toUpperCase();

    const description = String(
      transaction.description ||
        transaction.transaction_type ||
        "IyanjuPay transaction",
    ).slice(0, 90);

    const date = transaction.created_at
      ? new Date(transaction.created_at).toLocaleString("en-NG", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Africa/Lagos",
        })
      : "Date unavailable";

    const reference = transaction.reference_number
      ? `Reference: ${String(transaction.reference_number).slice(0, 32)}\n`
      : "";

    return (
      `*${index + 1}. ${type}*\n` +
      `Amount: ${formattedAmount}\n` +
      `Description: ${description}\n` +
      `Status: ${status}\n` +
      reference +
      `Date: ${date}`
    );
  });

  return (
    "📄 *YOUR LAST 10 TRANSACTIONS*\n\n" +
    entries.join("\n\n──────────────\n\n") +
    "\n\nReply BALANCE to view your wallet balance or MENU to continue."
  );
}

function parseTransferAmount(input: string): number | null {
  const normalized = input.replace(/[₦,\s]/g, "");

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;

  const amount = Number(normalized);

  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    return null;
  }

  return amount;
}

async function handleSendMoneyConversation(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
  incomingText: string,
): Promise<string | null> {
  const session = await getWhatsAppSession(supabase, whatsappId);

  if (!session || session.service_type !== "send-money") return null;

  const customer = await getWhatsAppCustomer(supabase, whatsappId);

  if (!customer || customer.user_id !== session.user_id) {
    await deleteWhatsAppSession(supabase, whatsappId);
    return (
      "Your WhatsApp account link could not be verified.\n\n" +
      "Please reconnect your account before continuing."
    );
  }

  const input = incomingText.trim();
  const command = input.toLowerCase();
  const data = (session.transaction_data ?? {}) as SessionData;

  if (["cancel", "stop", "abort"].includes(command)) {
    await deleteWhatsAppSession(supabase, whatsappId);
    return "Your transfer session has been cancelled. No money was debited.";
  }

  if (["menu", "main menu", "restart"].includes(command)) {
    await deleteWhatsAppSession(supabase, whatsappId);
    return mainMenu(true);
  }

  if (session.current_step === "send_money_destination") {
    if (input === "1" || /^iyanju ?pay$/i.test(input)) {
      await saveWhatsAppSession(
        supabase,
        whatsappId,
        customer.user_id,
        "internal_recipient",
        { destination: "iyanjupay" },
      );

      return (
        "*Send to IyanjuPay wallet*\n\n" +
        "Enter the recipient's 8-digit IyanjuPay wallet ID."
      );
    }

    if (input === "2" || /^(other bank|bank)$/i.test(input)) {
      const result = await callWhatsAppBankGateway(whatsappId, "banks");
      const banks = result.banks as WhatsAppBank[];

      if (!Array.isArray(banks) || banks.length === 0) {
        throw new Error("The Nigerian bank list is currently unavailable.");
      }

      await saveWhatsAppSession(
        supabase,
        whatsappId,
        customer.user_id,
        "bank_selection",
        { destination: "other_bank", banks },
      );

      return (
        "*Send to another Nigerian bank*\n\n" +
        "Enter the bank's full name.\n\n" +
        "Examples:\n• Access Bank\n• First Bank\n• GTBank\n• UBA\n• Zenith Bank\n\n" +
        "Type the bank name to continue.\n\nReply CANCEL to stop."
      );
    }

    return (
      "Please choose a destination:\n\n" +
      "1️⃣ IyanjuPay wallet\n2️⃣ Other Nigerian bank\n\nReply 1 or 2."
    );
  }

  if (session.current_step === "internal_recipient") {
    if (!/^\d{8}$/.test(input)) {
      return "Enter a valid 8-digit IyanjuPay wallet ID.\n\nReply CANCEL to stop.";
    }

    const result = await callWhatsAppBankGateway(
      whatsappId,
      "resolve_iyanjupay_recipient",
      { wallet_id: input },
    );

    const recipient = result.recipient;

    if (
      !recipient?.wallet_id ||
      recipient.wallet_id !== input ||
      !recipient?.name
    ) {
      return "We couldn't verify that IyanjuPay wallet.\n\nCheck the wallet ID and try again.";
    }

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "internal_transfer_amount",
      {
        destination: "iyanjupay",
        recipient_wallet_id: recipient.wallet_id,
        recipient_name: recipient.name,
      },
    );

    return (
      "✅ *IyanjuPay recipient verified*\n\n" +
      `Recipient: ${recipient.name}\nWallet ID: ${recipient.wallet_id}\n\n` +
      "Enter the amount you want to send in naira."
    );
  }

  if (session.current_step === "internal_transfer_amount") {
    const amount = parseTransferAmount(input);
    if (amount === null) return "Enter a valid transfer amount.\n\nExample: 5000";

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "internal_transfer_narration",
      { ...data, amount },
    );

    return (
      `Transfer amount: ${formatNaira(amount)}\n\n` +
      "Enter a narration, or reply SKIP to continue without one."
    );
  }

  if (session.current_step === "internal_transfer_narration") {
    const narration = /^skip$/i.test(input) ? "" : input;
    if (narration.length > 100) {
      return "Please keep the narration within 100 characters.";
    }

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "internal_transfer_review",
      { ...data, narration },
    );

    return (
      "*Review your IyanjuPay transfer*\n\n" +
      `Recipient: ${data.recipient_name}\nWallet ID: ${data.recipient_wallet_id}\n` +
      `Amount: ${formatNaira(Number(data.amount))}\nTransfer fee: ₦0.00\n` +
      `Narration: ${narration || "None"}\n\n` +
      "No money has been debited.\n\nReply CONFIRM to continue or CANCEL to stop."
    );
  }

  if (session.current_step === "internal_transfer_review") {
    if (/^confirm$/i.test(input)) {
      return (
        "✅ *Transfer details confirmed.*\n\n" +
        `Recipient: ${data.recipient_name}\nWallet ID: ${data.recipient_wallet_id}\n` +
        `Amount: ${formatNaira(Number(data.amount))}\n\n` +
        "The secure PIN Flow and transaction execution are not connected yet. " +
        "No money has been debited.\n\nDo not send your PIN in this chat."
      );
    }

    return "Reply CONFIRM to continue or CANCEL to stop.";
  }

  if (session.current_step === "bank_selection") {
    const banks = Array.isArray(data.banks)
      ? data.banks as WhatsAppBank[]
      : [];

    const normalized = input.toLowerCase().replace(/\s+/g, " ").trim();

    const exact = banks.filter(
      (bank) =>
        bank.name.toLowerCase().replace(/\s+/g, " ").trim() === normalized,
    );

    const matches = exact.length > 0
      ? exact
      : banks.filter((bank) =>
          bank.name.toLowerCase().includes(normalized)
        );

    if (matches.length !== 1) {
      if (matches.length > 1) {
        return (
          "I found multiple matching banks:\n\n" +
          matches.slice(0, 10).map((bank) => `• ${bank.name}`).join("\n") +
          "\n\nPlease type the full bank name."
        );
      }

      return (
        "I couldn't identify that bank.\n\n" +
        "Please type the full bank name, for example Access Bank or Zenith Bank."
      );
    }

    const selectedBank = matches[0];

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "bank_account_number",
      {
        destination: "other_bank",
        bank_code: selectedBank.code,
        bank_name: selectedBank.name,
      },
    );

    return `*${selectedBank.name} selected.*\n\nEnter the recipient's 10-digit bank account number.`;
  }

  if (session.current_step === "bank_account_number") {
    const accountNumber = input.replace(/\s/g, "");

    if (!/^\d{10}$/.test(accountNumber)) {
      return "Please enter a valid 10-digit bank account number.";
    }

    const result = await callWhatsAppBankGateway(
      whatsappId,
      "resolve_account",
      {
        account_number: accountNumber,
        bank_code: data.bank_code,
      },
    );

    const account = result.account;

    if (
      !account?.account_name ||
      account.account_number !== accountNumber ||
      account.bank_code !== data.bank_code
    ) {
      return "We couldn't verify that account.\n\nPlease check the account number and try again.";
    }

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "bank_transfer_amount",
      {
        destination: "other_bank",
        bank_code: account.bank_code,
        bank_name: account.bank_name,
        account_number: account.account_number,
        account_name: account.account_name,
      },
    );

    return (
      "✅ *Bank account verified*\n\n" +
      `Bank: ${account.bank_name}\nAccount name: ${account.account_name}\n` +
      `Account number: ${account.account_number}\n\n` +
      "Enter the amount you want to transfer in naira."
    );
  }

  if (session.current_step === "bank_transfer_amount") {
    const amount = parseTransferAmount(input);

    if (amount === null) {
      return "Enter a valid transfer amount.\n\nExample: 5000";
    }

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "bank_transfer_narration",
      { ...data, amount },
    );

    return (
      `Transfer amount: ${formatNaira(amount)}\n\n` +
      "Enter a transfer narration, or reply SKIP to continue without one."
    );
  }

  if (session.current_step === "bank_transfer_narration") {
    const narration = /^skip$/i.test(input) ? "" : input;

    if (narration.length > 100) {
      return "Please keep the narration within 100 characters.";
    }

    await saveWhatsAppSession(
      supabase,
      whatsappId,
      customer.user_id,
      "bank_transfer_review",
      { ...data, narration },
    );

    const amount = Number(data.amount);
    const fee = 10 + (amount > 5000 ? 50 : 0);

    return (
      "*Review your bank transfer*\n\n" +
      `Bank: ${data.bank_name}\nAccount name: ${data.account_name}\n` +
      `Account number: ${data.account_number}\nAmount: ${formatNaira(amount)}\n` +
      `Transfer fee: ${formatNaira(fee)}\nTotal debit: ${formatNaira(amount + fee)}\n` +
      `Narration: ${narration || "None"}\n\n` +
      "No money has been debited.\n\nReply CONFIRM to continue or CANCEL to stop."
    );
  }

  if (session.current_step === "bank_transfer_review") {
    if (/^confirm$/i.test(input)) {
      return (
        "✅ *Transfer details confirmed.*\n\n" +
        `Bank: ${data.bank_name}\nAccount name: ${data.account_name}\n` +
        `Account number: ${data.account_number}\nAmount: ${formatNaira(Number(data.amount))}\n\n` +
        "The secure PIN Flow and bank payout execution are not connected yet. " +
        "No money has been debited.\n\nDo not send your PIN in this chat."
      );
    }

    return "Reply CONFIRM to continue or CANCEL to stop.";
  }

  await deleteWhatsAppSession(supabase, whatsappId);

  return (
    "Your previous banking session could not be continued.\n\n" +
    "Reply MENU and start again."
  );
}

async function handleIncomingText(
  supabase: ReturnType<typeof adminClient>,
  whatsappId: string,
  incomingText: string,
): Promise<string> {
  const normalizedInput = incomingText.trim();
  const command = normalizedInput.toLowerCase().replace(/\s+/g, " ").trim();

  const activeConversation = await handleSendMoneyConversation(
    supabase,
    whatsappId,
    normalizedInput,
  );

  if (activeConversation) return activeConversation;

  if (/^\d{8}$/.test(normalizedInput)) {
    return await handlePairingCode(supabase, whatsappId, normalizedInput);
  }

  if (["hi", "hello", "hey", "start", "menu", "services"].includes(command)) {
    const customer = await getWhatsAppCustomer(supabase, whatsappId);
    return mainMenu(Boolean(customer));
  }

  if (["link", "connect", "link account", "connect account"].includes(command)) {
    const customer = await getWhatsAppCustomer(supabase, whatsappId);

    if (customer) {
      return (
        "✅ *Your account is already connected.*\n\n" +
        "Your WhatsApp number is linked to IyanjuPay.\n\nReply MENU to view available services."
      );
    }

    return (
      "🔐 *Connect your IyanjuPay account*\n\n" +
      "1. Open your IyanjuPay app.\n" +
      "2. Go to Me → WhatsApp Banking.\n" +
      "3. Generate your secure 8-digit pairing code.\n" +
      "4. Send the code here.\n\n" +
      "The pairing code expires after five minutes.\n\n" +
      "Never send your wallet PIN, password or OTP through WhatsApp."
    );
  }

  if (["help", "support"].includes(command)) {
    return (
      "*IyanjuPay WhatsApp Help*\n\n" +
      "MENU — View available services\nLINK — Connect your account\n" +
      "BALANCE — Wallet information\nHISTORY — Recent transactions\n\n" +
      "1 — Send Money\n2 — Airtime\n3 — Data\n4 — Electricity\n" +
      "5 — Cable TV\n6 — Education PINs\n7 — Recharge Cards\n\n" +
      "Send Money supports IyanjuPay wallet and other Nigerian bank destinations.\n\n" +
      "Never share your wallet PIN, password or OTP."
    );
  }

  if (["disconnect", "unlink", "unlink account"].includes(command)) {
    return (
      "For your account security, WhatsApp disconnection must be completed " +
      "from your signed-in IyanjuPay app.\n\n" +
      "Open Me → WhatsApp Banking to manage your connection.\n\nReply MENU to continue."
    );
  }

  if (["balance", "wallet", "my balance"].includes(command)) {
    const customer = await getWhatsAppCustomer(supabase, whatsappId);

    if (!customer) {
      return (
        "Your WhatsApp number is not linked to an IyanjuPay account.\n\n" +
        "Send LINK to connect your account first."
      );
    }

    return await getWhatsAppBalance(supabase, customer.user_id);
  }

  if (["history", "transactions", "transaction history"].includes(command)) {
    const customer = await getWhatsAppCustomer(supabase, whatsappId);

    if (!customer) {
      return (
        "Your WhatsApp number is not linked to an IyanjuPay account.\n\n" +
        "Send LINK to connect your account first."
      );
    }

    return await getWhatsAppHistory(supabase, customer.user_id);
  }

  const selectedService = getServiceSelection(command);

  if (selectedService) {
    const customer = await getWhatsAppCustomer(supabase, whatsappId);

    if (!customer) {
      return (
        "⚠️ Your WhatsApp number is not connected to an IyanjuPay account.\n\n" +
        "Send LINK to connect your account before accessing banking services."
      );
    }

    if (selectedService.type === "send-money") {
      await saveWhatsAppSession(
        supabase,
        whatsappId,
        customer.user_id,
        "send_money_destination",
        {},
      );

      return (
        "*Send Money*\n\nWhere would you like to send money?\n\n" +
        "1️⃣ IyanjuPay wallet\n2️⃣ Other Nigerian bank\n\n" +
        "Reply 1 or 2.\n\nReply CANCEL at any time to stop."
      );
    }

    return serviceHandoffMessage(
      selectedService.label,
      selectedService.type,
    );
  }

  const customer = await getWhatsAppCustomer(supabase, whatsappId);

  return (
    "I couldn't recognise that command.\n\n" +
    "Reply MENU to see all available IyanjuPay services." +
    (customer ? "" : "\n\nSend LINK to connect your account.")
  );
}

function redactWebhookPayload(
  payload: Record<string, any>,
): Record<string, any> {
  return {
    object: payload.object ?? null,
    entry: Array.isArray(payload.entry)
      ? payload.entry.map((entry: any) => ({
          id: entry?.id ?? null,
          changes: Array.isArray(entry?.changes)
            ? entry.changes.map((change: any) => ({
                field: change?.field ?? null,
                value: {
                  messaging_product:
                    change?.value?.messaging_product ?? null,
                  metadata: change?.value?.metadata ?? null,
                  messages: Array.isArray(change?.value?.messages)
                    ? change.value.messages.map((message: any) => ({
                        id: message?.id ?? null,
                        from: message?.from ?? null,
                        timestamp: message?.timestamp ?? null,
                        type: message?.type ?? null,
                      }))
                    : [],
                  statuses: Array.isArray(change?.value?.statuses)
                    ? change.value.statuses.map((status: any) => ({
                        id: status?.id ?? null,
                        status: status?.status ?? null,
                        timestamp: status?.timestamp ?? null,
                      }))
                    : [],
                },
              }))
            : [],
        }))
      : [],
  };
}

async function processIncomingMessages(
  payload: Record<string, any>,
  supabase: ReturnType<typeof adminClient>,
): Promise<number> {
  let repliesSent = 0;
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const configuredPhoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];

    for (const change of changes) {
      if (change?.field !== "messages") continue;

      const value = change?.value ?? {};
      const incomingPhoneNumberId = value?.metadata?.phone_number_id;

      if (
        configuredPhoneNumberId &&
        incomingPhoneNumberId &&
        incomingPhoneNumberId !== configuredPhoneNumberId
      ) {
        console.error("Ignoring event for an unexpected WhatsApp phone number.");
        continue;
      }

      const messages = Array.isArray(value.messages) ? value.messages : [];

      for (const message of messages) {
        const recipient = message?.from;

        if (
          typeof recipient !== "string" ||
          !/^\d{7,15}$/.test(recipient)
        ) {
          continue;
        }

        let incomingText = "";

        if (
          message.type === "text" &&
          typeof message.text?.body === "string"
        ) {
          incomingText = message.text.body.trim();
        } else if (
          message.type === "interactive" &&
          message.interactive?.type === "button_reply"
        ) {
          incomingText =
            message.interactive.button_reply?.title ??
            message.interactive.button_reply?.id ?? "";
        } else if (
          message.type === "interactive" &&
          message.interactive?.type === "list_reply"
        ) {
          incomingText =
            message.interactive.list_reply?.title ??
            message.interactive.list_reply?.id ?? "";
        } else if (
          message.type === "button" &&
          typeof message.button?.text === "string"
        ) {
          incomingText = message.button.text;
        } else {
          await sendWhatsAppText(
            recipient,
            "Please send a text message to use WhatsApp Banking.\n\nReply MENU to view available services.",
          );
          repliesSent++;
          continue;
        }

        const reply = await handleIncomingText(
          supabase,
          recipient,
          incomingText,
        );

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
    return jsonResponse(
      { success: false, error: "Method not allowed" },
      405,
    );
  }

  try {
    const appSecret = Deno.env.get("META_APP_SECRET");

    if (!appSecret) {
      console.error("META_APP_SECRET is not configured.");
      return jsonResponse(
        {
          success: false,
          error: "Webhook verification is unavailable",
        },
        503,
      );
    }

    const rawBody = await req.text();

    if (!rawBody) {
      return jsonResponse(
        { success: false, error: "Empty webhook payload" },
        400,
      );
    }

    const validSignature = await verifyMetaSignature(
      rawBody,
      req.headers.get("x-hub-signature-256"),
      appSecret,
    );

    if (!validSignature) {
      return jsonResponse(
        { success: false, error: "Invalid webhook signature" },
        401,
      );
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
      return jsonResponse(
        { success: false, error: "Invalid JSON webhook payload" },
        400,
      );
    }

    const payloadHash = await sha256Hex(rawBody);
    const supabase = adminClient();

    const { data: inserted, error: insertError } = await supabase
      .from("whatsapp_webhook_events")
      .upsert(
        {
          provider: "meta_whatsapp",
          payload_hash: payloadHash,
          payload: redactWebhookPayload(payload),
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

      return jsonResponse(
        {
          success: false,
          error: "Webhook event could not be stored",
        },
        503,
      );
    }

    const isNewEvent = Array.isArray(inserted) && inserted.length > 0;
    let eventId: string | undefined;
    let currentStatus: string | undefined;

    if (isNewEvent) {
      eventId = inserted[0].id;
      currentStatus = "pending";
    } else {
      const { data: existing, error: lookupError } = await supabase
        .from("whatsapp_webhook_events")
        .select("id, processing_status")
        .eq("provider", "meta_whatsapp")
        .eq("payload_hash", payloadHash)
        .maybeSingle();

      if (lookupError || !existing) {
        console.error(
          "Existing event lookup failed:",
          lookupError?.message,
        );

        return jsonResponse(
          {
            success: false,
            error: "Webhook event status could not be checked",
          },
          503,
        );
      }

      eventId = existing.id;
      currentStatus = existing.processing_status;
    }

    if (
      !isNewEvent &&
      (
        currentStatus === "processed" ||
        currentStatus === "processing" ||
        currentStatus === "pending"
      )
    ) {
      return jsonResponse({
        success: true,
        duplicate_delivery: true,
        processing_status: currentStatus,
      });
    }

    if (!eventId) {
      return jsonResponse(
        {
          success: false,
          error: "Webhook event ID is unavailable",
        },
        503,
      );
    }

    const { data: claimed, error: claimError } = await supabase
      .from("whatsapp_webhook_events")
      .update({
        processing_status: "processing",
        attempts: isNewEvent ? 0 : 1,
        last_error: null,
      })
      .eq("id", eventId)
      .eq("processing_status", isNewEvent ? "pending" : "failed")
      .select("id");

    if (
      claimError ||
      !claimed ||
      claimed.length === 0
    ) {
      console.error(
        "Webhook event claim failed:",
        claimError?.message,
      );

      return jsonResponse({
        success: true,
        duplicate_delivery: true,
        message: "Event is already being processed or has changed state.",
      });
    }

    try {
      const repliesSent = await processIncomingMessages(
        payload,
        supabase,
      );

      const { error: completionError } = await supabase
        .from("whatsapp_webhook_events")
        .update({
          processing_status: "processed",
          processed_at: new Date().toISOString(),
          last_error: null,
        })
        .eq("id", eventId);

      if (completionError) {
        console.error(
          "Event completion update failed:",
          completionError.message,
        );

        return jsonResponse(
          {
            success: false,
            error: "Message was handled but event status could not be updated",
          },
          503,
        );
      }

      return jsonResponse({
        success: true,
        stored: true,
        replies_sent: repliesSent,
        processing_status: "processed",
      });
    } catch (processingError) {
      const errorMessage = processingError instanceof Error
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

      return jsonResponse(
        {
          success: false,
          error: "WhatsApp message processing failed",
        },
        503,
      );
    }
  } catch (error) {
    console.error("WhatsApp webhook receiver error:", error);

    return jsonResponse(
      {
        success: false,
        error: "Webhook receiver failed",
      },
      503,
    );
  }
});
