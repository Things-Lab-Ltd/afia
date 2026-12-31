"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Globe, Store } from "lucide-react";
import { ApiError, errorMessage } from "@/lib/api";
import { localPhone } from "@/lib/format";
import type { Hours, Shop, StoreType } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { guessState, STATE_NAMES, STATES } from "@/lib/states";
import { cn } from "@/components/ui/cn";
import CategorySelect from "./CategorySelect";
import HoursEditor, { DEFAULT_HOURS } from "./HoursEditor";
import UsernameField, { type UsernameCheck, usernameFrom } from "./UsernameField";

const PinPicker = dynamic(() => import("./PinPicker"), { ssr: false, loading: () => <Skeleton className="h-80 rounded-3xl" /> });

export interface ShopPayload {
  type: StoreType;
  name: string;
  categoryId: string | null;
  description: string;
  phone: string;
  whatsapp: string | null;
  latitude: number | null;
  longitude: number | null;
  addressLine: string;
  building: string;
  floor: string;
  line: string;
  shopNumber: string;
  landmark: string;
  area: string;
  hours: Hours | null;
  state: string | null;
  // New shops only: the username, which is the store link. Changed later from Store settings.
  username?: string;
  // First shop only: who invited this seller (their 6-letter code). Blank means nobody.
  inviteCode?: string;
}

interface Props {
  initial?: Shop;
  defaultPhone?: string;
  submitLabel: string;
  onSubmit: (payload: ShopPayload) => Promise<void>;
  // New shops go one step at a time; editing shows every section at once.
  stepped?: boolean;
  // First shop: ask who invited them, filled in from an invite link if they opened one.
  askInvite?: boolean;
  initialInvite?: string;
}

type Section = "type" | "about" | "location" | "hours";

const SECTIONS: Record<Section, { title: string; heading: string; sub: string }> = {
  type: { title: "What kind of store is it?", heading: "Store type", sub: "You can change this later." },
  about: { title: "Tell buyers about your store", heading: "About the store", sub: "This is what people see when they find you." },
  location: {
    title: "Where is your shop?",
    heading: "Location",
    sub: "Best done standing at your shop entrance, so the pin is exact. Add the line and shop number so buyers find you inside the market.",
  },
  hours: { title: "When are you open?", heading: "Opening hours", sub: "Buyers see “Open now” or “Closed” on the map." },
};

const TYPE_OPTIONS: { value: StoreType; icon: typeof Store; title: string; body: string; points: string[] }[] = [
  {
    value: "PHYSICAL",
    icon: Store,
    title: "I have a shop people can visit",
    body: "A shop, stall or office in a market, plaza or street.",
    points: ["Shown on the Afia map", "“Visit in store” badge once we confirm it", "Online store link too"],
  },
  {
    value: "ONLINE",
    icon: Globe,
    title: "I sell online only",
    body: "Instagram, WhatsApp or home-based. No shop to visit.",
    points: ["Your own store link to share", "Invoices, receipts and stock", "Not shown on the map"],
  },
];

export default function ShopForm({ initial, defaultPhone, submitLabel, onSubmit, stepped, askInvite, initialInvite }: Props) {
  const [type, setType] = useState<StoreType>(initial?.type ?? "PHYSICAL");
  const [form, setForm] = useState({
    name: initial?.name ?? "",
    categoryId: initial?.categoryId ?? "",
    description: initial?.description ?? "",
    phone: localPhone(initial?.phone ?? defaultPhone),
    whatsapp: localPhone(initial?.whatsapp ?? initial?.phone ?? defaultPhone),
    addressLine: initial?.addressLine ?? "",
    building: initial?.building ?? "",
    floor: initial?.floor ?? "",
    line: initial?.line ?? "",
    shopNumber: initial?.shopNumber ?? "",
    landmark: initial?.landmark ?? "",
    area: initial?.area ?? "",
  });
  // The shop's state: picked by the seller, or filled in from the pin until they pick one.
  const [state, setState] = useState(initial?.state ?? "");
  const [statePicked, setStatePicked] = useState(Boolean(initial?.state));
  const [pin, setPin] = useState(
    initial?.latitude != null && initial?.longitude != null ? { lat: initial.latitude, lng: initial.longitude } : null
  );
  const [hours, setHours] = useState<Hours>(initial?.hours ?? DEFAULT_HOURS);
  // New shop: the username follows the store name until the owner types their own.
  const creating = !initial;
  const [username, setUsername] = useState("");
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [usernameCheck, setUsernameCheck] = useState<UsernameCheck | null>(null);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const onUsernameCheck = useCallback((c: UsernameCheck | null) => setUsernameCheck(c), []);
  const shownUsername = usernameEdited ? username : usernameFrom(form.name);
  // Untouched (null): shows the code from the invite link, which is only known after the page loads.
  const [typedInvite, setInvite] = useState<string | null>(null);
  const invite = typedInvite ?? initialInvite ?? "";
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const physical = type === "PHYSICAL";
  const onPin = useCallback(
    (p: { lat: number; lng: number }) => {
      setPin(p);
      if (!statePicked) setState(guessState(p.lat, p.lng));
    },
    [statePicked]
  );
  const sections: Section[] = physical ? ["type", "about", "location", "hours"] : ["type", "about"];
  const current = sections[Math.min(step, sections.length - 1)];
  const lastStep = step >= sections.length - 1;

  const field = (key: keyof typeof form) => ({
    id: key,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });
  const usernameProblem = () => {
    if (!creating) return null;
    if (shownUsername.length < 3) return "Choose a username for your store link (at least 3 letters or numbers).";
    if (usernameCheck?.name === shownUsername && !usernameCheck.available) return usernameCheck.reason ?? "That username isn't available. Try another.";
    return null;
  };

  const check = (section: Section) => {
    if (section === "about" && form.name.trim().length < 2) return "Enter your store's name.";
    if (section === "about" && !form.phone.trim()) return "Enter a phone number buyers can call.";
    if (section === "about" && askInvite && invite.trim() && !/^[A-Za-z0-9]{6}$/.test(invite.replace(/\s+/g, ""))) {
      setInviteError("Invite codes are 6 letters and numbers");
      return "Check the invite code, or leave it empty.";
    }
    if (section === "about") return usernameProblem();
    if (section === "location" && physical && !pin) return "Move the map so the pin sits on your shop.";
    if (section === "location" && physical && !state) return "Pick the state your shop is in.";
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stepped && !lastStep) {
      const problem = check(current);
      if (problem) return setError(problem);
      setError(null);
      setStep(step + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const problem = check("about") ?? check("location");
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        ...form,
        type,
        categoryId: form.categoryId || null,
        whatsapp: form.whatsapp || null,
        state: state || null,
        latitude: physical ? pin!.lat : null,
        longitude: physical ? pin!.lng : null,
        hours: physical ? hours : null,
        ...(creating && { username: shownUsername }),
        ...(creating && askInvite && invite.trim() && { inviteCode: invite }),
      });
    } catch (err) {
      // Taken between the check and saving: send them back to the username box.
      if (err instanceof ApiError && err.code === "USERNAME_TAKEN") {
        setUsernameError(err.message);
        if (stepped) setStep(sections.indexOf("about"));
      }
      if (err instanceof ApiError && err.code === "INVITE_CODE") {
        setInviteError(err.message);
        if (stepped) setStep(sections.indexOf("about"));
      }
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const typePicker = (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
      {TYPE_OPTIONS.map((o) => {
        const selected = type === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setType(o.value)}
            className={cn(
              "relative rounded-3xl p-4 text-left ring-2 ring-inset transition",
              selected ? "bg-brand-50/60 ring-brand-600" : "bg-white ring-stone-200 hover:ring-stone-300"
            )}
          >
            {selected && (
              <span className="absolute right-3 top-3 flex size-6 items-center justify-center rounded-full bg-brand-700 text-white">
                <Check className="size-4" />
              </span>
            )}
            <span className={cn("flex size-11 items-center justify-center rounded-2xl", selected ? "bg-brand-700 text-white" : "bg-stone-100 text-stone-600")}>
              <o.icon className="size-5" />
            </span>
            <span className="mt-3 block pr-6 font-bold">{o.title}</span>
            <span className="mt-0.5 block text-sm text-stone-500">{o.body}</span>
            <ul className="mt-3 space-y-1 text-sm text-stone-700">
              {o.points.map((p) => (
                <li key={p} className="flex gap-1.5">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-brand-600" />
                  {p}
                </li>
              ))}
            </ul>
          </button>
        );
      })}
      {initial && initial.type === "PHYSICAL" && !physical && (
        <p className="rounded-2xl bg-marigold-50 p-3 text-sm text-marigold-700 sm:col-span-2">
          Your shop will be removed from the map and lose its “Visit in store” badge.
        </p>
      )}
    </div>
  );

  const stateSelect = (
    <Field
      label={physical ? "State" : "Which state are you based in?"}
      htmlFor="state"
      optional={!physical}
      hint={physical && state && !statePicked ? "Filled in from your pin. Change it if it's wrong." : undefined}
    >
      <Select
        id="state"
        value={state}
        onChange={(e) => {
          setState(e.target.value);
          setStatePicked(Boolean(e.target.value));
        }}
      >
        <option value="">Choose a state</option>
        {STATE_NAMES.map((n) => (
          <option key={n} value={n}>
            {n === "FCT" ? "FCT (Abuja)" : n}
          </option>
        ))}
      </Select>
    </Field>
  );

  const about = (
    <div className="space-y-4">
      <Field label="Store name" htmlFor="name">
        <Input {...field("name")} required minLength={2} maxLength={80} placeholder="e.g. Ada Fabrics" />
      </Field>
      {creating && (
        <UsernameField
          value={shownUsername}
          onChange={(v) => {
            setUsernameEdited(true);
            setUsername(v);
            setUsernameError(null);
          }}
          checkPath="/api/shops/username/check"
          error={usernameError}
          onCheck={onUsernameCheck}
        />
      )}
      <Field label="What do you mainly sell?" htmlFor="categoryId">
        <CategorySelect id="categoryId" value={form.categoryId} onChange={(v) => setForm((f) => ({ ...f, categoryId: v }))} parentsOnly />
      </Field>
      <Field label="Short description" htmlFor="description" optional>
        <Textarea {...field("description")} rows={3} maxLength={1000} placeholder="Lace, ankara and george wrappers. Wholesale and retail." />
      </Field>
      {!physical && stateSelect}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone for calls" htmlFor="phone">
          <Input {...field("phone")} type="tel" inputMode="tel" required placeholder="0803 123 4567" />
        </Field>
        <Field label="WhatsApp number" htmlFor="whatsapp" optional>
          <Input {...field("whatsapp")} type="tel" inputMode="tel" placeholder="0803 123 4567" />
        </Field>
      </div>
      {creating && askInvite && (
        <Field label="Invite code" htmlFor="inviteCode" optional hint="Did another trader tell you about Afia? Type their code so they get their reward." error={inviteError}>
          <Input
            id="inviteCode"
            value={invite}
            onChange={(e) => {
              setInvite(e.target.value.toUpperCase());
              setInviteError(null);
            }}
            maxLength={8}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="e.g. 7KQ2MX"
            className="uppercase tracking-widest"
          />
        </Field>
      )}
    </div>
  );

  const location = (
    <div className="space-y-4">
      {stateSelect}
      <PinPicker value={pin} onChange={onPin} near={state ? STATES[state] : null} />
      <Field label="Market, building or plaza" htmlFor="building" optional>
        <Input {...field("building")} placeholder="Ogbete Main Market / Unity Plaza" />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Line / block" htmlFor="line" optional>
          <Input {...field("line")} placeholder="Line 5" />
        </Field>
        <Field label="Shop no." htmlFor="shopNumber" optional>
          <Input {...field("shopNumber")} placeholder="14B" />
        </Field>
        <Field label="Floor" htmlFor="floor" optional>
          <Input {...field("floor")} placeholder="2" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Street address" htmlFor="addressLine" optional>
          <Input {...field("addressLine")} placeholder="12 Okpara Avenue" />
        </Field>
        <Field label="Area" htmlFor="area" optional>
          <Input {...field("area")} placeholder="New Haven" />
        </Field>
      </div>
      <Field label="Nearby landmark" htmlFor="landmark" optional hint="How would you describe it on the phone? This is what buyers look for.">
        <Input {...field("landmark")} placeholder="Opposite UBA, beside the filling station" />
      </Field>
    </div>
  );

  const content: Record<Section, React.ReactNode> = {
    type: typePicker,
    about,
    location,
    hours: <HoursEditor value={hours} onChange={setHours} />,
  };

  return (
    <form onSubmit={submit} className="space-y-5 pb-28 sm:pb-0">
      {stepped && (
        <div>
          <div className="flex gap-1.5">
            {sections.map((s, i) => (
              <span key={s} className={cn("h-1.5 flex-1 rounded-full transition-colors", i <= step ? "bg-brand-600" : "bg-stone-200")} />
            ))}
          </div>
          <p className="mt-5 text-sm font-semibold text-brand-700">
            Step {step + 1} of {sections.length}
          </p>
          <h1 className="mt-1 text-3xl font-bold leading-tight">{SECTIONS[current].title}</h1>
          <p className="mt-1 text-stone-600">{SECTIONS[current].sub}</p>
        </div>
      )}

      {/* Editing on a big screen: the sections flow into two columns instead of one long narrow one. */}
      <div className={stepped ? "space-y-5" : "space-y-5 xl:columns-2 xl:gap-5 xl:space-y-0"}>
      {(stepped ? [current] : sections).map((s) => (
        <Card key={s} className={cn("p-4 sm:p-6", !stepped && "xl:mb-5 xl:break-inside-avoid")}>
          {!stepped && (
            <div className="mb-4">
              <h2 className="text-lg font-bold">{SECTIONS[s].heading}</h2>
              <p className="text-sm text-stone-500">{SECTIONS[s].sub}</p>
            </div>
          )}
          {content[s]}
        </Card>
      ))}
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}

      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur sm:static sm:border-0 sm:bg-transparent">
        <div className="mx-auto flex max-w-2xl gap-2 p-3 sm:p-0">
          {stepped && step > 0 && (
            <Button type="button" variant="secondary" size="lg" icon={<ArrowLeft className="size-5" />} onClick={() => setStep(step - 1)} aria-label="Back" />
          )}
          <Button type="submit" size="lg" className="flex-1 sm:flex-none" loading={busy}>
            {stepped && !lastStep ? (
              <>
                Continue <ArrowRight className="size-5" />
              </>
            ) : (
              submitLabel
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
