
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  get,
  post,
  rows,
  pick,
  name,
  provider,
  price,
  sell,
  status,
} from "../_shared/topupmate.ts";

type Body = Record<string, any>;

const ALLOWED_SERVICES = new Set([
  "airtime",
  "data",
  "electricity",
  "cable",
  "education",
  "recharge-card",
]);

const NETWORKS = [
  { id: "1", name: "MTN" },
  { id: "2", name: "Airtel" },
  { id: "3", name: "Glo" },
  { id: "4", name: "9mobile" },
];

const RECHARGE_PIN_PLANS = [
  { id: "1", network: "1", networkName: "MTN", value: 100, providerPrice: 98 },
  { id: "2", network: "1", networkName: "MTN", value: 200, providerPrice: 196 },
  { id: "3", network: "1", networkName: "MTN", value: 500, providerPrice: 499.5 },
  { id: "11", network: "1", networkName: "MTN", value: 1000, providerPrice: 980 },
  { id: "4", network: "2", networkName: "Airtel", value: 100, providerPrice: 98 },
  { id: "5", network: "2", networkName: "Airtel", value: 200, providerPrice: 196 },
  { id: "6", network: "2", networkName: "Airtel", value: 500, providerPrice: 490 },
  { id: "12", network: "2", networkName: "Airtel", value: 1000, providerPrice: 980 },
  { id: "7", network: "3", networkName: "Glo", value: 100, providerPrice: 98 },
  { id: "8", network: "3", networkName: "Glo", value: 200, providerPrice: 198 },
  { id: "9", network: "3", networkName: "Glo", value: 500, providerPrice: 485 },
  { id: "13", network: "3", networkName: "Glo", value: 1000, providerPrice: 970 },
  { id: "14", network: "4", networkName: "9mobile", value: 100, providerPrice: 97.5 },
  { id: "15", network: "4", networkName: "9mobile", value: 200, providerPrice: 195.5 },
] as const;

function reply(data: unknown, code = 200) {
  return new Response(JSON.stringify(data), {
    status: code,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function s(value: unknown): string {
  return String(value ?? "").trim();
}

function normalized(value: unknown): string {
  return s(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function first(...values: unknown[]): string {
  for (const value of values) {
    const result = s(value);
    if (result) return result;
  }
  return "";
}

function network(value: unknown): string {
  const v = normalized(value);
  const map: Record<string, string> = {
    "1": "1",
    "01": "1",
    mtn: "1",
    "2": "2",
    "02": "2",
    airtel: "2",
    "3": "3",
    "03": "3",
    glo: "3",
    "4": "4",
    "04": "4",
    "9mobile": "4",
    etisalat: "4",
  };
  return map[v] ?? "";
}

function networkName(value: unknown): string {
  const id = network(value);
  return NETWORKS.find((item) => item.id === id)?.name ?? "";
}

function disco(value: unknown): string {
  const v = normalized(value);
  const map: Record<string, string> = {
    "1": "1", ikeja: "1", ikejaelectric: "1", ikedc: "1",
    "2": "2", eko: "2", ekoelectric: "2", ekedc: "2",
    "3": "3", kano: "3", kanoelectric: "3", kedco: "3",
    "4": "4", portharcourt: "4", portharcourtelectric: "4", phedc: "4",
    "5": "5", jos: "5", joselectric: "5", jed: "5", jedc: "5",
    "6": "6", ibadan: "6", ibedc: "6",
    "7": "7", kaduna: "7", kadunaelectric: "7", kaedco: "7", kedc: "7", knedc: "7",
    "8": "8", abuja: "8", abujaelectric: "8", aedc: "8",
    "9": "9", enugu: "9", enuguelectric: "9", eedc: "9",
    "10": "10", benin: "10", beninelectric: "10", bedc: "10",
    "11": "11", yola: "11", yolaelectric: "11", yedc: "11",
  };
  return map[v] ?? "";
}

function cableProvider(value: unknown): string {
  const v = normalized(value);
  if (v === "1" || v.includes("gotv")) return "1";
  if (v === "2" || v.includes("dstv")) return "2";
  if (v === "3" || v.includes("startime")) return "3";
  return "";
}

function dataPlanId(raw: any): string {
  return s(
    raw?.planid ??
    raw?.plan_id ??
    raw?.planId ??
    raw?.plan?.planid ??
    raw?.plan?.plan_id ??
    raw?.plan?.planId ??
    raw?.data_plan ??
    raw?.dataplan ??
    raw?.data?.planid ??
    raw?.data?.plan_id ??
    raw?.data?.planId ??
    "",
  );
}

function providerMatches(raw: any, wanted: string): boolean {
  const target = normalized(wanted);
  const values = [
    raw?.provider,
    raw?.provider_name,
    raw?.providerName,
    raw?.network,
    raw?.network_name,
    raw?.networkName,
    raw?.networkid,
    raw?.network_id,
    raw?.networkId,
    raw?.network_code,
    raw?.networkCode,
    raw?.operator,
    raw?.operator_name,
    raw?.telco,
    raw?.telco_name,
    raw?.plan_network,
    raw?.planNetwork,
    raw?.exam,
    raw?.exam_type,
    raw?.examType,
    raw?.service,
    raw?.service_name,
    raw?.name,
    raw?.description,
  ];

  return values.some((value) => {
    const candidate = normalized(value);
    return candidate === target ||
      candidate === network(target) ||
      candidate.includes(target);
  });
}

function dataPlanMatchesNetwork(raw: any, requested: string): boolean {
  const wantedId = network(requested);
  const wantedName = networkName(wantedId);

  const values = [
    raw?.networkid,
    raw?.network_id,
    raw?.networkId,
    raw?.network_code,
    raw?.networkCode,
    raw?.network,
    raw?.network_name,
    raw?.networkName,
    raw?.provider,
    raw?.provider_name,
    raw?.providerName,
    raw?.operator,
    raw?.operator_name,
    raw?.telco,
    raw?.telco_name,
    raw?.plan_network,
    raw?.planNetwork,
    raw?.plan?.networkid,
    raw?.plan?.network_id,
    raw?.plan?.networkId,
    raw?.plan?.network,
    raw?.data?.networkid,
    raw?.data?.network_id,
    raw?.data?.networkId,
    raw?.data?.network,
  ];

  for (const value of values) {
    const rawValue = s(value);
    if (!rawValue) continue;
    if (network(rawValue) === wantedId) return true;
    if (normalized(rawValue) === normalized(wantedName)) return true;
  }

  return providerMatches(raw, wantedId) ||
    (wantedName ? providerMatches(raw, wantedName) : false);
}

function publicBiller(raw: any) {
  const code = s(
    raw?.networkid ??
    raw?.provider_id ??
    raw?.id ??
    raw?.provider ??
    raw?.network ??
    "",
  );

  const label = name(raw) || provider(raw) || code;

  return {
    id: code,
    code,
    biller_code: code,
    name: label,
    display_name: label,
    network_name: raw?.network,
    provider: raw?.provider,
    provider_name: raw?.providerName ?? raw?.provider_name ?? raw?.provider,
    status: raw?.status ?? "active",

    // Preserve provider fields used by the app's meter-type selector.
    meterTypes: raw?.meterTypes ?? raw?.meter_types ?? raw?.metertypes ?? null,
    meter_types: raw?.meter_types ?? raw?.meterTypes ?? raw?.metertypes ?? null,
    raw,
  };
}

function publicPlan(raw: any, service: string) {
  const id = service === "data"
    ? dataPlanId(raw)
    : s(
      pick(raw, [
        "id", "plan_id", "planid", "planId",
        "data_plan", "dataplan", "bundle", "code",
        "product_id", "productid",
      ]),
    );

  const planName = name(raw) ||
    first(raw?.plan_name, raw?.planName, raw?.package_name, raw?.description, id);

  const providerPrice = price(raw);
  const sellingPrice = service === "data"
    ? sell(providerPrice, 3)
    : providerPrice;

  return {
    id,
    code: id,
    plan_id: id,
    planid: id,
    name: planName,
    display_name: planName,
    provider: provider(raw),
    provider_name: provider(raw),
    network: raw?.network ?? raw?.network_name ?? provider(raw),
    network_name: raw?.network_name ?? raw?.network ?? provider(raw),
    network_id: raw?.networkid ?? raw?.network_id ?? raw?.networkId ?? "",
    plan_type: raw?.plan_type ?? raw?.planType ?? raw?.type ?? "",
    planType: raw?.planType ?? raw?.plan_type ?? raw?.type ?? "",
    providerPrice,
    provider_price: providerPrice,
    price: sellingPrice,
    selling_price: sellingPrice,
    amount: sellingPrice,
    service,
    raw,
  };
}

async function linkedCustomer(admin: any, whatsappId: string) {
  const { data, error } = await admin
    .from("whatsapp_customer_links")
    .select("user_id, whatsapp_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error || !data?.user_id) {
    throw new Error("This WhatsApp number is not linked to an IyanjuPay account.");
  }

  return data;
}

async function getBillers(service: string) {
  if (service === "airtime" || service === "data" || service === "recharge-card") {
    return {
      success: true,
      service,
      billers: NETWORKS.map((item) => ({
        id: item.id,
        code: item.id,
        biller_code: item.id,
        name: item.name,
        display_name: item.name,
        network_name: item.name,
        provider_name: item.name,
        status: "active",
      })),
      items: [],
      plans: [],
      packages: [],
    };
  }

  if (service === "education") {
    const result = await get("/services/", { service: "exampin" });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error("Education providers are temporarily unavailable.");
    }

    const billers = rows(result.body)
      .filter((raw: any) => {
        const state = s(raw?.status).toLowerCase();
        return !["off", "inactive", "disabled", "unavailable"].includes(state);
      })
      .map((raw: any) => {
        const code = s(raw?.id ?? raw?.provider_id ?? raw?.provider);
        const label = first(raw?.provider, raw?.name, code).toUpperCase();
        const providerPrice = price(raw);

        return {
          id: code,
          code,
          biller_code: code,
          name: label,
          display_name: label,
          provider: label,
          provider_name: label,
          provider_service: label.toLowerCase(),
          providerPrice,
          price: providerPrice,
          selling_price: sell(providerPrice, 3),
          status: raw?.status ?? "active",
          raw,
        };
      })
      .filter((item: any) => item.id && item.providerPrice > 0);

    return {
      success: true,
      service,
      billers,
      items: [],
      plans: [],
      packages: [],
    };
  }

  const catalogueService = service === "cable" ? "cable-provider" : "electricity";
  const catalogue = await get("/services/", { service: catalogueService });

  if (!catalogue.ok || status(catalogue.body) === "fail") {
    throw new Error("The provider catalogue is temporarily unavailable.");
  }

  const providerStatus = await get("/status/");
  const statusBody = providerStatus.body ?? {};

  let available = rows(catalogue.body);

  // Match the app's source of truth for active electricity and cable providers.
  if (service === "electricity" && Array.isArray(statusBody.electricity) &&
      statusBody.electricity.length) {
    available = statusBody.electricity;
  }

  if (service === "cable" && Array.isArray(statusBody.cable) &&
      statusBody.cable.length) {
    available = statusBody.cable;
  }

  available = available.filter((raw: any) => {
    const state = s(raw?.status).toLowerCase();
    return !["inactive", "off", "disabled", "unavailable"].includes(state);
  });

  return {
    success: true,
    service,
    billers: available.map(publicBiller),
    items: [],
    plans: [],
    packages: [],
  };
}

async function getDataPlans(requestedNetwork: string): Promise<any[]> {
  const candidates = [
    { service: "data", network: requestedNetwork },
    { service: "data", networkid: requestedNetwork },
    { service: "data", network_id: requestedNetwork },
    { service: "data", provider: requestedNetwork },
    { service: "data", provider_id: requestedNetwork },
  ];

  let fallback: any[] = [];

  for (const params of candidates) {
    const result = await get("/services/", params);
    if (!result.ok || status(result.body) === "fail") continue;

    const available = rows(result.body);
    if (!available.length) continue;

    if (!fallback.length) fallback = available;

    const matching = available.filter((raw: any) =>
      dataPlanMatchesNetwork(raw, requestedNetwork),
    );

    if (matching.length) return matching;
  }

  return fallback.filter((raw: any) =>
    dataPlanMatchesNetwork(raw, requestedNetwork),
  );
}

async function getCatalogue(service: string, body: Body) {
  if (service === "airtime") {
    return {
      success: true,
      service,
      amount_based: true,
      billers: [],
      items: [],
      plans: [],
    };
  }

  if (service === "data") {
    const selectedNetwork = network(
      body.provider_name ??
      body.provider ??
      body.network_name ??
      body.network ??
      body.biller_code,
    );

    if (!selectedNetwork) {
      throw new Error("Select a mobile network first.");
    }

    const available = await getDataPlans(selectedNetwork);

    const items = available
      .filter((raw: any) =>
        dataPlanMatchesNetwork(raw, selectedNetwork) && !!dataPlanId(raw),
      )
      .map((raw: any) => publicPlan(raw, "data"))
      .filter((item: any) => item.id && item.providerPrice > 0);

    return {
      success: true,
      service,
      selected_network: selectedNetwork,
      billers: [],
      items,
      plans: items,
      packages: items,
    };
  }

  if (service === "electricity") {
    // Electricity is amount-based. The meter type is collected before
    // the meter number and is validated during customer verification.
    const meterType = s(body.meter_type).toLowerCase();

    if (meterType && !["prepaid", "postpaid"].includes(meterType)) {
      throw new Error("Select prepaid or postpaid meter type.");
    }

    return {
      success: true,
      service,
      amount_based: true,
      meter_type: meterType || null,
      billers: [],
      items: [],
      plans: [],
    };
  }

  if (service === "cable") {
    const selectedProvider = cableProvider(
      body.provider_name ?? body.provider ?? body.biller_code,
    );

    if (!selectedProvider) {
      throw new Error("Select a cable TV provider first.");
    }

    const result = await get("/services/", {
      service: "cabletv",
      provider: selectedProvider,
    });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error("Cable TV packages are temporarily unavailable.");
    }

    const wanted = normalized(selectedProvider);
    const rawItems = rows(result.body).filter((raw: any) => {
      const rawProvider = normalized(
        raw?.provider ?? raw?.provider_name ?? raw?.providerName ?? "",
      );
      return !rawProvider || rawProvider === wanted ||
        providerMatches(raw, selectedProvider);
    });

    const items = rawItems
      .map((raw: any) => publicPlan(raw, "cable"))
      .filter((item: any) => item.id && item.providerPrice > 0);

    return {
      success: true,
      service,
      selected_provider: selectedProvider,
      billers: [],
      items,
      plans: items,
      packages: items,
    };
  }

  if (service === "education") {
    const selected = s(
      body.provider_service ??
      body.provider ??
      body.provider_name ??
      body.biller_code,
    );

    if (!selected) {
      throw new Error("Select an examination provider first.");
    }

    const result = await get("/services/", { service: "exampin" });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error("Education PIN options are temporarily unavailable.");
    }

    const all = rows(result.body);
    const wanted = normalized(selected);

    const matches = all.filter((raw: any) => {
      const rawId = s(raw?.id ?? raw?.provider_id ?? raw?.provider);
      const rawName = normalized(raw?.provider ?? raw?.name);
      return rawId === selected || rawName === wanted ||
        providerMatches(raw, selected);
    });

    const source = matches.length ? matches : [];

    const items = source
      .map((raw: any) => publicPlan(raw, "education"))
      .filter((item: any) => item.id && item.providerPrice > 0);

    if (!items.length) {
      throw new Error("No education PIN products are currently available for this provider.");
    }

    return {
      success: true,
      service,
      selected_provider: selected,
      billers: [],
      items,
      plans: items,
      packages: items,
    };
  }

  if (service === "recharge-card") {
    const selectedNetwork = network(
      body.provider_name ??
      body.provider ??
      body.network_name ??
      body.network ??
      body.biller_code,
    );

    if (!selectedNetwork) {
      throw new Error("Select a mobile network first.");
    }

    const items = RECHARGE_PIN_PLANS
      .filter((item) => item.network === selectedNetwork)
      .map((item) => {
        const sellingPrice = Math.ceil(item.providerPrice / 50) * 50;

        return {
          id: item.id,
          code: item.id,
          plan_id: item.id,
          plan: item.id,
          airtime_pin_id_code: item.id,
          name: `${item.networkName} ₦${item.value.toLocaleString("en-NG")}`,
          display_name: `₦${item.value.toLocaleString("en-NG")}`,
          provider: item.networkName,
          provider_name: item.networkName,
          network: item.networkName,
          network_name: item.networkName,
          network_id: item.network,
          value: item.value,
          denomination: item.value,
          providerPrice: item.providerPrice,
          provider_price: item.providerPrice,
          price: sellingPrice,
          selling_price: sellingPrice,
          service,
        };
      });

    return {
      success: true,
      service,
      selected_network: selectedNetwork,
      billers: [],
      items,
      plans: items,
      packages: items,
    };
  }

  throw new Error("Catalogue is not available for this service.");
}

async function verifyCustomer(service: string, body: Body) {
  if (service === "electricity") {
    const providerCode = disco(
      first(body.biller_code, body.provider, body.disco),
    );

    const meterType = first(body.meter_type, body.meterType, "prepaid")
      .toLowerCase();

    const meterNumber = first(
      body.meter,
      body.meter_number,
      body.customer,
    ).replace(/\s+/g, "");

    if (!providerCode) {
      throw new Error("Select a valid electricity provider.");
    }

    if (!["prepaid", "postpaid"].includes(meterType)) {
      throw new Error("Select prepaid or postpaid meter type.");
    }

    if (!/^[0-9]{6,20}$/.test(meterNumber)) {
      throw new Error("Enter a valid meter number.");
    }

    const result = await post("/electricity/verify/", {
      provider: providerCode,
      meternumber: meterNumber,
      metertype: meterType,
    });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error(
        "We could not verify this meter number. Check the number, provider and meter type, then try again.",
      );
    }

    const data = result.body?.response ?? result.body?.data ?? result.body;

    const customerName = first(
      pick(data, [
        "name",
        "customer_name",
        "customername",
        "customer_name_on_meter",
      ]),
      pick(result.body, ["name", "customer_name", "customername"]),
    );

    if (!customerName) {
      throw new Error("The provider did not return a verified customer name.");
    }

    return {
      success: true,
      customer_name: customerName,
      customerName,
      provider: providerCode,
      meter_type: meterType,
      meter_number: meterNumber,
      message: "Meter verified successfully.",
    };
  }

  if (service === "cable") {
    const providerCode = cableProvider(
      first(body.provider_name, body.provider, body.biller_code),
    );

    const smartcard = first(
      body.iuc,
      body.smartcard_number,
      body.smartcard_no,
      body.customer,
    ).replace(/\s+/g, "");

    if (!providerCode) {
      throw new Error("Select a valid cable TV provider.");
    }

    if (!/^[0-9]{8,20}$/.test(smartcard)) {
      throw new Error("Enter a valid IUC / SmartCard number (8–20 digits).");
    }

    const result = await post("/cabletv/verify/", {
      provider: providerCode,
      iucnumber: smartcard,
    });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error(
        "We could not verify this SmartCard / IUC number. Check the number and provider, then try again.",
      );
    }

    const data = result.body ?? {};

    const customerName = first(
      pick(data, [
        "name",
        "customer_name",
        "customername",
        "subscriber_name",
        "subscribername",
      ]),
      pick(data?.response, ["name", "customer_name", "customername"]),
      pick(data?.data, ["name", "customer_name", "customername"]),
      status(data) === "success" ? data?.msg : "",
    );

    if (!customerName) {
      throw new Error("The provider did not return a verified customer name.");
    }

    return {
      success: true,
      customer_name: customerName,
      customerName,
      smartcard_number: smartcard,
      message: "Customer verified successfully.",
    };
  }

  return {
    success: true,
    message: "Customer verification is not required for this service.",
  };
}

async function authorizedWhatsAppLink(admin: any, whatsappId: string) {
  const { data, error } = await admin
    .from("whatsapp_customer_links")
    .select("user_id, whatsapp_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error || !data?.user_id) {
    throw new Error("This WhatsApp number is not linked to an IyanjuPay account.");
  }

  return data;
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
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

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return reply({ success: false, error: "Method not allowed." }, 405);
  }

  const configuredSecret = Deno.env.get("WHATSAPP_INTERNAL_SECRET") ?? "";
  const suppliedSecret = req.headers.get("x-whatsapp-internal-secret") ?? "";

  if (!await constantTimeEqual(configuredSecret, suppliedSecret)) {
    return reply({ success: false, error: "Unauthorized." }, 401);
  }

  let body: Body;

  try {
    body = await req.json();
  } catch {
    return reply({ success: false, error: "Invalid request body." }, 400);
  }

  const whatsappId = s(body.whatsapp_id);
  const action = s(body.action).toLowerCase();
  const service = s(body.service).toLowerCase();

  if (!/^[0-9]{7,15}$/.test(whatsappId)) {
    return reply({ success: false, error: "Invalid WhatsApp number." }, 400);
  }

  if (!ALLOWED_SERVICES.has(service)) {
    return reply({ success: false, error: "Unsupported service." }, 400);
  }

  if (!["billers", "catalog", "verify_customer"].includes(action)) {
    return reply({ success: false, error: "Action is not permitted." }, 403);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Server configuration is incomplete.");
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // Resolve the linked account on the server. Never trust a user_id
    // supplied by the WhatsApp webhook or customer.
    const link = await authorizedWhatsAppLink(admin, whatsappId);

    let result: Body;

    if (action === "billers") {
      result = await getBillers(service);
    } else if (action === "catalog") {
      result = await getCatalogue(service, body);
    } else {
      result = await verifyCustomer(service, body);
    }

    return reply({
      ...result,
      success: true,
      linked_user_id: link.user_id,
    });
  } catch (error) {
    // Do not expose provider responses, secrets, SQL details or stack traces.
    const message = error instanceof Error
      ? error.message
      : "The request could not be completed.";

    return reply({
      success: false,
      error: message,
    }, 400);
  }
});
