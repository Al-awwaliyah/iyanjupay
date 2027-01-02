
export type WhatsAppService =
  | "send-money"
  | "airtime"
  | "data"
  | "electricity"
  | "cable"
  | "education"
  | "recharge-card";

export interface WhatsAppPlatformSettings {
  is_enabled: boolean;
  service_controls: Record<WhatsAppService, boolean>;
  transaction_limits: {
    per_transaction: number | null;
    daily: number | null;
  };
  updated_at?: string | null;
  updated_by?: string | null;
}

const REQUIRED_SERVICES: WhatsAppService[] = [
  "send-money",
  "airtime",
  "data",
  "electricity",
  "cable",
  "education",
  "recharge-card",
];

export async function getWhatsAppPlatformSettings(
  admin: any,
): Promise<WhatsAppPlatformSettings> {
  const { data, error } = await admin
    .from("whatsapp_platform_settings")
    .select(
      "is_enabled, service_controls, transaction_limits, updated_at, updated_by",
    )
    .eq("id", true)
    .maybeSingle();

  if (error || !data) {
    console.error(
      "WhatsApp platform settings lookup failed:",
      error?.message ?? "Settings row not found",
    );

    // Fail closed: never allow WhatsApp operations when
    // the platform configuration cannot be verified.
    throw new Error(
      "WhatsApp Banking is temporarily unavailable. Please try again later.",
    );
  }

  if (
    typeof data.is_enabled !== "boolean" ||
    !data.service_controls ||
    typeof data.service_controls !== "object" ||
    Array.isArray(data.service_controls)
  ) {
    throw new Error(
      "WhatsApp Banking configuration is invalid. Please contact support.",
    );
  }

  for (const service of REQUIRED_SERVICES) {
    if (typeof data.service_controls[service] !== "boolean") {
      throw new Error(
        "WhatsApp Banking configuration is incomplete. Please contact support.",
      );
    }
  }

  const limits = data.transaction_limits;

  if (
    !limits ||
    typeof limits !== "object" ||
    Array.isArray(limits)
  ) {
    throw new Error(
      "WhatsApp Banking limits configuration is invalid.",
    );
  }

  return {
    is_enabled: data.is_enabled,
    service_controls: data.service_controls,
    transaction_limits: {
      per_transaction: limits.per_transaction ?? null,
      daily: limits.daily ?? null,
    },
    updated_at: data.updated_at ?? null,
    updated_by: data.updated_by ?? null,
  };
}

export async function assertWhatsAppServiceEnabled(
  admin: any,
  service: WhatsAppService,
): Promise<WhatsAppPlatformSettings> {
  const settings = await getWhatsAppPlatformSettings(admin);

  if (!settings.is_enabled) {
    throw new Error(
      "WhatsApp Banking is temporarily disabled. Please use the IyanjuPay app or try again later.",
    );
  }

  if (!settings.service_controls[service]) {
    throw new Error(
      "This WhatsApp Banking service is temporarily unavailable.",
    );
  }

  return settings;
}
