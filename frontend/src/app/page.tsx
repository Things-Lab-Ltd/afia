import type { Metadata } from "next";
import Link from "next/link";
import { cacheLife } from "next/cache";
import { ArrowRight, BadgeCheck, MapPin, Package, ReceiptText, Store, TrendingUp, Truck } from "lucide-react";
import { SERVER_API_URL } from "@/lib/config";
import { CategoryIcon, SHORT_NAMES } from "@/lib/categoryIcons";
import type { Category } from "@/lib/types";
import Logo from "@/components/brand/Logo";
import LandingAuthLinks from "@/components/LandingAuthLinks";
import HeroSearch from "@/components/landing/HeroSearch";
import StallTag from "@/components/shopper/StallTag";
import LandingCartLink from "@/components/landing/LandingCartLink";
import { BRAND, TAGLINE } from "@/lib/brand";

export const metadata: Metadata = { title: { absolute: `${BRAND} — ${TAGLINE}` } };

// Category tiles, cached so the page can be prerendered. If the API is down or unreachable (e.g.
// during a build on the host), the page still renders without them, and tries again in minutes.
async function getCategories(): Promise<Category[]> {
  "use cache";
  try {
    const res = await fetch(`${SERVER_API_URL}/api/categories`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`categories ${res.status}`);
    const data: { categories: Category[] } = await res.json();
    cacheLife("hours");
    return data.categories;
  } catch {
    cacheLife("minutes");
    return [];
  }
}

// Cached rather than read on each render, so the page can still be prerendered.
async function CurrentYear() {
  "use cache";
  cacheLife("days");
  return <>{new Date().getFullYear()}</>;
}

export default async function Home() {
  const categories = await getCategories();

  return (
    <div className="min-h-dvh overflow-x-hidden">
      <header className="sticky top-0 z-30 border-b border-stone-200/60 bg-canvas/85 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4">
          <Link href="/" className="text-2xl">
            <Logo />
          </Link>
          <nav className="flex items-center gap-1 text-sm sm:gap-2">
            <Link href="/explore" className="hidden rounded-full px-4 py-2 font-semibold text-stone-600 hover:bg-stone-100 sm:block">
              Map
            </Link>
            <LandingCartLink />
            <LandingAuthLinks />
          </nav>
        </div>
      </header>

      <main>
        {/* The search is the headline. Beside it, what an answer looks like. */}
        <section className="mx-auto grid max-w-6xl gap-x-14 gap-y-12 px-4 pb-20 pt-10 sm:pt-16 lg:grid-cols-[1.45fr_1fr] lg:items-center lg:pb-24 lg:pt-20 [&>*]:min-w-0">
          <div>
            <p className="mb-5 flex items-center gap-2 text-sm font-semibold text-stone-500">
              <span className="size-2 rounded-full bg-marigold-400" /> Shops in Enugu&apos;s markets, and stores online
            </p>
            <HeroSearch />
            <div className="mt-8 flex flex-wrap items-center gap-2 text-sm">
              <span className="mr-1 text-stone-500">People are looking for</span>
              {POPULAR.map((q) => (
                <Link key={q} href={`/search?q=${encodeURIComponent(q)}`} className="rounded-full bg-white px-3.5 py-1.5 font-medium text-stone-700 ring-1 ring-stone-900/10 transition hover:text-brand-800 hover:ring-brand-600">
                  {q}
                </Link>
              ))}
            </div>
          </div>
          <AnswerCard />
        </section>

        {/* Categories, laid out like the market's lines: one trade per line. */}
        {categories.length > 0 && (
          <section className="border-y border-stone-200/80 bg-white">
            <div className="mx-auto max-w-6xl px-4 py-14 sm:py-16">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-3xl font-bold sm:text-4xl">Or walk the lines</h2>
                  <p className="mt-1.5 text-stone-600">Every trade in its own line, the way the market is laid out.</p>
                </div>
                <Link href="/explore" className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-800">
                  See shops on the map <ArrowRight className="size-4" />
                </Link>
              </div>
              <div className="mt-8 grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-4">
                {categories.map((c) => (
                  <Link key={c.id} href={`/search?category=${encodeURIComponent(c.slug)}`} className="group flex items-center gap-3 border-b border-stone-200/80 py-3.5 transition">
                    <CategoryIcon slug={c.slug} className="size-5 shrink-0 text-brand-600 transition group-hover:text-marigold-500" />
                    <span className="min-w-0 flex-1 font-semibold leading-tight text-stone-800 group-hover:text-brand-800 max-[380px]:text-sm">{SHORT_NAMES[c.slug] ?? c.name}</span>
                    <ArrowRight className="size-4 shrink-0 -translate-x-1 text-stone-300 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* The two real ways to buy on Afia. */}
        <section className="mx-auto max-w-6xl px-4 py-20">
          <h2 className="max-w-xl text-3xl font-bold leading-tight sm:text-4xl">Walk in, or have it brought to you.</h2>
          <div className="mt-10 grid gap-5 lg:grid-cols-2">
            <div className="overflow-hidden rounded-[32px] bg-white shadow-soft ring-1 ring-stone-900/5">
              <div className="relative h-48 bg-[#f4f1ea]" aria-hidden>
                <MapSketch />
                <Pin x="28%" y="48%" letter="A" tone="bg-sky-100 text-sky-800" />
                <Pin x="70%" y="40%" letter="N" tone="bg-rose-100 text-rose-800" />
                <Pin x="52%" y="78%" letter="C" tone="bg-marigold-100 text-marigold-700" selected />
                <span className="absolute bottom-4 left-4">
                  <StallTag>Ogbete Main Market · Line 9, Shop 31</StallTag>
                </span>
              </div>
              <div className="p-6 sm:p-8">
                <h3 className="flex items-center gap-2 text-xl font-bold">
                  <MapPin className="size-5 text-brand-600" /> Walk in
                </h3>
                <p className="mt-2 text-stone-600">Shops with a real address: the market, the line and the shop number. Call or WhatsApp first, then get directions to the door.</p>
                <Link href="/explore" className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-brand-700 px-5 font-semibold text-white hover:bg-brand-800">
                  Open the map <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
            <div className="overflow-hidden rounded-[32px] bg-white shadow-soft ring-1 ring-stone-900/5">
              <div className="flex h-48 items-center justify-center gap-3 bg-brand-50 px-6" aria-hidden>
                <div className="w-full max-w-xs rounded-3xl bg-white p-4 shadow-lift">
                  <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
                    <span>Order from Nkem Wax Prints</span>
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-800">Online store</span>
                  </div>
                  <div className="mt-3 flex justify-between text-sm">
                    <span>Ankara, 6 yards × 1</span>
                    <span className="font-semibold tabular-nums">₦21,500</span>
                  </div>
                  <div className="mt-1 flex justify-between text-sm text-stone-500">
                    <span>Delivery to Independence Layout</span>
                    <span className="tabular-nums">₦1,500</span>
                  </div>
                  <div className="mt-3 flex justify-between border-t border-dashed border-stone-200 pt-2 font-bold">
                    <span>Pay on delivery</span>
                    <span className="tabular-nums">₦23,000</span>
                  </div>
                </div>
              </div>
              <div className="p-6 sm:p-8">
                <h3 className="flex items-center gap-2 text-xl font-bold">
                  <Truck className="size-5 text-brand-600" /> Order online
                </h3>
                <p className="mt-2 text-stone-600">Stores that deliver across Enugu or keep it for you to pick up. Pay on delivery, or online where the shop takes it.</p>
                <Link href="#search" className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-brand-50 px-5 font-semibold text-brand-800 hover:bg-brand-100">
                  Search for something <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
          </div>
          <p className="mt-6 flex items-start gap-2 text-sm text-stone-500">
            <BadgeCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
            A tick beside a shop&apos;s name means Afia has checked who runs it.
          </p>
        </section>

        {/* Sellers */}
        <section className="pb-20">
          <div className="mx-auto max-w-6xl px-4">
            <div className="overflow-hidden rounded-[40px] bg-brand-900 text-white">
              <div className="grid items-center gap-10 p-6 sm:p-12 lg:grid-cols-[1fr_1.1fr] lg:p-16 [&>*]:min-w-0">
                <div>
                  <p className="text-sm font-bold uppercase tracking-wider text-marigold-400">For sellers</p>
                  <h2 className="mt-2 text-4xl font-bold leading-tight">Your whole shop, in your pocket.</h2>
                  <p className="mt-4 text-brand-100">Record sales, send invoices, and know what&apos;s in stock, all from your phone. Have a shop? Buyers find you on the map. Online only? You get your own store link.</p>
                  <ul className="mt-8 grid gap-4 sm:grid-cols-2">
                    {[
                      { icon: ReceiptText, title: "Invoices & receipts", body: "Send on WhatsApp in one tap." },
                      { icon: Package, title: "Stock that counts itself", body: "Sell, and stock goes down." },
                      { icon: TrendingUp, title: "Know your numbers", body: "Today, this week, this month." },
                      { icon: Store, title: "Staff & branches", body: "See every sale your staff make." },
                    ].map(({ icon: Icon, title, body }) => (
                      <li key={title} className="flex gap-3">
                        <Icon className="mt-0.5 size-5 shrink-0 text-marigold-400" />
                        <div>
                          <p className="font-semibold">{title}</p>
                          <p className="text-sm text-brand-200">{body}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <Link href="/login?as=seller" className="mt-10 inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 font-semibold text-brand-900 hover:bg-brand-50">
                    List your shop free <ArrowRight className="size-4" />
                  </Link>
                </div>
                <SellerVisual />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-stone-500 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Logo className="text-xl" />
            <span>© <CurrentYear /> · Made in Enugu</span>
          </div>
          <div className="flex gap-5">
            <Link href="/explore" className="hover:text-ink">Explore shops</Link>
            <Link href="/login?as=seller" className="hover:text-ink">Sell on Afia</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

const POPULAR = ["Phone charger", "Ankara", "Brake pads", "Rice"];

/* ——— Product visuals built from the real UI pieces, not stock art ——— */

// What a search answers: who has it, exactly where, and the exact price.
function AnswerCard() {
  const rows = [
    { letter: "A", tone: "bg-sky-100 text-sky-800", name: "Ada Fabrics", verified: true, place: "Ogbete Main Market · Line 9, Shop 31", price: "₦8,500", unit: "per yard", how: "Walk in · 1.2 km · Open now" },
    { letter: "U", tone: "bg-rose-100 text-rose-800", name: "Uche & Sons Textiles", verified: true, place: "New Market · Block C, Shop 4", price: "₦7,950", unit: "per yard", how: "Walk in · 2.8 km · Open now" },
    { letter: "N", tone: "bg-violet-100 text-violet-800", name: "Nkem Wax Prints", verified: false, place: null, price: "₦21,500", unit: "6 yards", how: "Online store · Delivers in Enugu" },
  ];
  return (
    <div className="relative mx-auto w-full max-w-md lg:mx-0 lg:ml-auto" aria-hidden>
      <div className="absolute -inset-3 -z-10 rotate-2 rounded-[40px] bg-brand-100/70" />
      <div className="rounded-[32px] bg-white p-2 shadow-float ring-1 ring-stone-900/5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 pb-2 pt-3">
          <p className="min-w-0 text-sm">
            <span className="font-semibold">&ldquo;ankara wax print&rdquo;</span> <span className="text-stone-500">· 3 shops have it</span>
          </p>
          <span className="text-xs font-semibold text-stone-400">Nearest first</span>
        </div>
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.name} className="rounded-3xl bg-canvas/70 p-4">
              <div className="flex items-start gap-3">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-2xl font-display font-bold ${r.tone}`}>{r.letter}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1 truncate font-bold">
                    {r.name} {r.verified && <BadgeCheck className="size-4 shrink-0 text-brand-600" />}
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">{r.how}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-display text-lg font-bold tabular-nums">{r.price}</p>
                  <p className="text-[11px] text-stone-500">{r.unit}</p>
                </div>
              </div>
              {r.place && (
                <div className="mt-3 pl-[52px]">
                  <StallTag>{r.place}</StallTag>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Pin({ x, y, letter, tone, selected }: { x: string; y: string; letter: string; tone: string; selected?: boolean }) {
  return (
    <span className={`absolute -translate-x-1/2 -translate-y-full ${selected ? "scale-125" : ""}`} style={{ left: x, top: y }}>
      <span className={`flex size-10 -rotate-45 items-center justify-center rounded-[999px_999px_999px_4px] p-[3px] shadow-lift ${selected ? "bg-brand-700" : "bg-white"}`}>
        <span className={`flex size-full rotate-45 items-center justify-center rounded-full font-display text-sm font-bold ${tone}`}>{letter}</span>
      </span>
    </span>
  );
}

function MapSketch() {
  return (
    <svg viewBox="0 0 400 500" className="absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice">
      <rect width="400" height="500" fill="#f4f1ea" />
      <path d="M260 0 C 240 120, 330 200, 300 500" stroke="#b9dcea" strokeWidth="14" fill="none" />
      <rect x="40" y="330" width="110" height="80" rx="14" fill="#dcebd5" />
      <rect x="250" y="360" width="90" height="60" rx="12" fill="#dcebd5" />
      {[60, 150, 230, 330, 420].map((y) => (
        <path key={y} d={`M0 ${y} L400 ${y - 30}`} stroke="#fff" strokeWidth="7" />
      ))}
      {[70, 170, 300].map((x) => (
        <path key={x} d={`M${x} 0 L${x + 40} 500`} stroke="#fff" strokeWidth="7" />
      ))}
      <path d="M0 270 C 120 250, 220 300, 400 210" stroke="#ecd9a6" strokeWidth="18" fill="none" />
      <path d="M0 270 C 120 250, 220 300, 400 210" stroke="#fff4d6" strokeWidth="12" fill="none" />
      <path d="M130 0 C 140 150, 90 300, 150 500" stroke="#ecd9a6" strokeWidth="16" fill="none" />
      <path d="M130 0 C 140 150, 90 300, 150 500" stroke="#fff4d6" strokeWidth="10" fill="none" />
    </svg>
  );
}

function SellerVisual() {
  const bars = [35, 55, 42, 70, 48, 82, 100];
  return (
    <div className="relative min-w-0" aria-hidden>
      <div className="rounded-[32px] bg-canvas p-4 text-ink shadow-float sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-sky-100 font-display font-bold text-sky-800">A</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">Ada Fabrics</p>
            <p className="text-xs text-stone-500">2 branches</p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">+ New sale</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {/* Amounts are sized to their tile (container query), never shortened. */}
          <div className="@container min-w-0 rounded-2xl bg-brand-800 p-3.5 text-white sm:p-4">
            <p className="text-xs text-brand-200">Sales today</p>
            <p className="whitespace-nowrap font-display text-[clamp(1rem,21cqw,1.5rem)] font-bold tabular-nums [font-stretch:85%]">₦184,500</p>
          </div>
          <div className="@container min-w-0 rounded-2xl bg-white p-3.5 ring-1 ring-stone-900/5 sm:p-4">
            <p className="text-xs text-stone-500">Unpaid</p>
            <p className="whitespace-nowrap font-display text-[clamp(1rem,21cqw,1.5rem)] font-bold tabular-nums [font-stretch:85%]">₦62,000</p>
          </div>
        </div>
        <div className="mt-3 rounded-2xl bg-white p-4 ring-1 ring-stone-900/5">
          <p className="text-xs font-bold">Last 7 days</p>
          <div className="mt-3 flex h-20 items-end gap-1.5">
            {bars.map((h, i) => (
              <span key={i} className={`flex-1 rounded-md ${i === bars.length - 1 ? "bg-brand-600" : "bg-brand-100"}`} style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <div className="mt-3 space-y-1 rounded-2xl bg-white p-2 ring-1 ring-stone-900/5">
          {[
            { n: "Chioma O.", s: "RCT-0118 · Today", a: "₦45,000", paid: true },
            { n: "Emeka N.", s: "INV-0231 · Today", a: "₦62,000", paid: false },
          ].map((r) => (
            <div key={r.n} className="flex items-center gap-3 p-2">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${r.paid ? "bg-brand-50 text-brand-700" : "bg-marigold-50 text-marigold-700"}`}>{r.n[0]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{r.n}</p>
                <p className="truncate text-xs text-stone-500">{r.s}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-bold">{r.a}</p>
                <p className={`text-[10px] font-bold ${r.paid ? "text-brand-700" : "text-marigold-700"}`}>{r.paid ? "PAID" : "UNPAID"}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
