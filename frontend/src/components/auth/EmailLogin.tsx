"use client";

import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Session } from "@/lib/types";
import OtpInput from "@/components/OtpInput";
import PasswordInput from "@/components/auth/PasswordInput";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

export type Mode = "login" | "signup" | "confirm" | "forgot" | "reset" | "code" | "codeEnter";

const RESEND_AFTER = 30;

// Email on the login page: log in with a password, make an account (opened only once the code we
// email is entered), reset a forgotten password, or get a code by email instead.
export default function EmailLogin({ emailCodes, finish, initialEmail = "", initialMode = "login", onModeChange }: { emailCodes: boolean; finish: (pending: Promise<Session>) => Promise<void>; initialEmail?: string; initialMode?: Mode; onModeChange?: (mode: Mode) => void }) {
  const { signIn } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(initialMode);
  // Staff invite emails link here with ?email= so the address they were added with is filled in.
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  // Seconds until another sign-up code can be asked for.
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const go = (next: Mode) => {
    setMode(next);
    onModeChange?.(next);
    setError(null);
    setFields({});
    setCode("");
    if (next !== "reset") setPassword("");
  };

  // Runs a step; problems show under the boxes, beside the button and as a toast.
  const run = async (step: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await step();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      if (err instanceof ApiError) {
        const f = err.fields ?? {};
        setFields({ ...(f.email && { email: f.email }), ...(f.password && { password: f.password }), ...(err.code === "WEAK_PASSWORD" && { password: message }) });
      }
    } finally {
      setBusy(false);
    }
  };

  // finish() shows its own toast on failure.
  const login = (path: string, body: unknown) => run(() => finish(signIn(path, body)));

  // The code that opens a new account (or one whose email was never confirmed) is on its way.
  const toConfirm = (message: string) => {
    toast(message);
    go("confirm");
    setWait(RESEND_AFTER);
  };

  const passwordLogin = () =>
    run(async () => {
      const pending = signIn("/api/auth/password/login", { email, password });
      try {
        await pending;
      } catch (err) {
        if (err instanceof ApiError && err.code === "EMAIL_UNVERIFIED") return toConfirm(err.message);
      }
      await finish(pending);
    });

  const signup = () =>
    run(async () => {
      await api("/api/auth/signup", { method: "POST", body: { email, password, ...(name.trim() && { name: name.trim() }) } });
      toConfirm("We sent a 6-digit code to your email.");
    });

  const resendSignup = () =>
    run(async () => {
      await api("/api/auth/signup/resend", { method: "POST", body: { email } });
      toast("New code sent. Check your email.");
      setCode("");
      setWait(RESEND_AFTER);
    });

  const confirmSignup = (c: string) => login("/api/auth/signup/verify", { email, code: c });
  const send = (path: string, then: Mode, message: string) =>
    run(async () => {
      await api(path, { method: "POST", body: { email } });
      toast(message);
      go(then);
    }).catch(() => {});

  const emailBox = (
    <Field label="Email" htmlFor="email" error={fields.email}>
      <Input id="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} aria-invalid={Boolean(fields.email) || undefined} placeholder="ada@gmail.com" required />
    </Field>
  );
  const back = (to: Mode, label: string) => (
    <button type="button" onClick={() => go(to)} className="-ml-2 flex items-center gap-1 rounded-full px-2 py-1 text-sm font-semibold text-stone-600 hover:bg-stone-100">
      <ArrowLeft className="size-4" /> {label}
    </button>
  );
  const problem = error && <p className="text-sm font-medium text-red-700">{error}</p>;
  const link = (label: string, to: Mode) => (
    <button type="button" onClick={() => go(to)} className="font-semibold text-brand-700">
      {label}
    </button>
  );

  if (mode === "login")
    return (
      <form className="mt-5 space-y-4" onSubmit={(e) => (e.preventDefault(), passwordLogin())}>
        {emailBox}
        <Field label="Password" htmlFor="password" error={fields.password}>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" invalid={Boolean(fields.password)} />
        </Field>
        <div className="flex justify-end text-sm">{link("Forgot password?", "forgot")}</div>
        {problem}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Log in
        </Button>
        {emailCodes && (
          <Button type="button" variant="secondary" size="lg" className="w-full" onClick={() => go("code")}>
            Email me a code instead
          </Button>
        )}
        <p className="text-center text-sm text-stone-600">New to Afia? {link("Create an account", "signup")}</p>
      </form>
    );

  if (mode === "signup")
    return (
      <form className="mt-5 space-y-4" onSubmit={(e) => (e.preventDefault(), signup())}>
        <Field label="Your name" htmlFor="name" optional>
          <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        {emailBox}
        <Field label="Password" htmlFor="new-password" hint="At least 8 characters. A short sentence is easy to remember and hard to guess." error={fields.password}>
          <PasswordInput id="new-password" value={password} onChange={setPassword} autoComplete="new-password" invalid={Boolean(fields.password)} />
        </Field>
        {problem}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Create account
        </Button>
        <p className="text-center text-sm text-stone-600">Already have an account? {link("Log in", "login")}</p>
      </form>
    );

  if (mode === "confirm")
    return (
      <div className="mt-5 space-y-4">
        {back("signup", "Use another email")}
        <div>
          <h2 className="font-display text-lg font-semibold">Check your email</h2>
          <p className="mt-1 text-stone-600">
            Enter the 6-digit code we sent to <span className="break-all font-semibold text-ink">{email}</span> to open your account. Can&apos;t see it? Look in your spam folder.
          </p>
        </div>
        <OtpInput value={code} onChange={setCode} onComplete={confirmSignup} disabled={busy} />
        {problem}
        <Button size="lg" className="w-full" loading={busy} disabled={code.length !== 6} onClick={() => confirmSignup(code)}>
          Confirm and continue
        </Button>
        <p className="text-center text-sm text-stone-600">
          Didn&apos;t get it?{" "}
          {wait > 0 ? (
            <span>Send a new code in {wait}s</span>
          ) : (
            <button type="button" onClick={resendSignup} disabled={busy} className="font-semibold text-brand-700 disabled:opacity-50">
              Send a new code
            </button>
          )}
        </p>
      </div>
    );

  if (mode === "forgot")
    return (
      <form className="mt-5 space-y-4" onSubmit={(e) => (e.preventDefault(), send("/api/auth/password/forgot", "reset", "If that email has an Afia account, we sent it a code."))}>
        {back("login", "Back to log in")}
        <p className="text-stone-600">Enter your email and we&apos;ll send you a code to set a new password.</p>
        {emailBox}
        {problem}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Send code
        </Button>
      </form>
    );

  if (mode === "reset")
    return (
      <form className="mt-5 space-y-4" onSubmit={(e) => (e.preventDefault(), login("/api/auth/password/reset", { email, code, password }))}>
        {back("forgot", "Use another email")}
        <p className="text-stone-600">
          Enter the code we sent to <span className="font-semibold text-ink">{email}</span>, then your new password.
        </p>
        <OtpInput value={code} onChange={setCode} disabled={busy} />
        <Field label="New password" htmlFor="reset-password" hint="At least 8 characters." error={fields.password}>
          <PasswordInput id="reset-password" value={password} onChange={setPassword} autoComplete="new-password" invalid={Boolean(fields.password)} />
        </Field>
        {problem}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>
          Set password and log in
        </Button>
      </form>
    );

  if (mode === "code")
    return (
      <form className="mt-5 space-y-4" onSubmit={(e) => (e.preventDefault(), send("/api/auth/email/code", "codeEnter", "Code sent. Check your email."))}>
        {back("login", "Use a password")}
        <p className="text-stone-600">We&apos;ll email you a 6-digit code. New here? This makes your account too.</p>
        {emailBox}
        {problem}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Email me a code
        </Button>
      </form>
    );

  return (
    <div className="mt-5 space-y-4">
      {back("code", "Use another email")}
      <p className="text-stone-600">
        Enter the code we sent to <span className="font-semibold text-ink">{email}</span>
      </p>
      <OtpInput value={code} onChange={setCode} onComplete={(c) => login("/api/auth/email/verify", { email, code: c })} disabled={busy} />
      {problem}
      <Button size="lg" className="w-full" loading={busy} disabled={code.length !== 6} onClick={() => login("/api/auth/email/verify", { email, code })}>
        Continue
      </Button>
    </div>
  );
}
