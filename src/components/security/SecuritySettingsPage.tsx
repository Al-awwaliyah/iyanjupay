
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Fingerprint,
  LockKeyhole,
  Bell,
  ShieldCheck,
  Loader2,
  MessageCircle,
  Copy,
  Check,
  Clock,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import {
  checkBiometricAvailability,
  authenticateWithBiometric,
  hasRegisteredWebBiometric,
  isNativeBiometricPlatform,
  isWebAuthnSupported,
  registerWebBiometric,
  setBiometricEnabled as persistBiometricEnabled,
} from "@/lib/biometricAuth";
import {
  enablePushNotifications,
  disableWebPush,
  disableNativePush,
  isWebPushSupported,
} from "@/lib/pushNotifications";

const APP_LOCK_KEY = "iyanjupay-app-lock-enabled";
const APP_LOCK_TIMEOUT_KEY = "iyanjupay-app-lock-timeout";
const BIOMETRIC_KEY = "iyanjupay-biometric-enabled";
const PUSH_ENABLED_KEY = "iyanjupay-push-enabled";

export default function SecuritySettingsPage({
  onBack,
}: {
  onBack: () => void;
}) {
  const { toast } = useToast();

  const [biometricEnabled, setBiometricEnabled] = useState(
    () => localStorage.getItem(BIOMETRIC_KEY) === "true"
  );
  const [hasBiometricCredential, setHasBiometricCredential] = useState(false);
  const [loadingBiometric, setLoadingBiometric] = useState(true);

  const [appLock, setAppLock] = useState(
    () => localStorage.getItem(APP_LOCK_KEY) === "true"
  );
  const [timeout, setTimeoutValue] = useState(
    () => localStorage.getItem(APP_LOCK_TIMEOUT_KEY) ?? "0"
  );

  const [pushEnabled, setPushEnabled] = useState(
    () => localStorage.getItem(PUSH_ENABLED_KEY) === "true"
  );
  const [working, setWorking] = useState(false);

  // WhatsApp pairing state
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingExpiresAt, setPairingExpiresAt] = useState<string | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingNow, setPairingNow] = useState(Date.now());

  const loadBiometricStatus = useCallback(async () => {
    setLoadingBiometric(true);
    try {
      if (isNativeBiometricPlatform()) {
        const availability = await checkBiometricAvailability();
        const enabled =
          availability.available &&
          localStorage.getItem(BIOMETRIC_KEY) === "true";
        setHasBiometricCredential(availability.available);
        setBiometricEnabled(enabled);

        if (
          !availability.available &&
          localStorage.getItem(BIOMETRIC_KEY) === "true"
        ) {
          persistBiometricEnabled(false);
          localStorage.setItem(APP_LOCK_KEY, "false");
          setAppLock(false);
        }
        return;
      }

      const available = await hasRegisteredWebBiometric();
      setHasBiometricCredential(available);
      const enabled =
        available && localStorage.getItem(BIOMETRIC_KEY) === "true";
      setBiometricEnabled(enabled);

      if (
        !available &&
        localStorage.getItem(BIOMETRIC_KEY) === "true"
      ) {
        persistBiometricEnabled(false);
        localStorage.setItem(APP_LOCK_KEY, "false");
        setAppLock(false);
      }
    } catch (error) {
      console.warn("Unable to check biometric status:", error);
      setHasBiometricCredential(false);
    } finally {
      setLoadingBiometric(false);
    }
  }, []);

  useEffect(() => {
    void loadBiometricStatus();
  }, [loadBiometricStatus]);

  useEffect(() => {
    const loadPushStatus = async () => {
      if (Capacitor.isNativePlatform()) return;
      if (!isWebPushSupported()) return;

      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        const enabled = Boolean(subscription);

        setPushEnabled(enabled);
        localStorage.setItem(PUSH_ENABLED_KEY, String(enabled));
      } catch (error) {
        console.warn("Unable to check push subscription:", error);
      }
    };

    void loadPushStatus();
  }, []);

  // Keep the pairing-code countdown current and expire the displayed code.
  useEffect(() => {
    if (!pairingExpiresAt) return;

    const timer = window.setInterval(() => {
      const currentTime = Date.now();
      setPairingNow(currentTime);

      if (currentTime >= new Date(pairingExpiresAt).getTime()) {
        setPairingCode(null);
        setPairingExpiresAt(null);
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [pairingExpiresAt]);

  const generateWhatsAppPairingCode = async () => {
    setPairingLoading(true);
    setPairingCode(null);
    setPairingExpiresAt(null);

    try {
      // Supabase automatically supplies the current authenticated session.
      const { data, error } = await supabase.functions.invoke(
        "whatsapp-create-pairing-code",
        {
          method: "POST",
        }
      );

      if (error) {
        throw error;
      }

      if (
        !data?.success ||
        typeof data.code !== "string" ||
        typeof data.expires_at !== "string"
      ) {
        throw new Error(
          data?.error || "The pairing code could not be generated."
        );
      }

      setPairingCode(data.code);
      setPairingExpiresAt(data.expires_at);
      setPairingNow(Date.now());

      toast({
        title: "WhatsApp pairing code generated",
        description: "Your code is valid for five minutes.",
      });
    } catch (error: any) {
      console.error("WhatsApp pairing-code generation failed:", error);

      toast({
        title: "Unable to generate pairing code",
        description:
          error?.message ||
          "Please check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setPairingLoading(false);
    }
  };

  const copyWhatsAppPairingCode = async () => {
    if (!pairingCode) return;

    try {
      await navigator.clipboard.writeText(pairingCode);

      toast({
        title: "Pairing code copied",
        description: "You can now send it to the IyanjuPay WhatsApp bot.",
      });
    } catch {
      toast({
        title: "Unable to copy code",
        description: "Please select and copy the code manually.",
        variant: "destructive",
      });
    }
  };

  const remainingSeconds = pairingExpiresAt
    ? Math.max(
        0,
        Math.ceil(
          (new Date(pairingExpiresAt).getTime() - pairingNow) / 1000
        )
      )
    : 0;

  const formattedCountdown = `${Math.floor(remainingSeconds / 60)
    .toString()
    .padStart(2, "0")}:${(remainingSeconds % 60)
    .toString()
    .padStart(2, "0")}`;

  const toggleBiometric = async (enabled: boolean) => {
    if (!enabled) {
      persistBiometricEnabled(false);
      setBiometricEnabled(false);
      setAppLock(false);
      localStorage.setItem(APP_LOCK_KEY, "false");
      toast({ title: "Biometric authentication disabled" });
      return;
    }

    setWorking(true);
    try {
      const availability = await checkBiometricAvailability();
      if (!availability.available) {
        throw new Error(
          availability.label ||
            "Biometric authentication is unavailable on this device."
        );
      }

      if (isNativeBiometricPlatform()) {
        await authenticateWithBiometric(
          "Enable IyanjuPay biometric security"
        );
      } else {
        if (!isWebAuthnSupported()) {
          throw new Error(
            "Biometric authentication requires a supported HTTPS browser."
          );
        }
        await registerWebBiometric();
      }

      persistBiometricEnabled(true);
      setBiometricEnabled(true);
      setHasBiometricCredential(true);
      toast({
        title: "Biometric authentication enabled",
        description:
          "Your device can now verify you when IyanjuPay is locked.",
      });
    } catch (error: any) {
      persistBiometricEnabled(false);
      setBiometricEnabled(false);
      setAppLock(false);
      localStorage.setItem(APP_LOCK_KEY, "false");
      toast({
        title: "Biometric setup failed",
        description:
          error?.message ??
          "The biometric setup was cancelled or unavailable.",
        variant: "destructive",
      });
    } finally {
      setWorking(false);
      await loadBiometricStatus();
    }
  };

  const toggleAppLock = (enabled: boolean) => {
    if (enabled && !biometricEnabled) {
      toast({
        title: "Enable biometric authentication first",
        description:
          "App Lock uses your device's biometric or secure device verification to unlock IyanjuPay.",
        variant: "destructive",
      });
      return;
    }

    setAppLock(enabled);
    localStorage.setItem(APP_LOCK_KEY, String(enabled));
    localStorage.setItem(APP_LOCK_TIMEOUT_KEY, timeout);
  };

  const changeTimeout = (value: string) => {
    setTimeoutValue(value);
    localStorage.setItem(APP_LOCK_TIMEOUT_KEY, value);
  };

  const enablePush = async () => {
    setWorking(true);

    try {
      const result = await enablePushNotifications();

      if (!result.enabled) {
        throw new Error(
          `Push notifications could not be enabled (${result.reason}).`
        );
      }

      setPushEnabled(true);
      localStorage.setItem(PUSH_ENABLED_KEY, "true");

      toast({
        title: "Push notifications enabled",
        description:
          "IyanjuPay can now notify this device about new alerts.",
      });
    } catch (error: any) {
      setPushEnabled(false);

      toast({
        title: "Push setup failed",
        description:
          error?.message ??
          "Please check notification permissions and try again.",
        variant: "destructive",
      });
    } finally {
      setWorking(false);
    }
  };

  const disablePush = async () => {
    setWorking(true);

    try {
      if (Capacitor.isNativePlatform()) {
        await disableNativePush();
      } else {
        await disableWebPush();
      }

      setPushEnabled(false);
      localStorage.setItem(PUSH_ENABLED_KEY, "false");

      toast({ title: "Push notifications disabled" });
    } catch (error: any) {
      toast({
        title: "Unable to disable push",
        description: error?.message ?? "Please try again.",
        variant: "destructive",
      });
    } finally {
      setWorking(false);
    }
  };

  const togglePush = async (enabled: boolean) => {
    if (enabled) {
      await enablePush();
    } else {
      await disablePush();
    }
  };

  const lockNow = () => {
    window.dispatchEvent(new CustomEvent("iyanjupay-lock-now"));
  };

  return (
    <main className="iyanjupay-dashboard min-h-screen bg-background px-4 py-6 text-foreground">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex items-center gap-3">
          <Button variant="ghost" onClick={onBack}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Button>
          <h1 className="text-2xl font-bold">
            Security & Notifications
          </h1>
        </div>

        {/* WhatsApp Account Linking */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-green-600" />
              WhatsApp Account Linking
            </CardTitle>
            <CardDescription>
              Securely connect your IyanjuPay account to WhatsApp.
              You can use a different WhatsApp number from the phone
              number registered on your IyanjuPay account.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-lg border border-green-200 bg-green-50 p-3">
              <p className="text-sm text-green-900">
                Generate a one-time pairing code here, then send it
                to the official IyanjuPay WhatsApp account to link
                your account.
              </p>
            </div>

            {pairingCode ? (
              <div className="space-y-4 rounded-xl border bg-muted/30 p-4">
                <div className="text-center">
                  <p className="text-sm font-medium text-muted-foreground">
                    Your WhatsApp pairing code
                  </p>

                  <p className="my-3 text-3xl font-bold tracking-[0.3em] tabular-nums">
                    {pairingCode}
                  </p>

                  <div className="flex items-center justify-center gap-2 text-sm text-amber-700">
                    <Clock className="h-4 w-4" />
                    <span>
                      Expires in {formattedCountdown}
                    </span>
                  </div>
                </div>

                <Button
                  className="w-full"
                  onClick={copyWhatsAppPairingCode}
                >
                  <Copy className="mr-2 h-4 w-4" />
                  Copy pairing code
                </Button>

                <p className="text-center text-xs text-muted-foreground">
                  This code can only be used once. Do not share it
                  with anyone other than the IyanjuPay WhatsApp bot.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-4 text-center">
                <MessageCircle className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />

                <p className="text-sm text-muted-foreground">
                  {pairingExpiresAt
                    ? "Your previous pairing code has expired."
                    : "Your WhatsApp account has not been linked through this screen yet."}
                </p>
              </div>
            )}

            <Button
              className="w-full"
              onClick={generateWhatsAppPairingCode}
              disabled={pairingLoading}
            >
              {pairingLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating code...
                </>
              ) : pairingCode ? (
                <>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Generate another code
                </>
              ) : (
                <>
                  <MessageCircle className="mr-2 h-4 w-4" />
                  Generate WhatsApp pairing code
                </>
              )}
            </Button>

            <p className="text-xs text-muted-foreground">
              Pairing codes expire after five minutes. Generating
              another code invalidates the previous unused code.
              Linking WhatsApp does not authorize payments or
              transactions.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Fingerprint className="h-5 w-5" />
              Biometric Authentication
            </CardTitle>
            <CardDescription>
              Use Face ID, fingerprint, Windows Hello, or your device's
              supported secure verification to protect IyanjuPay.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {!isNativeBiometricPlatform() && !isWebAuthnSupported() && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Biometric authentication requires a supported browser/device
                and HTTPS in production.
              </p>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="biometric-auth">
                  Biometric Authentication
                </Label>
                <p className="text-sm text-slate-500">
                  Enable device biometric or secure device verification for
                  IyanjuPay.
                </p>
              </div>

              <Switch
                id="biometric-auth"
                checked={biometricEnabled}
                onCheckedChange={toggleBiometric}
                disabled={working || loadingBiometric}
              />
            </div>

            {loadingBiometric ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking biometric status...
              </div>
            ) : biometricEnabled && hasBiometricCredential ? (
              <p className="text-sm font-medium text-emerald-600">
                ✓ Biometric authentication enabled
              </p>
            ) : (
              <p className="text-sm text-slate-500">
                Biometric authentication is disabled.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LockKeyhole className="h-5 w-5" />
              App Lock
            </CardTitle>
            <CardDescription>
              Lock the app after inactivity or backgrounding. Unlock with
              your enabled biometric authentication.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="app-lock">Require unlock</Label>
                <p className="text-sm text-slate-500">
                  Keep your active session while the app is locked.
                </p>
              </div>

              <Switch
                id="app-lock"
                checked={appLock}
                onCheckedChange={toggleAppLock}
                disabled={!biometricEnabled}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <Label>Lock after</Label>
                <p className="text-xs text-slate-500">
                  Choose how quickly IyanjuPay locks after you leave or
                  background the app.
                </p>
              </div>

              <Select
                value={timeout}
                onValueChange={changeTimeout}
                disabled={!appLock}
              >
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>

                <SelectContent>
                  <SelectItem value="0">Immediately</SelectItem>
                  <SelectItem value="60">1 minute</SelectItem>
                  <SelectItem value="300">5 minutes</SelectItem>
                  <SelectItem value="900">15 minutes</SelectItem>
                  <SelectItem value="1800">30 minutes</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              variant="outline"
              onClick={lockNow}
              disabled={!appLock}
            >
              Lock IyanjuPay now
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-5 w-5" />
              Push Notifications
            </CardTitle>
            <CardDescription>
              Receive notifications even when the app is not in the
              foreground where the platform supports it.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3">
            {!isWebPushSupported() && (
              <p className="text-sm text-slate-500">
                Web push is unavailable in this browser. Capacitor builds use
                native push registration.
              </p>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="push-notifications">
                  Push Notifications
                </Label>
                <p className="text-sm text-slate-500">
                  Allow IyanjuPay to send alerts to this device.
                </p>
              </div>

              <Switch
                id="push-notifications"
                checked={pushEnabled}
                onCheckedChange={togglePush}
                disabled={working}
              />
            </div>

            <p className="text-xs text-slate-500">
              Push delivery also requires VAPID credentials and the Supabase
              push function/webhook to be configured for production.
            </p>
          </CardContent>
        </Card>

        <Card className="border-blue-200 bg-blue-50/50">
          <CardContent className="flex gap-3 p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 text-blue-700" />
            <p className="text-sm text-blue-900">
              Your biometric data stays with your device. IyanjuPay receives
              a cryptographic authentication result from the device's secure
              authenticator.
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
