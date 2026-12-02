import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  History,
  Loader2,
  LockKeyhole,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { getFunctionErrorMessage, getSafeErrorMessage } from "@/lib/errorHandling";
import { supabase } from "@/integrations/supabase/client";
import { useCustomerAppSettings } from "@/hooks/useCustomerAppSettings";
import SavingsPage from "@/pages/Savings";
import {
  authenticateWithBiometric,
  isBiometricEnabled,
} from "@/lib/biometricAuth";

interface ServicePaymentProps {
  service: { title: string; type: string } | null;
  onBack: () => void;
  onHistory?: () => void;
  onPurchase: (
    amount: number,
    details: Record<string, any>
  ) => Promise<any>;
  onWalletChanged?: () => Promise<unknown> | void;
}

type Biller = Record<string, any>;
type Item = Record<string, any>;

type DataTab =
  | "DAILY"
  | "WEEKLY"
  | "MONTHLY"
  | "YEARLY"
  | "OTHER";

const SERVICE_ALIASES: Record<string, string> = {
  airtime_epin: "airtime-card",
  airtime_card: "airtime-card",
  data_epin: "data-card",
  data_card: "data-card",
  recharge: "airtime-card",
  recharge_card: "recharge-card",
};

const SERVICE_TITLES: Record<string, string> = {
  airtime: "Airtime",
  data: "Mobile Data",
  cable: "Cable TV",
  electricity: "Electricity",
  education: "Education",
  internet: "Internet Service",
  "airtime-card": "Airtime Recharge PIN",
  "data-card": "Data E-pin",
  airtime_epin: "Airtime Recharge PIN",
  data_epin: "Data E-pin",
  "recharge-card": "Recharge PIN",
  "tech-store": "Tech Store",
  esim: "Internet eSIM",
};


const AIRTIME_AMOUNTS = [
  50,
  100,
  200,
  500,
  1000,
  2000,
  5000,
];

const BILL_AMOUNTS = [
  100,
  200,
  500,
  1000,
  2000,
  5000,
  10000,
];

const DATA_TABS: DataTab[] = [
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "YEARLY",
  "OTHER",
];

const TOPUPMATE_MARKUP_PERCENT = 3;

/*
 * ============================================================
 * ELECTRICITY DISCO CONFIGURATION
 * ============================================================
 */

const ELECTRICITY_DISCO_NAMES = [
  "Abuja Electric",
  "Benin Electric",
  "Enugu Electric",
  "Eko Electric",
  "Ibadan Electric",
  "Ikeja Electric",
  "Jos Electric",
  "Kaduna Electric",
  "Kano Electric",
  "Port Harcourt Electric",
  "Yola Electric",
] as const;

const ELECTRICITY_DISCO_ALIASES: Record<string, string> = {
  aedc: "Abuja Electric",
  abuja: "Abuja Electric",
  "abuja disco": "Abuja Electric",
  "abuja electricity": "Abuja Electric",
  "abuja electricity distribution company":
    "Abuja Electric",

  bedc: "Benin Electric",
  benin: "Benin Electric",
  "benin disco": "Benin Electric",
  "benin electricity": "Benin Electric",
  "benin electricity distribution company":
    "Benin Electric",

  eedc: "Enugu Electric",
  enugu: "Enugu Electric",
  "enugu disco": "Enugu Electric",
  "enugu electricity": "Enugu Electric",
  "enugu electricity distribution company":
    "Enugu Electric",

  ekedc: "Eko Electric",
  eko: "Eko Electric",
  "eko disco": "Eko Electric",
  "eko electricity": "Eko Electric",
  "eko electricity distribution company":
    "Eko Electric",

  ibedc: "Ibadan Electric",
  ibadan: "Ibadan Electric",
  "ibadan disco": "Ibadan Electric",
  "ibadan electricity": "Ibadan Electric",
  "ibadan electricity distribution company":
    "Ibadan Electric",

  ikedc: "Ikeja Electric",
  ikeja: "Ikeja Electric",
  "ikeja disco": "Ikeja Electric",
  "ikeja electricity": "Ikeja Electric",
  "ikeja electricity distribution company":
    "Ikeja Electric",

  jed: "Jos Electric",
  jos: "Jos Electric",
  "jos disco": "Jos Electric",
  "jos electricity": "Jos Electric",
  "jos electricity distribution company":
    "Jos Electric",

  kaedco: "Kaduna Electric",
  kaduna: "Kaduna Electric",
  "kaduna disco": "Kaduna Electric",
  "kaduna electricity": "Kaduna Electric",
  "kaduna electricity distribution company":
    "Kaduna Electric",

  kedco: "Kano Electric",
  kano: "Kano Electric",
  "kano disco": "Kano Electric",
  "kano electricity": "Kano Electric",
  "kano electricity distribution company":
    "Kano Electric",

  phed: "Port Harcourt Electric",
  "port harcourt": "Port Harcourt Electric",
  "port harcourt disco": "Port Harcourt Electric",
  "port harcourt electricity":
    "Port Harcourt Electric",
  "port harcourt electricity distribution company":
    "Port Harcourt Electric",

  yedc: "Yola Electric",
  yola: "Yola Electric",
  "yola disco": "Yola Electric",
  "yola electricity": "Yola Electric",
  "yola electricity distribution company":
    "Yola Electric",
};

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function naira(value: unknown): string {
  return `₦${num(value).toLocaleString("en-NG", {
    maximumFractionDigits: 2,
  })}`;
}

function roundUpTo50(value: number): number {
  const amount = Math.max(0, num(value));
  if (amount <= 0) return 0;
  return Math.ceil(amount / 50) * 50;
}

function normaliseServiceType(type: string): string {
  const value = clean(type).toLowerCase();
  return SERVICE_ALIASES[value] ?? value;
}

function displayServiceTitle(
  service: { title: string; type: string } | null
): string {
  if (!service) return "Services";

  return (
    SERVICE_TITLES[normaliseServiceType(service.type)] ??
    service.title
  );
}

function getCode(
  value: Biller | Item | null | undefined
): string {
  return clean(
    value?.biller_code ??
      value?.billerCode ??
      value?.network_code ??
      value?.networkCode ??
      value?.cable_code ??
      value?.cableCode ??
      value?.code ??
      value?.id ??
      value?.value
  );
}

function getName(
  value: Biller | Item | null | undefined
): string {
  return clean(
    value?.name ??
      value?.label ??
      value?.title ??
      value?.short_name ??
      value?.shortName ??
      value?.biller_name ??
      value?.billerName ??
      value?.network_name ??
      value?.networkName ??
      value?.description
  );
}

function getItemCode(item: Item | null | undefined): string {
  return clean(
    item?.item_code ??
      item?.itemCode ??
      item?.product_code ??
      item?.productCode ??
      item?.variation_code ??
      item?.variationCode ??
      item?.plan_code ??
      item?.planCode ??
      item?.package_code ??
      item?.packageCode ??
      item?.code ??
      item?.id ??
      item?.value
  );
}

function getRechargePinPlanCode(item: Item | null | undefined): string {
  // Topupmate /rechargepin/ requires `plan` = Airtime Pin Id Code.
  // Prefer the provider's documented `plan` field from the raw catalogue row.
  return clean(
    item?.plan ??
      item?.airtime_pin_id_code ??
      item?.airtimePinIdCode ??
      item?.raw?.plan ??
      item?.raw?.airtime_pin_id_code ??
      item?.raw?.airtimePinIdCode ??
      item?.plan_code ??
      item?.planCode ??
      getItemCode(item)
  );
}

function canonicalCableProvider(value: unknown): string {
  const raw = clean(value).toLowerCase().replace(/[^a-z0-9]+/g, " ");
  if (raw.includes("dstv") || raw.includes("digital satellite")) return "dstv";
  if (raw.includes("gotv") || raw.includes("go tv")) return "gotv";
  if (raw.includes("startimes") || raw.includes("startime")) return "startimes";
  if (raw.includes("showmax")) return "showmax";
  return "";
}

function cableProviderFromItem(item: Item): string {
  const values = [
    item.biller_code,
    item.billerCode,
    item.provider_code,
    item.providerCode,
    item.cable_code,
    item.cableCode,
    item.cable_tv,
    item.cableTv,
    item.provider_name,
    item.providerName,
    item.provider,
    item.cable_tv_name,
    item.cableTvName,
    item.service_name,
    item.serviceName,
    item.package_code,
    item.packageCode,
    item.package_name,
    item.packageName,
    item.name,
    item.raw?.biller_code,
    item.raw?.billerCode,
    item.raw?.provider_code,
    item.raw?.providerCode,
    item.raw?.CableTV,
    item.raw?.CableTVCode,
    item.raw?.CableTVID,
    item.raw?.CableTVName,
  ];

  for (const value of values) {
    const provider = canonicalCableProvider(value);
    if (provider) return provider;
  }

  return "";
}

function filterCableItems(items: Item[], billerCode: string): Item[] {
  const selected = canonicalCableProvider(billerCode);
  if (!selected) return items;

  const tagged = items.filter((item) => !!cableProviderFromItem(item));
  if (!tagged.length) return items;

  const matching = tagged.filter(
    (item) => cableProviderFromItem(item) === selected,
  );

  return matching.length ? matching : items;
}

/**
 * Resolve a plan's mobile network from explicit catalogue metadata first,
 * then from descriptive fields / provider-prefixed plan codes. Some providers
 * return a mixed catalogue even when a network is selected, so filtering must
 * also happen client-side.
 */
function dataPlanNetwork(item: Item): string {
  const raw = item.raw && typeof item.raw === "object" ? item.raw : {};
  const explicitNames = [
    item.network_name, item.networkName, item.network,
    item.provider_name, item.providerName, item.provider,
    item.operator_name, item.operatorName, item.operator,
    item.mobile_network, item.mobileNetwork,
    raw.network_name, raw.networkName, raw.network,
    raw.provider_name, raw.providerName, raw.provider,
    raw.operator_name, raw.operatorName, raw.operator,
    raw.mobile_network, raw.mobileNetwork,
  ];

  for (const value of explicitNames) {
    const network = canonicalNetworkName(value);
    if (network) return network;
  }

  const explicitIds = [
    item.network_id, item.networkId, item.operator_id, item.operatorId,
    raw.network_id, raw.networkId, raw.operator_id, raw.operatorId,
  ];
  for (const value of explicitIds) {
    const network = canonicalNetworkName("", clean(value));
    if (network) return network;
  }

  const descriptive = [
    item.plan_name, item.planName, item.display_name, item.displayName,
    item.name, item.description, item.product_name, item.productName,
    item.item_code, item.itemCode, item.product_code, item.productCode,
    item.plan_code, item.planCode, item.package_code, item.packageCode,
    raw.plan_name, raw.planName, raw.display_name, raw.displayName,
    raw.name, raw.description, raw.product_name, raw.productName,
    raw.item_code, raw.itemCode, raw.product_code, raw.productCode,
    raw.plan_code, raw.planCode, raw.package_code, raw.packageCode,
  ].map(clean).filter(Boolean).join(" ");

  return canonicalNetworkName(descriptive);
}

function filterDataPlansByNetwork(
  items: Item[],
  billerCode: string,
  biller: Biller | null,
): Item[] {
  const selectedNetwork = canonicalNetworkName(
    biller?.display_name ?? getName(biller),
    biller?.network_id ?? biller?.networkId ?? billerCode,
  );
  if (!selectedNetwork || !items.length) return items;

  const tagged = items.map((item) => ({ item, network: dataPlanNetwork(item) }));
  // Some catalogues are already scoped by the API and carry no network fields.
  // Keep those intact, but once any row identifies a network, never show rows
  // belonging to another network (or ambiguous rows) in the selected network.
  if (!tagged.some(({ network }) => !!network)) return items;

  return tagged
    .filter(({ network }) => network === selectedNetwork)
    .map(({ item }) => item);
}

function getItemPrice(item: Item | null | undefined): number {
  return num(
    item?.selling_price ??
      item?.sellingPrice ??
      item?.price ??
      item?.amount ??
      item?.denomination ??
      item?.value
  );
}

function getProviderPrice(
  item: Item | null | undefined
): number {
  return num(
    item?.providerPrice ??
      item?.provider_price ??
      item?.cost ??
      item?.provider_amount
  );
}

function normaliseDataPlanLabel(value: unknown): string {
  let label = clean(value).replace(/\s+/g, " ").trim();
  if (!label) return "Data plan";

  const compact = label.replace(/\s+/g, "");
  const codeSize = compact.match(
    /^m?(\d+(?:\.\d+)?)(kb|kbs|mb|mbs|gb|gbs|tb|tbs)$/i,
  );
  if (codeSize) {
    return `${codeSize[1]} ${codeSize[2].replace(/s$/i, "").toUpperCase()}`;
  }

  const embeddedSize = label.match(
    /(\d+(?:\.\d+)?)\s*(KB|KBS|MB|MBS|GB|GBS|TB|TBS)\b/i,
  );
  if (embeddedSize) {
    return `${embeddedSize[1]} ${embeddedSize[2].replace(/s$/i, "").toUpperCase()}`;
  }

  label = label
    .replace(/\b(sme|awoof|direct|direct\s+data|gifting|gift|corporate|business|promo|promotion|bonus|hot\s*deal|hot)\b/gi, "")
    .replace(/\s*[-|–—]\s*/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return label || "Data plan";
}

function getProviderPeriod(item: Item): string {
  const raw = item.raw && typeof item.raw === "object" ? item.raw : {};
  const values = [
    item.validity, item.validity_period, item.validityPeriod,
    item.duration, item.period, item.plan_period, item.planPeriod,
    raw.validity, raw.validity_period, raw.validityPeriod,
    raw.duration, raw.period, raw.plan_period, raw.planPeriod,
  ];

  for (const value of values) {
    const text = clean(value).replace(/\s+/g, " ").trim();
    if (text && /(?:day|week|month|year|daily|weekly|monthly|yearly|annual)/i.test(text)) {
      return text;
    }
  }

  const descriptive = [
    item.display_name, item.displayName, item.name, item.plan_name,
    item.planName, item.description, raw.name, raw.plan_name,
    raw.planName, raw.description,
  ].map(clean).join(" ");

  const match = descriptive.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(day|days|week|weeks|month|months|year|years)\b/i);
  return match ? `${match[1]} ${match[2]}` : "";
}

function durationDays(item: Item): number {
  const raw = item.raw && typeof item.raw === "object" ? item.raw : {};
  const candidates = [
    item.validity_days, item.validityDays, item.duration_days, item.durationDays,
    raw.validity_days, raw.validityDays, raw.duration_days, raw.durationDays,
  ];

  for (const value of candidates) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0 && n <= 1000) return n;
  }

  const text = getProviderPeriod(item).toLowerCase();
  const match = text.match(/(\d+(?:\.\d+)?)\s*(day|days|week|weeks|month|months|year|years)|^(daily|weekly|monthly|yearly|annual)$/i);
  if (!match) return 0;

  const count = Number(match[1] ?? 1);
  const unit = String(match[2] ?? match[3]).toLowerCase();
  if (unit.startsWith("year") || unit === "annual" || unit === "yearly") return count * 365;
  if (unit.startsWith("month") || unit === "monthly") return count * 30;
  if (unit.startsWith("week") || unit === "weekly") return count * 7;
  return count;
}

function planGroup(item: Item): DataTab {
  // The backend works out the bundle group from every validity field.
  const serverGroup = clean(
    (item as any).plan_group ?? (item as any).planGroup,
  ).toUpperCase();

  if (
    serverGroup === "DAILY" ||
    serverGroup === "WEEKLY" ||
    serverGroup === "MONTHLY" ||
    serverGroup === "YEARLY" ||
    serverGroup === "OTHER"
  ) {
    return serverGroup as DataTab;
  }

  const period = getProviderPeriod(item).toLowerCase();

  if (/hot|promo|promotion|bonus|awoof|sme|direct|gifting|gift/.test(period)) return "OTHER";
  if (/daily|(^|\D)1\s*day|24\s*hour/.test(period)) return "DAILY";
  if (/weekly|(^|\D)(7\s*day|1\s*week)/.test(period)) return "WEEKLY";
  if (/monthly|(^|\D)(30\s*day|31\s*day|1\s*month)/.test(period)) return "MONTHLY";
  if (/yearly|annual|(^|\D)(365\s*day|1\s*year)/.test(period)) return "YEARLY";

  const days = durationDays(item);
  if (days >= 1 && days <= 3) return "DAILY";
  if (days >= 7 && days <= 14) return "WEEKLY";
  if (days >= 30 && days <= 90) return "MONTHLY";
  if (days === 365) return "YEARLY";

  const label = [item.display_name, item.name, item.description].map(clean).join(" ").toLowerCase();
  if (/daily|1\s*day/.test(label)) return "DAILY";
  if (/weekly|7\s*day|1\s*week/.test(label)) return "WEEKLY";
  if (/monthly|30\s*day|31\s*day|1\s*month/.test(label)) return "MONTHLY";
  if (/yearly|annual|365\s*day|1\s*year/.test(label)) return "YEARLY";

  return "OTHER";
}

function getPlanName(item: Item): string {
  return normaliseDataPlanLabel(
    item.display_name ?? item.displayName ?? item.name ??
      item.plan_name ?? item.planName ?? item.packageName ??
      item.package_name ?? item.description ?? getItemCode(item),
  );
}

function getDataPlanSize(item: Item): string {
  const candidates = [
    item.display_name, item.displayName, item.name, item.plan_name,
    item.planName, getItemCode(item), item.data, item.data_amount,
    item.dataAmount, item.volume, item.bundle_size, item.bundleSize, item.size,
  ];

  for (const value of candidates) {
    const label = clean(value).replace(/\s+/g, " ").trim();
    const match = label.match(/(?:^|\s|m)(\d+(?:\.\d+)?)\s*(KB|KBS|MB|MBS|GB|GBS|TB|TBS)\b/i);
    if (match) return `${match[1]} ${match[2].replace(/s$/i, "").toUpperCase()}`;
  }

  return normaliseDataPlanLabel(getPlanName(item));
}

function getDataPlanDuration(item: Item): string {
  const explicit = getProviderPeriod(item);
  if (explicit) return explicit;
  const days = durationDays(item);
  if (days >= 365) return `${Math.round(days / 365)} year${days >= 730 ? "s" : ""}`;
  if (days >= 28 && days % 30 === 0) {
    const months = days / 30;
    return `${months} month${months === 1 ? "" : "s"}`;
  }
  if (days > 0 && days % 7 === 0) {
    const weeks = days / 7;
    return `${weeks} week${weeks === 1 ? "" : "s"}`;
  }
  if (days > 0) return `${days} days`;
  return "Data plan";
}

function isVariable(item: Item): boolean {
  const minimum = num(
    item.minimum ??
      item.min_amount ??
      item.minAmount
  );

  const maximum = num(
    item.maximum ??
      item.max_amount ??
      item.maxAmount
  );

  return (
    !!item.is_airtime ||
    (!!minimum && !getItemCode(item)) ||
    (!!maximum && !getItemCode(item))
  );
}

function firstArray(...values: any[]): any[] {
  for (const value of values) {
    if (Array.isArray(value)) return value;
  }

  return [];
}

function canonicalNetworkName(
  name: unknown,
  code = ""
): string {
  const label = clean(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (label.includes("9mobile") || label.includes("etisalat")) return "9mobile";
  if (label.includes("airtel")) return "Airtel";
  if (label.includes("mtn")) return "MTN";
  if (/\bglo\b|globacom/.test(label)) return "Glo";

  // Network IDs: 1 = MTN, 2 = Airtel, 3 = Glo, 4 = 9mobile.
  const byId: Record<string, string> = {
    "1": "MTN", "01": "MTN",
    "2": "Airtel", "02": "Airtel",
    "3": "Glo", "03": "Glo",
    "4": "9mobile", "04": "9mobile",
  };

  return byId[clean(code).toLowerCase()] ?? "";
}

/*
 * Provider logos are served from /public/providers (no third-party
 * favicon services, so nothing can 404 or be blocked). To change a logo,
 * replace the file with the same name, e.g. public/providers/mtn.svg.
 */
const LOGO_PATTERNS: Array<[RegExp, string]> = [
  [/9mobile|etisalat/, "9mobile"],
  [/airtel/, "airtel"],
  [/\bmtn\b/, "mtn"],
  [/\bglo\b|globacom/, "glo"],
  [/dstv/, "dstv"],
  [/gotv/, "gotv"],
  [/startime/, "startimes"],
  [/showmax/, "showmax"],
  [/ikeja|ikedc/, "ikedc"],
  [/\beko\b|ekedc/, "eko-electric"],
  [/kano|kedco/, "kedco"],
  [/port\s*harcourt|phedc|\bphed\b/, "port-harcourt-electric"],
  [/\bjos\b|jedc|\bjed\b/, "jos-electric"],
  [/ibadan|ibedc/, "ibedc"],
  [/kaduna|kaedco|knedc/, "kaedco"],
  [/abuja|aedc/, "aedc"],
  [/enugu|eedc/, "eedc"],
  [/benin|bedc/, "bedc"],
  [/yola|yedc/, "yedc"],
  [/smile/, "smile"],
  [/alpha/, "alpha"],
  [/kirani/, "kirani"],
  [/ratel/, "ratel"],
  [/jamb/, "jamb"],
  [/waec/, "waec"],
  [/neco/, "neco"],
  [/nabteb/, "nabteb"],
  [/amazon/, "amazon"],
  [/apple|itunes/, "apple"],
  [/google\s*play/, "google-play"],
  [/steam/, "steam"],
  [/playstation|psn/, "playstation"],
  [/xbox/, "xbox"],
  [/netflix/, "netflix"],
  [/spotify/, "spotify"],
  [/razer/, "razer"],
];

/**
 * Optional generic fallback image shown when a provider logo fails to load.
 * Leave empty to fall back to the provider's initials instead, or set it to
 * a file that exists in /public/providers (e.g. "/providers/default.svg").
 */
const providerFallbackLogo: string = "";

function providerLogo(
  name: string,
  code = ""
): string | null {
  const network = canonicalNetworkName(name, code);
  const value = `${name} ${network || code}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");

  const matched = LOGO_PATTERNS.find(([pattern]) => pattern.test(value));
  return matched ? `/providers/${matched[1]}.svg` : null;
}

/**
 * Education providers must use their examination-body identity, never a
 * mobile-network identity that may also be present in the catalogue row.
 * Some live catalogue rows contain network_code/network_name alongside the
 * exam provider, so providerLogo(name, code) can otherwise select MTN/Airtel
 * when the provider name is not the first usable field.
 */
function educationProviderLogo(biller: Biller): string | null {
  const raw = biller?.raw ?? {};
  const value = [
    biller?.provider_name,
    biller?.providerName,
    biller?.provider,
    biller?.provider_service,
    biller?.exam,
    biller?.exam_type,
    biller?.examType,
    biller?.biller_name,
    biller?.billerName,
    biller?.display_name,
    biller?.name,
    raw?.provider_name,
    raw?.providerName,
    raw?.provider,
    raw?.provider_service,
    raw?.exam,
    raw?.exam_type,
    raw?.examType,
    raw?.biller_name,
    raw?.billerName,
    raw?.name,
    raw?.title,
    raw?.description,
  ]
    .map(clean)
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");

  if (/\bjamb\b|joint admissions and matriculation/.test(value)) {
    return "/providers/jamb.svg";
  }
  if (/\bwaec\b|west african examinations council/.test(value)) {
    return "/providers/waec.svg";
  }
  if (/\bneco\b|national examinations council/.test(value)) {
    return "/providers/neco.svg";
  }
  if (/\bnabteb\b|national business and technical examinations board/.test(value)) {
    return "/providers/nabteb.svg";
  }

  return null;
}

const OFFLINE_BILLERS: Record<string, Biller[]> = {
  airtime: [
    { biller_code: "1", name: "MTN" },
    { biller_code: "2", name: "Airtel" },
    { biller_code: "3", name: "Glo" },
    { biller_code: "4", name: "9mobile" },
  ],

  data: [
    { biller_code: "1", name: "MTN" },
    { biller_code: "2", name: "Airtel" },
    { biller_code: "3", name: "Glo" },
    { biller_code: "4", name: "9mobile" },
  ],

  "airtime-card": [
    { biller_code: "1", name: "MTN" },
    { biller_code: "2", name: "Airtel" },
    { biller_code: "3", name: "Glo" },
    { biller_code: "4", name: "9mobile" },
  ],

  "data-card": [
    { biller_code: "1", name: "MTN" },
    { biller_code: "2", name: "Airtel" },
    { biller_code: "3", name: "Glo" },
    { biller_code: "4", name: "9mobile" },
  ],

  cable: [
    { biller_code: "dstv", name: "DStv" },
    { biller_code: "gotv", name: "GOtv" },
    { biller_code: "startimes", name: "Startimes" },
      ],

  electricity: [
    { biller_code: "01", name: "Abuja Electric" },
    { biller_code: "02", name: "Benin Electric" },
    { biller_code: "03", name: "Enugu Electric" },
    { biller_code: "04", name: "Eko Electric" },
    { biller_code: "05", name: "Ibadan Electric" },
    { biller_code: "06", name: "Ikeja Electric" },
    { biller_code: "07", name: "Jos Electric" },
    { biller_code: "08", name: "Kaduna Electric" },
    { biller_code: "09", name: "Kano Electric" },
    { biller_code: "10", name: "Port Harcourt Electric" },
    { biller_code: "11", name: "Yola Electric" },
  ],
};

function normaliseDiscoText(value: unknown): string {
  return clean(value)
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalElectricityDisco(
  biller: Biller
): string {
  const name = normaliseDiscoText(getName(biller));
  const code = normaliseDiscoText(getCode(biller));

  const combined = `${name} ${code}`;

  // Some catalogue responses contain corrupted/prefixed Disco codes such as
  // "KPKNEDC", "YYYEDC", "JJJEDC" or "AAAEDC". Match the real Disco
  // identifier inside those values instead of ever displaying the raw string.
  const discoMatch = combined.replace(/[^a-z0-9]/g, "");

  if (/knedc/.test(discoMatch)) return "Kaduna Electric";
  if (/yedc/.test(discoMatch)) return "Yola Electric";
  if (/jedc/.test(discoMatch)) return "Jos Electric";
  if (/aedc/.test(discoMatch)) return "Abuja Electric";
  if (/ibedc/.test(discoMatch)) return "Ibadan Electric";
  if (/bedc/.test(discoMatch)) return "Benin Electric";
  if (/ikedc/.test(discoMatch)) return "Ikeja Electric";
  if (/ekedc/.test(discoMatch)) return "Eko Electric";
  if (/phedc/.test(discoMatch)) return "Port Harcourt Electric";
  if (/eedc/.test(discoMatch)) return "Enugu Electric";
  if (/kedco/.test(discoMatch)) return "Kano Electric";

  for (const [
    alias,
    canonical,
  ] of Object.entries(
    ELECTRICITY_DISCO_ALIASES
  )) {
    const normalizedAlias =
      normaliseDiscoText(alias);

    if (
      name === normalizedAlias ||
      code === normalizedAlias ||
      name.includes(normalizedAlias) ||
      combined.includes(normalizedAlias)
    ) {
      return canonical;
    }
  }

  for (const canonical of ELECTRICITY_DISCO_NAMES) {
    const normalizedCanonical =
      normaliseDiscoText(canonical);

    if (
      name === normalizedCanonical ||
      name.includes(normalizedCanonical)
    ) {
      return canonical;
    }
  }

  return "";
}

function filterElectricityDiscos(live: Biller[]): Biller[] {
  const result: Biller[] = [];
  const seen = new Set<string>();

  for (const biller of live) {
    if (isPlaceholderBiller(biller)) continue;

    const code = getCode(biller);
    const name = getName(biller);
    const canonical = canonicalElectricityDisco(biller);
    const displayName = canonical || clean(biller.display_name) || name || code;
    const key = normaliseDiscoText(displayName) || code.toLowerCase();

    if (!key || seen.has(key)) continue;
    seen.add(key);

    result.push({
      ...biller,
      display_name: displayName,
    });
  }

  // Only use the old list when the provider returned no usable electricity billers.
  if (!result.length) {
    for (const biller of OFFLINE_BILLERS.electricity ?? []) {
      const code = getCode(biller);
      const name = getName(biller);
      const key = normaliseDiscoText(name) || code.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push({ ...biller, display_name: name });
    }
  }

  return result;
}
function isPlaceholderBiller(
  value: Biller
): boolean {
  const name = getName(value)
    .toLowerCase()
    .replace(/\s+/g, "");

  const code = getCode(value)
    .toLowerCase()
    .replace(/\s+/g, "");

  return [name, code].some((v) =>
    /^(\[?\[?\{?tv\}?\]?\]?|\[objectobject\])$/.test(
      v
    )
  );
}

function canonicalInternetProvider(biller: Biller): string {
  const raw = [
    getName(biller),
    getCode(biller),
    biller.provider_name,
    biller.providerName,
    biller.network_name,
    biller.networkName,
    biller.service_name,
    biller.serviceName,
    biller.raw?.name,
    biller.raw?.provider_name,
    biller.raw?.providerName,
  ].map(clean).join(" ").toLowerCase();

  if (raw.includes("smile")) return "Smile";
  if (raw.includes("alpha")) return "Alpha";
  if (raw.includes("kirani")) return "Kirani";
  if (raw.includes("ratel")) return "Ratel";

  return "";
}

function filterNetworkProviders(service: string, live: Biller[]): Biller[] {
  const allowed = service === "data" || service === "airtime"
    ? new Set(["MTN", "Airtel", "Glo", "9mobile"])
    : null;

  const result: Biller[] = [];
  const seen = new Set<string>();

  for (const biller of live) {
    if (isPlaceholderBiller(biller)) continue;

    const code = getCode(biller);
    const rawName = getName(biller);
    const name = allowed
      ? canonicalNetworkName(rawName, code)
      : canonicalInternetProvider(biller);

    if (!name || (allowed && !allowed.has(name))) continue;

    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({
      ...biller,
      display_name: name,
    });
  }

  return result;
}

function mergeBillers(
  service: string,
  live: Biller[]
): Biller[] {
  const cleaned = live.filter(
    (b) => !isPlaceholderBiller(b)
  );

  if (service === "electricity") {
    return filterElectricityDiscos(cleaned);
  }

  if (service === "data" || service === "airtime" || service === "internet") {
    const filtered = filterNetworkProviders(service, cleaned);
    if (filtered.length) return filtered;

    // Keep the four mobile networks available if the catalogue response is
    // temporarily missing names; their stable codes are used internally only.
    if (service === "data" || service === "airtime") {
      return (OFFLINE_BILLERS[service] ?? []).map((b) => ({
        ...b,
        display_name: b.name,
      }));
    }
  }

  const result: Biller[] = [];
  const seen = new Set<string>();

  const canonicalName = (
    biller: Biller
  ): string => {
    const raw = getName(biller).toLowerCase();

    if (raw.includes("mtn")) return "mtn";
    if (/\bglo\b/.test(raw)) return "glo";
    if (raw.includes("9mobile") || raw.includes("etisalat")) return "9mobile";
    if (raw.includes("airtel")) return "airtel";
    if (raw.includes("dstv")) return "dstv";
    if (raw.includes("gotv")) return "gotv";
    if (raw.includes("startime")) return "startimes";

    return "";
  };

  const add = (biller: Biller) => {
    const code = getCode(biller);
    const name = getName(biller);
    const canonical = canonicalName(biller);

    const isNetworkService =
      service === "airtime" ||
      service === "data" ||
      service === "airtime-card" ||
      service === "data-card";

    const displayName = isNetworkService
      ? canonicalNetworkName(name, code)
      : canonical === "dstv"
        ? "DStv"
        : canonical === "gotv"
          ? "GOtv"
          : canonical === "startimes"
            ? "Startimes"
            : name;

    const key = isNetworkService
      ? displayName.toLowerCase() || code.toLowerCase()
      : canonical || code.toLowerCase() || name.toLowerCase();

    if (!key || seen.has(key)) return;

    seen.add(key);
    result.push({
      ...biller,
      display_name: displayName || name || code,
    });
  };

  cleaned.forEach(add);
  (OFFLINE_BILLERS[service] ?? []).forEach(add);

  return result;
}

/**
 * Long names ("Internet Service", "Port Harcourt Electric" ...) are shown on
 * two lines inside their card instead of being cut off with "...".
 */
function splitTwoLines(name: string): [string, string] {
  const text = clean(name).replace(/\s+/g, " ");

  if (text.length < 16 || !text.includes(" ")) return [text, ""];

  const middle = text.length / 2;
  let best = -1;

  for (let i = 0; i < text.length; i++) {
    if (text[i] !== " ") continue;
    if (best === -1 || Math.abs(i - middle) < Math.abs(best - middle)) {
      best = i;
    }
  }

  return [text.slice(0, best), text.slice(best + 1)];
}

function initials(name: string): string {
  const words = clean(name)
    .split(/\s+/)
    .filter(Boolean);

  return (
    words.length >= 2
      ? words[0][0] + words[1][0]
      : clean(name).slice(0, 2)
  ).toUpperCase();
}

type ProcessingSession = {
  amount: number;
  details: Record<string, any>;
  idempotencyKey: string;
};

type TransactionStatus =
  | "processing"
  | "success"
  | "pending"
  | "failed";

function createIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return `svc-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 12)}`;
}

function transactionStatusFromResult(
  result: any
): Exclude<TransactionStatus, "processing"> {
  const status = clean(
    result?.status ??
      result?.transaction_status ??
      result?.transactionStatus ??
      result?.data?.status ??
      result?.data?.transaction_status ??
      result?.data?.transactionStatus
  ).toLowerCase();

  // Prefer the provider's explicit transaction status over a generic
  // success flag. Some providers return success=true while the order is
  // still pending/processing.
  if (
    [
      "failed",
      "failure",
      "declined",
      "cancelled",
      "canceled",
      "reversed",
    ].includes(status)
  ) {
    return "failed";
  }

  if (
    [
      "pending",
      "processing",
      "queued",
      "initiated",
      "in_progress",
      "in-progress",
      "order_received",
      "order_processed",
      "on_hold",
      "300",
      "399",
      "201",
    ].includes(status)
  ) {
    return "pending";
  }

  if (
    [
      "success",
      "successful",
      "completed",
      "complete",
      "successful_transaction",
    ].includes(status)
  ) {
    return "success";
  }

  if (result?.success === false || result?.data?.success === false) {
    return "failed";
  }

  if (result?.success === true || result?.data?.success === true) {
    return "success";
  }

  // Never show a transaction as successful when the provider has not
  // supplied a conclusive status. Keep it pending so the user can check
  // transaction history rather than being falsely told it succeeded.
  return "pending";
}

function transactionReferenceFromResult(
  result: any
): string {
  return clean(
    result?.reference ??
      result?.transaction_reference ??
      result?.transactionReference ??
      result?.provider_reference ??
      result?.providerReference ??
      result?.data?.reference ??
      result?.data?.transaction_reference ??
      result?.data?.transactionReference ??
      result?.data?.provider_reference
  );
}

/*
 * ============================================================
 * TRANSACTION PROCESSING SCREEN
 * ============================================================
 */

function ServiceTransactionProcessing({
  amount,
  details,
  execute,
  onDone,
  onBack,
}: {
  amount: number;
  details: Record<string, any>;
  execute: () => Promise<any>;
  onDone: () => void;
  onBack: () => void;
}) {
  const [status, setStatus] =
    useState<TransactionStatus>("processing");

  const [reference, setReference] =
    useState("");

  const [message, setMessage] =
    useState(
      "Your payment is being processed securely."
    );

  const [copied, setCopied] =
    useState(false);

  const [fulfillment, setFulfillment] =
    useState<Record<string, any> | null>(null);

  const startedRef =
    React.useRef(false);

  const serviceName =
    clean(
      details?.biller?.display_name ??
        details?.biller?.name ??
        details?.biller?.label ??
        details?.biller?.title
    ) ||
    clean(details?.service_title) ||
    "Service";

  // This is a separate component from ServicePaymentBillFlow, so it must
  // derive its own service-specific styling instead of reading parent locals.
  const isLightService = ["airtime", "electricity"].includes(
    normaliseServiceType(
      clean(details?.service ?? details?.type)
    )
  );

  const customerValue = clean(
    details?.smartCardNumber ||
      details?.smartcardNumber ||
      details?.meterNumber ||
      details?.phoneNumber ||
      details?.customer
  );

  const itemName = clean(
    details?.item?.name ??
      details?.item?.plan_name ??
      details?.item?.packageName ??
      details?.item?.description
  );

  const run = useCallback(async () => {
    setStatus("processing");
    setMessage(
      "Your payment is being processed securely."
    );

    try {
      const result = await execute();

      setFulfillment(
        result?.fulfillment &&
          typeof result.fulfillment === "object"
          ? result.fulfillment
          : null,
      );

      const nextStatus =
        transactionStatusFromResult(result);

      setReference(
        transactionReferenceFromResult(result)
      );

      setMessage(
        nextStatus === "pending"
          ? "Your payment has been received and is still being processed."
          : nextStatus === "failed"
            ? "We could not complete this transaction."
            : "Your service purchase was completed successfully."
      );

      setStatus(nextStatus);
    } catch (error: any) {
      setMessage(
        getSafeErrorMessage(error) ||
          "We could not complete this transaction."
      );

      setStatus("failed");
    }
  }, [execute]);

  useEffect(() => {
    if (!startedRef.current) {
      startedRef.current = true;
      void run();
    }
  }, [run]);

  const copyReference = async () => {
    if (!reference) return;

    try {
      await navigator.clipboard.writeText(
        reference
      );

      setCopied(true);

      window.setTimeout(
        () => setCopied(false),
        1600
      );
    } catch {}
  };

  const isProcessing =
    status === "processing";
  const isSuccess =
    status === "success";
  const isPending =
    status === "pending";
  const isFailed =
    status === "failed";

  return (
    <>
      

      <div className="iyanjupay-service-processing-page">
        <header className="iyanjupay-service-header sticky top-0 z-20 border-b border-violet-900/20 bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#2563EB] text-white shadow-md">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={onBack}
              disabled={isProcessing}
              aria-label="Back"
              className={isLightService ? "text-[#4C1D95] hover:bg-violet-50 hover:text-[#4C1D95]" : "text-white hover:bg-white/15 hover:text-white"}
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>

            <h1 className="text-base font-bold text-white sm:text-lg">
              Transaction
            </h1>

            <span className="w-9" />
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-4 py-6 pb-10">
          <section className="iyanjupay-processing-card overflow-hidden rounded-[2rem] border shadow-sm">
            <div className="iyanjupay-processing-hero border-b px-5 py-8 text-center sm:px-8">
              <div
                className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full ${
                  isFailed
                    ? "bg-red-50 text-red-600"
                    : isPending
                      ? "bg-amber-50 text-amber-600"
                      : "bg-green-50 text-green-600"
                }`}
              >
                {isProcessing ? (
                  <Loader2 className="h-9 w-9 animate-spin" />
                ) : isSuccess ? (
                  <Check className="h-10 w-10" />
                ) : isPending ? (
                  <Clock3 className="h-9 w-9" />
                ) : (
                  <XCircle className="h-10 w-10" />
                )}
              </div>

              <p className="mt-5 text-sm font-semibold text-gray-500">
                {isProcessing
                  ? "Processing payment"
                  : isSuccess
                    ? "Payment successful"
                    : isPending
                      ? "Payment pending"
                      : "Payment failed"}
              </p>

              <h2 className="mt-1 text-2xl font-extrabold tracking-tight">
                {isProcessing
                  ? "Please wait..."
                  : isSuccess
                    ? "Purchase completed"
                    : isPending
                      ? "We're still processing it"
                      : "We couldn't complete it"}
              </h2>

              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-gray-500">
                {message}
              </p>

              {isProcessing && (
                <div className="iyanjupay-processing-status mx-auto mt-6 flex max-w-sm items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium">
                  <LockKeyhole className="h-4 w-4" />
                  Securing your transaction...
                </div>
              )}
            </div>

            <div className="space-y-4 p-5 sm:p-7">
              <div className="iyanjupay-processing-summary rounded-2xl border p-4">
                <div className="mb-3 flex items-center gap-2 text-sm font-bold">
                  <Receipt className="h-4 w-4" />
                  Transaction summary
                </div>

                <div className="space-y-3 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-gray-500">
                      Service
                    </span>

                    <span className="text-right font-semibold">
                      {serviceName}
                    </span>
                  </div>

                  {customerValue && (
                    <div className="flex justify-between gap-4">
                      <span className="text-gray-500">
                        Customer
                      </span>

                      <span className="max-w-[65%] break-all text-right font-semibold">
                        {customerValue}
                      </span>
                    </div>
                  )}

                  {itemName && (
                    <div className="flex justify-between gap-4">
                      <span className="text-gray-500">
                        Package
                      </span>

                      <span className="max-w-[65%] text-right font-semibold">
                        {itemName}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t pt-3">
                    <span className="text-gray-500">
                      Amount
                    </span>

                    <span className="text-lg font-extrabold">
                      {naira(amount)}
                    </span>
                  </div>
                </div>
              </div>

              {reference && (
                <div className="iyanjupay-processing-reference rounded-2xl border p-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    <Sparkles className="h-3.5 w-3.5" />
                    Transaction reference
                  </div>

                  <div className="iyanjupay-processing-reference-value flex items-center gap-2 rounded-xl px-3 py-3">
                    <span className="min-w-0 flex-1 break-all text-sm font-semibold">
                      {reference}
                    </span>

                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        void copyReference()
                      }
                      aria-label="Copy reference"
                    >
                      {copied ? (
                        <Check className="h-4 w-4 text-green-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
              )}

              {isSuccess &&
                details?.service === "recharge-card" &&
                fulfillment &&
                Object.keys(fulfillment).length > 0 && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 text-sm text-emerald-950">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div className="font-bold">Recharge PIN details</div>
                      <Copy className="h-4 w-4 text-emerald-700" />
                    </div>
                    <div className="space-y-2">
                      {Object.entries(fulfillment).map(([key, value]) => (
                        <div key={key} className="rounded-xl bg-white/80 px-3 py-2">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                            {key.replace(/_/g, " ")}
                          </div>
                          <div className="mt-1 break-all font-mono text-sm font-semibold">
                            {typeof value === "string"
                              ? value
                              : JSON.stringify(value)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {isSuccess &&
                details?.service === "gift-card" &&
                fulfillment &&
                Object.keys(fulfillment).length > 0 && (
                  <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-blue-50 p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wide text-violet-700">
                          Digital voucher
                        </div>
                        <div className="mt-0.5 text-base font-extrabold text-gray-900">
                          Your gift card is ready
                        </div>
                      </div>
                      <ShieldCheck className="h-5 w-5 text-violet-700" />
                    </div>

                    <div className="space-y-2">
                      {Object.entries(fulfillment).map(([key, value]) => (
                        <div key={key} className="rounded-xl border border-violet-100 bg-white/90 px-3 py-2.5">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-violet-700">
                            {key.replace(/_/g, " ")}
                          </div>
                          <div className="mt-1 break-all font-mono text-sm font-semibold text-gray-900">
                            {typeof value === "string" ? value : JSON.stringify(value)}
                          </div>
                        </div>
                      ))}
                    </div>

                    <p className="mt-3 text-[11px] leading-5 text-gray-600">
                      Keep your voucher code private. Use the redemption instructions supplied by the provider.
                    </p>
                  </div>
                )}

              {isPending && (
                <div className="iyanjupay-processing-pending rounded-2xl border p-4 text-sm">
                  <div className="flex items-start gap-3">
                    <Clock3 className="mt-0.5 h-5 w-5 shrink-0" />

                    <div>
                      <p className="font-bold">
                        Do not pay again yet
                      </p>

                      <p className="mt-1 leading-6">
                        The transaction has been submitted.
                        Check your transaction history before
                        trying again.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {isFailed && (
                <div className="iyanjupay-processing-failed rounded-2xl border p-4 text-sm">
                  <div className="flex items-start gap-3">
                    <XCircle className="mt-0.5 h-5 w-5 shrink-0" />

                    <div>
                      <p className="font-bold">
                        No successful purchase was confirmed
                      </p>

                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-1">
                {isFailed && (
                  <Button
                    className="iyanjupay-service-primary h-12 w-full bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#2563EB] font-bold text-white shadow-sm hover:brightness-105"
                    onClick={() => void run()}
                  >
                    <ArrowUpRight className="mr-2 h-4 w-4" />
                    Retry transaction
                  </Button>
                )}

                {!isProcessing && (
                  <Button
                    variant={
                      isFailed
                        ? "outline"
                        : "default"
                    }
                    className={`${
                      !isFailed
                        ? "iyanjupay-service-primary bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#2563EB] text-white shadow-sm hover:brightness-105"
                        : "iyanjupay-processing-secondary"
                    } h-12 w-full font-bold`}
                    onClick={onDone}
                  >
                    {isPending
                      ? "Continue to Services"
                      : "Done"}
                  </Button>
                )}
              </div>

              <p className="flex items-center justify-center gap-1.5 text-center text-xs text-gray-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Your payment is protected by IyanjuPay's
                secure transaction flow.
              </p>
            </div>
          </section>
        </main>
      </div>
    </>
  );
}

function ServicePaymentBillFlow({
  service,
  onBack,
  onHistory,
  onPurchase,
}: ServicePaymentProps) {
  const { allowBillPayments } = useCustomerAppSettings();
  const { toast } = useToast();

  const rawServiceType = clean(
    service?.type
  ).toLowerCase();

  const serviceType =
    normaliseServiceType(rawServiceType);

  const serviceTitle =
    displayServiceTitle(service);

  const serviceFunction = "topupmate-services";

  const isAirtime =
    serviceType === "airtime";

  const isData =
    serviceType === "data";

  const isCable =
    serviceType === "cable";

  const isElectricity =
    serviceType === "electricity";

  const isInternet =
    serviceType === "internet";

  const isGiftCard =
    serviceType === "gift-card";

  const backendServiceType = useCallback(
    (billerCode = "", biller?: Biller) => {
      if (serviceType === "internet") return "internet";

      if (serviceType === "education") return "education";

      return serviceType;
    },
    [serviceType],
  );

  const isEpin =
    serviceType === "airtime-card" ||
    serviceType === "data-card";

  const isAirtimeCard =
    serviceType === "airtime-card";

  const isRechargeCard =
    serviceType === "recharge-card";

  const isPinService =
    isEpin || isRechargeCard;

  const isPhoneService =
    isAirtime ||
    isData ||
    isEpin;

  const isAmountOnly =
    isAirtime || isElectricity;

  const requiresIdentifierVerification =
    isCable ||
    isElectricity;

  const [billers, setBillers] =
    useState<Biller[]>([]);

  const [items, setItems] =
    useState<Item[]>([]);

  const [
    selectedBillerCode,
    setSelectedBillerCode,
  ] = useState("");

  const [
    selectedItemCode,
    setSelectedItemCode,
  ] = useState("");

  const [customer, setCustomer] =
    useState("");

  const [amount, setAmount] =
    useState("");

  const [quantity, setQuantity] =
    useState(1);

  // Printed business name for Topupmate Recharge PIN generation.
  const [rechargeBusinessName, setRechargeBusinessName] = useState("");

  // Gift cards are loaded as one complete catalogue; filtering is local.
  const [giftCategory, setGiftCategory] = useState("ALL");
  const [giftCountry, setGiftCountry] = useState("ALL");
  const [giftSearch, setGiftSearch] = useState("");

  // Gift Card has two modes: Buy and Sell (Sell is Coming Soon).
  const [giftCardMode, setGiftCardMode] = useState<"buy" | "sell">("buy");

  const [meterType, setMeterType] =
    useState("");

  const [dataTab, setDataTab] =
    useState<DataTab>("DAILY");

  const [customAmount, setCustomAmount] =
    useState(false);

  const [loadingBillers, setLoadingBillers] =
    useState(false);

  const [loadingItems, setLoadingItems] =
    useState(false);

  const [
    verifyingIdentifier,
    setVerifyingIdentifier,
  ] = useState(false);

  const [verified, setVerified] =
    useState(false);

  const [verifiedName, setVerifiedName] =
    useState("");

  const [showPin, setShowPin] =
    useState(false);

  const biometricAttemptRef = useRef(false);

  const [paymentPin, setPaymentPin] =
    useState("");

  const [verifyingPin, setVerifyingPin] =
    useState(false);

  // ==========================================================
  // CREATE PAYMENT PIN (shown when the user has no PIN yet)
  // ==========================================================

  const [hasPaymentPin, setHasPaymentPin] =
    useState<boolean | null>(null);

  const [checkingPaymentPin, setCheckingPaymentPin] =
    useState(false);

  const [createPinOpen, setCreatePinOpen] =
    useState(false);

  const [newPin, setNewPin] =
    useState("");

  const [confirmPin, setConfirmPin] =
    useState("");

  const [createPinError, setCreatePinError] =
    useState("");

  const [creatingPin, setCreatingPin] =
    useState(false);

  const [
    processingSession,
    setProcessingSession,
  ] =
    useState<ProcessingSession | null>(
      null
    );

  const [error, setError] =
    useState("");

  const selectedBiller = useMemo(
    () =>
      billers.find(
        (b) =>
          getCode(b) ===
          selectedBillerCode
      ) ?? null,
    [billers, selectedBillerCode]
  );

  const selectedItem = useMemo(
    () =>
      items.find((i) =>
        (isRechargeCard
          ? getRechargePinPlanCode(i)
          : getItemCode(i)) === selectedItemCode
      ) ?? null,
    [items, selectedItemCode, isRechargeCard]
  );

  const isInternetAmount =
    isInternet && selectedBillerCode !== "smile";

  const customerLabel =
    isPhoneService
      ? "Phone Number"
      : isCable
        ? "SmartCard / IUC Number"
        : isElectricity
          ? "Meter Number"
          : isInternet
            ? (selectedBillerCode === "smile" ? "Smile Account / Registered Phone" : "Phone Number")
            : isGiftCard
              ? "Delivery Email"
              : "Customer Number";

  const customerPlaceholder =
    isPhoneService
      ? "e.g. 08012345678"
      : isCable
        ? "Enter SmartCard / IUC number"
        : isElectricity
          ? "Enter meter number"
          : isInternet
            ? (selectedBillerCode === "smile" ? "Enter Smile account number or registered phone" : "Enter phone number")
            : isGiftCard
              ? "Enter recipient email"
              : "Enter customer number";

  const resetVerification =
    useCallback(() => {
      setVerified(false);
      setVerifiedName("");
    }, []);

  const resetForm = useCallback(() => {
    setBillers([]);
    setItems([]);
    setSelectedBillerCode("");
    setSelectedItemCode("");
    setCustomer("");
    setAmount("");
    setQuantity(1);
    setGiftCategory("ALL");
    setGiftCountry("ALL");
    setGiftSearch("");
    setMeterType("");
    setCustomAmount(false);
    setDataTab("DAILY");
    resetVerification();
    setError("");
    setShowPin(false);
    setPaymentPin("");
    setCreatePinOpen(false);
    setNewPin("");
    setConfirmPin("");
    setCreatePinError("");
  }, [resetVerification]);

  useEffect(() => {
    resetForm();
    if (isGiftCard) setGiftCardMode("buy");
  }, [serviceType, resetForm, isGiftCard]);

  const invoke = useCallback(
    async (body: Record<string, any>) => {
      const {
        data,
        error: fnError,
      } =
        await supabase.functions.invoke(
          serviceFunction,
          {
            body,
          }
        );

      if (fnError) {
        throw new Error(
          await getFunctionErrorMessage(
            fnError,
            "We could not complete this request. Please try again."
          )
        );
      }

      if (!data || data.success !== true) {
        throw new Error(
          getSafeErrorMessage(
            data,
            "We could not complete this request. Please try again."
          )
        );
      }

      return data;
    },
    [serviceFunction]
  );

  const loadBillers =
    useCallback(async () => {
      if (!serviceType) return;
      // Do not hit the backend while bill payments are disabled by admin.
      if (!allowBillPayments) return;
      if (isGiftCard && giftCardMode === "sell") {
        setBillers([]);
        setItems([]);
        return;
      }
      setLoadingBillers(true);
      setError("");

      try {
        let merged: Biller[];

        if (serviceType === "education") {
          const data = await invoke({
            action: "billers",
            service: "education",
            country: "NG",
          });

          merged = firstArray(data.billers, data.examTypes).map((option) => ({
            ...option,
            provider_service: option.provider_service ?? option.provider,
            biller_code: getCode(option),
            display_name: getName(option),
          }));
        } else if (isGiftCard) {
          // Gift Card catalogue: load the complete catalogue with NO country filter.
          // Filtering by category/country happens locally in this page.
          const data = await invoke({
            action: "catalog",
            service: "gift-card",
          });

          const loaded = firstArray(
            data.billers,
            data.items,
            data.plans,
            data.packages,
            data.products,
            data.content,
          );

          merged = mergeBillers(serviceType, loaded);
        } else {
          const data = await invoke({
            action: "billers",
            service: backendServiceType(),
            country: "NG",
          });

          const loaded = firstArray(
            data.billers,
            data.networks,
            data.providers,
            data.cableProviders,
            data.electricityCompanies,
            data.examTypes,
            data.items,
            data.products,
            data.response,
            data.content,
          );

          merged = mergeBillers(
            serviceType,
            loaded
          );
        }

        if (isAirtimeCard) {
          const order = ["MTN", "Airtel", "Glo", "9mobile"];
          const rank = (b: Biller) => {
            const i = order.indexOf(
              canonicalNetworkName(getName(b), getCode(b)),
            );
            return i === -1 ? order.length : i;
          };
          merged = [...merged].sort((a, b) => rank(a) - rank(b));
        }

        setBillers(merged);

        if (
          !merged.length &&
          !isAmountOnly
        ) {
          setError(
            "No service options are currently available."
          );
        }
      } catch (e: any) {
        const message =
          getSafeErrorMessage(e) ||
          "Unable to load service options.";

        setError(message);

        toast({
          title:
            "Unable to load services",
          description: message,
          variant: "destructive",
        });
      } finally {
        setLoadingBillers(false);
      }
    }, [
      invoke,
      backendServiceType,
      isAmountOnly,
      serviceType,
      isAirtimeCard,
      isRechargeCard,
      isGiftCard,
      giftCardMode,
      giftCountry,
      allowBillPayments,
      toast,
    ]);

  useEffect(() => {
    void loadBillers();
  }, [loadBillers]);

  const loadItems =
    useCallback(
      async (billerCode: string) => {
        if (!billerCode) return;

        setLoadingItems(true);
        setError("");
        setItems([]);
        setSelectedItemCode("");

        if (isInternet && billerCode !== "smile") {
          setLoadingItems(false);
          setAmount("");
          return;
        }

        if (!isData) {
          setAmount("");
        }

        try {
          const billerForCode =
            billers.find((biller) => getCode(biller) === billerCode) ??
            selectedBiller;

          const data = await invoke({
            action: "catalog",
            service: backendServiceType(billerCode, billerForCode),
            biller_code: billerCode,
            ...(isCable
              ? { provider_name: getName(billerForCode) }
              : {}),
            ...(isInternet
              ? {
                  provider: billerCode,
                  provider_name: getName(billerForCode),
                  internet_provider: billerCode,
                }
              : {}),
            ...(isGiftCard
              ? { product_id: billerCode }
              : { country: "NG" }),
            ...(isData
              ? {
                  network_id:
                    billerForCode?.network_id ??
                    billerForCode?.networkId ??
                    billerCode,
                }
              : {}),

            ...(isElectricity
              ? {
                  meter_type:
                    meterType ||
                    undefined,
                }
              : {}),

          });

          const loadedRaw = firstArray(
            data.items,
            data.plans,
            data.packages,
            data.billers,
            data.products,
            data.response,
            data.content,
          );

          const loaded = isCable
            ? filterCableItems(loadedRaw, billerCode)
            : isData
              ? filterDataPlansByNetwork(loadedRaw, billerCode, billerForCode)
              : loadedRaw;

          setItems(loaded);

          if (isData) {
            setDataTab("DAILY");
          }

          if (
            !loaded.length &&
            !isAmountOnly
          ) {
            setError(
              "No packages are currently available for this option."
            );
          }
        } catch (e: any) {
          const message =
            getSafeErrorMessage(e) ||
            "Unable to load packages.";

          setError(message);

          toast({
            title:
              "Unable to load packages",
            description: message,
            variant: "destructive",
          });
        } finally {
          setLoadingItems(false);
        }
      },
      [
        invoke,
        backendServiceType,
        isAmountOnly,
        isData,
        isElectricity,
        isCable,
        isInternet,
        isGiftCard,
        giftCountry,
        meterType,
        selectedBiller,
        billers,
        serviceType,
        toast,
      ]
    );

  const handleBillerSelect = async (
    code: string
  ) => {
    if (
      processingSession ||
      verifyingPin
    ) {
      return;
    }

    setSelectedBillerCode(code);
    setSelectedItemCode("");
    setItems([]);
    setAmount("");
    setCustomer("");
    setCustomAmount(false);
    resetVerification();
    setError("");

    if (isElectricity || (isInternet && code !== "smile")) {
      return;
    }

    await loadItems(code);
  };

  const handleMeterType = (
    value: string
  ) => {
    setMeterType(value);
    setCustomer("");
    setAmount("");
    resetVerification();
  };

  const verifyIdentifier =
    async () => {
      if (!selectedBillerCode) {
        toast({
          title: "Select an option",
          description:
            "Select the service option first.",
          variant: "destructive",
        });

        return;
      }

      if (!customer.trim()) {
        toast({
          title: "Number required",
          description: `Enter your ${customerLabel.toLowerCase()}.`,
          variant: "destructive",
        });

        return;
      }

      setVerifyingIdentifier(true);
      setError("");

      try {
        const data = await invoke(
          isCable
            ? {
                action: "verify_customer",
                service: "cable",
                biller_code: selectedBillerCode,
                customer: customer.trim(),
                iuc: customer.trim(),
                smartcard_number: customer.trim(),
              }
            : {
                action: "verify_customer",
                service: "electricity",
                biller_code: selectedBillerCode,
                customer: customer.trim(),
                meter: customer.trim(),
                meter_number: customer.trim(),
                meter_type: meterType,
              }
        )

        setVerified(true);

        setVerifiedName(
          clean(
            data.customer_name ??
              data.customerName
          )
        );

        toast({
          title: "Verified",
          description:
            data.message ||
            "The number was verified successfully.",
        });

        if (isCable) {
          await loadItems(
            selectedBillerCode
          );
        }
      } catch (e: any) {
        setVerified(false);
        setVerifiedName("");

        const message =
          getSafeErrorMessage(e) ||
          "Unable to verify the number.";

        setError(message);

        toast({
          title:
            "Verification failed",
          description: message,
          variant: "destructive",
        });
      } finally {
        setVerifyingIdentifier(false);
      }
    };

  useEffect(() => {
    if (
      !requiresIdentifierVerification ||
      !selectedBillerCode
    ) {
      return;
    }

    const value = customer.trim();

    const minimumLength = 8;

    if (
      value.length <
        minimumLength ||
      (isElectricity &&
        !meterType)
    ) {
      return;
    }

    const timer =
      window.setTimeout(() => {
        void verifyIdentifier();
      }, 650);

    return () =>
      window.clearTimeout(timer);
  }, [
    customer,
    selectedBillerCode,
    meterType,
    requiresIdentifierVerification,
    isElectricity,
  ]);

  function normalisePhone(
    value: string
  ): string {
    const v = clean(value).replace(
      /\s+/g,
      ""
    );

    if (/^0\d{10}$/.test(v)) {
      return `+234${v.slice(1)}`;
    }

    if (/^\d{10}$/.test(v)) {
      return `+234${v}`;
    }

    if (/^234\d{10}$/.test(v)) {
      return `+${v}`;
    }

    return v;
  }

  const getGiftCardRecipientAmount = (item: Item | null | undefined): number =>
    num(
      item?.recipient_amount ??
        item?.recipientAmount ??
        item?.denomination ??
        item?.face_value
    );

  const getGiftCardCustomerPriceNgn = (item: Item | null | undefined): number =>
    num(
      item?.customer_price_ngn ??
        item?.selling_price_ngn ??
        item?.selling_price ??
        item?.price ??
        item?.amount
    );

  const getGiftCardFxRate = (item: Item | null | undefined): number => {
    // Display the supplier's currency conversion only. Retail markup and
    // minimum fees are included in the payable NGN amount, not the FX rate.
    const explicitRate = num(
      item?.fx_rate_usd_ngn ??
        item?.fx_rate ??
        item?.exchange_rate ??
        item?.exchangeRate
    );
    if (explicitRate > 0) return explicitRate;

    const recipient = getGiftCardRecipientAmount(item);
    const providerPriceNgn = num(
      item?.provider_price_ngn ??
        item?.provider_price ??
        item?.providerPrice
    );
    return recipient > 0 && providerPriceNgn > 0
      ? providerPriceNgn / recipient
      : 0;
  };

  const handleItemSelect = (
    item: Item
  ) => {
    const code =
      isRechargeCard
        ? getRechargePinPlanCode(item)
        : getItemCode(item);

    const price =
      isRechargeCard
        ? num(item?.selling_price ?? item?.sellingPrice ?? item?.price ?? item?.amount)
        : getItemPrice(item);

    if (!code) return;

    if (price <= 0) {
      toast({
        title:
          "Unavailable price",
        description:
          "This package does not have a valid selling price.",
        variant: "destructive",
      });

      return;
    }

    setSelectedItemCode(code);
    setAmount(
      String(
        isGiftCard
          ? getGiftCardRecipientAmount(item)
          : price
      )
    );
    setCustomAmount(false);
    setError("");
  };

  const variableMarkupPercent = num(
    selectedBiller?.markup_percent ??
      selectedBiller?.markupPercentage ??
      selectedBiller?.percentage ??
      0
  );

  const customerPayAmount =
    isGiftCard
      ? getGiftCardCustomerPriceNgn(selectedItem) * quantity
      : isPinService && num(amount) > 0
        ? num(amount) * quantity
        : isInternetAmount && num(amount) > 0
          ? Math.ceil((num(amount) * (1 + TOPUPMATE_MARKUP_PERCENT / 100)) / 10) * 10
          : isAmountOnly && num(amount) > 0
            ? roundUpTo50(
                num(amount) *
                  (1 + variableMarkupPercent / 100)
              )
            : num(amount);

  const providerVariableAmount =
    isAmountOnly && num(amount) > 0
      ? num(amount)
      : 0;

  const amountMinimum = num(
    selectedItem?.minimum ??
      selectedItem?.min_amount ??
      selectedItem?.minAmount
  );

  const amountMaximum = num(
    selectedItem?.maximum ??
      selectedItem?.max_amount ??
      selectedItem?.maxAmount
  );

  const giftCategories = useMemo(() => {
    if (!isGiftCard) return [];
    const values = billers.map((b) => {
      const c = b.raw?.category ?? b.category;
      return typeof c === "object" ? clean(c?.name ?? c?.label ?? c?.code) : clean(c);
    }).filter(Boolean);
    return Array.from(new Set(values.map(String))).sort((a, b) => a.localeCompare(b));
  }, [billers, isGiftCard]);

  const giftCountries = useMemo(() => {
    if (!isGiftCard) return [];
    const values = billers.map((b) => {
      const c = b.raw?.country ?? b.country;
      return typeof c === "object" ? clean(c?.name ?? c?.countryName ?? c?.isoName ?? c?.code) : clean(c);
    }).filter(Boolean);
    return Array.from(new Set(values.map(String))).sort((a, b) => a.localeCompare(b));
  }, [billers, isGiftCard]);

  const visibleBillers = useMemo(() => {
    if (!isGiftCard) return billers;
    const query = giftSearch.trim().toLowerCase();
    return billers.filter((b) => {
      const categoryValue = b.raw?.category ?? b.category;
      const category = typeof categoryValue === "object"
        ? clean(categoryValue?.name ?? categoryValue?.label ?? categoryValue?.code)
        : clean(categoryValue);
      const countryValue = b.raw?.country ?? b.country;
      const country = typeof countryValue === "object"
        ? clean(countryValue?.name ?? countryValue?.countryName ?? countryValue?.isoName ?? countryValue?.code)
        : clean(countryValue);
      const matchesCategory = giftCategory === "ALL" || category === giftCategory;
      const matchesCountry = giftCountry === "ALL" || country === giftCountry || clean(b.countryCode) === giftCountry;
      const matchesSearch = !query || `${getName(b)} ${clean(b.display_name)}`.toLowerCase().includes(query);
      return matchesCategory && matchesCountry && matchesSearch;
    });
  }, [billers, giftCategory, giftCountry, giftSearch, isGiftCard]);

  const dataTabCounts =
    useMemo(() => {
      const counts: Record<string, number> = {};

      if (isData) {
        for (const item of items) {
          if (isVariable(item)) continue;
          const group = planGroup(item);
          counts[group] = (counts[group] ?? 0) + 1;
        }
      }

      return counts;
    }, [isData, items]);

  // Open the first bundle group that actually has plans.
  useEffect(() => {
    if (!isData || !items.length) return;
    if (dataTabCounts[dataTab]) return;

    const firstWithPlans = DATA_TABS.find((tab) => dataTabCounts[tab]);
    if (firstWithPlans) setDataTab(firstWithPlans);
  }, [isData, items, dataTab, dataTabCounts]);

  const visibleDataPlans =
    useMemo(() => {
      if (!isData) return [];

      const available =
        items.filter(
          (i) => !isVariable(i)
        );

      return available.filter(
        (i) =>
          planGroup(i) === dataTab
      );
    }, [
      dataTab,
      isData,
      items,
    ]);

  const meterTypes = useMemo(() => {
    const nested = firstArray(
      selectedBiller?.serviceProviders,
      selectedBiller?.meterTypes,
      selectedBiller?.meter_types
    );

    return nested;
  }, [selectedBiller]);

  useEffect(() => {
    if (
      isElectricity &&
      selectedBiller &&
      meterTypes.length &&
      !meterType
    ) {
      setMeterType(
        getCode(meterTypes[0])
      );
    }
  }, [
    isElectricity,
    meterType,
    meterTypes,
    selectedBiller,
  ]);

  const canEnterAmount =
    isAirtime ||
    isElectricity ||
    isInternetAmount;

  const needsItem =
    !canEnterAmount;

  const hasRequiredIdentifier =
    isCable || isElectricity
      ? verified
      : isEpin || isRechargeCard || serviceType === "education"
        ? true
        : !!customer.trim();

  const hasPinValue =
    isRechargeCard
      ? !!selectedItemCode && num(amount) > 0
      : !!selectedItemCode && num(amount) > 0;

  const hasAmount =
    customerPayAmount > 0 ||
    (isPinService && hasPinValue) ||
    (isGiftCard && !!selectedItemCode && num(amount) > 0);

  const hasItem =
    isRechargeCard
      ? !!selectedItemCode
      : !needsItem || !!selectedItemCode;

  const canPurchase =
    !!selectedBillerCode &&
    hasRequiredIdentifier &&
    hasAmount &&
    hasItem &&
    !loadingItems &&
    !verifyingIdentifier &&
    !processingSession;

  const validateBeforePin = () => {
    if (!selectedBillerCode) {
      return "Please select the service option.";
    }

    if (
      requiresIdentifierVerification &&
      !verified
    ) {
      return "Please verify the number before continuing.";
    }

    if (!hasRequiredIdentifier) {
      return `Please enter the ${customerLabel.toLowerCase()}.`;
    }

    if (
      needsItem &&
      !selectedItemCode &&
      !isRechargeCard
    ) {
      return "Please select a package.";
    }

    if (isRechargeCard && (!selectedItemCode || num(amount) <= 0)) {
      return "Please select a PIN value.";
    }

    if ((isPinService || isGiftCard) && (!Number.isInteger(quantity) || quantity < 1 || quantity > 100)) {
      return "Quantity must be between 1 and 100.";
    }

    if (!hasAmount) {
      return "Please select or enter a valid amount.";
    }

    if (isGiftCard && selectedItem) {
      const selectedRecipientAmount =
        getGiftCardRecipientAmount(selectedItem);

      if (
        selectedRecipientAmount <= 0 ||
        Math.abs(num(amount) - selectedRecipientAmount) > 0.01
      ) {
        return "The selected gift card price is no longer valid.";
      }
    }

    if (
      isData &&
      selectedItem &&
      Math.abs(
        num(amount) -
          getItemPrice(
            selectedItem
          )
      ) > 0.01
    ) {
      return "The selected data plan price is no longer valid.";
    }

    if (
      amountMinimum > 0 &&
      num(amount) <
        amountMinimum
    ) {
      return `Minimum amount is ${naira(
        amountMinimum
      )}.`;
    }

    if (
      amountMaximum > 0 &&
      num(amount) >
        amountMaximum
    ) {
      return `Maximum amount is ${naira(
        amountMaximum
      )}.`;
    }

    if (
      isPhoneService &&
      !/^\+234\d{10}$/.test(
        normalisePhone(customer)
      )
    ) {
      return "Enter a valid Nigerian phone number.";
    }

    return "";
  };

  const buildDetails = () => {
    const phone =
      isPhoneService
        ? normalisePhone(
            customer
          )
        : "";

    return {
      customer:
        phone ||
        customer.trim(),

      biller_code:
        selectedBillerCode,

      billerCode:
        selectedBillerCode,

      item_code:
        selectedItemCode,

      itemCode:
        selectedItemCode,

      // Topupmate /rechargepin/ source-of-truth request field.
      ...(isRechargeCard
        ? {
            businessname: rechargeBusinessName.trim() || "IyanjuPay",
            business_name: rechargeBusinessName.trim() || "IyanjuPay",
            plan:
              getRechargePinPlanCode(selectedItem) ||
              selectedItemCode,
            airtime_pin_id_code:
              getRechargePinPlanCode(selectedItem) ||
              selectedItemCode,
            pin_value:
              num(selectedItem?.value ?? selectedItem?.denomination ?? selectedItem?.face_value),
            denomination:
              num(selectedItem?.value ?? selectedItem?.denomination ?? selectedItem?.face_value),
          }
        : {}),

      phoneNumber: phone,
      phone,

      account_number:
        isInternet
          ? customer.trim()
          : "",

      accountNumber:
        isInternet
          ? customer.trim()
          : "",

      meterNumber:
        isElectricity
          ? customer.trim()
          : "",

      meter_number:
        isElectricity
          ? customer.trim()
          : "",

      meterType:
        isElectricity
          ? meterType
          : "",

      meter_type:
        isElectricity
          ? meterType
          : "",

      smartCardNumber:
        isCable
          ? customer.trim()
          : "",

      smartcardNumber:
        isCable
          ? customer.trim()
          : "",

      smartcard_number:
        isCable
          ? customer.trim()
          : "",

      provider_name:
        isCable
          ? getName(selectedBiller)
          : "",

      providerName:
        isCable
          ? getName(selectedBiller)
          : "",

      type: serviceType,
      service: backendServiceType(selectedBillerCode, selectedBiller),
      country: "NG",

      // Gift-card delivery / product fields.
      ...(isGiftCard
        ? {
            product_id: selectedBillerCode,
            email: customer.trim(),
            recipient_email: customer.trim(),
            recipient_amount:
              selectedItem?.recipient_amount ?? selectedItem?.denomination,
            country_code:
              clean(selectedBiller?.countryCode) || undefined,
            units: quantity,
          }
        : {}),

      // VTUGATE request fields.
      service_id:
        isData && selectedItem
          ? num(selectedItem.service_id)
          : num(selectedBillerCode),
      network:
        isAirtime || isData
          ? selectedBiller?.network_name ?? selectedBiller?.name ?? selectedBillerCode
          : "",
      mobile_number:
        isAirtime || isData
          ? phone
          : "",
      plan_code:
        isData || isCable
          ? selectedItemCode
          : "",
      plan_name:
        isCable
          ? getPlanName(selectedItem ?? {})
          : "",
      product_code:
        serviceType === "education" || isInternet
          ? clean(selectedItem?.product_code ?? selectedItem?.plan_code ?? selectedItemCode)
          : "",
      disco:
        isElectricity
          ? clean(selectedBiller?.disco ?? selectedBiller?.raw?.disco ?? selectedBillerCode).toLowerCase()
          : "",
      quantity:
        isPinService || isGiftCard
          ? quantity
          : serviceType === "education"
            ? 1
            : undefined,

      selling_amount:
        customerPayAmount,

      amount:
        customerPayAmount,

      provider_amount:
        isAmountOnly || isInternetAmount
          ? num(amount)
          : undefined,

      item: selectedItem,
      biller: selectedBiller,

      customer_name:
        verifiedName,

      verified,
    };
  };

  useEffect(() => {
    if (!showPin) {
      biometricAttemptRef.current = false;
      return;
    }

    if (!isBiometricEnabled() || biometricAttemptRef.current) return;

    biometricAttemptRef.current = true;
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      if (cancelled) return;

      setVerifyingPin(true);
      setError("");

      try {
        await authenticateWithBiometric("Authorize IyanjuPay transaction");
        if (!cancelled) {
          await confirmPurchase();
        }
      } catch (e: any) {
        if (!cancelled) {
          const message = e?.message || "Biometric verification was not completed. You can use your Payment PIN instead.";
          setError(message);
          setVerifyingPin(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showPin]);

  // ==========================================================
  // PAYMENT PIN: CHECK / CREATE
  // ==========================================================

  const checkPaymentPin = async (): Promise<boolean> => {
    setCheckingPaymentPin(true);

    try {
      const { data, error: pinStatusError } =
        await supabase.rpc("has_payment_pin");

      if (pinStatusError) {
        toast({
          title: "Unable to check Payment PIN",
          description:
            getSafeErrorMessage(pinStatusError) ||
            "Please try again.",
          variant: "destructive",
        });

        return false;
      }

      const exists =
        typeof data === "boolean"
          ? data
          : Boolean(data?.has_payment_pin);

      setHasPaymentPin(exists);

      return exists;
    } catch (e: any) {
      toast({
        title: "Unable to check Payment PIN",
        description:
          getSafeErrorMessage(e) ||
          "Please try again.",
        variant: "destructive",
      });

      return false;
    } finally {
      setCheckingPaymentPin(false);
    }
  };

  const handleCreatePinCancel = () => {
    if (creatingPin) return;

    setCreatePinOpen(false);
    setNewPin("");
    setConfirmPin("");
    setCreatePinError("");
  };

  const handleCreatePin = async () => {
    setCreatePinError("");

    if (!/^\d{4}$/.test(newPin)) {
      setCreatePinError(
        "Payment PIN must be exactly 4 digits."
      );
      return;
    }

    if (!/^\d{4}$/.test(confirmPin)) {
      setCreatePinError(
        "Confirm your 4-digit Payment PIN."
      );
      return;
    }

    if (newPin !== confirmPin) {
      setCreatePinError(
        "Payment PINs do not match."
      );
      return;
    }

    setCreatingPin(true);

    try {
      const { data, error: createError } =
        await supabase.rpc(
          "create_payment_pin",
          {
            _pin: newPin,
          }
        );

      if (createError) {
        setCreatePinError(
          getSafeErrorMessage(createError) ||
            "Unable to create Payment PIN."
        );
        return;
      }

      if (
        data &&
        typeof data === "object" &&
        data.success === false
      ) {
        setCreatePinError(
          data.message ||
            "Unable to create Payment PIN."
        );
        return;
      }

      setHasPaymentPin(true);
      setNewPin("");
      setConfirmPin("");
      setCreatePinError("");
      setCreatePinOpen(false);

      toast({
        title: "Payment PIN created",
        description:
          "Your Payment PIN has been created successfully.",
      });

      // Continue the purchase the user was in the middle of.
      setPaymentPin("");
      setError("");
      setShowPin(true);
    } catch (e: any) {
      setCreatePinError(
        getSafeErrorMessage(e) ||
          "Something went wrong while creating your Payment PIN."
      );
    } finally {
      setCreatingPin(false);
    }
  };

  const startPurchase = async () => {
    const validationError =
      validateBeforePin();

    if (validationError) {
      toast({
        title:
          "Check your details",
        description:
          validationError,
        variant: "destructive",
      });

      return;
    }

    // Always re-check so a stale value never blocks or skips PIN creation.
    const pinExists =
      await checkPaymentPin();

    if (!pinExists) {
      setCreatePinError("");
      setNewPin("");
      setConfirmPin("");
      setCreatePinOpen(true);
      return;
    }

    setPaymentPin("");
    setError("");
    setShowPin(true);
  };

  const confirmPurchase =
    async () => {
      if (!isBiometricEnabled() && !/^\d{4}$/.test(paymentPin)) {
        toast({
          title: "Invalid PIN",
          description:
            "Enter your 4-digit payment PIN.",
          variant: "destructive",
        });

        return;
      }

      setVerifyingPin(true);
      setError("");

      try {
        if (!isBiometricEnabled()) {
          const {
            data,
            error: pinError,
          } =
            await supabase.rpc(
              "verify_payment_pin",
              {
                _pin: paymentPin,
              }
            );

          if (pinError) {
            throw new Error(
              "Unable to verify payment PIN."
            );
          }

          if (!data?.success) {
            throw new Error(
              data?.message ||
                "Invalid payment PIN."
            );
          }
        }

        const idempotencyKey =
          createIdempotencyKey();

        const details = {
          ...buildDetails(),
          idempotency_key:
            idempotencyKey,
          idempotencyKey,
          service_title:
            serviceTitle,
        };

        setShowPin(false);
        setPaymentPin("");

        setProcessingSession({
          amount: customerPayAmount,
          details,
          idempotencyKey,
        });
      } catch (e: any) {
        const message =
          getSafeErrorMessage(e) ||
          "Unable to complete this payment.";

        setError(message);

        toast({
          title:
            "Payment failed",
          description: message,
          variant: "destructive",
        });
      } finally {
        setVerifyingPin(false);
      }
    };

  const renderBillerCard = (
    biller: Biller
  ) => {
    const code =
      getCode(biller);

    const name =
      clean(biller.display_name) ||
      getName(biller) ||
      code;

    const selected =
      code ===
      selectedBillerCode;

    const topupmateLogo = clean(
      biller.logo_url ??
        biller.logoUrl ??
        biller.logo ??
        firstArray(biller.logoUrls, biller.logo_urls)[0] ??
        biller.raw?.logoUrls?.[0] ??
        biller.raw?.logo_urls?.[0]
    );
    const logo =
      serviceType === "education"
        ? educationProviderLogo(biller) || providerLogo(name, code)
        : topupmateLogo || providerLogo(name, code);

    return (
      <button
        key={`${code}-${name}`}
        type="button"
        onClick={() =>
          void handleBillerSelect(
            code
          )
        }
        disabled={
          loadingBillers ||
          !!processingSession ||
          verifyingPin
        }
        className={`iyanjupay-service-biller-card flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border bg-white px-1.5 py-2 transition active:scale-[0.98] ${
          selected
            ? "border-[#6D28D9] bg-violet-50 ring-1 ring-[#6D28D9]/20"
            : "border-gray-200 hover:border-violet-300 hover:bg-violet-50/30"
        }`}
      >
        <span
          className={`iyanjupay-service-biller-logo flex h-16 w-full max-w-[92px] items-center justify-center overflow-visible rounded-xl border bg-white px-1.5 py-1 text-xs font-bold text-gray-600 shadow-sm ${
            selected
              ? "border-[#6D28D9]"
              : "border-gray-200"
          }`}
        >
          {logo ? (
            <img
              src={logo}
              alt=""
              className="block max-h-full max-w-full object-contain"
              onError={(e) => {
                const img = e.currentTarget;
                if (providerFallbackLogo && img.dataset.fallback !== "1" && img.src !== providerFallbackLogo) {
                  img.dataset.fallback = "1";
                  img.src = providerFallbackLogo;
                  return;
                }
                img.style.display = "none";
                const fallback = img.parentElement?.querySelector<HTMLSpanElement>("[data-logo-initials]");
                if (fallback) fallback.style.display = "flex";
              }}
            />
          ) : (
            initials(name)
          )}
          <span data-logo-initials="true" className="hidden h-full w-full items-center justify-center">
            {initials(name)}
          </span>
        </span>

        <span
          className={`max-w-[86px] break-words text-center text-[10px] font-semibold leading-tight ${
            selected
              ? "text-[#4C1D95]"
              : "text-gray-800"
          }`}
          title={name}
        >
          {(() => {
            const [line1, line2] = splitTwoLines(name);
            return line2 ? (
              <>
                {line1}
                <br />
                {line2}
              </>
            ) : (
              line1
            );
          })()}
        </span>
      </button>
    );
  };

  const renderDataPlan = (
    item: Item
  ) => {
    const code =
      getItemCode(item);

    const price =
      getItemPrice(item);

    const selected =
      code ===
      selectedItemCode;

    const size =
      getDataPlanSize(item);

    const duration =
      getDataPlanDuration(item);

    return (
      <button
        key={code}
        type="button"
        onClick={() =>
          handleItemSelect(item)
        }
        disabled={
          !!processingSession ||
          verifyingPin ||
          price <= 0
        }
        aria-pressed={selected}
        className={`relative min-w-0 overflow-hidden rounded-xl border px-1.5 py-2.5 text-center transition active:scale-[0.98] ${
          selected
            ? "iyanjupay-service-selected border-[#6D28D9] bg-violet-50 ring-2 ring-violet-100"
            : "border-gray-200 bg-white hover:border-violet-300 hover:bg-violet-50/30"
        }`}
      >
        <div
          className={`truncate text-[11px] font-extrabold leading-tight sm:text-xs ${
            selected
              ? "text-[#4C1D95]"
              : "text-gray-900"
          }`}
          title={size}
        >
          {size}
        </div>

        <div
          className={`mt-1 truncate text-[11px] font-extrabold leading-tight sm:text-xs ${
            selected
              ? "text-[#4C1D95]"
              : "text-[#4C1D95]"
          }`}
          title={isGiftCard ? `$${Number(price).toFixed(2)}` : naira(price)}
        >
          {isGiftCard ? `$${Number(price).toFixed(2)}` : naira(price)}
        </div>

        <div
          className={`mt-1 truncate text-[9px] font-semibold leading-tight sm:text-[10px] ${
            selected
              ? "text-[#4C1D95]"
              : "text-gray-500"
          }`}
          title={duration}
        >
          {duration}
        </div>
      </button>
    );
  };

  const renderPlan = (
    item: Item
  ) => {
    const code =
      getItemCode(item);

    const price =
      getItemPrice(item);

    const selected =
      code ===
      selectedItemCode;

    const giftRecipientAmount =
      getGiftCardRecipientAmount(item);

    const giftCustomerPriceNgn =
      getGiftCardCustomerPriceNgn(item);

    const giftFxRate =
      getGiftCardFxRate(item);

    const giftCurrency =
      clean(
        item?.recipient_currency ??
          item?.recipientCurrency ??
          selectedBiller?.recipientCurrencyCode
      ) || "USD";

    return (
      <button
        key={code}
        type="button"
        onClick={() =>
          handleItemSelect(item)
        }
        disabled={
          !!processingSession ||
          verifyingPin ||
          (isGiftCard && giftCustomerPriceNgn <= 0) ||
          (!isGiftCard && price <= 0)
        }
        className={`relative min-w-0 rounded-xl border bg-white p-3 text-left transition active:scale-[0.99] ${
          selected
            ? "iyanjupay-service-selected border-[#6D28D9] ring-2 ring-violet-100"
            : "border-gray-200 hover:border-violet-300"
        }`}
      >
        {isGiftCard ? (
          <>
            <div className="truncate text-xs font-extrabold text-gray-900 sm:text-sm">
              {getPlanName(item)}
            </div>

            <div className="mt-2 text-sm font-extrabold text-[#082A63] sm:text-base">
              {giftCurrency === "USD" ? "$" : `${giftCurrency} `}
              {giftRecipientAmount.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>

            <div className="mt-1 text-sm font-black text-emerald-700 sm:text-base">
              ≈ ₦{giftCustomerPriceNgn.toLocaleString("en-NG", {
                maximumFractionDigits: 2,
              })}
            </div>

            {giftFxRate > 0 && (
              <div className="mt-1 truncate text-[9px] font-semibold leading-tight text-gray-500 sm:text-[10px]">
                1 {giftCurrency} ≈ ₦{giftFxRate.toLocaleString("en-NG", {
                  maximumFractionDigits: 2,
                })}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="truncate text-xs font-bold text-gray-900 sm:text-sm">
              {getPlanName(item)}
            </div>

            <div className="mt-1.5 text-sm font-extrabold text-[#4C1D95] sm:text-base">
              {naira(price)}
            </div>

            {(serviceType === "cable" || item.validity_days || item.validity || item.duration || getProviderPeriod(item)) ? (
              <div className="mt-1 truncate text-[10px] font-medium text-gray-500 sm:text-xs">
                {getProviderPeriod(item) ||
                  clean(
                    item.validity ??
                      item.duration ??
                      (item.validity_days ? `${item.validity_days} days` : "")
                  ) ||
                  "Period not specified"}
              </div>
            ) : null}
          </>
        )}
      </button>
    );
  };

  // ==========================================================
  // ADMIN CONTROL: BILL PAYMENTS
  // (kept below all hooks so the hook order never changes)
  // ==========================================================

  if (!allowBillPayments) {
    return (
      <div className="iyanjupay-dashboard min-h-screen bg-background px-4 py-6 text-foreground">
        <div className="mx-auto max-w-lg">
          <Button variant="ghost" onClick={onBack} className="mb-4">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back
          </Button>
          <div className="rounded-2xl border bg-card p-6 text-center shadow-sm">
            <LockKeyhole className="mx-auto mb-3 h-10 w-10" />
            <h2 className="text-lg font-bold">Service payments temporarily unavailable</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Bill and service payments have been temporarily disabled by IyanjuPay administration.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (processingSession) {
    return (
      <ServiceTransactionProcessing
        amount={processingSession.amount}
        details={processingSession.details}
        execute={() =>
          onPurchase(
            processingSession.amount,
            processingSession.details
          )
        }
        onDone={() => {
          setProcessingSession(null);
          setShowPin(false);
          setPaymentPin("");
          setError("");
        }}
        onBack={onBack}
      />
    );
  }

  return (
    <>
      

      <div className={`iyanjupay-service-page min-h-screen text-gray-900 ${isAirtime || isElectricity ? "bg-[#F7F5FF]" : "bg-gray-50"}`}>
        <header className={`iyanjupay-service-header sticky top-0 z-20 border-b shadow-sm ${isAirtime || isElectricity ? "border-violet-100 bg-white text-[#172554]" : "border-violet-900/20 bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#2563EB] text-white shadow-md"}`}>
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={onBack}
              aria-label="Back"
              className={isAirtime || isElectricity ? "text-[#4C1D95] hover:bg-violet-50 hover:text-[#4C1D95]" : "text-white hover:bg-white/15 hover:text-white"}
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>

            <div className="min-w-0 text-center">
              <h1 className="truncate text-base font-bold sm:text-lg">
                {serviceTitle}
              </h1>

              <p className={`text-[10px] sm:text-xs ${isAirtime || isElectricity ? "text-gray-500" : "text-violet-100"}`}>
                {isAirtime ? "Fast, secure airtime top-up" : isElectricity ? "Pay your electricity bill securely" : "Secure service purchase"}
              </p>
            </div>

            {onHistory ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={onHistory}
                className={isAirtime || isElectricity ? "text-[#4C1D95] hover:bg-violet-50 hover:text-[#4C1D95]" : "text-white hover:bg-white/15 hover:text-white"}
              >
                <History className="mr-1.5 h-4 w-4" />
                History
              </Button>
            ) : (
              <span className="w-9" />
            )}
          </div>
        </header>

        <main className={`mx-auto max-w-5xl space-y-3 px-3 py-4 pb-8 sm:px-4 ${isAirtime || isElectricity ? "max-w-xl space-y-4 py-5" : ""}`}>
          {showPin ? (
            /*
             * ==================================================
             * PAYMENT PIN SCREEN
             * ==================================================
             */
            <section className="iyanjupay-payment-pin-card rounded-3xl border p-6 shadow-sm">
              <div className="mx-auto max-w-sm text-center">
                <div className="iyanjupay-payment-pin-icon mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                  <ShieldCheck className="h-7 w-7" />
                </div>

                <h2 className="text-xl font-bold">
                  Confirm payment
                </h2>

                <p className="iyanjupay-payment-pin-description mt-1 text-sm">
                  Enter your 4-digit payment PIN to
                  continue.
                </p>

                <div className="mt-6">
                  <Input
                    autoFocus
                    inputMode="numeric"
                    maxLength={4}
                    type="password"
                    value={paymentPin}
                    onChange={(e) =>
                      setPaymentPin(
                        e.target.value
                          .replace(
                            /\D/g,
                            ""
                          )
                          .slice(
                            0,
                            4
                          )
                      )
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key ===
                        "Enter"
                      ) {
                        void confirmPurchase();
                      }
                    }}
                    placeholder="••••"
                    className="iyanjupay-payment-pin-input h-14 text-center text-2xl tracking-[0.5em]"
                    disabled={
                      verifyingPin
                    }
                    aria-label="Payment PIN"
                  />
                </div>

                {error && (
                  <div className="iyanjupay-payment-pin-error mt-4 rounded-xl border p-3 text-sm">
                    {error}
                  </div>
                )}

                <div className="mt-5 space-y-2">
                  <Button
                    className="iyanjupay-service-primary h-12 w-full bg-gradient-to-r from-[#4C1D95] via-[#6D28D9] to-[#2563EB] font-bold text-white shadow-sm hover:brightness-105"
                    onClick={() =>
                      void confirmPurchase()
                    }
                    disabled={
                      verifyingPin ||
                      paymentPin.length !==
                        4
                    }
                  >
                    {verifyingPin ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Verifying PIN...
                      </>
                    ) : (
                      "Confirm Payment"
                    )}
                  </Button>

                  <Button
                    variant="outline"
                    className="iyanjupay-payment-pin-back h-12 w-full"
                    onClick={() =>
                      setShowPin(false)
                    }
                    disabled={
                      verifyingPin
                    }
                  >
                    Back
                  </Button>
                </div>
              </div>
            </section>
          ) : (
            <>
              {isGiftCard && (
                <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                  <div className="mb-3">
                    <h2 className="text-sm font-bold text-gray-900">Gift Card</h2>
                    <p className="mt-0.5 text-[11px] text-gray-500">Choose what you want to do with gift cards.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setGiftCardMode("buy");
                        setError("");
                        setSelectedBillerCode("");
                        setSelectedItemCode("");
                        setItems([]);
                        void loadBillers();
                      }}
                      className={`h-12 rounded-xl text-sm font-bold ${giftCardMode === "buy" ? "border-[#082A63] bg-[#082A63] text-white hover:bg-[#082A63] hover:text-white" : ""}`}
                    >
                      Buy Gift Card
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setGiftCardMode("sell");
                        setBillers([]);
                        setItems([]);
                        setSelectedBillerCode("");
                        setSelectedItemCode("");
                        setAmount("");
                        setError("");
                      }}
                      className={`h-12 rounded-xl text-sm font-bold ${giftCardMode === "sell" ? "border-gray-300 bg-gray-100 text-gray-500" : ""}`}
                    >
                      Sell Gift Card
                    </Button>
                  </div>
                </section>
              )}

              {(!isGiftCard || giftCardMode === "buy") ? (
                <>
              {/* Compact service selector — intentionally kept separate from the purchase logic. */}
              <section className={`rounded-2xl border bg-white p-3 shadow-sm sm:p-4 ${isAirtime || isElectricity ? "rounded-3xl border-violet-100 p-4 shadow-[0_8px_28px_rgba(76,29,149,0.06)] sm:p-5" : ""}`}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-gray-900">
                      {isAirtime ? "Select network" : isData ? "Select network" : isCable ? "Select service" : isElectricity ? "Select Disco" : serviceType === "education" ? "Select examination" : isInternet ? "Select service" : isGiftCard ? "Select gift card" : "Select option"}
                    </h2>
                    <p className="mt-0.5 text-[11px] text-gray-500">
                      Choose an option to continue.
                    </p>
                  </div>

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void loadBillers()}
                    disabled={loadingBillers}
                    className="h-8 w-8 shrink-0 rounded-full"
                    aria-label="Refresh service options"
                  >
                    <RefreshCw className={`h-4 w-4 ${loadingBillers ? "animate-spin" : ""}`} />
                  </Button>
                </div>

                {isGiftCard && (
                  <div className="mb-3 grid gap-2 sm:grid-cols-3">
                    <Input
                      value={giftSearch}
                      onChange={(e) => setGiftSearch(e.target.value)}
                      placeholder="Search gift cards..."
                      className="h-10 rounded-xl text-sm"
                    />
                    <select
                      value={giftCategory}
                      onChange={(e) => { setGiftCategory(e.target.value); setSelectedBillerCode(""); setItems([]); }}
                      className="h-10 rounded-xl border bg-white px-3 text-sm"
                    >
                      <option value="ALL">All Categories</option>
                      {giftCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                    </select>
                    <select
                      value={giftCountry}
                      onChange={(e) => { setGiftCountry(e.target.value); setSelectedBillerCode(""); setItems([]); }}
                      className="h-10 rounded-xl border bg-white px-3 text-sm"
                    >
                      <option value="ALL">All Countries</option>
                      {giftCountries.map((country) => <option key={country} value={country}>{country}</option>)}
                    </select>
                  </div>
                )}

                {loadingBillers ? (
                  <div className="flex items-center justify-center py-7 text-xs text-gray-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading options...
                  </div>
                ) : visibleBillers.length ? (
                  <div className="grid w-full grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6">
                    {visibleBillers.map(renderBillerCard)}
                  </div>
                ) : (
                  <div className="rounded-xl bg-gray-50 p-4 text-center text-xs text-gray-500">
                    No service options available right now.
                  </div>
                )}
              </section>

              {isElectricity && selectedBiller && (
                <section className="rounded-3xl border border-violet-100 bg-white p-4 shadow-[0_8px_28px_rgba(76,29,149,0.06)] sm:p-5">
                  <div className="mb-3 text-sm font-bold text-gray-900">Choose meter type</div>
                  {meterTypes.length ? (
                    <div className="grid grid-cols-2 gap-2">
                      {meterTypes.map((meter: Biller) => {
                        const code = getCode(meter);
                        const name = getName(meter);
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => handleMeterType(code)}
                            className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                              meterType === code
                                ? "border-[#6D28D9] bg-violet-50 text-[#4C1D95] ring-1 ring-[#6D28D9]/20"
                                : "border-gray-200 bg-white text-gray-700 hover:border-violet-300"
                            }`}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <select
                      value={meterType}
                      onChange={(e) => handleMeterType(e.target.value)}
                      className="h-10 w-full rounded-xl border bg-white px-3 text-xs"
                    >
                      <option value="">Select meter type</option>
                      <option value="PREPAID">Prepaid</option>
                      <option value="POSTPAID">Postpaid</option>
                    </select>
                  )}
                </section>
              )}

              {isPhoneService && (
                <section className={`rounded-2xl border bg-white p-3 shadow-sm sm:p-4 ${isAirtime || isElectricity ? "rounded-3xl border-violet-100 p-4 shadow-[0_8px_28px_rgba(76,29,149,0.06)] sm:p-5" : ""}`}>
                  <Label className="text-xs font-bold text-gray-900">{isAirtime ? "Phone number" : customerLabel}</Label>
                  <Input
                    value={customer}
                    onChange={(e) => {
                      setCustomer(isPhoneService ? e.target.value : e.target.value.replace(/\s+/g, ""));
                      if (isCable || isElectricity) resetVerification();
                    }}
                    placeholder={customerPlaceholder}
                    inputMode="tel"
                    className={`mt-2 h-11 rounded-xl text-sm ${isAirtime ? "border-violet-100 bg-[#FCFBFF] px-4 text-base focus-visible:ring-[#6D28D9]" : ""}`}
                    disabled={!!processingSession}
                  />
                  {isAirtime && <p className="mt-2 text-[11px] text-gray-500">Enter the phone number you want to recharge.</p>}
                </section>
              )}

              {isInternet && selectedBillerCode && (
                <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                  <Label className="text-xs font-bold text-gray-900">Account ID</Label>
                  <Input
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value.replace(/\s+/g, ""))}
                    placeholder="Enter internet account ID"
                    inputMode="text"
                    className="mt-2 h-10 rounded-xl text-sm"
                    disabled={!!processingSession}
                  />
                </section>
              )}

              {isGiftCard && selectedBillerCode && (
                <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                  <Label className="text-xs font-bold text-gray-900">Delivery Email</Label>
                  <Input
                    type="email"
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value.trim())}
                    placeholder="Enter recipient email"
                    inputMode="email"
                    className="mt-2 h-10 rounded-xl text-sm"
                    disabled={!!processingSession}
                  />
                  <p className="mt-1.5 text-[10px] text-gray-500">
                    The gift-card code and redemption instructions will be delivered to this email.
                  </p>
                </section>
              )}

              {(isCable || isElectricity) && selectedBillerCode && (
                <section className={`rounded-2xl border bg-white p-3 shadow-sm sm:p-4 ${isElectricity ? "rounded-3xl border-violet-100 p-4 shadow-[0_8px_28px_rgba(76,29,149,0.06)] sm:p-5" : ""}`}>
                  <div className="mb-3 flex items-center justify-between">
                    <Label className="text-sm font-bold text-gray-900">{customerLabel}</Label>
                    {verified && <CheckCircle2 className="h-4 w-4 text-green-600" />}
                  </div>
                  <Input
                    value={customer}
                    onChange={(e) => {
                      setCustomer(e.target.value.replace(/\s+/g, ""));
                      resetVerification();
                    }}
                    placeholder={customerPlaceholder}
                    inputMode="numeric"
                    className={`h-11 rounded-xl text-sm ${isElectricity ? "border-violet-100 bg-[#FCFBFF] px-4 focus-visible:ring-[#6D28D9]" : ""}`}
                  />
                  {verifyingIdentifier && (
                    <div className="mt-2 flex items-center gap-2 text-[11px] font-medium text-[#6D28D9]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Verifying details...
                    </div>
                  )}
                  {verified && (
                    <div className="mt-2 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-semibold">{verifiedName || "Account verified"}</span>
                    </div>
                  )}
                </section>
              )}

              {isData && selectedBillerCode && (
                <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                  <div className="mb-3 flex gap-1.5 overflow-x-auto pb-0.5">
                    {DATA_TABS.map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setDataTab(tab)}
                        className={`whitespace-nowrap rounded-lg px-3 py-2 text-[11px] font-bold transition ${
                          dataTab === tab
                            ? "bg-[#082A63] text-white shadow-sm"
                            : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                        }`}
                      >
                        {tab === "OTHER" ? "Others" : tab.charAt(0) + tab.slice(1).toLowerCase()}
                      </button>
                    ))}
                  </div>

                  {loadingItems ? (
                    <div className="flex items-center justify-center py-7 text-xs text-gray-500">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading data plans...
                    </div>
                  ) : visibleDataPlans.length ? (
                    <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                      {visibleDataPlans.map(renderDataPlan)}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-gray-50 p-4 text-center text-xs text-gray-500">
                      No plans in this category.
                    </div>
                  )}
                </section>
              )}

              {(isAirtimeCard || isRechargeCard) && selectedBillerCode && (
                <>
                  <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                    <div className="mb-3">
                      <h2 className="text-xs font-bold text-gray-900">Value</h2>
                      <p className="mt-0.5 text-[11px] text-gray-500">Choose the recharge PIN denomination.</p>
                    </div>

                    {loadingItems ? (
                      <div className="flex items-center justify-center py-7 text-xs text-gray-500">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Loading recharge PIN values...
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {Array.from(
                          new Map(
                            items
                              .map((item) => [
                                num(item.value ?? item.denomination),
                                item,
                              ] as const)
                              .filter(([value, item]) =>
                                value > 0 &&
                                !!(isRechargeCard
                                  ? getRechargePinPlanCode(item)
                                  : getItemCode(item))
                              )
                          ).entries()
                        )
                          .sort(([a], [b]) => Number(a) - Number(b))
                          .map(([value, item]) => {
                            const itemCode = isRechargeCard
                              ? getRechargePinPlanCode(item)
                              : getItemCode(item);
                            const itemPrice = isRechargeCard
                              ? num(item.selling_price ?? item.sellingPrice ?? item.price ?? item.amount)
                              : (getItemPrice(item) || num(item.value ?? item.denomination ?? item.amount));
                            const selected =
                              selectedItemCode === itemCode &&
                              amount === String(itemPrice);

                            return (
                              <button
                                key={itemCode}
                                type="button"
                                disabled={!!processingSession || verifyingPin}
                                onClick={() => {
                                  setSelectedItemCode(itemCode);
                                  setAmount(String(itemPrice));
                                  setQuantity(1);
                                  setCustomAmount(false);
                                  setError("");
                                }}
                                className={`rounded-xl border px-3 py-3 text-sm font-extrabold transition ${
                                  selected
                                    ? "border-[#6D28D9] bg-violet-50 text-[#4C1D95] ring-2 ring-violet-100"
                                    : "border-gray-200 bg-white text-gray-800 hover:border-violet-300"
                                }`}
                              >
                                ₦{Number(value).toLocaleString("en-NG")}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </section>

                  {isRechargeCard && (
                    <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                      <Label htmlFor="recharge-pin-business-name" className="text-xs font-bold text-gray-900">Business name printed on PIN</Label>
                      <Input
                        id="recharge-pin-business-name"
                        value={rechargeBusinessName}
                        onChange={(e) => setRechargeBusinessName(e.target.value.slice(0, 80))}
                        placeholder="Enter your business name"
                        maxLength={80}
                        className="mt-2 h-10 rounded-xl text-sm"
                        disabled={!!processingSession || verifyingPin}
                      />
                      <p className="mt-1.5 text-[10px] text-gray-500">This name is sent to Topupmate for printing where supported. Leave blank to use IyanjuPay.</p>
                    </section>
                  )}

                  <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                    <Label htmlFor="airtime-pin-quantity" className="text-xs font-bold text-gray-900">Quantity</Label>
                    <Input
                      id="airtime-pin-quantity"
                      type="number"
                      min={1}
                      max={100}
                      step={1}
                      inputMode="numeric"
                      value={quantity}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setQuantity(Number.isFinite(next) ? Math.trunc(next) : 1);
                      }}
                      className="mt-2 h-10 rounded-xl text-sm"
                      disabled={!!processingSession || verifyingPin}
                    />
                    <p className="mt-1.5 text-[10px] text-gray-500">Allowed range: 1 to 100</p>
                  </section>
                </>
              )}

              {((isCable && selectedBillerCode) || (isEpin && !isAirtimeCard && selectedBillerCode) || ((serviceType === "education" || (isInternet && !isInternetAmount) || isGiftCard) && selectedBillerCode)) && (
                <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-xs font-bold text-gray-900">{isGiftCard ? "Select amount" : serviceType === "education" || isInternet ? "Select product" : "Select package"}</h2>
                      <p className="mt-0.5 text-[11px] text-gray-500">
                        {isGiftCard
                          ? `Amounts are in ${clean(selectedBiller?.recipientCurrencyCode) || "USD"}; you pay the naira price shown.`
                          : "Choose the option you want."}
                      </p>
                    </div>
                  </div>

                  {loadingItems ? (
                    <div className="flex items-center justify-center py-7 text-xs text-gray-500">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading options...
                    </div>
                  ) : items.length ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                      {items.filter((i) => !isVariable(i)).map(renderPlan)}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-gray-50 p-4 text-center text-xs text-gray-500">
                      No options available.
                    </div>
                  )}

                  {isGiftCard &&
                    clean(selectedBiller?.redeemInstruction?.concise) && (
                      <div className="mt-3 rounded-xl bg-blue-50 p-3 text-[11px] leading-relaxed text-blue-900">
                        <span className="font-bold">How to redeem: </span>
                        {clean(selectedBiller?.redeemInstruction?.concise)}
                      </div>
                    )}
                </section>
              )}

              {isGiftCard && selectedBillerCode && (
                <section className="rounded-2xl border bg-white p-3 shadow-sm sm:p-4">
                  <Label htmlFor="gift-card-quantity" className="text-xs font-bold text-gray-900">Quantity</Label>
                  <Input
                    id="gift-card-quantity"
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    inputMode="numeric"
                    value={quantity}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setQuantity(Number.isFinite(next) ? Math.trunc(next) : 1);
                    }}
                    className="mt-2 h-10 rounded-xl text-sm"
                    disabled={!!processingSession || verifyingPin}
                  />
                  <p className="mt-1.5 text-[10px] text-gray-500">Allowed range: 1 to 100 cards.</p>
                </section>
              )}

              {canEnterAmount && ((isElectricity && verified) || isAirtime || isInternetAmount) && (
                <section className={`rounded-2xl border bg-white p-3 shadow-sm sm:p-4 ${isAirtime || isElectricity ? "rounded-3xl border-violet-100 p-4 shadow-[0_8px_28px_rgba(76,29,149,0.06)] sm:p-5" : ""}`}>
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-xs font-bold text-gray-900">Select amount</h2>
                      <p className="mt-0.5 text-[11px] text-gray-500">Choose an amount or enter your own.</p>
                    </div>
                  </div>

                  <div className={`grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-8 ${isAirtime ? "grid-cols-3 sm:grid-cols-4" : ""}`}>
                    {(isAirtime ? AIRTIME_AMOUNTS : BILL_AMOUNTS).map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          setAmount(String(value));
                          setCustomAmount(false);
                        }}
                        className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                          amount === String(value) && !customAmount
                            ? "border-[#6D28D9] bg-violet-50 text-[#4C1D95] ring-1 ring-[#6D28D9]/20"
                            : "border-gray-200 bg-white text-gray-700 hover:border-violet-300"
                        }`}
                      >
                        {naira(value)}
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() => {
                        setCustomAmount(true);
                        setAmount("");
                      }}
                      className={`rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                        customAmount
                          ? "border-[#6D28D9] bg-violet-50 text-[#4C1D95] ring-1 ring-[#6D28D9]/20"
                          : "border-gray-200 bg-white text-gray-700 hover:border-violet-300"
                      }`}
                    >
                      Custom
                    </button>
                  </div>

                  {customAmount && (
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="Enter amount"
                      className="mt-3 h-10 rounded-xl text-sm"
                    />
                  )}
                </section>
              )}

              {error && (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {error}
                </div>
              )}

              <section className={`rounded-2xl border bg-white p-3 shadow-sm sm:p-4 ${isAirtime || isElectricity ? "rounded-3xl border-violet-100 p-4 shadow-[0_8px_28px_rgba(76,29,149,0.06)] sm:p-5" : ""}`}>
                {hasAmount && (
                  <div className="mb-3 flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2.5">
                    <span className="text-xs text-gray-500">Amount</span>
                    <span className="text-sm font-extrabold text-[#082A63]">{naira(customerPayAmount)}</span>
                  </div>
                )}
                <Button
                  className={`iyanjupay-service-primary h-11 w-full rounded-xl text-sm font-bold text-white shadow-sm hover:brightness-105 ${isAirtime || isElectricity ? "h-12 bg-gradient-to-r from-[#6D28D9] to-[#4F46E5]" : "bg-gradient-to-r from-[#082A63] via-[#1554B8] to-[#2563EB]"}`}
                  onClick={() => void startPurchase()}
                  disabled={!canPurchase || checkingPaymentPin}
                >
                  {checkingPaymentPin ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Checking Payment PIN...
                    </>
                  ) : isAirtime ? (
                    "Buy Airtime"
                  ) : isElectricity ? (
                    "Pay Electricity Bill"
                  ) : isInternetAmount ? (
                    "Buy Internet Service"
                  ) : isPinService ? (
                    "Generate PINs"
                  ) : isGiftCard ? (
                    "Buy Gift Card"
                  ) : (
                    `Continue${hasAmount ? ` to Pay ${naira(customerPayAmount)}` : ""}`
                  )}
                </Button>
                <p className="mt-2 text-center text-[10px] text-gray-500">
                  Biometric authentication is used when enabled; otherwise your Payment PIN is required.
                </p>
              </section>
                </>
              ) : (
                <section className="rounded-2xl border border-dashed bg-white p-8 text-center shadow-sm">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-500">
                    <Clock3 className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 text-base font-bold text-gray-900">Sell Gift Card</h2>
                  <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">
                    Selling gift cards is coming soon. This service will be enabled when the required selling service is ready.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-5 h-11 rounded-xl font-bold"
                    onClick={() => {
                      setGiftCardMode("buy");
                      setError("");
                      void loadBillers();
                    }}
                  >
                    Buy Gift Card
                  </Button>
                </section>
              )}
            </>
          )}
        </main>
      </div>

      {/*
       * ======================================================
       * CREATE PAYMENT PIN DIALOG
       * Shown when the user tries to pay but has no PIN yet.
       * ======================================================
       */}
      <Dialog
        open={createPinOpen}
        onOpenChange={(open) => {
          if (!open && !creatingPin) {
            handleCreatePinCancel();
          }
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          onInteractOutside={(event) => {
            if (creatingPin) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={(event) => {
            if (creatingPin) {
              event.preventDefault();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-green-600" />
              Create Payment PIN
            </DialogTitle>

            <DialogDescription>
              You need a 4-digit Payment PIN before you can pay for services.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-lg border p-3">
              <p className="text-sm">
                Your Payment PIN is used to authorize transactions securely. Do not share it with anyone.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="svcNewPin">
                Create 4-digit PIN
              </Label>

              <Input
                id="svcNewPin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={4}
                autoFocus
                value={newPin}
                onChange={(e) => {
                  setNewPin(
                    e.target.value
                      .replace(/\D/g, "")
                      .slice(0, 4)
                  );

                  if (createPinError) {
                    setCreatePinError("");
                  }
                }}
                placeholder="••••"
                disabled={creatingPin}
                className="text-center text-2xl tracking-[0.5em]"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="svcConfirmPin">
                Confirm Payment PIN
              </Label>

              <Input
                id="svcConfirmPin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={4}
                value={confirmPin}
                onChange={(e) => {
                  setConfirmPin(
                    e.target.value
                      .replace(/\D/g, "")
                      .slice(0, 4)
                  );

                  if (createPinError) {
                    setCreatePinError("");
                  }
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !creatingPin
                  ) {
                    e.preventDefault();
                    void handleCreatePin();
                  }
                }}
                placeholder="••••"
                disabled={creatingPin}
                className="text-center text-2xl tracking-[0.5em]"
              />
            </div>

            {createPinError && (
              <div
                className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                role="alert"
              >
                {createPinError}
              </div>
            )}
          </div>

          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={handleCreatePinCancel}
              disabled={creatingPin}
            >
              Cancel
            </Button>

            <Button
              type="button"
              className="flex-1 bg-violet-600 text-white hover:bg-violet-700"
              onClick={() => void handleCreatePin()}
              disabled={
                creatingPin ||
                newPin.length !== 4 ||
                confirmPin.length !== 4
              }
            >
              {creatingPin ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating...
                </>
              ) : (
                "Create PIN"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}


/**
 * The shared service entry point. Savings is a first-party wallet feature
 * hosted by this page flow, not a Topupmate bill-payment service. Keep it
 * outside the bill-payment component so its provider effects never execute.
 */
export default function ServicePayment(props: ServicePaymentProps) {
  if (props.service?.type === "savings") {
    return <SavingsPage onBack={props.onBack} onWalletChanged={props.onWalletChanged} />;
  }

  return <ServicePaymentBillFlow {...props} />;
}
