"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Delete, Loader2, Smartphone } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { isAwake, onPresence } from "@/lib/presence";
import type { ShopPhonePerson } from "@/lib/types";
import { Avatar } from "@/components/ui/Display";
import { cn } from "@/components/ui/cn";

const ROLE_LABEL = { OWNER: "Owner", MANAGER: "Manager", STAFF: "Sales staff" } as const;

// The shared shop phone's lock screen: tap your name, enter your PIN.
export default function ShopPhonePage() {
  const router = useRouter();
  const { user, loading, shopPhone, loadShopPhone, unlock } = useAuth();
  const [person, setPerson] = useState<ShopPhonePerson | null>(null);

  useEffect(() => {
    if (loading) return;
    if (user) router.replace("/dashboard");
    else if (!shopPhone) router.replace("/login");
  }, [loading, user, shopPhone, router]);

  // Pick up people who set their PIN since this screen opened: each minute while the phone is in
  // use, and as soon as someone picks it up again.
  useEffect(() => {
    if (person) return;
    const id = setInterval(() => isAwake() && void loadShopPhone(), 60_000);
    const off = onPresence((awake) => awake && void loadShopPhone());
    return () => {
      clearInterval(id);
      off();
    };
  }, [person, loadShopPhone]);

  if (loading || !shopPhone || user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-brand-700" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-brand-50 to-canvas px-5 pb-safe-6 pt-10">
      <div className="mx-auto w-full max-w-sm flex-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-brand-800">
          <Smartphone className="size-4" /> {shopPhone.device.name}
        </div>
        <h1 className="mt-1 text-2xl font-bold">{shopPhone.shop.name}</h1>
        {person ? (
          <PinPad
            key={person.id}
            person={person}
            onBack={() => setPerson(null)}
            onSubmit={async (pin) => {
              await unlock(person.id, pin);
              router.replace("/dashboard");
            }}
          />
        ) : (
          <People people={shopPhone.people} onPick={setPerson} />
        )}
      </div>
    </div>
  );
}

function People({ people, onPick }: { people: ShopPhonePerson[]; onPick: (p: ShopPhonePerson) => void }) {
  if (!people.length) {
    return (
      <p className="mt-8 rounded-2xl bg-white p-5 text-stone-600 ring-1 ring-stone-200">
        Nobody can use this phone yet. Each person sets a 4-digit PIN on their own phone: Afia home → “PIN for the shop phone”.
      </p>
    );
  }
  return (
    <>
      <p className="mt-6 text-stone-600">Who’s selling?</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {people.map((p) => (
          <button
            key={p.id}
            onClick={() => onPick(p)}
            className="flex flex-col items-center gap-2 rounded-3xl bg-white p-4 ring-1 ring-stone-200 transition active:scale-[0.98] hover:ring-brand-400"
          >
            <Avatar name={p.name} className="size-14 text-lg" />
            <span className="w-full truncate text-center font-semibold">{p.name}</span>
            <span className="text-xs text-stone-500">{ROLE_LABEL[p.role]}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function PinPad({ person, onBack, onSubmit }: { person: ShopPhonePerson; onBack: () => void; onSubmit: (pin: string) => Promise<void> }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const press = async (digit: string) => {
    if (busy || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError(null);
    if (next.length < 4) return;
    setBusy(true);
    try {
      await onSubmit(next);
    } catch (err) {
      setError(errorMessage(err));
      setPin("");
      setBusy(false);
    }
  };

  return (
    <div className="mt-6">
      <button onClick={onBack} className="flex items-center gap-1 text-sm font-semibold text-stone-600">
        <ArrowLeft className="size-4" /> Not {person.name.split(" ")[0]}?
      </button>
      <div className="mt-6 flex flex-col items-center">
        <Avatar name={person.name} className="size-16 text-xl" />
        <p className="mt-2 font-semibold">{person.name}</p>
        <div className="mt-5 flex gap-4" aria-label={`${pin.length} of 4 digits entered`}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cn("size-4 rounded-full ring-2 ring-brand-700", i < pin.length && "bg-brand-700")} />
          ))}
        </div>
        <p className="mt-3 h-5 text-sm font-semibold text-red-700" role="alert">
          {busy ? <Loader2 className="size-4 animate-spin text-brand-700" /> : error}
        </p>
      </div>
      <div className="mx-auto mt-4 grid max-w-72 grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Key key={d} onClick={() => press(d)}>
            {d}
          </Key>
        ))}
        <span />
        <Key onClick={() => press("0")}>0</Key>
        <Key onClick={() => setPin((p) => p.slice(0, -1))} label="Delete">
          <Delete className="size-6" />
        </Key>
      </div>
    </div>
  );
}

function Key({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label?: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="flex h-16 items-center justify-center rounded-2xl bg-white text-2xl font-semibold ring-1 ring-stone-200 transition active:scale-95 active:bg-stone-100"
    >
      {children}
    </button>
  );
}
