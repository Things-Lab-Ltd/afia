"use client";

import { useState } from "react";
import { ChevronRight, UserRound } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { User } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

// The person's own name (not the shop's), as a settings row that opens into a small form.
// On the buyer's account page and the seller's settings. brief: the page already shows the name above.
export default function ChangeName({ brief }: { brief?: boolean }) {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const name = value.replace(/\s+/g, " ").trim();
    if (name === user?.name) return setOpen(false);
    if (name.length < 2) return setError("Enter your name, at least 2 letters");
    setBusy(true);
    setError(null);
    try {
      const { user: u } = await api<{ user: User }>("/api/auth/me", { method: "PATCH", auth: true, body: { name } });
      setUser(u);
      setOpen(false);
      toast("Name saved");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    const label = brief ? (user?.name ? "Change your name" : "Add your name") : "Your name";
    return (
      <button
        type="button"
        onClick={() => {
          setValue(user?.name ?? "");
          setError(null);
          setOpen(true);
        }}
        className="flex w-full items-center gap-3 p-4 text-left hover:bg-stone-50"
      >
        <UserRound className="size-4.5 shrink-0 text-stone-500" />
        <span className="min-w-0 flex-1">
          <span className={brief ? "block font-semibold text-stone-700" : "block font-semibold"}>{label}</span>
          {!brief && <span className="block truncate text-sm text-stone-500">{user?.name || "Add your name"}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-stone-400" />
      </button>
    );
  }
  return (
    <form
      className="space-y-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Your name" htmlFor="account-name" error={error}>
        <Input
          id="account-name"
          autoComplete="name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={80}
          placeholder="e.g. Ada Okeke"
          aria-invalid={Boolean(error)}
          autoFocus
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>
          Save
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
