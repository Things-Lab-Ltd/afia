"use client";

import { stateLabel } from "@/lib/states";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck, Camera, Loader2, Palette, ShoppingBag, ChevronRight, Clock, Copy, ExternalLink, Globe, History, Languages, LogOut, MapPin, Pencil, Plus, ShieldAlert,
  Store, UserRound, Users,
  CreditCard,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { storeUrl } from "@/lib/config";
import ChangeName from "@/components/ChangeName";
import StoreLinkEditor from "@/components/seller/StoreLinkEditor";
import { SwitchPersonButton } from "@/components/seller/ShopPhoneLock";
import { localPhone, locationLine } from "@/lib/format";
import { openNow } from "@/lib/hours";
import { LANGUAGES, useT } from "@/lib/i18n";
import { useSeller } from "@/lib/seller";
import { useShopImage } from "@/lib/useShopImage";
import type { Shop } from "@/lib/types";
import ClosedSwitch from "@/components/seller/ClosedSwitch";
import StallTag, { stallText } from "@/components/shopper/StallTag";
import { Avatar, Badge, Card } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

export default function StorePage() {
  const router = useRouter();
  const toast = useToast();
  const { t, lang, setLang } = useT();
  const { user, logout, onShopPhone } = useAuth();
  const { shop, shops, setActiveShop, role, can, ownsAShop } = useSeller();
  const [linkOpen, setLinkOpen] = useState(false);
  const photos = useShopImage(shop?.id ?? "");
  if (!shop || !role) return null;

  const url = storeUrl(shop);
  const open = openNow(shop.hours, shop.closedUntil);
  const physical = shop.type === "PHYSICAL";
  const editHref = `/dashboard/shops/${shop.id}/edit`;
  const editable = can("shop.edit");

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{role === "STAFF" ? shop.name : t("nav.store")}</p>
        <h1 className="mt-1 font-display text-[clamp(2rem,7vw,2.8rem)] font-semibold leading-[1.08] tracking-tight text-ink">
          {role === "STAFF" ? t("nav.me") : "How buyers see you"}
        </h1>
      </div>

      {/* Desktop: the storefront and its status on the left, settings on the right. */}
      <div className="grid gap-5 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start [&>*]:min-w-0">
      <div className="space-y-5 lg:sticky lg:top-6">
      {/* Storefront preview */}
      <Card className="overflow-hidden">
        {editable && photos.inputs}
        {/* Owners and managers can tap the cover or the logo to change them right here. */}
        <button
          type="button"
          disabled={!editable}
          onClick={() => photos.pick("cover")}
          aria-label="Change cover photo"
          className="relative block h-28 w-full bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500 disabled:cursor-default"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shop.coverUrl && <img src={shop.coverUrl} alt="" className="absolute inset-0 size-full object-cover" />}
          {!shop.coverUrl && <span className="absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:22px_22px]" />}
          {editable && (
            <span className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
              {photos.busy === "cover" ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />} Cover photo
            </span>
          )}
        </button>
        <div className="px-5 pb-5">
          <button
            type="button"
            disabled={!editable}
            onClick={() => photos.pick("logo")}
            aria-label="Change logo"
            className="relative z-10 -mt-9 block disabled:cursor-default"
          >
            <Avatar name={shop.name} src={shop.logoUrl} className="size-18 rounded-3xl text-3xl ring-4 ring-white" />
            {editable && (
              <span className="absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full bg-ink text-white ring-2 ring-white">
                {photos.busy === "logo" ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
              </span>
            )}
          </button>
          <div className="mt-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-xl font-bold">
                <span className="truncate">{shop.name}</span>
                {physical && shop.status === "VERIFIED" && <BadgeCheck className="size-5 shrink-0 text-brand-600" />}
              </h2>
              <p className="text-sm text-stone-500">
                {[physical ? null : t("store.online"), shop.category?.name, `${shop._count?.products ?? 0} products`].filter(Boolean).join(" · ")}
              </p>
            </div>
            {open != null && (
              <Badge tone={open ? "green" : "stone"} icon={<Clock className="size-3" />}>
                {open ? "Open now" : "Closed"}
              </Badge>
            )}
          </div>
          {physical && stallText({ ...shop, area: null }) && <StallTag className="mt-3">{stallText({ ...shop, area: null })}</StallTag>}
          {physical && shop.status === "VERIFIED" && (
            <Badge tone="green" className="mt-3 ml-2" icon={<MapPin className="size-3" />}>
              {t("store.visitInStore")}
            </Badge>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <a href={url} target="_blank" rel="noopener" className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-stone-100 text-sm font-semibold hover:bg-stone-200">
              <ExternalLink className="size-4" /> View as buyer
            </a>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                toast("Store link copied");
              }}
              className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-stone-100 text-sm font-semibold hover:bg-stone-200"
            >
              <Copy className="size-4" /> Copy link
            </button>
          </div>
          <p className="mt-3 truncate text-center text-sm text-stone-500">{url.replace(/^https?:\/\//, "")}</p>
          {can("shop.edit") && (
            <button type="button" onClick={() => setLinkOpen(true)} className="mt-1 w-full text-center text-sm font-semibold text-brand-700">
              Change username
            </button>
          )}
        </div>
      </Card>
      {can("shop.edit") && <StoreLinkEditor key={`${shop.id}:${shop.subdomain}`} open={linkOpen} onClose={() => setLinkOpen(false)} />}

      {physical && <ClosedSwitch />}

      {role === "OWNER" && <StatusNotice shop={shop} />}
      <Group label="You">
        <div className="flex items-center gap-3 p-4">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-stone-100 text-stone-600">
            {role === "OWNER" ? <Store className="size-4.5" /> : <UserRound className="size-4.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{user?.name || t(`role.${role}`)}</p>
            <p className="text-sm text-stone-500">
              {t(`role.${role}`)} · {user?.phone ? localPhone(user.phone) : user?.email}
            </p>
          </div>
        </div>
        {!onShopPhone && <ChangeName brief />}
        {/* Wraps on narrow phones: the buttons drop under the label instead of widening the page. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-stone-100 text-stone-600">
            <Languages className="size-4.5" />
          </span>
          <p className="flex-1 font-semibold">{t("settings.language")}</p>
          <div className="flex flex-wrap gap-1.5">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                disabled={!l.ready}
                onClick={() => setLang(l.code)}
                title={l.ready ? undefined : t("common.comingSoon")}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset transition disabled:cursor-not-allowed disabled:opacity-40",
                  lang === l.code ? "bg-brand-700 text-white ring-brand-700" : "ring-stone-200 hover:bg-stone-50"
                )}
              >
                {l.label}
                {l.beta && <sup className="ml-0.5 text-[10px] font-bold uppercase opacity-70">beta</sup>}
              </button>
            ))}
          </div>
        </div>
        {!onShopPhone && (
          <Link href="/account/security" className="flex w-full items-center gap-3 p-4 font-semibold text-stone-700 hover:bg-stone-50">
            <ShieldCheck className="size-4.5" /> Login &amp; security
          </Link>
        )}
        {onShopPhone ? (
          <SwitchPersonButton className="flex w-full items-center gap-3 p-4 text-left font-semibold text-stone-700 hover:bg-stone-50" />
        ) : (
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.replace("/");
            }}
            className="flex w-full items-center gap-3 p-4 text-left font-semibold text-red-700 hover:bg-red-50"
          >
            <LogOut className="size-4.5" /> {t("nav.logout")}
          </button>
        )}
      </Group>
      </div>

      <div className="space-y-5">

      {can("shop.edit") && (
        <Group label="Settings">
          <Row href={editHref} icon={<Pencil className="size-4.5" />} title="Shop details" sub="Name, phone, description, logo" />
          <Row href="/dashboard/store/design" icon={<Palette className="size-4.5" />} title="Store design" sub="Theme, colour, layout and sections" />
          <Row href="/dashboard/store/ordering" icon={<ShoppingBag className="size-4.5" />} title="Online orders" sub="Taking orders, delivery areas and fees" />
          <Row href="/dashboard/payments" icon={<CreditCard className="size-4.5" />} title="Payments" sub="Card payments, pay small small, your shop account number" />
          {physical ? (
            <>
              <Row href={editHref} icon={<MapPin className="size-4.5" />} title="Location" sub={locationLine(shop) || shop.landmark || "Pin on the map"} />
              <Row
                href={editHref}
                icon={<Camera className="size-4.5" />}
                title="Shop-front photo"
                sub={shop.shopFrontUrl ? "Added" : "Add one to get the “Visit in store” badge"}
              />
              <Row href={editHref} icon={<Clock className="size-4.5" />} title="Opening hours" sub={shop.hours ? "Shown on the map" : "Not set"} />
            </>
          ) : (
            <Row href={editHref} icon={<Globe className="size-4.5" />} title="Online store" sub="Not on the map. Add a location if buyers can visit." />
          )}
        </Group>
      )}

      {user?.role === "ADMIN" && (
        <Group label="Afia">
          <Row href="/admin" icon={<BadgeCheck className="size-4.5" />} title="Afia admin" sub="Verification queue, shops, platform stats" />
        </Group>
      )}

      {(can("staff.manage") || can("activity.view")) && (
        <Group label="Team">
          {can("staff.manage") && <Row href="/dashboard/staff" icon={<Users className="size-4.5" />} title={t("nav.staff")} sub="Sales staff and managers, what they can do" />}
          {can("activity.view") && <Row href="/dashboard/activity" icon={<History className="size-4.5" />} title={t("nav.activity")} sub="Every sale, price change and stock change" />}
        </Group>
      )}

      {shops.length > 1 || ownsAShop ? (
        <div>
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Branches</h2>
            {ownsAShop && (
              <Link href="/dashboard/shops/new" className="flex items-center gap-1 text-sm font-semibold text-brand-700">
                <Plus className="size-4" /> Add branch
              </Link>
            )}
          </div>
          <Card className="divide-y divide-dashed divide-stone-200">
            {shops.map((s) => (
              <button key={s.id} type="button" onClick={() => setActiveShop(s.id)} className="flex w-full items-center gap-3 p-4 text-left transition hover:bg-stone-50">
                <Avatar name={s.name} src={s.logoUrl} className="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block truncate text-sm text-stone-500">
                    {[s.myRole && s.myRole !== "OWNER" ? t(`role.${s.myRole}`) : null, s.type === "ONLINE" ? t("store.online") : s.area || s.landmark || stateLabel(s.state)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {s.id === shop.id ? <Badge tone="green">Current</Badge> : <span className="text-sm font-semibold text-stone-500">Switch</span>}
              </button>
            ))}
          </Card>
        </div>
      ) : null}

      </div>
      </div>
    </div>
  );
}

// A titled group of rows: small grey label, white card, dashed lines between rows.
function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label}>
      <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{label}</h2>
      <Card className="divide-y divide-dashed divide-stone-200">{children}</Card>
    </section>
  );
}

// Verification and suspension status, for the owner.
function StatusNotice({ shop }: { shop: Shop }) {
  if (shop.status === "SUSPENDED") {
    return (
      <Notice tone="red" title="Shop hidden from buyers">
        {shop.suspendedReason || "Contact Afia support to fix this."}
      </Notice>
    );
  }
  if (shop.type !== "PHYSICAL" || shop.status === "VERIFIED") return null;
  if (shop.rejectionReason) {
    return (
      <Notice tone="amber" title="Location check not passed">
        {shop.rejectionReason} Edit your shop details to send it for checking again.
      </Notice>
    );
  }
  return (
    <Notice tone="amber" title="Waiting for a location check">
      Buyers can already find you. Once the Afia team confirms your pin{shop.shopFrontUrl ? "" : " and shop-front photo"}, you get the “Visit in
      store” badge.
    </Notice>
  );
}

function Notice({ tone, title, children }: { tone: "red" | "amber"; title: string; children: React.ReactNode }) {
  return (
    <Card className={cn("flex gap-3 p-4", tone === "red" ? "bg-red-50" : "bg-marigold-50")}>
      <ShieldAlert className={cn("size-5 shrink-0", tone === "red" ? "text-red-700" : "text-marigold-700")} />
      <div className="text-sm">
        <p className="font-bold">{title}</p>
        <p className="text-stone-600">{children}</p>
      </div>
    </Card>
  );
}

function Row({ href, icon, title, sub }: { href: string; icon: React.ReactNode; title: string; sub: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 p-4 transition hover:bg-stone-50">
      <span className="flex size-10 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block truncate text-sm text-stone-500">{sub}</span>
      </span>
      <ChevronRight className="size-5 text-stone-400" />
    </Link>
  );
}
