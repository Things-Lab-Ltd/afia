"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Mail,
  Phone,
  ShieldCheck,
  Store,
} from "lucide-react";
import { ApiError, api, errorMessage, setAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAuthOptions } from "@/lib/authOptions";
import { localPhone } from "@/lib/format";
import type { Session, User } from "@/lib/types";
import GoogleButton from "@/components/GoogleButton";
import OtpInput from "@/components/OtpInput";
import PasswordInput from "@/components/auth/PasswordInput";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState } from "@/components/ui/Display";
import { Field, Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

// Every way this person can log in: phone, email + password, Google. Add, change or remove them.
export default function LoginMethods() {
  const { user, loading, onShopPhone, setUser } = useAuth();
  const router = useRouter();
  const options = useAuthOptions();

  useEffect(() => {
    if (!loading && !user)
      router.replace(`/login?next=${encodeURIComponent("/account/security")}`);
  }, [loading, user, router]);

  if (!user) return null;
  if (onShopPhone) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState
          icon={<Store className="size-7" />}
          title="This is the shop phone"
          body="Change how you log in from your own phone."
        />
      </main>
    );
  }
  const ways = [user.phone, user.hasPassword, user.google].filter(
    Boolean,
  ).length;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-16">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => router.back()}
          className="flex size-10 items-center justify-center rounded-full bg-white shadow-soft"
          aria-label="Back"
        >
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">
            Your account
          </p>
          <h1 className="truncate font-display text-[34px] font-semibold leading-none tracking-tight">
            Login &amp; security
          </h1>
        </div>
      </header>
      {ways < 2 && (
        <p className="flex items-start gap-2 rounded-2xl bg-brand-50 p-3 text-sm text-brand-900">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" /> Add a second way to
          log in, so you can still get in if you lose your phone or forget a
          password.
        </p>
      )}
      <PhoneSection
        user={user}
        canText={Boolean(options?.phoneCodes)}
        onSaved={setUser}
      />
      <EmailSection
        user={user}
        emailCodes={Boolean(options?.emailCodes)}
        onSaved={setUser}
      />
      {options?.google && (
        <GoogleSection
          user={user}
          clientId={options.google.clientId}
          onSaved={setUser}
        />
      )}
      <p className="px-1 text-sm text-stone-500">
        Orders you placed with your phone number show under{" "}
        <Link href="/account" className="font-semibold text-brand-700">
          My account
        </Link>
        . They need the phone number on this account.
      </p>
    </main>
  );
}

// Shared: run a request, show problems inline and as a toast, say what changed.
function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const run = async <T,>(
    step: () => Promise<T>,
    done?: string,
  ): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const result = await step();
      if (done) toast(done);
      return result;
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast(message, "error");
      if (err instanceof ApiError)
        setFields({
          ...(err.fields ?? {}),
          ...(err.code === "WEAK_PASSWORD" && { password: message }),
          ...(err.code === "WRONG_PASSWORD" && { currentPassword: message }),
        });
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    setError(null);
    setFields({});
  };
  return { busy, error, fields, run, reset };
}

const Problem = ({ error }: { error: string | null }) =>
  error ? <p className="text-sm font-medium text-red-700">{error}</p> : null;

function Section({
  icon,
  title,
  status,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  status: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-stone-100 text-stone-600">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">{title}</h2>
          <div className="mt-0.5 text-sm text-stone-600">{status}</div>
        </div>
      </div>
      {children}
    </Card>
  );
}

function PhoneSection({
  user,
  canText,
  onSaved,
}: {
  user: User;
  canText: boolean;
  onSaved: (u: User) => void;
}) {
  const { busy, error, fields, run, reset } = useAction();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);

  const close = () => {
    setOpen(false);
    setSent(false);
    setPhone("");
    setCode("");
    reset();
  };
  const confirm = (c = code) =>
    run(async () => {
      const { user: u } = await api<{ user: User }>("/api/auth/me/phone", {
        method: "POST",
        auth: true,
        body: { phone, code: c },
      });
      onSaved(u);
      close();
    }, "Phone number saved");

  return (
    <Section
      icon={<Phone className="size-5" />}
      title="Phone number"
      status={
        !canText ? (
          user.phone ? (
            <>
              {localPhone(user.phone)} · logging in by SMS code is coming soon
            </>
          ) : (
            "Logging in by phone number is coming soon. Use email or Google for now."
          )
        ) : user.phone ? (
          <>{localPhone(user.phone)} · log in with a code by SMS</>
        ) : (
          "No phone number yet. Add one to log in by SMS and see orders you placed with it."
        )
      }
    >
      {!canText ? null : !open ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {user.phone ? "Change number" : "Add phone number"}
        </Button>
      ) : !sent ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api("/api/auth/me/phone/code", {
                method: "POST",
                auth: true,
                body: { phone },
              });
              setSent(true);
            }, "Code sent by SMS");
          }}
        >
          <Field label="Phone number" htmlFor="new-phone" error={fields.phone}>
            <Input
              id="new-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0803 123 4567"
              aria-invalid={Boolean(fields.phone) || undefined}
            />
          </Field>
          <Problem error={error} />
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              Text me a code
            </Button>
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-stone-600">
            Enter the code we texted to{" "}
            <span className="font-semibold text-ink">{phone}</span>
          </p>
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={confirm}
            disabled={busy}
          />
          <Problem error={error} />
          <div className="flex gap-2">
            <Button
              loading={busy}
              disabled={code.length !== 6}
              onClick={() => confirm()}
            >
              Save number
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

function EmailSection({
  user,
  emailCodes,
  onSaved,
}: {
  user: User;
  emailCodes: boolean;
  onSaved: (u: User) => void;
}) {
  const { busy, error, fields, run, reset } = useAction();
  const [form, setForm] = useState<
    null | "add" | "email" | "password" | "verify"
  >(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");

  const open = (f: typeof form) => {
    reset();
    setForm(f);
    setEmail(f === "add" ? (user.email ?? "") : "");
    setPassword("");
    setCurrent("");
    setCode("");
  };
  const saved = (u: User) => {
    onSaved(u);
    open(null);
  };
  const call = <T,>(method: "POST" | "PUT", path: string, body: unknown) =>
    api<T>(path, { method, auth: true, body });

  const status = user.email ? (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span className="break-all">{user.email}</span>
        {user.emailVerified ? (
          <Badge tone="green">
            <BadgeCheck className="mr-1 inline size-3.5" />
            Confirmed
          </Badge>
        ) : (
          <Badge tone="amber">Not confirmed</Badge>
        )}
      </span>
      <span className="mt-1 block">
        {user.hasPassword
          ? "Password set"
          : "No password yet. Set one to log in with this email."}
      </span>
    </>
  ) : (
    "No email yet. Add one with a password to log in without your phone."
  );

  return (
    <Section
      icon={<Mail className="size-5" />}
      title="Email and password"
      status={status}
    >
      {form === null && (
        <div className="flex flex-wrap gap-2">
          {!user.hasPassword && (
            <Button variant="secondary" onClick={() => open("add")}>
              {user.email ? "Set a password" : "Add email and password"}
            </Button>
          )}
          {user.hasPassword && (
            <>
              <Button variant="secondary" onClick={() => open("password")}>
                Change password
              </Button>
              <Button variant="secondary" onClick={() => open("email")}>
                Change email
              </Button>
            </>
          )}
          {user.email && !user.emailVerified && emailCodes && (
            <Button
              variant="secondary"
              loading={busy}
              onClick={() =>
                run(async () => {
                  await call("POST", "/api/auth/me/email/code", {});
                  open("verify");
                }, "Code sent. Check your email.")
              }
            >
              Confirm email
            </Button>
          )}
        </div>
      )}

      {form === "add" && (
        <form
          className="space-y-3"
          onSubmit={(e) => (
            e.preventDefault(),
            run(
              async () =>
                saved(
                  (
                    await call<{ user: User }>(
                      "POST",
                      "/api/auth/me/email-login",
                      { email, password },
                    )
                  ).user,
                ),
              "Email and password saved",
            )
          )}
        >
          <Field label="Email" htmlFor="add-email" error={fields.email}>
            <Input
              id="add-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
              aria-invalid={Boolean(fields.email) || undefined}
            />
          </Field>
          <Field
            label="Password"
            htmlFor="add-password"
            hint="At least 8 characters. A short sentence is easy to remember and hard to guess."
            error={fields.password}
          >
            <PasswordInput
              id="add-password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              invalid={Boolean(fields.password)}
            />
          </Field>
          <Problem error={error} />
          <FormButtons busy={busy} label="Save" onCancel={() => open(null)} />
        </form>
      )}

      {form === "email" && (
        <form
          className="space-y-3"
          onSubmit={(e) => (
            e.preventDefault(),
            run(
              async () =>
                saved(
                  (
                    await call<{ user: User }>("PUT", "/api/auth/me/email", {
                      email,
                      currentPassword: current,
                    })
                  ).user,
                ),
              "Email changed",
            )
          )}
        >
          <Field label="New email" htmlFor="change-email" error={fields.email}>
            <Input
              id="change-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
              aria-invalid={Boolean(fields.email) || undefined}
            />
          </Field>
          <Field
            label="Your password"
            htmlFor="email-current"
            error={fields.currentPassword}
          >
            <PasswordInput
              id="email-current"
              value={current}
              onChange={setCurrent}
              autoComplete="current-password"
              invalid={Boolean(fields.currentPassword)}
            />
          </Field>
          <Problem error={error} />
          <FormButtons
            busy={busy}
            label="Change email"
            onCancel={() => open(null)}
          />
        </form>
      )}

      {form === "password" && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              // Other devices are logged out; this one gets a fresh session.
              const s = await call<Session>("PUT", "/api/auth/me/password", {
                currentPassword: current,
                password,
              });
              setAccessToken(s.accessToken);
              saved(s.user);
            }, "Password changed. Other devices were logged out.");
          }}
        >
          <Field
            label="Current password"
            htmlFor="current-password"
            error={fields.currentPassword}
          >
            <PasswordInput
              id="current-password"
              value={current}
              onChange={setCurrent}
              autoComplete="current-password"
              invalid={Boolean(fields.currentPassword)}
            />
          </Field>
          <Field
            label="New password"
            htmlFor="next-password"
            hint="At least 8 characters."
            error={fields.password}
          >
            <PasswordInput
              id="next-password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              invalid={Boolean(fields.password)}
            />
          </Field>
          <Problem error={error} />
          <FormButtons
            busy={busy}
            label="Change password"
            onCancel={() => open(null)}
          />
        </form>
      )}

      {form === "verify" && (
        <div className="space-y-3">
          <p className="text-sm text-stone-600">
            Enter the code we sent to{" "}
            <span className="font-semibold text-ink">{user.email}</span>
          </p>
          <OtpInput
            value={code}
            onChange={setCode}
            disabled={busy}
            onComplete={(c) =>
              run(
                async () =>
                  saved(
                    (
                      await call<{ user: User }>(
                        "POST",
                        "/api/auth/me/email/verify",
                        { code: c },
                      )
                    ).user,
                  ),
                "Email confirmed",
              )
            }
          />
          <Problem error={error} />
          <Button variant="ghost" onClick={() => open(null)}>
            Cancel
          </Button>
        </div>
      )}
    </Section>
  );
}

function GoogleSection({
  user,
  clientId,
  onSaved,
}: {
  user: User;
  clientId: string;
  onSaved: (u: User) => void;
}) {
  const { busy, error, run } = useAction();
  const canRemove = Boolean(user.phone || user.hasPassword);
  return (
    <Section
      icon={<GoogleMark />}
      title="Google"
      status={
        user.google ? "Connected. You can log in with Google." : "Not connected"
      }
    >
      {user.google ? (
        <>
          <Button
            variant="secondary"
            loading={busy}
            disabled={!canRemove}
            onClick={() =>
              run(
                async () =>
                  onSaved(
                    (
                      await api<{ user: User }>("/api/auth/me/google", {
                        method: "DELETE",
                        auth: true,
                      })
                    ).user,
                  ),
                "Google disconnected",
              )
            }
          >
            Disconnect Google
          </Button>
          {!canRemove && (
            <p className="text-sm text-stone-500">
              Add a phone number or a password first, so you can still log in.
            </p>
          )}
        </>
      ) : (
        <div className="max-w-xs">
          <GoogleButton
            clientId={clientId}
            text="continue_with"
            onCredential={(credential) =>
              run(
                async () =>
                  onSaved(
                    (
                      await api<{ user: User }>("/api/auth/me/google", {
                        method: "POST",
                        auth: true,
                        body: { credential },
                      })
                    ).user,
                  ),
                "Google connected",
              )
            }
          />
        </div>
      )}
      <Problem error={error} />
    </Section>
  );
}

function FormButtons({
  busy,
  label,
  onCancel,
}: {
  busy: boolean;
  label: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex gap-2">
      <Button type="submit" loading={busy}>
        {label}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

const GoogleMark = () => (
  <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
    <path
      fill="#4285F4"
      d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"
    />
  </svg>
);
