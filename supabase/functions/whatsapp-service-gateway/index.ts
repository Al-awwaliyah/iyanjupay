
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

const DISCO_NAMES: Record<string, string> = {
  "1": "Ikeja Electric",
  "2": "Eko Electric",
  "3": "Kano Electric",
  "4": "Port Harcourt Electric",
  "5": "Jos Electric",
  "6": "Ibadan Electric",
  "7": "Kaduna Electric",
  "8": "Abuja Electric",
  "9": "Enugu Electric",
  "10": "Benin Electric",
  "11": "Yola Electric",
};

const CABLE_NAMES: Record<string, string> = {
  "1": "GOtv",
  "2": "DStv",
  "3": "StarTimes",
};

function response(data: unknown, statusCode = 200) {
  return new Response(JSON.stringify(data), {
    status: statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function normalize(value: unknown): string {
  return clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function networkId(value: unknown): string {
  const v = normalize(value);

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

function discoId(value: unknown): string {
  const v = normalize(value);

  const map: Record<string, string> = {
    "1": "1",
    ikeja: "1",
    ikejaelectric: "1",
    ikedc: "1",
    "2": "2",
    eko: "2",
    ekoelectric: "2",
    ekedc: "2",
    "3": "3",
    kano: "3",
    kanoelectric: "3",
    kedco: "3",
    "4": "4",
    portharcourt: "4",
    portharcourtelectric: "4",
    phedc: "4",
    "5": "5",
    jos: "5",
    joselectric: "5",
    jed: "5",
    jedc: "5",
    "6": "6",
    ibadan: "6",
    ibedc: "6",
    "7": "7",
    kaduna: "7",
    kadunaelectric: "7",
    kaedco: "7",
    "8": "8",
    abuja: "8",
    abujaelectric: "8",
    aedc: "8",
    "9": "9",
    enugu: "9",
    enuguelectric: "9",
    eedc: "9",
    "10": "10",
    benin: "10",
    beninelectric: "10",
    bedc: "10",
    "11": "11",
    yola: "11",
    yolaelectric: "11",
    yedc: "11",
  };

  return map[v] ?? "";
}

function cableId(value: unknown): string {
  const v = normalize(value);

  if (v === "1" || v.includes("gotv")) return "1";
  if (v === "2" || v.includes("dstv")) return "2";
  if (v === "3" || v.includes("startime")) return "3";

  return "";
}

function serviceCatalogueName(service: string, body: Body): string {
  switch (service) {
    case "airtime":
      return "network";
    case "data":
      return "data";
    case "electricity":
      return "electricity";
    case "cable":
      return body.provider || body.provider_name || body.biller_code
        ? "cabletv"
        : "cable-provider";
    case "education":
      return "exampin";
    case "recharge-card":
      return "recharge-card";
    default:
      throw new Error("Unsupported WhatsApp service.");
  }
}

function publicBiller(item: any, service: string) {
  const code = clean(
    item?.networkid ??
    item?.provider_id ??
    item?.id ??
    item?.provider ??
    item?.network ??
    "",
  );

  const label =
    name(item) ||
    provider(item) ||
    (service === "electricity" ? DISCO_NAMES[code] : "") ||
    (service === "cable" ? CABLE_NAMES[code] : "") ||
    code;

  return {
    id: code,
    code,
    biller_code: code,
    name: label,
    display_name: label,
    provider_name: item?.providerName ?? item?.provider_name ?? item?.provider ?? label,
    status: item?.status ?? "active",
    raw: item,
  };
}

function planId(item: any): string {
  return clean(
    pick(item, [
      "planid",
      "plan_id",
      "planId",
      "data_plan",
      "dataplan",
      "bundle_code",
      "bundlecode",
      "variation_code",
      "variationcode",
    ]),
  );
}

function planMatchesNetwork(item: any, requested: string): boolean {
  const values = [
    item?.networkid,
    item?.network_id,
    item?.networkId,
    item?.network_code,
    item?.networkCode,
    item?.network,
    item?.network_name,
    item?.networkName,
    item?.provider,
    item?.provider_name,
    item?.providerName,
  ];

  return values.some((value) => networkId(value) === requested);
}

function publicPlan(item: any, service: string) {
  const id = planId(item);
  const providerPrice = price(item);

  return {
    id,
    code: id,
    plan_id: id,
    planid: id,
    name: name(item) || clean(item?.description) || id,
    display_name: name(item) || clean(item?.description) || id,
    provider: provider(item),
    provider_name: provider(item),
    providerPrice,
    provider_price: providerPrice,
    price: providerPrice,
    selling_price: sell(providerPrice),
    service,
    raw: item,
  };
}

async function getLinkedCustomer(
  admin: ReturnType<typeof createClient>,
  whatsappId: string,
) {
  const { data, error } = await admin
    .from("whatsapp_customer_links")
    .select("user_id, whatsapp_id")
    .eq("whatsapp_id", whatsappId)
    .maybeSingle();

  if (error) throw new Error("Could not verify the WhatsApp account link.");
  if (!data?.user_id) throw new Error("This WhatsApp number is not linked.");

  return data;
}

async function getBillers(service: string, body: Body) {
  if (service === "airtime" || service === "data") {
    return {
      success: true,
      service,
      billers: NETWORKS.map((item) => ({
        ...item,
        code: item.id,
        biller_code: item.id,
        display_name: item.name,
        provider_name: item.name,
        status: "active",
      })),
      items: [],
      plans: [],
    };
  }

  if (service === "recharge-card") {
    return {
      success: true,
      service,
      billers: NETWORKS.map((item) => ({
        ...item,
        code: item.id,
        biller_code: item.id,
        display_name: item.name,
        provider_name: item.name,
        status: "active",
      })),
      items: [],
      plans: [],
    };
  }

  const result = await get("/services/", {
    service: serviceCatalogueName(service, body),
  });

  if (!result.ok || status(result.body) === "fail") {
    throw new Error("The provider catalogue is temporarily unavailable.");
  }

  const providerStatus = await get("/status/");
  const statusBody = providerStatus.body ?? {};

  let items = rows(result.body);

  if (service === "electricity" && Array.isArray(statusBody.electricity)) {
    items = statusBody.electricity;
  }

  if (service === "cable" && Array.isArray(statusBody.cable)) {
    items = statusBody.cable;
  }

  items = items.filter((item: any) => {
    const state = clean(item?.status).toLowerCase();
    return !["inactive", "off", "disabled", "unavailable"].includes(state);
  });

  return {
    success: true,
    service,
    billers: items.map((item: any) => publicBiller(item, service)),
    items: [],
    plans: [],
  };
}

async function getCatalogue(service: string, body: Body) {
  if (service === "data") {
    const selectedNetwork = networkId(
      body.provider_name ??
      body.provider ??
      body.network_name ??
      body.network ??
      body.biller_code,
    );

    if (!selectedNetwork) {
      throw new Error("Select a mobile network first.");
    }

    const candidates = [
      { service: "data", network: selectedNetwork },
      { service: "data", networkid: selectedNetwork },
      { service: "data", network_id: selectedNetwork },
      { service: "data", provider: selectedNetwork },
      { service: "data", provider_id: selectedNetwork },
    ];

    let matched: any[] = [];

    for (const params of candidates) {
      const result = await get("/services/", params);
      if (!result.ok) continue;

      const found = rows(result.body);
      const filtered = found.filter((item: any) =>
        planMatchesNetwork(item, selectedNetwork) && planId(item),
      );

      if (filtered.length) {
        matched = filtered;
        break;
      }
    }

    const items = matched
      .map((item: any) => publicPlan(item, service))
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
    const meterType = clean(body.meter_type).toLowerCase();

    if (!["prepaid", "postpaid"].includes(meterType)) {
      throw new Error("Select prepaid or postpaid meter type first.");
    }

    const result = await get("/services/", {
      service: "electricity",
      meter_type: meterType,
    });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error("Electricity options are temporarily unavailable.");
    }

    const items = rows(result.body);

    return {
      success: true,
      service,
      meter_type: meterType,
      billers: items.map((item: any) => publicBiller(item, service)),
      items: [],
      plans: [],
    };
  }

  if (service === "cable") {
    const selectedProvider = cableId(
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

    const items = rows(result.body).map((item: any) => publicPlan(item, service));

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
    const result = await get("/services/", { service: "exampin" });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error("Education PIN options are temporarily unavailable.");
    }

    const items = rows(result.body).map((item: any) => publicPlan(item, service));

    return {
      success: true,
      service,
      billers: [],
      items,
      plans: items,
      packages: items,
    };
  }

  if (service === "recharge-card") {
    throw new Error("The recharge PIN catalogue must be loaded from the approved plan list.");
  }

  throw new Error("Catalogue is not available for this service.");
}

async function verifyCustomer(service: string, body: Body) {
  if (service === "electricity") {
    const providerCode = discoId(
      body.biller_code ?? body.provider ?? body.disco,
    );
    const meterType = clean(body.meter_type ?? body.meterType).toLowerCase();
    const meterNumber = clean(
      body.meter_number ?? body.meter ?? body.customer,
    ).replace(/\s+/g, "");

    if (!providerCode) throw new Error("Select a valid electricity provider.");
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
      throw new Error("We could not verify this meter. Check the provider, meter type and number.");
    }

    const data = result.body?.response ?? result.body?.data ?? result.body;
    const customerName = clean(
      pick(data, ["name", "customer_name", "customername", "customer_name_on_meter"]) ??
      pick(result.body, ["name", "customer_name", "customername"]),
    );

    if (!customerName) throw new Error("The provider did not return a verified customer name.");

    return {
      success: true,
      customer_name: customerName,
      customerName,
      provider: providerCode,
      provider_name: DISCO_NAMES[providerCode] ?? providerCode,
      meter_type: meterType,
      meter_number: meterNumber,
      message: "Meter verified successfully.",
    };
  }

  if (service === "cable") {
    const providerCode = cableId(
      body.provider_name ?? body.provider ?? body.biller_code,
    );
    const smartcard = clean(
      body.iuc ?? body.smartcard_number ?? body.smartcard_no ?? body.customer,
    ).replace(/\s+/g, "");

    if (!providerCode) throw new Error("Select a valid cable TV provider.");
    if (!/^[0-9]{8,20}$/.test(smartcard)) {
      throw new Error("Enter a valid SmartCard / IUC number.");
    }

    const result = await post("/cabletv/verify/", {
      provider: providerCode,
      iucnumber: smartcard,
    });

    if (!result.ok || status(result.body) === "fail") {
      throw new Error("We could not verify this SmartCard number.");
    }

    const data = result.body ?? {};
    const customerName = clean(
      pick(data, ["name", "customer_name", "customername", "subscriber_name"]) ??
      pick(data?.response, ["name", "customer_name", "customername"]) ??
      pick(data?.data, ["name", "customer_name", "customername"]),
    );

    if (!customerName) throw new Error("The provider did not return a verified customer name.");

    return {
      success: true,
      customer_name: customerName,
      customerName,
      provider: providerCode,
      provider_name: CABLE_NAMES[providerCode] ?? providerCode,
      smartcard_number: smartcard,
      message: "SmartCard verified successfully.",
    };
  }

  return {
    success: true,
    message: "This service does not require customer verification.",
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return response({ success: false, error: "Method not allowed." }, 405);
  }

  const configuredSecret = Deno.env.get("WHATSAPP_INTERNAL_SECRET") ?? "";
  const suppliedSecret = req.headers.get("x-whatsapp-internal-secret") ?? "";

  if (!configuredSecret || !suppliedSecret) {
    return response({ success: false, error: "Unauthorized." }, 401);
  }

  const expected = new TextEncoder().encode(configuredSecret);
  const supplied = new TextEncoder().encode(suppliedSecret);

  let valid = expected.length === supplied.length;
  if (valid) {
    let mismatch = 0;
    for (let i = 0; i < expected.length; i++) {
      mismatch |= expected[i] ^ supplied[i];
    }
    valid = mismatch === 0;
  }

  if (!valid) {
    return response({ success: false, error: "Unauthorized." }, 401);
  }

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return response({ success: false, error: "Invalid JSON body." }, 400);
  }

  const whatsappId = clean(body.whatsapp_id);
  const action = clean(body.action).toLowerCase();
  const service = clean(body.service).toLowerCase();

  if (!/^[0-9]{7,15}$/.test(whatsappId)) {
    return response({ success: false, error: "Invalid WhatsApp number." }, 400);
  }

  if (!ALLOWED_SERVICES.has(service)) {
    return response({ success: false, error: "Unsupported service." }, 400);
  }

  if (!["billers", "catalog", "verify_customer"].includes(action)) {
    return response({ success: false, error: "Action is not permitted." }, 403);
  }

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const link = await getLinkedCustomer(admin, whatsappId);

    // The linked user is resolved and checked on the server.
    // This endpoint deliberately has no purchase or wallet-debit action.
    if (!link.user_id) {
      return response({ success: false, error: "WhatsApp account is not linked." }, 403);
    }

    let result: Body;

    if (action === "billers") {
      result = await getBillers(service, body);
    } else if (action === "catalog") {
      result = await getCatalogue(service, body);
    } else {
      result = await verifyCustomer(service, body);
    }

    return response({
      ...result,
      success: true,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The request could not be completed.";

    return response({
      success: false,
      error: message,
    }, 400);
  }
});
