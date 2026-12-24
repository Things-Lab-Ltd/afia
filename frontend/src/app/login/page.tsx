"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { safeNext } from "@/lib/config";
import {
  ArrowLeft,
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
import OtpInput from "@/components/OtpInput";
import GoogleButton from "@/components/GoogleButton";
import EmailLogin from "@/components/auth/EmailLogin";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import Logo from "@/components/brand/Logo";
import ParentCredit from "@/components/brand/ParentCredit";

const RESEND_AFTER = 30;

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
  const { user, loading, requestCode, verifyCode, signIn, logout } = useAuth();
  const options = useAuthOptions();
  const toast = useToast();
  const [picked, setMethod] = useState<"phone" | "email">("phone");
  // Phone login needs an SMS provider. Until there is one, only email (and Google) are offered.
  const phoneOn = Boolean(options?.phoneCodes);
  const method = phoneOn ? picked : "email";
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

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

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestCode(phone);
      setStep("code");
      setCode("");
      setWait(RESEND_AFTER);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await verifyCode(phone, value);
      done();
    } catch (err) {
      setError(errorMessage(err));
      setCode("");
      setBusy(false);
    }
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
          ) : loading && !leaving ? null : step === "phone" ? (
            <>
              <h1 className="text-3xl font-bold">
                {asSeller
                  ? "Sign in to your shop"
                  : next
                    ? "Welcome to Afia"
                    : "Sign in to Afia"}
              </h1>
              <p className="mt-2 text-stone-600">
                {asSeller
                  ? "New or returning, it's the same few steps."
                  : "New or returning, it's the same few steps. Keep your cart on any phone, follow shops and see your orders."}
              </p>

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

              {phoneOn && (
                <Segmented
                  className={options?.google ? "mt-5" : "mt-8"}
                  value={method}
                  onChange={(m) => {
                    setMethod(m);
                    setError(null);
                  }}
                  options={[
                    { value: "phone", label: "Phone number" },
                    { value: "email", label: "Email" },
                  ]}
                />
              )}

              {method === "phone" ? (
                <form onSubmit={sendCode} className="mt-5">
                  <label
                    htmlFor="phone"
                    className="block text-sm font-semibold"
                  >
                    Phone number
                  </label>
                  <div className="mt-1.5 flex h-14 items-center rounded-2xl bg-white ring-1 ring-inset ring-stone-200 focus-within:ring-2 focus-within:ring-brand-500">
                    <span className="flex h-full items-center gap-1.5 border-r border-stone-200 px-4 font-semibold text-stone-600">
                      <span aria-hidden>🇳🇬</span> +234
                    </span>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      placeholder="803 123 4567"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="h-full min-w-0 flex-1 rounded-r-2xl bg-transparent px-4 text-lg font-semibold tracking-wide outline-none placeholder:font-normal placeholder:text-stone-300"
                      required
                      autoFocus
                    />
                  </div>
                  {error && (
                    <p className="mt-3 text-sm font-medium text-red-700">
                      {error}
                    </p>
                  )}
                  <Button
                    type="submit"
                    size="lg"
                    className="mt-6 w-full"
                    loading={busy}
                  >
                    Send code
                  </Button>
                  <p className="mt-4 text-center text-xs text-stone-500">
                    We&apos;ll text you a 6-digit code. Standard SMS rates may
                    apply.
                  </p>
                </form>
              ) : (
                <>
                  <EmailLogin
                    emailCodes={Boolean(options?.emailCodes)}
                    finish={finish}
                  />
                  {options && !phoneOn && (
                    <p className="mt-6 text-center text-xs text-stone-400">
                      Signing in with a phone number is coming soon.
                    </p>
                  )}
                </>
              )}
            </>
          ) : (
            <div>
              <button
                type="button"
                onClick={() => setStep("phone")}
                className="-ml-2 mb-6 flex items-center gap-1 rounded-full px-2 py-1 text-sm font-semibold text-stone-600 hover:bg-stone-100"
              >
                <ArrowLeft className="size-4" /> Change number
              </button>
              <h1 className="text-3xl font-bold">Enter the code</h1>
              <p className="mt-2 text-stone-600">
                We sent 6 digits to{" "}
                <span className="font-semibold text-ink">{phone}</span>
              </p>
              <div className="mt-8">
                <OtpInput
                  value={code}
                  onChange={setCode}
                  onComplete={verify}
                  disabled={busy}
                />
              </div>
              {error && (
                <p className="mt-3 text-sm font-medium text-red-700">{error}</p>
              )}
              <Button
                size="lg"
                className="mt-6 w-full"
                loading={busy}
                disabled={code.length !== 6}
                onClick={() => verify()}
              >
                Continue
              </Button>
              <p className="mt-5 text-center text-sm text-stone-500">
                {wait > 0 ? (
                  <>Resend code in 0:{String(wait).padStart(2, "0")}</>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendCode()}
                    disabled={busy}
                    className="font-semibold text-brand-700"
                  >
                    Resend code
                  </button>
                )}
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
