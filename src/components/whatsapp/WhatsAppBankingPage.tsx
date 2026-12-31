
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ArrowLeft,
  MessageCircle,
  ShieldCheck,
  Copy,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  Clock,
  Unlink,
} from "lucide-react";

const WHATSAPP_NUMBER = "2347016799143";
const WHATSAPP_DISPLAY_NUMBER = "+234 701 679 9143";

interface LinkStatus {
  linked: boolean;
  whatsapp_last_four: string | null;
  linked_at: string | null;
  updated_at: string | null;
}

interface WhatsAppBankingPageProps {
  onBack: () => void;
}

export default function WhatsAppBankingPage({
  onBack,
}: WhatsAppBankingPageProps) {
  const [status, setStatus] = useState<LinkStatus>({
    linked: false,
    whatsapp_last_four: null,
    linked_at: null,
    updated_at: null,
  });

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const loadStatus = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke(
      "whatsapp-link-status",
    );

    if (error || !data?.success) {
      throw new Error(
        data?.error || error?.message || "Unable to check WhatsApp status.",
      );
    }

    setStatus({
      linked: data.linked === true,
      whatsapp_last_four: data.whatsapp_last_four ?? null,
      linked_at: data.linked_at ?? null,
      updated_at: data.updated_at ?? null,
    });
  }, []);

  useEffect(() => {
    let active = true;

    const initialize = async () => {
      try {
        await loadStatus();
      } catch (error) {
        if (active) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Unable to load WhatsApp status.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void initialize();

    return () => {
      active = false;
    };
  }, [loadStatus]);

  useEffect(() => {
    if (!expiresAt || status.linked) return;

    const updateCountdown = () => {
      const seconds = Math.max(
        0,
        Math.ceil((expiresAt - Date.now()) / 1000),
      );

      setRemainingSeconds(seconds);

      if (seconds === 0) {
        setPairingCode(null);
        setExpiresAt(null);
      }
    };

    updateCountdown();

    const interval = window.setInterval(updateCountdown, 1000);

    return () => window.clearInterval(interval);
  }, [expiresAt, status.linked]);

  const generatePairingCode = async () => {
    if (generating || status.linked) return;

    setGenerating(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        "whatsapp-create-pairing-code",
      );

      if (error || !data?.success) {
        throw new Error(
          data?.error || error?.message || "Could not generate pairing code.",
        );
      }

      const code = String(data.code ?? "");

      if (!/^\d{8}$/.test(code)) {
        throw new Error("The server returned an invalid pairing code.");
      }

      const expiry = new Date(data.expires_at).getTime();

      if (!Number.isFinite(expiry) || expiry <= Date.now()) {
        throw new Error("The generated pairing code has expired.");
      }

      setPairingCode(code);
      setExpiresAt(expiry);
      setRemainingSeconds(Math.ceil((expiry - Date.now()) / 1000));

      toast.success("Your WhatsApp pairing code is ready.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not generate pairing code.",
      );
    } finally {
      setGenerating(false);
    }
  };

  const copyCode = async () => {
    if (!pairingCode) return;

    try {
      await navigator.clipboard.writeText(pairingCode);
      toast.success("Pairing code copied.");
    } catch {
      toast.error("Unable to copy code. Please copy it manually.");
    }
  };

  const openWhatsApp = () => {
    const message = pairingCode
      ? `Hello IyanjuPay. I want to link my account. My pairing code is ${pairingCode}.`
      : "Hello IyanjuPay. I want to connect my WhatsApp banking account.";

    window.open(
      `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const checkConnection = async () => {
    setLoading(true);

    try {
      await loadStatus();

      if (status.linked) {
        setPairingCode(null);
        setExpiresAt(null);
      }

      toast.success("Connection status refreshed.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to refresh connection.",
      );
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (date: string | null) => {
    if (!date) return "Not available";

    return new Intl.DateTimeFormat("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(date));
  };

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 pb-10">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors hover:bg-muted"
      >
      <ArrowLeft className="h-4 w-4" />
        Back to My Profile
      </button>
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-green-500/10">
            <MessageCircle className="h-6 w-6 text-green-600" />
          </div>

          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              WhatsApp Banking
            </h1>
            <p className="text-sm text-muted-foreground">
              Access IyanjuPay services through WhatsApp.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">
              Official WhatsApp number
            </p>
            <p className="text-xl font-semibold">
              {WHATSAPP_DISPLAY_NUMBER}
            </p>
          </div>

          <div className="rounded-xl bg-green-500/10 p-3">
            <MessageCircle className="h-7 w-7 text-green-600" />
          </div>
        </div>

        <a
          href={`https://wa.me/${WHATSAPP_NUMBER}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary"
        >
          Open official WhatsApp chat
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg">
              Account connection
            </h2>
            <p className="text-sm text-muted-foreground">
              Your WhatsApp identity is connected to your IyanjuPay account.
            </p>
          </div>

          {status.linked ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-green-500/10 px-3 py-1 text-xs font-medium text-green-700 dark:text-green-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Connected
            </span>
          ) : (
            <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
              Not connected
            </span>
          )}
        </div>

        {status.linked ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-muted/50 p-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">
                  Connected WhatsApp
                </span>
                <span className="font-medium">
                  •••• {status.whatsapp_last_four}
                </span>
              </div>

              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">
                  Linked on
                </span>
                <span className="font-medium">
                  {formatDate(status.linked_at)}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="h-5 w-5 shrink-0 text-green-600" />
              <p>
                Your WhatsApp account is linked. Payments and wallet
                transactions still require separate authorization.
              </p>
            </div>

            <button
              onClick={checkConnection}
              disabled={loading}
              className="w-full rounded-xl border px-4 py-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
            >
              Refresh connection status
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-3">
              <div className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold">
                  1
                </span>
                <p className="text-sm">
                  Generate a secure pairing code below.
                </p>
              </div>

              <div className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold">
                  2
                </span>
                <p className="text-sm">
                  Open the official IyanjuPay WhatsApp chat.
                </p>
              </div>

              <div className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold">
                  3
                </span>
                <p className="text-sm">
                  Send your eight-digit code and wait for confirmation.
                </p>
              </div>
            </div>

            {pairingCode && remainingSeconds > 0 && (
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">
                    Your pairing code
                  </p>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    {Math.floor(remainingSeconds / 60)}:
                    {String(remainingSeconds % 60).padStart(2, "0")}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <p className="text-3xl font-bold tracking-[0.3em] tabular-nums">
                    {pairingCode}
                  </p>

                  <button
                    onClick={copyCode}
                    className="rounded-xl border bg-background p-3 hover:bg-muted"
                    aria-label="Copy pairing code"
                  >
                    <Copy className="h-5 w-5" />
                  </button>
                </div>

                <p className="text-xs text-muted-foreground">
                  This code expires in five minutes. Never share it with
                  anyone except the official IyanjuPay WhatsApp number.
                </p>

                <button
                  onClick={openWhatsApp}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 font-semibold text-white hover:bg-green-700"
                >
                  <MessageCircle className="h-5 w-5" />
                  Send code on WhatsApp
                  <ExternalLink className="h-4 w-4" />
                </button>
              </div>
            )}

            {!pairingCode && (
              <button
                onClick={generatePairingCode}
                disabled={generating}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {generating ? (
                  <RefreshCw className="h-5 w-5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
                {generating
                  ? "Generating secure code..."
                  : "Connect WhatsApp"}
              </button>
            )}

            <button
              onClick={checkConnection}
              disabled={loading}
              className="w-full rounded-xl border px-4 py-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
            >
              I've sent the code — check connection
            </button>
          </div>
        )}
      </div>

      <div className="rounded-2xl border bg-card p-4 flex items-start gap-3">
        <ShieldCheck className="h-5 w-5 shrink-0 text-green-600" />
        <div className="space-y-1">
          <p className="text-sm font-semibold">Your security matters</p>
          <p className="text-xs text-muted-foreground">
            Linking WhatsApp does not give anyone access to your wallet PIN,
            password or OTP. Never share these details in WhatsApp messages.
          </p>
        </div>
      </div>
    </div>
  );
}
