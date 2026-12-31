"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { safeNext } from "@/lib/config";
import {
  BadgeCheck,
  Bell,
  MapPin,
  Package,
  ReceiptText,
  ShoppingBag,
} from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { localPhone } from "@/lib/format";
import { useAuthOptions } from "@/lib/authOptions";
import type { Session } from "@/lib/types";
import GoogleButton from "@/components/GoogleButton";
import EmailLogin, { type Mode } from "@/components/auth/EmailLogin";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import Logo from "@/components/brand/Logo";
import ParentCredit from "@/components/brand/ParentCredit";

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  // Buyers arrive here from "Save", "Follow" or "My orders" with ?next= to come back to.
  const next = safeNext(params.get("next"));
  // "Start selling" and "List your shop" links add ?as=seller: the page talks about running a shop.
  const asSeller = params.get("as") === "seller";
  // "Start selling" and "List your shop free" open the sign-up form straight away (?new=1).
  const [mode, setMode] = useState<Mode>(params.get("new") === "1" ? "signup" : "login");
  const joining = mode === "signup" || mode === "confirm";
  const resetting = mode === "forgot" || mode === "reset";
  // Set once a login here succeeds, so the "already signed in" card doesn't flash on the way out.
  const [leaving, setLeaving] = useState(false);
  const done = useCallback(async () => {
    setLeaving(true);
    if (next)
      return next.startsWith("/")
        ? router.replace(next)
        : window.location.replace(next);
    if (asSeller) return router.replace("/dashboard");
    // No place to go back to: people with a shop (theirs, or one they work at) go to it; shoppers
    // go to their account. If the check fails, the account page links to the dashboard anyway.
    const shops = await api<{ shops: unknown[] }>("/api/shops", { auth: true })
      .then((d) => d.shops.length)
      .catch(() => 0);
    router.replace(shops > 0 ? "/dashboard" : "/account");
  }, [next, asSeller, router]);
  const { user, loading, signIn, logout } = useAuth();
  const options = useAuthOptions();
  const toast = useToast();
  // Every email / Google login ends here. Errors go back to the form that started it.
  const finish = async (pending: Promise<Session>) => {
    const session = await pending.catch((err) => {
      toast(errorMessage(err), "error");
      throw err;
    });
    if (session.passwordRemoved)
      toast(
        "Signed in. Your old password was removed because this email had never been confirmed. Set a new one under Account → Login & security.",
      );
    done();
  };

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-700/50 blur-2xl" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-marigold-500/20 blur-3xl" />
        <div className="relative flex items-baseline gap-3">
          <Link href="/" className="font-display text-2xl font-semibold">
            <Logo tone="light" />
          </Link>
          <ParentCredit tone="light" />
        </div>
        <div className="relative mt-auto max-w-md">
          <h2 className="text-4xl font-bold leading-tight">
            {asSeller
              ? "Run your shop from your phone. Get found by buyers next door."
              : "Find it nearby. Keep it in your cart."}
          </h2>
          <ul className="mt-8 space-y-4 text-brand-100">
            {(asSeller
              ? [
                  {
                    icon: ReceiptText,
                    text: "Invoices and receipts your customers get on WhatsApp",
                  },
                  {
                    icon: Package,
                    text: "Stock that updates itself every time you sell",
                  },
                  {
                    icon: MapPin,
                    text: "Your shop on the map for everyone searching nearby",
                  },
                ]
              : [
                  {
                    icon: ShoppingBag,
                    text: "Your cart, saved on any phone you sign in on",
                  },
                  {
                    icon: Bell,
                    text: "Follow shops and hear about their sales first",
                  },
                  {
                    icon: ReceiptText,
                    text: "Your orders and receipts in one place",
                  },
                ]
            ).map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-white/10">
                  <Icon className="size-5" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative mt-12 flex items-center gap-3 rounded-3xl bg-white/10 p-4 backdrop-blur">
          <BadgeCheck className="size-6 text-marigold-400" />
          <p className="text-sm text-brand-100">
            {asSeller
              ? "Free for shops across Nigeria. No card needed."
              : "Selling too? The same account runs your shop."}
          </p>
        </div>
      </section>

      {/* Form */}
      <section className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-baseline gap-3 lg:hidden">
          <Link
            href="/"
            className="font-display text-xl font-semibold text-brand-800"
          >
            <Logo />
          </Link>
          <ParentCredit />
        </div>
        <div className="mx-auto my-auto w-full max-w-sm py-10">
          {user && !leaving ? (
            // Already signed in on this browser: say as whom, rather than jumping somewhere unexpected.
            <div>
              <h1 className="text-3xl font-bold">You&apos;re signed in</h1>
              <p className="mt-2 text-stone-600">
                as{" "}
                <span className="font-semibold text-ink">
                  {user.name ||
                    (user.phone ? localPhone(user.phone) : user.email)}
                </span>
                {user.name && (
                  <span className="block text-sm">
                    {user.phone ? localPhone(user.phone) : user.email}
                  </span>
                )}
              </p>
              <Button size="lg" className="mt-8 w-full" onClick={done}>
                Continue
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="mt-3 w-full"
                onClick={() => logout()}
              >
                Use another account
              </Button>
            </div>
          ) : loading && !leaving ? null : (
            // Email and password only. Phone sign-in stays off until SMS codes can be sent.
            <>
              <h1 className="text-3xl font-bold">
                {resetting
                  ? "Reset your password"
                  : joining
                    ? asSeller
                      ? "Open your shop on Afia"
                      : "Create your Afia account"
                    : asSeller
                      ? "Sign in to your shop"
                      : next
                        ? "Welcome to Afia"
                        : "Sign in to Afia"}
              </h1>
              {/* Resetting: the form below already says what happens. */}
              {!resetting && <p className="mt-2 text-stone-600">
                {joining
                    ? asSeller
                      ? "Free for shops across Nigeria. It takes about 3 minutes."
                      : "Keep your cart on any phone, follow shops and see your orders."
                    : asSeller
                      ? "Welcome back. New here? Create an account below."
                      : "Keep your cart on any phone, follow shops and see your orders."}
              </p>}

              {options?.google && (
                <div className="mt-8 space-y-5">
                  <GoogleButton
                    clientId={options.google.clientId}
                    onCredential={(credential) =>
                      finish(signIn("/api/auth/google", { credential }))
                    }
                  />
                  <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-stone-400">
                    <span className="h-px flex-1 bg-stone-200" /> or{" "}
                    <span className="h-px flex-1 bg-stone-200" />
                  </div>
                </div>
              )}

              <EmailLogin
                emailCodes={Boolean(options?.emailCodes)}
                finish={finish}
                initialEmail={(params.get("email") ?? "").trim().slice(0, 254)}
                initialMode={mode}
                onModeChange={setMode}
              />
            </>
          )}
        </div>
      </section>
    </main>
  );
}
