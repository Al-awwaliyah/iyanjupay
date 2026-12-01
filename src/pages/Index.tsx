import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

import AuthForm from "@/components/auth/AuthForm";
import Dashboard from "@/components/Dashboard";
import AppLockGuard from "@/components/security/AppLockGuard";


const verifiedOnboardingUsers = new Set<string>();

const Index = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [checkingOnboarding, setCheckingOnboarding] = useState(false);
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const alreadyVerified = Boolean(
    userId &&
      (verifiedUserId === userId || verifiedOnboardingUsers.has(userId)),
  );

  useEffect(() => {
    let mounted = true;

    if (authLoading) return;

    if (!userId) {
      setCheckingOnboarding(false);
      setVerifiedUserId(null);
      return;
    }

    // A successful check is reused for this entire running app instance.
    // In particular, do not run another request after a token refresh,
    // a component remount, or returning from the background.
    if (verifiedOnboardingUsers.has(userId)) {
      setVerifiedUserId(userId);
      setCheckingOnboarding(false);
      return;
    }

    setCheckingOnboarding(true);
    setVerifiedUserId(null);

    const checkOnboarding = async () => {
      try {
        const { data: profile, error } = await supabase
          .from("profiles")
          .select(
            "full_name, phone_number, gender, date_of_birth, address, nin, bvn_verified",
          )
          .eq("id", userId)
          .maybeSingle();

        if (error) throw error;
        if (!mounted) return;

        const profileComplete =
          Boolean(profile) &&
          String(profile?.full_name ?? "").trim().length >= 2 &&
          String(profile?.phone_number ?? "").trim().length >= 7 &&
          Boolean(profile?.gender) &&
          Boolean(profile?.date_of_birth) &&
          String(profile?.address ?? "").trim().length >= 5 &&
          String(profile?.nin ?? "").replace(/\D/g, "").length === 11;

        if (!profileComplete) {
          setVerifiedUserId(null);
          navigate("/onboarding", { replace: true });
          return;
        }

        if (profile?.bvn_verified !== true) {
          setVerifiedUserId(null);
          navigate("/onboarding/bvn", { replace: true });
          return;
        }

        // Cache only a fully successful verification. Incomplete profiles
        // and network failures must be checked again on the next attempt.
        verifiedOnboardingUsers.add(userId);
        setVerifiedUserId(userId);
      } catch (error) {
        console.error("Unable to verify onboarding completion:", error);
        if (!mounted) return;

        setVerifiedUserId(null);
        // Fail closed if the first verification cannot be confirmed.
        navigate("/onboarding", { replace: true });
      } finally {
        if (mounted) setCheckingOnboarding(false);
      }
    };

    void checkOnboarding();

    return () => {
      mounted = false;
    };
  }, [authLoading, userId, navigate]);

  if (authLoading || (userId && !alreadyVerified && checkingOnboarding)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#082A63] mx-auto" />
          <p className="mt-4 text-muted-foreground">Checking your account...</p>
        </div>
      </div>
    );
  }

  // While the first check is being scheduled, never flash the dashboard.
  if (userId && !alreadyVerified && !checkingOnboarding) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#082A63] mx-auto" />
          <p className="mt-4 text-muted-foreground">Checking your account...</p>
        </div>
      </div>
    );
  }

  if (!user) return <AuthForm />;

  return (
    <AppLockGuard>
      <Dashboard />
    </AppLockGuard>
  );
};

export default Index;
