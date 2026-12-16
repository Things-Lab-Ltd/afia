"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Loader2, MapPin } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { RealtimeProvider } from "@/lib/realtime";
import { SellerProvider, useSeller } from "@/lib/seller";
import SellerShell from "@/components/seller/SellerShell";
import { ButtonLink } from "@/components/ui/Button";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, loading, shopPhone } = useAuth();

  useEffect(() => {
    if (!loading && !user) router.replace(shopPhone ? "/shop-phone" : "/login?as=seller&next=%2Fdashboard");
  }, [loading, user, shopPhone, router]);

  if (loading || !user) return <FullScreenLoader />;

  return (
    <SellerProvider>
      <RealtimeProvider>
        <Gate>{children}</Gate>
      </RealtimeProvider>
    </SellerProvider>
  );
}

// New owners with no shop go straight into setup; everyone else gets the app.
function Gate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { shops, loading, error } = useSeller();
  const settingUp = pathname.startsWith("/dashboard/shops/new");

  if (loading) return <FullScreenLoader />;
  if (error) return <div className="flex min-h-dvh items-center justify-center p-6 text-center text-stone-600">{error}</div>;
  if (settingUp) return <>{children}</>;
  if (shops.length === 0) return <Welcome />;
  return <SellerShell>{children}</SellerShell>;
}

function FullScreenLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Loader2 className="size-6 animate-spin text-brand-700" />
    </div>
  );
}

function Welcome() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-canvas px-6 text-center">
      <div className="flex size-20 items-center justify-center rounded-[28px] bg-brand-700 text-white shadow-lift">
        <MapPin className="size-9" />
      </div>
      <h1 className="mt-6 text-3xl font-bold">{user?.name ? `Welcome, ${user.name.split(" ")[0]}` : "Welcome to Afia"}</h1>
      <p className="mt-2 max-w-sm text-stone-600">
        Set up your shop in about 3 minutes. Buyers nearby will see it on the map, and you can start recording sales straight away.
      </p>
      <ButtonLink href="/dashboard/shops/new" size="lg" className="mt-8 w-full max-w-xs">
        Set up my shop
      </ButtonLink>
      <Link href="/account" className="mt-4 text-sm font-semibold text-stone-600 hover:text-ink">
        Just shopping? Go to your account
      </Link>
    </div>
  );
}
