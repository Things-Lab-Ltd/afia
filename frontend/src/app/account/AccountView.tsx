"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, BellRing, Bookmark, ChevronRight, Flag, Heart, LogOut, Megaphone, Phone, ReceiptText, ShieldCheck, Store, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSaved } from "@/lib/buyer";
import { storeUrl } from "@/lib/config";
import { formatDate, formatDateTime, localPhone, money } from "@/lib/format";
import { orderStatusText } from "@/lib/orders";
import { priceLabel, wasLabel } from "@/lib/productPrice";
import type { AppNotification, BuyerOrder, Dispute, MarketRequest, SavedShopRow, User, WishlistRow } from "@/lib/types";
import { REASON_LABEL, STATUS_LABEL, statusTone } from "@/components/trust/DisputeThread";
import PushToggle from "@/components/seller/PushToggle";
import LanguagePicker from "@/components/LanguagePicker";
import ChangeName from "@/components/ChangeName";
import { Button } from "@/components/ui/Button";
import { Avatar, Badge, Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import Logo from "@/components/brand/Logo";
import LandingCartLink from "@/components/landing/LandingCartLink";

type Tab = "orders" | "shops" | "wishlist" | "requests" | "alerts" | "problems";
const TABS: { value: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: "orders", label: "Orders", icon: ReceiptText },
  { value: "shops", label: "Shops", icon: Bookmark },
  { value: "wishlist", label: "Wishlist", icon: Heart },
  { value: "requests", label: "Asks", icon: Megaphone },
  { value: "alerts", label: "Alerts", icon: Bell },
  { value: "problems", label: "Problems", icon: Flag },
];

// A buyer's own page: orders and receipts from every shop, saved shops, wishlist.
export default function AccountView() {
  const { user, loading, onShopPhone, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.some((t) => t.value === params.get("tab")) ? params.get("tab") : "orders") as Tab;

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent("/account")}`);
  }, [loading, user, router]);

  if (!user) return null;
  if (onShopPhone) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState icon={<Store className="size-7" />} title="This is the shop phone" body="Your orders and saved shops are on your own phone." />
      </main>
    );
  }
  const contact = user.email ?? (user.phone ? localPhone(user.phone) : "");
  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-4">
      <header className="flex items-center gap-2">
        <Link href="/" className="mr-auto font-display text-xl font-semibold text-brand-800" aria-label="Afia home">
          <Logo />
        </Link>
        <LandingCartLink />
        <Link href="/dashboard" className="rounded-full px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-50">
          My business
        </Link>
      </header>

      {/* The shopper's "pass": who's signed in, in the receipt style used for carts and orders. */}
      <section className="relative mt-4 overflow-hidden rounded-[28px] bg-brand-950 px-6 pb-6 pt-5 text-white">
        <div aria-hidden className="absolute -right-10 -top-16 size-48 rounded-full bg-brand-700/40 blur-2xl" />
        <p className="relative text-xs font-bold uppercase tracking-[0.18em] text-marigold-400">Shopping on Afia</p>
        <h1 className="relative mt-2 truncate font-display text-[clamp(2.4rem,9vw,3.4rem)] font-semibold leading-[1.05] tracking-[-0.03em]">
          {user.name || "My account"}
        </h1>
        <div aria-hidden className="relative my-4">
          <span className="absolute -left-9 -top-3 size-6 rounded-full bg-canvas" />
          <span className="absolute -right-9 -top-3 size-6 rounded-full bg-canvas" />
          <span className="block border-t-2 border-dashed border-white/20" />
        </div>
        <div className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
          <span className="truncate text-brand-100">{contact}</span>
          <Link href="/#search" className="font-semibold text-marigold-400 hover:text-marigold-300">
            Find something →
          </Link>
        </div>
      </section>

      {/* Every tab in view at once: two rows of three on phones, one row from sm up. */}
      <nav aria-label="Your things" className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {TABS.map(({ value, label, icon: Icon }) => {
          const on = tab === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => router.replace(`${pathname}?tab=${value}`)}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold transition",
                on ? "bg-ink text-white" : "bg-white text-stone-700 ring-1 ring-inset ring-stone-200 hover:bg-stone-50"
              )}
            >
              {/* Icons give way on the narrowest phones so every label shows in full. */}
              <Icon className="size-4 shrink-0 max-[380px]:hidden" /> <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-5">
        {tab === "orders" && <Orders />}
        {tab === "shops" && <Shops />}
        {tab === "wishlist" && <Wishlist />}
        {tab === "requests" && <Requests />}
        {tab === "alerts" && <Alerts />}
        {tab === "problems" && <Problems />}
      </div>

      <section aria-label="Settings" className="mt-10">
        <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-[0.14em] text-stone-400">Settings</h2>
        <div className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-white shadow-soft">
          <Link href="/account/security" className="flex items-center gap-3 p-4 font-semibold hover:bg-stone-50">
            <ShieldCheck className="size-4.5 text-stone-500" /> <span className="flex-1">Login &amp; security</span> <ChevronRight className="size-4 text-stone-400" />
          </Link>
          <ChangeName />
          <ContactPhone />
          <LanguagePicker className="p-4" />
          <button type="button" onClick={() => logout().then(() => router.replace("/"))} className="flex w-full items-center gap-3 p-4 text-left font-semibold text-red-700 hover:bg-red-50">
            <LogOut className="size-4.5" /> Log out
          </button>
        </div>
      </section>
    </main>
  );
}

function Orders() {
  const [orders, setOrders] = useState<BuyerOrder[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const page = (cursor: string | null) =>
    api<{ orders: BuyerOrder[]; nextCursor: string | null }>(`/api/me/orders${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { auth: true })
      .then((d) => {
        setOrders((list) => [...(cursor ? (list ?? []) : []), ...d.orders]);
        setNext(d.nextCursor);
      })
      .catch((err) => setError(errorMessage(err)));
  useEffect(() => {
    page(null);
  }, []);
  const more = () => {
    setBusy(true);
    page(next).finally(() => setBusy(false));
  };

  if (!orders) return error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-48" />;
  if (!orders.length) {
    return <EmptyState icon={<ReceiptText className="size-7" />} title="No orders yet" body="Orders you place on Afia stores with your email show up here." />;
  }
  return (
    <div className="space-y-3">
      {orders.map((o) => {
        const isOrder = o.source === "STOREFRONT";
        const label = isOrder ? o.invoiceRef : (o.receiptRef ?? o.invoiceRef);
        const state =
          isOrder && o.orderStatus && o.status !== "PAID"
            ? orderStatusText(o.orderStatus, o.fulfillment)
            : o.status === "PAID"
              ? "Paid"
              : "Not paid yet";
        return (
          <Link key={o.publicToken} href={`/i/${o.publicToken}`} className="block rounded-3xl bg-white p-4 shadow-soft ring-1 ring-stone-900/5 transition hover:bg-stone-50">
            <div className="flex items-center gap-3">
              <Avatar name={o.shop.name} src={o.shop.logoUrl} className="size-10" />
              <p className="min-w-0 flex-1 truncate font-semibold">{o.shop.name}</p>
              <Badge tone={o.status === "PAID" ? "green" : "amber"}>{state}</Badge>
            </div>
            <div className="mt-3 flex items-end justify-between gap-3 border-t-2 border-dashed border-stone-100 pt-3">
              <p className="min-w-0 text-sm text-stone-500">
                <span className="block truncate font-mono text-xs text-stone-400">{label}</span>
                {o.itemCount} item{o.itemCount === 1 ? "" : "s"} · {formatDate(o.createdAt)}
              </p>
              <p className="shrink-0 font-display text-xl font-semibold tabular">{money(o.totalKobo)}</p>
            </div>
          </Link>
        );
      })}
      {next && (
        <Button variant="secondary" className="w-full" loading={busy} onClick={more}>
          Show older
        </Button>
      )}
    </div>
  );
}

function Shops() {
  const s = useSaved();
  const toast = useToast();
  const [shops, setShops] = useState<SavedShopRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ shops: SavedShopRow[] }>("/api/me/saved-shops", { auth: true })
      .then((d) => setShops(d.shops))
      .catch((err) => setError(errorMessage(err)));
  }, []);
  if (!shops) return error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-48" />;
  // Live state from the shared store, so changes here and on store pages agree.
  const list = s.ready ? shops.filter((x) => s.isSaved(x.id)) : shops;
  if (!list.length) return <EmptyState icon={<Bookmark className="size-7" />} title="No saved shops" body="Tap the bookmark on a store to keep it here." />;
  const fail = (err: unknown) => toast(errorMessage(err), "error");
  return (
    <div className="space-y-2">
      {list.map((shop) => {
        const following = s.ready ? s.follows(shop.id) : shop.follow;
        return (
          <Card key={shop.id} className="flex items-center gap-3 p-3">
            <a href={storeUrl(shop)} className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={shop.name} src={shop.logoUrl} className="size-11" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{shop.name}</p>
                <p className="truncate text-sm text-stone-500">{shop.type === "ONLINE" ? "Online store" : shop.area || "Shop"}</p>
              </div>
            </a>
            <button
              type="button"
              onClick={() => s.setFollow(shop.id, !following).catch(fail)}
              className="rounded-full p-2 text-stone-500 hover:bg-stone-100"
              aria-label={following ? `Stop following ${shop.name}` : `Follow ${shop.name}`}
              aria-pressed={following}
              title={following ? "Following: you'll hear about sales" : "Follow for sale alerts"}
            >
              {following ? <BellRing className="size-5 text-brand-700" /> : <Bell className="size-5" />}
            </button>
            <button type="button" onClick={() => s.toggleShop(shop.id).catch(fail)} className="rounded-full p-2 text-stone-400 hover:text-red-600" aria-label={`Remove ${shop.name}`}>
              <Trash2 className="size-4.5" />
            </button>
          </Card>
        );
      })}
    </div>
  );
}

function Wishlist() {
  const s = useSaved();
  const toast = useToast();
  const [items, setItems] = useState<WishlistRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ items: WishlistRow[] }>("/api/me/wishlist", { auth: true })
      .then((d) => setItems(d.items))
      .catch((err) => setError(errorMessage(err)));
  }, []);
  if (!items) return error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-48" />;
  const list = s.ready ? items.filter((i) => s.inWishlist(i.product.id)) : items;
  if (!list.length) return <EmptyState icon={<Heart className="size-7" />} title="Your wishlist is empty" body="Tap the heart on a product to keep it here." />;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {list.map(({ product: p, shop, available }) => {
        const was = wasLabel(p);
        return (
          <li key={p.id} className="relative">
            <Link href={`/p/${p.id}`} className={available ? "" : "pointer-events-none opacity-60"}>
              <ProductThumb src={p.images[0]?.url} name={p.name} className="aspect-square w-full rounded-2xl" />
              <p className="mt-2 truncate font-medium">{p.name}</p>
              <p className="text-sm">
                {available ? (
                  <>
                    <span className="font-bold tabular">{priceLabel(p)}</span> {was && <s className="text-xs text-stone-400">{was}</s>}
                  </>
                ) : (
                  <span className="text-stone-500">No longer available</span>
                )}
              </p>
              <p className="truncate text-xs text-stone-500">{shop.name}</p>
            </Link>
            <button
              type="button"
              onClick={() => s.toggleWishlist(p.id).catch((err) => toast(errorMessage(err), "error"))}
              className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full bg-white/90 shadow-soft"
              aria-label={`Remove ${p.name} from wishlist`}
            >
              <Heart className="size-4 fill-red-500 text-red-500" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// Sale alerts from followed shops, back-in-stock alerts and answers to questions.
function Alerts() {
  const [list, setList] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ notifications: AppNotification[] }>("/api/notifications?scope=buyer&limit=50", { auth: true })
      .then((d) => {
        setList(d.notifications);
        const unread = d.notifications.filter((n) => !n.readAt).map((n) => n.id);
        if (unread.length) api("/api/notifications/read", { method: "POST", auth: true, body: { ids: unread } }).catch(() => {});
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);
  return (
    <div className="space-y-3">
      <PushToggle offText="Get sale and back-in-stock alerts on this phone, even when Afia is closed." />
      {!list ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-32" />
      ) : list.length === 0 ? (
        <EmptyState icon={<Bell className="size-7" />} title="No alerts yet" body="Follow a shop to hear about its sales, or tap “Tell me” on a sold-out item." />
      ) : (
        list.map((n) => {
          const body = (
            <Card className={`p-3 ${n.readAt ? "" : "ring-2 ring-brand-200"}`}>
              <p className="font-semibold">{n.title}</p>
              <p className="text-sm text-stone-600">{n.body}</p>
              <p className="mt-1 text-xs text-stone-400">{formatDateTime(n.createdAt)}</p>
            </Card>
          );
          return n.url ? (
            <Link key={n.id} href={n.url} className="block">
              {body}
            </Link>
          ) : (
            <div key={n.id}>{body}</div>
          );
        })
      )}
    </div>
  );
}

// "Ask the market" requests and how many shops answered.
function Requests() {
  const [rows, setRows] = useState<MarketRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ requests: MarketRequest[] }>("/api/me/market", { auth: true })
      .then((d) => setRows(d.requests))
      .catch((err) => setError(errorMessage(err)));
  }, []);
  if (error) return <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>;
  if (!rows) return <Skeleton className="h-40 rounded-3xl" />;
  return (
    <div className="space-y-3">
      <Link href="/account/market" className="flex items-center gap-3 rounded-3xl bg-brand-700 p-4 text-white">
        <Megaphone className="size-5" />
        <span className="flex-1 font-semibold">Can&apos;t find something? Ask the market</span>
      </Link>
      {rows.map((r) => (
        <Link key={r.id} href={`/account/market/${r.id}`} className="block rounded-3xl bg-white p-4 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate font-semibold">“{r.text}”</p>
            <Badge tone={r.responses.length ? "green" : "stone"}>{r.responses.length} answer{r.responses.length === 1 ? "" : "s"}</Badge>
          </div>
          <p className="text-sm text-stone-500">{formatDate(r.createdAt)}{r.status === "CLOSED" ? " · closed" : ""}</p>
        </Link>
      ))}
    </div>
  );
}

// Problems the buyer raised about orders (disputes).
function Problems() {
  const [rows, setRows] = useState<Dispute[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ disputes: Dispute[] }>("/api/me/disputes", { auth: true })
      .then((d) => setRows(d.disputes))
      .catch((err) => setError(errorMessage(err)));
  }, []);
  if (error) return <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>;
  if (!rows) return <Skeleton className="h-40 rounded-3xl" />;
  if (!rows.length) return <EmptyState icon={<Flag className="size-7" />} title="No problems" body="If something goes wrong with an order, open it and tap Report a problem." />;
  return (
    <ul className="space-y-2">
      {rows.map((d) => (
        <li key={d.id}>
          <Link href={`/account/disputes/${d.id}`} className="block rounded-3xl bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate font-semibold">{d.shop.name}</p>
              <Badge tone={statusTone(d.status)}>{STATUS_LABEL[d.status]}</Badge>
            </div>
            <p className="text-sm text-stone-500">{REASON_LABEL[d.reason]} · Order {d.order.number} · {formatDate(d.createdAt)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// A phone number the buyer types in, no code (SMS codes can't be sent yet). Shops use it to reach
// them, and checkout fills it in. It isn't used to log in or to find receipts.
function ContactPhone() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const saved = user?.contactPhone ?? user?.phone ?? null;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (phone: string) => {
    setBusy(true);
    setError(null);
    try {
      const { user: u } = await api<{ user: User }>("/api/auth/me", { method: "PATCH", auth: true, body: { contactPhone: phone } });
      setUser(u);
      setOpen(false);
      toast(phone ? "Phone number saved" : "Phone number removed");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(user?.contactPhone ? localPhone(user.contactPhone) : "");
          setOpen(true);
        }}
        className="flex w-full items-center gap-3 p-4 text-left hover:bg-stone-50"
      >
        <Phone className="size-4.5 text-stone-500" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Phone number</span>
          <span className="block truncate text-sm text-stone-500">{saved ? localPhone(saved) : "Add one so shops can reach you about orders"}</span>
        </span>
        <ChevronRight className="size-4 text-stone-400" />
      </button>
    );
  }
  return (
    <form
      className="space-y-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save(value);
      }}
    >
      <Field label="Phone number" htmlFor="contact-phone" hint="Shops use it to reach you about orders. We fill it in when you check out." error={error ?? undefined}>
        <Input id="contact-phone" type="tel" inputMode="tel" autoComplete="tel" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0803 123 4567" autoFocus />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>
          Save
        </Button>
        {user?.contactPhone && (
          <Button type="button" variant="ghost" className="text-red-700" disabled={busy} onClick={() => save("")}>
            Remove
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
