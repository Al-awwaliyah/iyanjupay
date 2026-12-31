
import { getSafeErrorMessage, getFunctionErrorMessage, sanitizeMessage } from "@/lib/errorHandling";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Banknote,
  ArrowLeft,
  CreditCard,
  Eye,
  EyeOff,
  Gift,
  GraduationCap,
  Headphones,
  History,
  Home,
  Loader2,
  LogOut,
  Plus,
  PiggyBank,
  QrCode,
  Receipt,
  Radio,
  Send,
  Shield,
  Smartphone,
  User,
  Wifi,
  Zap,
  Check,
  Bell,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import ServiceCard from "./services/ServiceCard";
import FundWalletModal from "./modals/FundWalletModal";
import ServicePayment from "@/pages/ServicePayment";
import QRCodeModal from "./modals/QRCodeModal";
import WhatsAppFloat from "./WhatsAppFloat";
import SupportChat from "./support/SupportChat";
import SendMoneyPage from "@/pages/SendMoney";

import ProfilePage from "./profile/ProfilePage";
import TransactionHistory from "./transactions/TransactionHistory";
import RewardsPage from "./rewards/RewardsPage";
import CardsPage from "./cards/CardsPage";
import SavingsPage from "@/pages/Savings";
import MePage from "./me/MePage";

import CustomerServicePage from "./me/CustomerServicePage";
import SupportPage from "./me/SupportPage";
import TransactionLimitPage from "./me/TransactionLimitPage";
import PaymentPinPage from "./me/PaymentPinPage";
import DisputesPage from "./disputes/UserDisputesPage";

import { useAuth } from "@/hooks/useAuth";
import { useWallet } from "@/hooks/useWallet";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { THEME_OPTIONS, useTheme } from "@/components/theme/ThemeProvider";
import NotificationCenter from "@/components/notifications/NotificationCenter";
import AnnouncementBanner from "@/components/notifications/AnnouncementBanner";
import SecuritySettingsPage from "@/components/security/SecuritySettingsPage";
import WhatsAppBankingPage from "@/components/whatsapp/WhatsAppBankingPage";
import { useCustomerAppSettings } from "@/hooks/useCustomerAppSettings";

/*
 * ============================================================
 * SERVICE TYPES
 * ============================================================
 */

type BillService =
  | "airtime"
  | "data"
  | "electricity"
  | "cable"
  | "education"
  | "recharge-card"
  | "airtime-card"
  | "data-card"
  | "internet"
  | "airtime-cash"
  | "gift-card"
  | "Store"
  | "esim"
  | "savings";

type CurrentPage =
  | "home"
  | "rewards"
  | "cards"
  | "savings"
  | "me"
  | "profile"
  | "history"
  | "customer-service"
  | "support"
  | "transaction-limit"
  | "payment-pin"
  | "disputes"
  | "send-money"
  | "service-payment"
  | "security"
  | "whatsapp-banking";

type SelectedService = {
  title: string;
  type: BillService;
};

type TransactionStats = {
  monthlySpent: number;
  monthlyTransactions: number;
  successRate: number;
};

type DashboardTransaction = {
  id: string;
  amount: number | string;
  transaction_type: string;
  status: string;
  category: string | null;
  description: string | null;
  metadata: Record<string, any> | null;
  created_at: string;
};

/*
 * ============================================================
 * SUPPORTED SERVICES
 * ============================================================
 */

const SUPPORTED_BILL_SERVICES: BillService[] = [
  "airtime",
  "data",
  "cable",
  "electricity",
  "education",
  "recharge-card",
  "gift-card",
  "internet",
];

const COMING_SOON_SERVICES: BillService[] = [
  "airtime-cash",
  "Store",
  "esim",
];

/*
 * ============================================================
 * TRANSACTION HELPERS
 * ============================================================
 */

const SUCCESS_STATUSES = new Set([
  "success",
  "successful",
  "completed",
  "complete",
  "succeeded",
]);

const FAILED_STATUSES = new Set([
  "failed",
  "failure",
  "declined",
  "rejected",
  "cancelled",
  "canceled",
  "reversed",
]);

const MONEY_OUT_TYPES = new Set([
  "debit",
  "transfer",
  "bank_transfer",
  "bank-transfer",
  "bill_payment",
  "bill-payment",
  "airtime",
  "data",
  "electricity",
  "cable",
  "internet",
  "payment",
  "withdrawal",
  "withdraw",
  "payout",
  "service_payment",
  "service-payment",
  "airtime_card",
  "airtime-card",
  "data_card",
  "data-card",
]);

const normalizeText = (
  value: unknown
): string => {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
};

const isSuccessfulTransaction = (
  transaction: DashboardTransaction
): boolean => {
  return SUCCESS_STATUSES.has(
    normalizeText(transaction.status)
  );
};

const isFailedTransaction = (
  transaction: DashboardTransaction
): boolean => {
  return FAILED_STATUSES.has(
    normalizeText(transaction.status)
  );
};

const isMoneyOutTransaction = (
  transaction: DashboardTransaction
): boolean => {
  const type = normalizeText(
    transaction.transaction_type
  );

  const category = normalizeText(
    transaction.category
  );

  const description = normalizeText(
    transaction.description
  );

  const metadata =
    transaction.metadata ?? {};

  const metadataDirection =
    normalizeText(
      metadata?.direction
    );

  const metadataType =
    normalizeText(
      metadata?.type
    );

  const metadataTransactionType =
    normalizeText(
      metadata?.transaction_type
    );

  if (
    type === "credit" ||
    type === "funding" ||
    type === "deposit" ||
    type === "wallet_funding" ||
    type === "wallet-funding" ||
    category === "funding" ||
    category === "deposit" ||
    metadataDirection === "credit" ||
    metadataDirection === "in"
  ) {
    return false;
  }

  if (
    type === "debit" ||
    metadataDirection === "debit" ||
    metadataDirection === "out" ||
    metadataDirection === "outgoing"
  ) {
    return true;
  }

  if (
    MONEY_OUT_TYPES.has(type) ||
    MONEY_OUT_TYPES.has(category) ||
    MONEY_OUT_TYPES.has(metadataType) ||
    MONEY_OUT_TYPES.has(
      metadataTransactionType
    )
  ) {
    return true;
  }

  const moneyOutWords = [
    "transfer",
    "airtime",
    "data",
    "electricity",
    "cable",
    "internet",
    "payment",
    "withdraw",
    "payout",
    "debit",
    "service",
  ];

  return moneyOutWords.some(
    (word) =>
      description.includes(word)
  );
};

/*
 * ============================================================
 * TIME-BASED GREETING
 * ============================================================
 */

const getTimeBasedGreeting = (): string => {
  const hour = new Date().getHours();

  if (hour >= 5 && hour < 12) {
    return "Good morning,";
  }

  if (hour >= 12 && hour < 17) {
    return "Good afternoon,";
  }

  return "Good evening,";
};

/*
 * ============================================================
 * DASHBOARD
 * ============================================================
 */

export type DashboardInspectionPayload = {
  session: {
    id: string;
    target_user_id: string;
    started_at: string;
    expires_at: string;
    read_only: true;
  };
  user: {
    id: string;
    email: string | null;
    created_at?: string | null;
    user_metadata: Record<string, unknown>;
  };
  wallet: {
    id: string;
    wallet_id: string;
    balance: number | string;
    virtual_account_number: string;
  } | null;
  transactions: DashboardTransaction[];
  profile?: {
    full_name?: string | null;
    phone_number?: string | null;
    nickname?: string | null;
    gender?: string | null;
    date_of_birth?: string | null;
    email?: string | null;
    address?: string | null;
    kyc_level?: number;
    kyc_status?: string;
    bvn_verified?: boolean;
  } | null;
  cards?: Array<{
    id: string;
    masked_pan?: string | null;
    last4?: string | null;
    card_type?: string | null;
    currency?: string | null;
    name_on_card?: string | null;
    expiry_month?: string | null;
    expiry_year?: string | null;
    status?: string | null;
    amount_funded?: number | string;
    provider?: string | null;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    is_read: boolean;
    created_at: string;
  }>;
  announcement: {
    id: string;
    title: string;
    message: string;
    created_at: string;
    metadata?: { expires_at?: string | null } | null;
  } | null;
};

const InspectionReadOnlyPage = ({
  page,
  data,
  onBack,
  onNavigate,
}: {
  page: CurrentPage;
  data: DashboardInspectionPayload;
  onBack: () => void;
  onNavigate: (page: CurrentPage) => void;
}) => {
  const profile = data.profile;
  const name = String(profile?.full_name || profile?.nickname || data.user.user_metadata?.full_name || data.user.email || data.user.id);
  const money = (value: number | string | null | undefined) => `₦${Number(value ?? 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const label = ({ profile: "Profile", history: "Transaction History", cards: "Virtual Cards", rewards: "Rewards", me: "Me", "customer-service": "Customer Service", support: "Support", "transaction-limit": "Transaction Limit", "payment-pin": "Payment PIN", disputes: "Disputes", security: "Security & Notifications" } as Record<string, string>)[page] || "Customer Account";

  return <div className="iyanjupay-dashboard min-h-screen bg-background px-4 py-6 pb-24 text-foreground sm:px-6">
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center gap-3"><Button variant="ghost" onClick={onBack} className="rounded-xl"><ArrowLeft className="mr-2 h-4 w-4"/>Back</Button><div><h1 className="text-2xl font-bold">{label}</h1><p className="text-xs text-muted-foreground">Read-only inspection · {name}</p></div></div>
      {page === "profile" && <Card><CardContent className="grid gap-4 p-5 sm:grid-cols-2">{([["Full name", profile?.full_name || data.user.user_metadata?.full_name || "Not provided"], ["Email", profile?.email || data.user.email || "Not provided"], ["Phone", profile?.phone_number || "Not provided"], ["Nickname", profile?.nickname || "Not provided"], ["Gender", profile?.gender || "Not provided"], ["Date of birth", profile?.date_of_birth || "Not provided"], ["Address", profile?.address || "Not provided"], ["KYC level", String(profile?.kyc_level ?? "Unknown")], ["KYC status", profile?.kyc_status || "Unknown"], ["BVN verified", profile?.bvn_verified ? "Yes" : "No / unavailable"]] as Array<[string, string]>).map(([k,v])=><div key={k} className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">{k}</p><p className="mt-1 break-words text-sm font-medium">{String(v)}</p></div>)}</CardContent></Card>}
      {page === "history" && <Card><CardHeader><CardTitle>Customer transactions</CardTitle></CardHeader><CardContent className="space-y-3">{data.transactions.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No transactions were returned for this customer.</p> : data.transactions.map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-3 border-b pb-3 last:border-0"><div className="min-w-0"><p className="font-medium">{t.description || t.category || t.transaction_type || "Transaction"}</p><p className="text-xs text-muted-foreground">{new Date(t.created_at).toLocaleString("en-NG")} · {t.status}</p></div><p className="font-semibold tabular-nums">{money(t.amount)}</p></div>)}</CardContent></Card>}
      {page === "cards" && <Card><CardHeader><CardTitle>Customer virtual cards</CardTitle></CardHeader><CardContent className="space-y-3">{!data.cards?.length ? <p className="py-8 text-center text-sm text-muted-foreground">No virtual cards were returned for this customer.</p> : data.cards.map(card=><div key={card.id} className="rounded-2xl border p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{card.card_type || "Virtual card"}</p><p className="mt-1 font-mono">{card.masked_pan || `•••• ${card.last4 || "••••"}`}</p><p className="mt-1 text-xs text-muted-foreground">{card.name_on_card || "IyanjuPay"} · {card.expiry_month || "--"}/{card.expiry_year || "--"}</p></div><span className="rounded-full border px-2 py-1 text-xs">{card.status || "Unknown"}</span></div><p className="mt-3 text-sm text-muted-foreground">Amount funded: {money(card.amount_funded)} {card.currency || "NGN"}</p></div>)}</CardContent></Card>}
      {page === "me" && <><Card><CardContent className="space-y-2 p-5"><p className="text-lg font-semibold">{name}</p><p className="text-sm text-muted-foreground">{data.user.email || "Email unavailable"}</p><p className="break-all text-xs text-muted-foreground">Auth user ID: {data.user.id}</p><p className="pt-2 text-xs text-muted-foreground">Account settings and security actions are disabled during inspection.</p></CardContent></Card><div className="grid gap-2 sm:grid-cols-2">{([["Profile","profile"],["Transaction History","history"],["Virtual Cards","cards"],["Rewards","rewards"],["Disputes","disputes"],["Security & Notifications","security"],["Transaction Limit","transaction-limit"],["Payment PIN","payment-pin"],["Support","support"],["Customer Service","customer-service"]] as Array<[string, CurrentPage]>).map(([title,target])=><Button key={target} variant="outline" className="justify-start" onClick={()=>onNavigate(target)}>{title}<span className="ml-auto text-xs text-muted-foreground">View only</span></Button>)}</div></>}
      {page === "rewards" && <Card><CardContent className="p-6 text-center"><Gift className="mx-auto mb-3 h-8 w-8 text-muted-foreground"/><h2 className="font-semibold">Rewards overview</h2><p className="mt-2 text-sm text-muted-foreground">Referral and reward records are not included in the current secure inspection payload. They are intentionally not fetched using the administrator's account.</p></CardContent></Card>}
      {!(["profile","history","cards","me","rewards"] as CurrentPage[]).includes(page) && <Card><CardContent className="p-6 text-center"><Shield className="mx-auto mb-3 h-8 w-8 text-muted-foreground"/><h2 className="font-semibold">Read-only page unavailable</h2><p className="mt-2 text-sm text-muted-foreground">This page uses account-specific services that have not yet been connected to the secure inspection data source. It is blocked here so your administrator account is never shown in place of the customer.</p></CardContent></Card>}
    </div>
  </div>;
};

const Dashboard = ({
  inspectionData,
}: {
  inspectionData?: DashboardInspectionPayload;
} = {}) => {
  const {
    user: authenticatedUser,
    loading: authLoading,
    signOut,
  } = useAuth();

  // Inspection renders the real customer Dashboard component with a read-only
  // data payload. It never changes the Supabase Auth session.
  const isInspection = Boolean(inspectionData);
  const user = useMemo(
    () => inspectionData
      ? ({
          id: inspectionData.user.id,
          email: inspectionData.user.email,
          user_metadata: inspectionData.user.user_metadata,
        } as NonNullable<typeof authenticatedUser>)
      : authenticatedUser,
    [inspectionData, authenticatedUser],
  );
  const dashboardRootRef = useRef<HTMLDivElement | null>(null);

  const { toast } = useToast();

  const {
    maintenanceMode,
    showMaintenanceBanner,
    maintenanceReason,
    allowTransfers,
    allowWalletFunding,
    allowBillPayments,
  } = useCustomerAppSettings();

  /*
   * ============================================================
   * PAGE
   * ============================================================
   */

  const [currentPage, setCurrentPage] =
    useState<CurrentPage>("home");

  useEffect(() => {
    if (isInspection) setCurrentPage("home");
  }, [isInspection]);

  /*
   * ============================================================
   * WALLET
   * ============================================================
   */

  const {
    wallet: authenticatedWallet,
    loading: authenticatedWalletLoading,
    refreshWallet,
  } = useWallet(user?.id, !isInspection);

  const wallet = isInspection
    ? inspectionData?.wallet ?? null
    : authenticatedWallet;
  const walletLoading = isInspection
    ? false
    : authenticatedWalletLoading;

  /*
   * ============================================================
   * MODALS
   * ============================================================
   */

  const [fundModalOpen, setFundModalOpen] =
    useState(false);

  const [qrModalOpen, setQrModalOpen] =
    useState(false);

  const [
    supportChatOpen,
    setSupportChatOpen,
  ] = useState(false);

  const [selectedService, setSelectedService] =
    useState<SelectedService | null>(null);

  const [showBalance, setShowBalance] =
    useState(true);

  const [showAllServices, setShowAllServices] =
    useState(false);

  /*
   * ============================================================
   * DASHBOARD APPEARANCE
   * ============================================================
   * light = clean light appearance
   * blue  = blue IyanjuPay appearance
   * dark  = dark appearance
   *
   * Dashboard remains the single source of truth.
   */

  const { theme: dashboardTheme, setTheme: setDashboardTheme } = useTheme();

  const [appearanceOpen, setAppearanceOpen] = useState(false);

  const ActiveAppearanceIcon =
    THEME_OPTIONS.find((option) => option.value === dashboardTheme)?.icon ??
    THEME_OPTIONS[0].icon;


  /*
   * ============================================================
   * STATS
   * ============================================================
   */

  const [stats, setStats] =
    useState<TransactionStats>({
      monthlySpent: 0,
      monthlyTransactions: 0,
      successRate: 100,
    });

  const [statsLoading, setStatsLoading] =
    useState(true);

  /*
   * ============================================================
   * AUTH REDIRECT
   * ============================================================
   */

  useEffect(() => {
    if (authLoading) {
      return;
    }

    if (!user) {
      window.location.replace("/");
    }
  }, [
    authLoading,
    user,
  ]);

  /*
   * ============================================================
   * EDGE FUNCTION ERROR
   * ============================================================
   */

  const extractFunctionError =
    async (
      error: any,
      fallback =
        "Unable to process your request."
    ): Promise<string> =>
      getFunctionErrorMessage(error, fallback);

  /*
   * ============================================================
   * DASHBOARD STATISTICS
   * ============================================================
   */

  const loadDashboardStats =
    useCallback(async () => {
      if (!user?.id) {
        setStats({
          monthlySpent: 0,
          monthlyTransactions: 0,
          successRate: 100,
        });

        setStatsLoading(false);

        return;
      }

      try {
        setStatsLoading(true);

        let transactions: DashboardTransaction[];

        if (inspectionData) {
          transactions = inspectionData.transactions ?? [];
        } else {
          const { data, error } = await supabase
            .from("transactions")
            .select(`id, amount, transaction_type, status, category, description, metadata, created_at`)
            .eq("user_id", user.id)
            .order("created_at", { ascending: false });

          if (error) throw error;
          transactions = (data ?? []) as DashboardTransaction[];
        }

        const now = new Date();

        const monthStart =
          new Date(
            now.getFullYear(),
            now.getMonth(),
            1,
            0,
            0,
            0,
            0
          );

        const monthEnd =
          new Date(
            now.getFullYear(),
            now.getMonth() + 1,
            1,
            0,
            0,
            0,
            0
          );

        const monthlyTransactions =
          transactions.filter(
            (transaction) => {
              const createdAt =
                new Date(
                  transaction.created_at
                );

              return (
                createdAt >=
                  monthStart &&
                createdAt < monthEnd
              );
            }
          );

        const monthlySpent =
          monthlyTransactions
            .filter(
              (transaction) =>
                isSuccessfulTransaction(
                  transaction
                ) &&
                isMoneyOutTransaction(
                  transaction
                )
            )
            .reduce(
              (
                total,
                transaction
              ) => {
                const amount =
                  Number(
                    transaction.amount
                  );

                if (
                  !Number.isFinite(
                    amount
                  )
                ) {
                  return total;
                }

                return (
                  total + amount
                );
              },
              0
            );

        const successfulCount =
          transactions.filter(
            isSuccessfulTransaction
          ).length;

        const failedCount =
          transactions.filter(
            isFailedTransaction
          ).length;

        const terminalTransactions =
          successfulCount +
          failedCount;

        const successRate =
          terminalTransactions ===
          0
            ? 100
            : Math.round(
                (successfulCount /
                  terminalTransactions) *
                  100
              );

        setStats({
          monthlySpent,
          monthlyTransactions:
            monthlyTransactions.length,
          successRate,
        });
      } catch (error) {
        console.error(
          "Dashboard statistics error:",
          error
        );

        setStats({
          monthlySpent: 0,
          monthlyTransactions: 0,
          successRate: 0,
        });
      } finally {
        setStatsLoading(false);
      }
    }, [user?.id, inspectionData]);

  useEffect(() => {
    if (
      authLoading ||
      !user
    ) {
      return;
    }

    void loadDashboardStats();
  }, [
    authLoading,
    user,
    loadDashboardStats,
  ]);

  /*
   * ============================================================
   * REALTIME TRANSACTIONS
   * ============================================================
   */

  useEffect(() => {
    if (isInspection || !user?.id) {
      return;
    }

    const channel =
      supabase
        .channel(
          `dashboard-transactions-${user.id}`
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "transactions",
            filter: `user_id=eq.${user.id}`,
          },
          () => {
            void loadDashboardStats();
          }
        )
        .subscribe();

    return () => {
      void supabase.removeChannel(
        channel
      );
    };
  }, [
    user?.id,
    loadDashboardStats,
    isInspection,
  ]);

  /*
   * ============================================================
   * WALLET BOOTSTRAP
   * ============================================================
   */

  useEffect(() => {
    if (isInspection || !user?.id) {
      return;
    }

    let cancelled = false;

    const bootstrapWallet =
      async () => {
        try {
          const {
            data,
            error,
          } =
            await supabase.functions.invoke(
              "wallet-bootstrap",
              {
                body: {},
              }
            );

          if (cancelled) {
            return;
          }

          if (error) {
            console.error(
              "Wallet bootstrap error:",
              error
            );

            return;
          }

          console.log(
            "Wallet bootstrap:",
            data
          );

          await refreshWallet();

          await loadDashboardStats();
        } catch (error) {
          if (cancelled) {
            return;
          }

          console.error(
            "Wallet bootstrap failed:",
            error
          );
        }
      };

    void bootstrapWallet();

    return () => {
      cancelled = true;
    };
  }, [
    user?.id,
    refreshWallet,
    loadDashboardStats,
    isInspection,
  ]);

  /*
   * ============================================================
   * SERVICES
   * ============================================================
   */

  const services = [
    { title: "Buy Airtime", description: "", icon: Smartphone, color: "bg-blue-500", type: "airtime" as BillService, available: true },
    { title: "Buy Data", description: "", icon: Wifi, color: "bg-purple-500", type: "data" as BillService, available: true },
    { title: "Cable TV", description: "", icon: CreditCard, color: "bg-red-500", type: "cable" as BillService, available: true },
    { title: "Electricity", description: "", icon: Zap, color: "bg-yellow-500", type: "electricity" as BillService, available: true },
    { title: "Education", description: "", icon: GraduationCap, color: "bg-orange-500", type: "education" as BillService, available: true },
    { title: "Recharge PIN", description: "", icon: Receipt, color: "bg-slate-500", type: "recharge-card" as BillService, available: true },
    { title: "Airtime to Cash", description: "", icon: Banknote, color: "bg-emerald-500", type: "airtime-cash" as BillService, available: false },
    { title: "Gift Cards", description: "", icon: Gift, color: "bg-pink-500", type: "gift-card" as BillService, available: true },
    { title: "Internet Service", description: "", icon: Wifi, color: "bg-indigo-500", type: "internet" as BillService, available: true },
    { title: "Tech Store", description: "Phones, laptops, gadgets & hardware", icon: Smartphone, color: "bg-cyan-500", type: "tech-store" as BillService, available: false },
    { title: "Internet eSIM", description: "International eSIM & travel data", icon: Wifi, color: "bg-sky-500", type: "esim" as BillService, available: false },
    { title: "Savings", description: "", icon: PiggyBank, color: "bg-pink-500", type: "savings" as BillService, available: true },
  ];

  /*
   * ============================================================
   * SERVICE CLICK
   * ============================================================
   */

  const handleServiceClick = (
    service: (typeof services)[number]
  ) => {
    // Savings uses the existing ServicePayment flow, but never calls Topupmate
    // and remains available independently of the bill-payments setting.
    if (service.type === "savings") {
      if (isInspection) {
        toast({ title: "Read-only customer view", description: "Savings cannot be managed while viewing a customer account." });
        return;
      }
      setSelectedService({ title: service.title, type: service.type });
      setCurrentPage("service-payment");
      return;
    }

    if (!allowBillPayments) {
      toast({
        title: "Bill payments temporarily unavailable",
        description: "Airtime, data and other service payments have been disabled by IyanjuPay administration.",
      });
      return;
    }

    if (
      COMING_SOON_SERVICES.includes(
        service.type
      )
    ) {
      toast({
        title: "Coming soon",
        description:
          `${service.title} is not yet available.`,
      });

      return;
    }

    if (
      !service.available ||
      !SUPPORTED_BILL_SERVICES.includes(
        service.type
      )
    ) {
      toast({
        title:
          "Service unavailable",
        description:
          `${service.title} is not currently available.`,
        variant:
          "destructive",
      });

      return;
    }

    setSelectedService({
      title: service.title,
      type: service.type,
    });

    setCurrentPage("service-payment");
  };

  /*
   * ============================================================
   * SERVICE PURCHASE
   * ============================================================
   *
   * All VTU/service purchases are routed through the secure
   * ClubKonnect Edge Function. The provider remains server-side.
   *
   * The frontend does NOT debit the wallet and does NOT decide
   * whether a transaction is successful. The Edge Function owns
   * wallet debit, provider processing, transaction recording and
   * refund/pending handling.
   */

  const handlePurchase = async (
    amount: number,
    details: Record<string, any>
  ): Promise<any> => {
    if (isInspection) {
      throw new Error("Customer dashboard inspection is read-only.");
    }
    if (!user) {
      throw new Error(
        "Authentication required. Please log in again."
      );
    }

    if (!selectedService) {
      throw new Error(
        "Please select a service."
      );
    }

    const service =
      selectedService.type;

    if (
      !SUPPORTED_BILL_SERVICES.includes(
        service
      )
    ) {
      throw new Error(
        `${selectedService.title} is not currently available.`
      );
    }

    if (
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      throw new Error(
        "Please enter a valid payment amount."
      );
    }

    const paymentDetails: Record<string, any> = {
      ...details,
      service,
      amount,
      country:
        String(
          details?.country ?? "NG"
        )
          .trim()
          .toUpperCase() || "NG",
    };

    try {
      const {
        data,
        error,
      } =
        await supabase.functions.invoke(
          "topupmate-services",
          {
            body: {
              action: "purchase",
              service,
              amount,
              country:
                paymentDetails.country,

              // Generic/customer details
              customer:
                paymentDetails.customer,

              // Catalogue selections
              biller_code:
                paymentDetails.biller_code,
              network_code:
                paymentDetails.network_code,
              item_code:
                paymentDetails.item_code,
              product_code:
                paymentDetails.product_code,
              variation_code:
                paymentDetails.variation_code,

              // Electricity
              meter_type:
                paymentDetails.meter_type,
              meter_number:
                paymentDetails.meter_number,
              meter_no:
                paymentDetails.meter_no,

              // Cable
              smartcard_no:
                paymentDetails.smartcard_no,
              smartcard_number:
                paymentDetails.smartcard_number,

              // Phone/customer identifiers
              phone_no:
                paymentDetails.phone_no,
              phone:
                paymentDetails.phone,
              phoneNumber:
                paymentDetails.phoneNumber,
              mobile_number:
                paymentDetails.mobile_number,
              account_id:
                paymentDetails.account_id,

              // Package/service aliases
              data_plan:
                paymentDetails.data_plan,
              package:
                paymentDetails.package,
              package_code:
                paymentDetails.package_code,
              electric_company:
                paymentDetails.electric_company,
              cable_tv:
                paymentDetails.cable_tv,
              exam_type:
                paymentDetails.exam_type,
              value:
                paymentDetails.value,

              quantity:
                Number(
                  paymentDetails.quantity ??
                    1
                ),

              // Preserve the complete normalized payload
              // for server-side validation/processing.
              details:
                paymentDetails,
            },
          }
        );

      if (error) {
        const message =
          await extractFunctionError(
            error,
            "Unable to process this service payment."
          );

        throw new Error(
          message
        );
      }

      if (
        !data ||
        data.success !== true
      ) {
        throw new Error(
          getSafeErrorMessage(data) ||
            getSafeErrorMessage(data) ||
            data?.provider_message ||
            "Service payment failed."
        );
      }

      await refreshWallet();
      await loadDashboardStats();

      const normalizedStatus = String(data?.status ?? "").trim().toLowerCase();
      if (["success", "successful", "completed", "complete"].includes(normalizedStatus)) {
        toast({
          title: "Payment Successful",
          description:
            sanitizeMessage(data?.message, "") ||
            `${selectedService.title} payment was completed successfully.`,
        });
      }

      return data;
    } catch (error: any) {
      console.error(
        "Service payment failed:",
        error
      );

      throw new Error(
        getSafeErrorMessage(error) ||
          "Unable to complete this service payment."
      );
    }
  };

  /*
   * ============================================================
   * BANK TRANSFER
   * ============================================================
   */

  const handleTransfer = async (
    amount: number,
    details: any
  ) => {
    if (isInspection) {
      toast({ title: "Read-only inspection", description: "Transfers are disabled during customer inspection." });
      return;
    }
    if (!user) {
      toast({
        title:
          "Authentication required",
        description:
          "Please log in again.",
        variant:
          "destructive",
      });

      return;
    }

    if (
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      toast({
        title:
          "Invalid amount",
        description:
          "Please enter a valid transfer amount.",
        variant:
          "destructive",
      });

      return;
    }

    if (
      details?.type ===
        "iyanjupay" ||
      details?.transferType ===
        "iyanjupay" ||
      details?.recipientType ===
        "iyanjupay"
    ) {
      toast({
        title:
          "Transfer routing error",
        description:
          "Please try the IyanjuPay transfer again.",
        variant:
          "destructive",
      });

      return;
    }

    if (
      wallet &&
      amount >
        Number(wallet.balance)
    ) {
      toast({
        title:
          "Insufficient Balance",
        description:
          "Please fund your wallet to continue.",
        variant:
          "destructive",
      });

      return;
    }

    if (
      !details?.accountNumber
    ) {
      toast({
        title:
          "Invalid recipient",
        description:
          "Recipient bank account is missing.",
        variant:
          "destructive",
      });

      return;
    }

    if (!details?.bankCode) {
      toast({
        title:
          "Invalid bank",
        description:
          "Recipient bank code is missing.",
        variant:
          "destructive",
      });

      return;
    }

    if (!details?.recipient) {
      toast({
        title:
          "Invalid recipient",
        description:
          "Verified recipient name is missing.",
        variant:
          "destructive",
      });

      return;
    }

    try {
      const idempotencyKey =
        `transfer_${user.id}_${Date.now()}_${crypto.randomUUID()}`;

      const {
        data,
        error,
      } =
        await supabase.functions.invoke(
          "flutterwave-transfer",
          {
            body: {
              amount,

              account_number:
                details.accountNumber,

              account_bank:
                details.bankCode,

              beneficiary_name:
                details.recipient,

              narration:
                details.narration ||
                "IyanjuPay bank transfer",

              idempotency_key:
                idempotencyKey,
            },
          }
        );

      if (error) {
        const message =
          await extractFunctionError(
            error,
            "Unable to process bank transfer."
          );

        throw new Error(
          message
        );
      }

      if (
        !data ||
        data.success !== true
      ) {
        throw new Error(
          getSafeErrorMessage(data) ||
            getSafeErrorMessage(data) ||
            "Bank transfer failed."
        );
      }

      await refreshWallet();

      await loadDashboardStats();

      const transferStatus = String(data?.status ?? "").trim().toLowerCase();
      if (["success", "successful", "completed", "complete"].includes(transferStatus)) {
        toast({
          title: "Transfer Successful",
          description: `₦${amount.toLocaleString()} sent to ${details.recipient}.`,
        });
      }
    } catch (error: any) {
      console.error(
        "Bank transfer failed:",
        error
      );

      toast({
        title:
          "Transfer Failed",
        description:
          getSafeErrorMessage(error) ||
          "Unable to complete the bank transfer.",
        variant:
          "destructive",
      });
    }
  };

  /*
   * ============================================================
   * AUTH LOADING
   * ============================================================
   */

  if (authLoading) {
    return (
      <>
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <div className="text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white shadow-lg">
              <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
            </div>

            <p className="mt-5 text-sm font-medium text-slate-600">
              Preparing your IyanjuPay account...
            </p>
          </div>
        </div>
      </>
    );
  }

  /*
   * ============================================================
   * NO USER
   * ============================================================
   */

  if (!user) {
    return (
      <>
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
        </div>
      </>
    );
  }

  /*
   * ============================================================
   * BOTTOM NAVIGATION
   *
   * IMPORTANT:
   * This is declared BEFORE the early page returns so it can
   * also be rendered on Rewards, Cards and Me.
   * ============================================================
   */

  const renderBottomNav = (
    page: CurrentPage
  ) => (
    <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-violet-100 bg-white/95 px-3 py-2 shadow-[0_-8px_30px_rgba(42,20,95,0.08)] backdrop-blur-xl">
      <div className="mx-auto max-w-3xl">
        <div className="grid grid-cols-4 gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCurrentPage("home")}
            className={`h-14 rounded-2xl ${page === "home" ? "bg-violet-50 text-violet-700" : "text-slate-500 hover:bg-violet-50"}`}
          >
            <span className="flex flex-col items-center gap-1">
              <Home className="h-5 w-5" />
              <span className="text-[11px] font-semibold">Home</span>
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCurrentPage("cards")}
            className={`h-14 rounded-2xl ${page === "cards" ? "bg-violet-50 text-violet-700" : "text-slate-500 hover:bg-violet-50"}`}
          >
            <span className="flex flex-col items-center gap-1">
              <CreditCard className="h-5 w-5" />
              <span className="text-[11px] font-semibold">Card</span>
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCurrentPage("savings")}
            className={`h-14 rounded-2xl ${page === "savings" ? "bg-violet-50 text-violet-700" : "text-slate-500 hover:bg-violet-50"}`}
          >
            <span className="flex flex-col items-center gap-1">
              <PiggyBank className="h-5 w-5" />
              <span className="text-[11px] font-semibold">Savings</span>
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCurrentPage("me")}
            className={`h-14 rounded-2xl ${page === "me" || page === "profile" ? "bg-violet-50 text-violet-700" : "text-slate-500 hover:bg-violet-50"}`}
          >
            <span className="flex flex-col items-center gap-1">
              <User className="h-5 w-5" />
              <span className="text-[11px] font-semibold">Profile</span>
            </span>
          </Button>
        </div>
      </div>
    </div>
  );

  /*
   * ============================================================
   * SERVICE PAYMENT
   * ============================================================
   */

  if (
    currentPage ===
    "service-payment"
  ) {
    if (isInspection && inspectionData) return <InspectionReadOnlyPage page="service-payment" data={inspectionData} onBack={() => setCurrentPage("home")} onNavigate={setCurrentPage} />;
    return (
      <>
        <ServicePayment
          service={
            selectedService
          }
          onBack={() => {
            setSelectedService(
              null
            );

            setCurrentPage(
              "home"
            );
          }}
          onPurchase={
            handlePurchase
          }
          onWalletChanged={refreshWallet}
          onHistory={() => {
            setSelectedService(
              null
            );

            setCurrentPage(
              "history"
            );
          }}
        />
      </>
    );
  }

  /*
   * ============================================================
   * SEND MONEY
   * ============================================================
   */

  if (
    currentPage ===
    "send-money"
  ) {
    if (isInspection && inspectionData) return <InspectionReadOnlyPage page="send-money" data={inspectionData} onBack={() => setCurrentPage("home")} onNavigate={setCurrentPage} />;
    return (
      <>
        <SendMoneyPage
          onBack={() =>
            setCurrentPage(
              "home"
            )
          }
          walletBalance={Number(
            wallet?.balance ?? 0
          )}
          onTransfer={
            handleTransfer
          }
        />
      </>
    );
  }

  /*
   * ============================================================
   * SAVINGS
   * ============================================================
   */

  if (currentPage === "savings") {
    return (
      <div className="iyanjupay-dashboard min-h-screen">
        <SavingsPage
          onBack={() => setCurrentPage("home")}
          onWalletChanged={refreshWallet}
        />
        {renderBottomNav("savings")}
      </div>
    );
  }

  /*
   * ============================================================
   * PROFILE
   * ============================================================
   */

  if (
    currentPage ===
    "profile"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="profile" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <ProfilePage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  /*
   * ============================================================
   * HISTORY
   * ============================================================
   */

  if (
    currentPage ===
    "history"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="history" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <TransactionHistory onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  /*
   * ============================================================
   * REWARDS
   * ============================================================
   */

  if (
    currentPage ===
    "rewards"
  ) {
    return (
      <>
        <div className="min-h-screen pb-20">
          {isInspection && inspectionData ? <InspectionReadOnlyPage page="rewards" data={inspectionData} onBack={() => setCurrentPage("home")} onNavigate={setCurrentPage} /> : <RewardsPage onBack={() => setCurrentPage("home")} />}

          {renderBottomNav(
            "rewards"
          )}
        </div>
      </>
    );
  }

  /*
   * ============================================================
   * CARDS
   * ============================================================
   */

  if (
    currentPage ===
    "cards"
  ) {
    return (
      <>
        <div className="min-h-screen pb-20">
          {isInspection && inspectionData ? <InspectionReadOnlyPage page="cards" data={inspectionData} onBack={() => setCurrentPage("home")} onNavigate={setCurrentPage} /> : <CardsPage onBack={() => setCurrentPage("home")} />}

          {renderBottomNav(
            "cards"
          )}
        </div>
      </>
    );
  }

  /*
   * ============================================================
   * CUSTOMER SERVICE
   * ============================================================
   */

  if (
    currentPage ===
    "customer-service"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="customer-service" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <CustomerServicePage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  /*
   * ============================================================
   * SUPPORT
   * ============================================================
   */

  if (
    currentPage ===
    "support"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="support" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <SupportPage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  /*
   * ============================================================
   * TRANSACTION LIMIT
   * ============================================================
   */

  if (
    currentPage ===
    "transaction-limit"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="transaction-limit" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <TransactionLimitPage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  /*
   * ============================================================
   * PAYMENT PIN
   * ============================================================
   */

  if (
    currentPage ===
    "payment-pin"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="payment-pin" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <PaymentPinPage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  /*
   * ============================================================
   * DISPUTES
   * ============================================================
   */

  if (
    currentPage ===
    "disputes"
  ) {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="disputes" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <DisputesPage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }

  if (currentPage === "security") {
    return (
      <>
        {isInspection && inspectionData ? <InspectionReadOnlyPage page="security" data={inspectionData} onBack={() => setCurrentPage("me")} onNavigate={setCurrentPage} /> : <SecuritySettingsPage onBack={() => setCurrentPage("me")} />}
      </>
    );
  }
  /*
   * ============================================================
   * Whatsapp Banking
   * ============================================================
   */
  if (currentPage === "whatsapp-banking") {
  return (
    <WhatsAppBankingPage
      onBack={() => setCurrentPage("me")}
    />
  );
}
  /*
   * ============================================================
   * ME
   * ============================================================
   */

  if (
    currentPage ===
    "me"
  ) {
    return (
      <>
        <div className="min-h-screen pb-20">
          {isInspection && inspectionData ? <InspectionReadOnlyPage page="me" data={inspectionData} onBack={() => setCurrentPage("home")} onNavigate={setCurrentPage} /> : <MePage
            onBack={() =>
              setCurrentPage(
                "home"
              )
            }
            onProfileClick={() =>
              setCurrentPage(
                "profile"
              )
            }
            onHistoryClick={() =>
              setCurrentPage(
                "history"
              )
            }
            onCustomerServiceClick={() =>
              setCurrentPage(
                "customer-service"
              )
            }
            onSupportClick={() =>
              setCurrentPage(
                "support"
              )
            }
            onTransactionLimitClick={() =>
              setCurrentPage(
                "transaction-limit"
              )
            }
            onPaymentPinClick={() =>
              setCurrentPage(
                "payment-pin"
              )
            }
            onDisputesClick={() =>
              setCurrentPage(
                "disputes"
              )
            }
            onSecurityClick={() => setCurrentPage("security")}
                                                                                                                                                                             
            onWhatsAppBankingClick={() =>
              setCurrentPage("whatsapp-banking")
            }                                                                                                                                                             
          />}

          {renderBottomNav(
            "me"
          )}
        </div>
      </>
    );
  }

  // Wallet data loads in the background; keep the dashboard interactive.
  // The balance card shows a neutral placeholder until the first result arrives.

  /*
   * ============================================================
   * BALANCE
   * ============================================================
   */

  const balance =
    Number(
      wallet?.balance ?? 0
    );

  const formattedBalance =
    balance.toLocaleString(
      "en-NG",
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    );

  /*
   * ============================================================
   * USER DISPLAY NAME
   * ============================================================
   */

  const displayName =
    user?.user_metadata
      ?.full_name ||
    user?.user_metadata
      ?.name ||
    user?.email?.split("@")[0] ||
    "there";

  const firstName =
    String(displayName)
      .trim()
      .split(/\s+/)[0] ||
    "there";

  /*
   * ============================================================
   * MAIN DASHBOARD
   * ============================================================
   */

  return (
    <>
      <div
        ref={dashboardRootRef}
        data-inspection-mode={isInspection ? "readonly" : undefined}
        className="min-h-screen pb-24 bg-[#f7f5ff] iyanjupay-dashboard"
        data-theme={dashboardTheme}
      >

        {/* ====================================================== */}
        {/* TOP HEADER                                             */}
        {/* ====================================================== */}

        <header className="sticky top-0 z-30 overflow-visible bg-gradient-to-r from-[#160b4b] via-[#271078] to-[#3b16a7] text-white shadow-[0_12px_30px_rgba(32,13,91,0.22)]">
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-violet-200">
                  {getTimeBasedGreeting()}
                </p>
                <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">{firstName}</h1>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <NotificationCenter
                  userId={user.id}
                  readOnly={isInspection}
                  inspectionNotifications={inspectionData?.notifications}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setCurrentPage("me")}
                  className="h-10 w-10 overflow-hidden rounded-full border border-white/20 bg-white/10 p-0 text-white hover:bg-white/20"
                  aria-label="Open profile"
                >
                  {user.user_metadata?.avatar_url ? (
                    <img src={user.user_metadata.avatar_url} alt="Profile" className="h-full w-full object-cover" />
                  ) : (
                    <User className="h-5 w-5" />
                  )}
                </Button>
                <div className="relative">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setAppearanceOpen((open) => !open)}
                    className="h-10 w-10 rounded-full bg-white/10 p-0 text-white hover:bg-white/20"
                    aria-label="Change dashboard appearance"
                    aria-expanded={appearanceOpen}
                    aria-haspopup="menu"
                  >
                    <ActiveAppearanceIcon className="h-5 w-5" />
                  </Button>
                  {appearanceOpen && (
                    <div role="menu" aria-label="Dashboard appearance" className="iyanjupay-appearance-menu absolute right-0 top-12 z-[60] w-40 overflow-hidden rounded-2xl p-1.5 shadow-2xl">
                      <div className="iyanjupay-appearance-label px-2.5 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-wider">Appearance</div>
                      {THEME_OPTIONS.map((option) => {
                        const theme = option.value;
                        const ThemeIcon = option.icon;
                        return (
                          <button key={theme} type="button" role="menuitem" onClick={() => { setDashboardTheme(theme); setAppearanceOpen(false); }} className={`iyanjupay-appearance-option flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${dashboardTheme === theme ? "is-selected" : ""}`}>
                            <span className="iyanjupay-appearance-icon flex h-7 w-7 items-center justify-center rounded-lg"><ThemeIcon className="h-3.5 w-3.5" /></span>
                            <span className="flex-1">{option.label}</span>
                            {dashboardTheme === theme && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <Button variant="ghost" size="sm" onClick={() => setQrModalOpen(true)} className="hidden h-10 w-10 rounded-full bg-white/10 p-0 text-white hover:bg-white/20 sm:flex" aria-label="Show QR code">
                  <QrCode className="h-5 w-5" />
                </Button>
              </div>
            </div>
          </div>
        </header>

        {/* ====================================================== */}
        {/* MAIN CONTENT                                           */}
        {/* ====================================================== */}

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">

          <AnnouncementBanner
            userId={user.id}
            readOnly={isInspection}
            inspectionAnnouncement={inspectionData?.announcement}
          />

          {showMaintenanceBanner && (
            <div className={`mb-5 rounded-2xl border p-4 ${maintenanceMode ? "border-amber-300 bg-amber-50 text-amber-900" : "border-blue-200 bg-blue-50 text-blue-900"}`}>
              <p className="text-sm font-bold">{maintenanceMode ? "Maintenance mode" : "IyanjuPay update"}</p>
              <p className="mt-1 text-sm">{maintenanceReason}</p>
            </div>
          )}

          {/* WALLET HERO */}

          <section className="mb-7">

            <Card
              className="relative overflow-hidden rounded-[30px] border-0 bg-gradient-to-br from-[#5420ad] via-[#7026dc] to-[#244be8] text-white shadow-[0_20px_55px_rgba(91,42,210,0.28)]"
            >

              <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-white/10" />

              <div className="pointer-events-none absolute -bottom-24 right-24 h-48 w-48 rounded-full bg-white/5" />

              <CardContent className="relative p-5 sm:p-7">

                <div className="flex flex-col gap-7">

                  <div className="flex items-start justify-between gap-4">

                    <div>

                      <div className="flex items-center gap-2">

                        <p className="text-sm font-medium text-purple-100">
                          Available Balance
                        </p>

                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-purple-100">
                          NGN
                        </span>

                      </div>

                      <div className="mt-2 flex items-center gap-3">

                        <span className="text-3xl font-black tracking-tight sm:text-4xl">

                          ₦
                          {showBalance
                            ? (walletLoading ? "—" : formattedBalance)
                            : "••••••"}

                        </span>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setShowBalance(
                              (
                                previous
                              ) =>
                                !previous
                            )
                          }
                          className="h-9 w-9 rounded-full bg-white/10 p-0 text-white hover:bg-white/20"
                          aria-label={
                            showBalance
                              ? "Hide balance"
                              : "Show balance"
                          }
                        >
                          {showBalance ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </Button>

                      </div>

                      <p className="mt-2 text-xs text-purple-100">
                        Your money, made effortless.
                      </p>

                    </div>

                    <div className="hidden text-right sm:block">

                      <p className="text-xs font-medium text-purple-100">
                        Wallet ID
                      </p>

                      <p className="mt-1 max-w-[180px] truncate font-mono text-sm font-bold tracking-wider">
                        {wallet?.wallet_id ||
                          "—"}
                      </p>

                    </div>

                  </div>

                  <div className="grid grid-cols-2 gap-3">

                    <Button
                      onClick={() => {
                        if (!allowWalletFunding) { toast({ title: "Wallet funding temporarily unavailable", description: "Please try again later." }); return; }
                        setFundModalOpen(true);
                      }}
                      disabled={isInspection || !allowWalletFunding}
                      className="h-12 rounded-2xl bg-white text-purple-700 shadow-lg hover:bg-purple-50"
                    >
                      <Plus className="mr-2 h-5 w-5" />

                      <span className="font-bold">
                        Add Money
                      </span>
                    </Button>

                    <Button
                      onClick={() => {
                        if (!allowTransfers) { toast({ title: "Transfers temporarily unavailable", description: "Please try again later." }); return; }
                        setCurrentPage("send-money");
                      }}
                      disabled={isInspection || !allowTransfers}
                      className="h-12 rounded-2xl border border-white/30 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20"
                    >
                      <Send className="mr-2 h-5 w-5" />

                      <span className="font-bold">
                        Send Money
                      </span>
                    </Button>

                  </div>

                  <div className="flex items-center justify-between border-t border-white/10 pt-4 sm:hidden">

                    <span className="text-xs text-purple-100">
                      Wallet ID
                    </span>

                    <span className="font-mono text-xs font-bold tracking-wider text-white">
                      {wallet?.wallet_id ||
                        "—"}
                    </span>

                  </div>

                </div>

              </CardContent>

            </Card>

          </section>

          {/* QUICK ACCESS */}
          <section className="mb-7">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-black text-[#17133d]">Quick Access</h2>
                <p className="text-xs text-slate-500">Your everyday services</p>
              </div>
              <button type="button" onClick={() => setShowAllServices((value) => !value)} className="text-xs font-bold text-violet-700">
                {showAllServices ? "Show less" : "See all"} <span aria-hidden="true">→</span>
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
              {[
                { label: "Airtime", icon: Smartphone, action: () => handleServiceClick(services[0]), tone: "bg-cyan-50 text-cyan-700" },
                { label: "Data", icon: Wifi, action: () => handleServiceClick(services[1]), tone: "bg-blue-50 text-blue-700" },
                { label: "Electricity", icon: Zap, action: () => handleServiceClick(services[3]), tone: "bg-amber-50 text-amber-700" },
                { label: "Cable TV", icon: CreditCard, action: () => handleServiceClick(services[2]), tone: "bg-indigo-50 text-indigo-700" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.label} type="button" onClick={item.action} className="group rounded-2xl border border-violet-100 bg-white p-3 text-center shadow-[0_5px_18px_rgba(46,24,105,0.05)] transition hover:-translate-y-0.5 hover:shadow-md sm:p-4">
                    <span className={`mx-auto flex h-11 w-11 items-center justify-center rounded-2xl ${item.tone}`}><Icon className="h-5 w-5" /></span>
                    <span className="mt-2 block text-[10px] font-bold text-slate-800 sm:text-xs">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* SERVICES */}
          <section className="mb-7">
            <div className="mb-3">
              <h2 className="text-lg font-black text-[#17133d]">Services</h2>
            </div>
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
              <button type="button" onClick={() => setCurrentPage("cards")} className="rounded-2xl border border-violet-100 bg-white p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-50 text-violet-700"><CreditCard className="h-5 w-5" /></span>
                <span className="mt-2 block text-[10px] font-bold text-slate-800 sm:text-xs">Cards</span>
              </button>
              <button type="button" onClick={() => setCurrentPage("savings")} className="rounded-2xl border border-violet-100 bg-white p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-pink-50 text-pink-600"><PiggyBank className="h-5 w-5" /></span>
                <span className="mt-2 block text-[10px] font-bold text-slate-800 sm:text-xs">Savings</span>
              </button>
              <button type="button" onClick={() => { const gift = services.find((service) => service.type === "gift-card"); if (gift) handleServiceClick(gift); }} className="rounded-2xl border border-violet-100 bg-white p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-fuchsia-50 text-fuchsia-700"><Gift className="h-5 w-5" /></span>
                <span className="mt-2 block text-[10px] font-bold text-slate-800 sm:text-xs">Gift Cards</span>
              </button>
              <button type="button" onClick={() => setShowAllServices((value) => !value)} className="rounded-2xl border border-violet-100 bg-white p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700"><Plus className="h-5 w-5" /></span>
                <span className="mt-2 block text-[10px] font-bold text-slate-800 sm:text-xs">More</span>
              </button>
            </div>
            {showAllServices && (
              <div className="mt-4 rounded-3xl border border-violet-100 bg-white p-4 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-slate-900">All services</h3>
                  <button type="button" onClick={() => setShowAllServices(false)} className="text-xs font-bold text-violet-700">Close</button>
                </div>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {services.filter((service) => service.type !== "savings").map((service, index) => (
                    <div key={`${service.type}-${index}`} className={service.available ? "" : "opacity-80"}>
                      <ServiceCard title={service.title} icon={service.icon} color={service.color} available={service.available} comingSoon={COMING_SOON_SERVICES.includes(service.type)} onClick={() => handleServiceClick(service)} />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCurrentPage("rewards")}
                    className="flex min-h-[104px] flex-col items-center justify-center rounded-2xl border border-violet-100 bg-white p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                    aria-label="Open Rewards"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
                      <Gift className="h-5 w-5" />
                    </span>
                    <span className="mt-2 text-xs font-bold text-slate-800">Rewards</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* SAVINGS PROMOTION */}
          <section className="mb-8">
            <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-r from-[#4c0db6] via-[#6720dc] to-[#3225a8] p-5 text-white shadow-[0_16px_40px_rgba(84,32,180,0.22)] sm:p-6">
              <div className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-white/10" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="max-w-[72%]">
                  <p className="text-sm font-extrabold">Grow Your Savings</p>
                  <p className="mt-1 text-xs text-violet-100">Reach your goals faster</p>
                  <Button type="button" onClick={() => setCurrentPage("savings")} className="mt-3 h-8 rounded-full bg-white px-4 text-[11px] font-extrabold text-violet-800 shadow-sm hover:bg-violet-50">Start Saving <span className="ml-1">→</span></Button>
                </div>
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-3xl bg-white/10 text-5xl" aria-hidden="true">🐷</div>
              </div>
            </div>
          </section>

          {/* ACCOUNT OVERVIEW */}

          <section className="mb-8">

            <div className="mb-4">

              <h2 className="text-xl font-black tracking-tight text-[#17133d]">
                Account Overview
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                A quick view of your activity
              </p>

            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">

              <Card className="rounded-3xl border-slate-200/80 bg-white shadow-sm transition hover:shadow-md">

                <CardContent className="p-5">

                  <div className="flex items-start justify-between">

                    <div>

                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        This Month
                      </p>

                      <p className="mt-2 text-2xl font-black tracking-tight text-slate-950">

                        {statsLoading
                          ? "..."
                          : `₦${stats.monthlySpent.toLocaleString(
                              "en-NG",
                              {
                                minimumFractionDigits: 0,
                                maximumFractionDigits: 2,
                              }
                            )}`}

                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        Total spent
                      </p>

                    </div>

                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                      <Banknote className="h-5 w-5" />
                    </div>

                  </div>

                </CardContent>

              </Card>

              <Card className="rounded-3xl border-slate-200/80 bg-white shadow-sm transition hover:shadow-md">

                <CardContent className="p-5">

                  <div className="flex items-start justify-between">

                    <div>

                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Activity
                      </p>

                      <p className="mt-2 text-2xl font-black tracking-tight text-slate-950">

                        {statsLoading
                          ? "..."
                          : stats.monthlyTransactions.toLocaleString()}

                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        Transactions this month
                      </p>

                    </div>

                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                      <History className="h-5 w-5" />
                    </div>

                  </div>

                </CardContent>

              </Card>

              <Card className="rounded-3xl border-slate-200/80 bg-white shadow-sm transition hover:shadow-md">

                <CardContent className="p-5">

                  <div className="flex items-start justify-between">

                    <div>

                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Reliability
                      </p>

                      <p className="mt-2 text-2xl font-black tracking-tight text-slate-950">

                        {statsLoading
                          ? "..."
                          : `${stats.successRate}%`}

                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        Successful transactions
                      </p>

                    </div>

                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                      <Shield className="h-5 w-5" />
                    </div>

                  </div>

                </CardContent>

              </Card>

            </div>

          </section>

          {/* SECURITY / TRUST */}

          <section className="mb-4">

            <Card className="overflow-hidden rounded-3xl border-slate-200/80 bg-white shadow-sm">

              <CardContent className="p-5 sm:p-6">

                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">

                  <div className="flex items-start gap-3">

                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-purple-50 text-purple-600">
                      <Shield className="h-5 w-5" />
                    </div>

                    <div>

                      <p className="text-sm font-bold text-slate-900">
                        Your account is protected
                      </p>

                      <p className="mt-1 max-w-xl text-xs leading-5 text-slate-500">
                        IyanjuPay uses secure authentication and payment authorization to protect your money and transactions.
                      </p>

                    </div>

                  </div>

                  <Button
                    variant="outline"
                    onClick={() =>
                      setCurrentPage(
                        "payment-pin"
                      )
                    }
                    className="rounded-xl border-slate-200 font-semibold"
                  >
                    Security Settings
                  </Button>

                </div>

              </CardContent>

            </Card>

          </section>

        </main>

        {/* ====================================================== */}
        {/* BOTTOM NAVIGATION                                     */}
        {/* ====================================================== */}

        {renderBottomNav(
          currentPage
        )}

        {/* ====================================================== */}
        {/* FUND WALLET                                           */}
        {/* ====================================================== */}

        <FundWalletModal
          isOpen={
            fundModalOpen
          }
          onClose={() =>
            setFundModalOpen(
              false
            )
          }
          onFunded={async () => {
            await refreshWallet();
            await loadDashboardStats();
          }}
        />

        {/* ====================================================== */}
        {/* QR CODE                                                */}
        {/* ====================================================== */}

        <QRCodeModal
          isOpen={
            qrModalOpen
          }
          onClose={() =>
            setQrModalOpen(
              false
            )
          }
          virtualAccountNumber={
            wallet?.virtual_account_number ||
            ""
          }
          userName={
            user?.email ||
            "User"
          }
        />

        {/* ====================================================== */}
        {/* SUPPORT CHAT                                          */}
        {/* ====================================================== */}

        {!isInspection && <>
          <Button
            type="button"
            onClick={() => setSupportChatOpen(true)}
            className="fixed bottom-24 right-4 z-50 h-14 w-14 rounded-full bg-purple-600 p-0 shadow-[0_12px_30px_rgba(124,58,237,0.35)] hover:bg-purple-700 sm:bottom-24 sm:right-6"
            aria-label="Open live support chat"
          >
            <Headphones className="h-6 w-6" />
          </Button>
          <SupportChat open={supportChatOpen} onClose={() => setSupportChatOpen(false)} />
          <WhatsAppFloat />
        </>}

      </div>
    </>
  );
};

export default Dashboard;
