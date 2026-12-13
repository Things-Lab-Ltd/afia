import type { Metadata } from "next";
import Link from "next/link";
import { cacheLife } from "next/cache";
import { ArrowRight, BadgeCheck, CheckCircle2, MapPin, Navigation, Package, Phone, ReceiptText, Search, ShieldCheck, Store, TrendingUp } from "lucide-react";
import { API_URL } from "@/lib/config";
import { CategoryIcon, SHORT_NAMES } from "@/lib/categoryIcons";
import type { Category } from "@/lib/types";
import Logo from "@/components/brand/Logo";
import LandingAuthLinks from "@/components/LandingAuthLinks";
import { BRAND, TAGLINE } from "@/lib/brand";

export const metadata: Metadata = { title: { absolute: `${BRAND} — ${TAGLINE}` } };

// Category tiles, cached so the page can be prerendered. If the API is down or unreachable (e.g.
// during a build on the host), the page still renders without them, and tries again in minutes.
async function getCategories(): Promise<Category[]> {
  "use cache";
  try {
    const res = await fetch(`${process.env.INTERNAL_API_URL || API_URL}/api/categories`, { signal: AbortSignal.timeout(5000) });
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
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="text-2xl">
            <Logo />
          </Link>
          <nav className="flex items-center gap-1 text-sm sm:gap-2">
            <Link href="/explore" className="hidden rounded-full px-4 py-2 font-semibold text-stone-600 hover:bg-stone-100 sm:block">
              Explore map
            </Link>
            <LandingAuthLinks />
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative">
          <div className="absolute inset-x-0 top-0 -z-10 h-[640px] bg-[radial-gradient(ellipse_at_top_right,var(--color-brand-100),transparent_60%)]" />
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-12 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-brand-800 shadow-soft ring-1 ring-stone-900/5">
                <span className="size-2 rounded-full bg-brand-500" /> Shops on the map. Stores online.
              </span>
              <h1 className="mt-5 text-5xl font-bold leading-[1.02] sm:text-6xl lg:text-7xl">
                Find it <span className="text-brand-700">near you.</span>
                <br />
                Sell it <span className="relative whitespace-nowrap">smarter.<svg className="absolute -bottom-2 left-0 w-full text-marigold-400" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden><path d="M2 9C50 3 150 3 198 9" stroke="currentColor" strokeWidth="5" fill="none" strokeLinecap="round" /></svg></span>
              </h1>
              <p className="mt-6 max-w-lg text-lg text-stone-600">
                Buyers see who has what they need, the price, and whether they can walk in. Sellers, with a shop or online only, get a free app for stock, staff, invoices and receipts.
              </p>

              <form action="/explore" className="mt-8 flex max-w-lg items-center gap-2 rounded-full bg-white p-2 pl-5 shadow-lift ring-1 ring-stone-900/5">
                <Search className="size-5 shrink-0 text-stone-400" />
                <input type="search" name="q" placeholder="Phone charger, ankara, brake pads…" className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-stone-400" aria-label="Search products or shops" minLength={2} required />
                <button type="submit" className="h-11 rounded-full bg-brand-700 px-5 font-semibold text-white transition hover:bg-brand-800">
                  Search
                </button>
              </form>
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-stone-500">
                <Link href="/explore" className="flex items-center gap-1.5 font-semibold text-brand-700 hover:text-brand-800">
                  <MapPin className="size-4" /> Open the map
                </Link>
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-brand-600" /> Verified shop locations
                </span>
              </div>
            </div>

            <HeroVisual />
          </div>
        </section>

        {/* Categories */}
        {categories.length > 0 && (
          <section className="mx-auto max-w-6xl px-4 pb-20">
            <div className="flex items-end justify-between">
              <h2 className="text-2xl font-bold sm:text-3xl">What are you looking for?</h2>
              <Link href="/explore" className="hidden items-center gap-1 text-sm font-semibold text-brand-700 sm:flex">
                All shops <ArrowRight className="size-4" />
              </Link>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {categories.map((c) => (
                <Link key={c.id} href={`/explore?category=${encodeURIComponent(c.slug)}`} className="group flex items-center gap-3 rounded-3xl bg-white p-4 shadow-soft ring-1 ring-stone-900/5 transition hover:-translate-y-0.5 hover:shadow-lift">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-700 group-hover:text-white">
                    <CategoryIcon slug={c.slug} className="size-5" />
                  </span>
                  <span className="text-sm font-semibold leading-tight">{SHORT_NAMES[c.slug] ?? c.name}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Buyers */}
        <section className="bg-white py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 lg:grid-cols-2">
            <MapVisual />
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-brand-700">For buyers</p>
              <h2 className="mt-2 text-4xl font-bold leading-tight">Stop asking around. See who has it.</h2>
              <ol className="mt-8 space-y-6">
                {[
                  { icon: Search, title: "Search for it", body: "A phone charger, ankara fabric, brake pads, a school bag." },
                  { icon: MapPin, title: "See who has it nearby", body: "Shops that sell it appear on the map, nearest first, with prices where the seller lists them." },
                  { icon: Navigation, title: "Go and buy", body: "Call or WhatsApp first, then get directions straight to the shop door, down to the floor and shop number." },
                ].map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                      <Icon className="size-5" />
                    </span>
                    <div>
                      <h3 className="font-bold">{title}</h3>
                      <p className="mt-0.5 text-stone-600">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <Link href="/explore" className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-brand-700 px-6 font-semibold text-white hover:bg-brand-800">
                Explore the map <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* Sellers */}
        <section className="py-20">
          <div className="mx-auto max-w-6xl px-4">
            <div className="overflow-hidden rounded-[40px] bg-brand-900 text-white">
              <div className="grid items-center gap-10 p-8 sm:p-12 lg:grid-cols-[1fr_1.1fr] lg:p-16">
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
                  <Link href="/login" className="mt-10 inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 font-semibold text-brand-900 hover:bg-brand-50">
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
            <Link href="/login" className="hover:text-ink">Sell on Afia</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* ——— Product visuals built from the real UI pieces, not stock art ——— */

function HeroVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[460px] lg:mx-0 lg:ml-auto" aria-hidden>
      {/* Map card */}
      <div className="relative aspect-[4/5] overflow-hidden rounded-[36px] bg-[#f4f1ea] shadow-float ring-1 ring-stone-900/5">
        <MapSketch />
        <Pin x="22%" y="30%" letter="A" tone="bg-sky-100 text-sky-800" />
        <Pin x="68%" y="22%" letter="U" tone="bg-rose-100 text-rose-800" />
        <Pin x="60%" y="58%" letter="C" tone="bg-marigold-100 text-marigold-700" selected />
        <Pin x="26%" y="66%" letter="H" tone="bg-violet-100 text-violet-800" />
        <span className="absolute left-[44%] top-[44%] size-5 rounded-full border-[3px] border-white bg-blue-600 shadow-[0_0_0_10px_rgb(37_99_235/0.15)]" />
        <div className="absolute inset-x-4 top-4 flex items-center gap-2 rounded-full bg-white p-1.5 pl-4 shadow-lift">
          <Search className="size-4 text-stone-400" />
          <span className="flex-1 text-sm text-stone-500">iphone 13</span>
          <span className="rounded-full bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">Search</span>
        </div>
        <div className="absolute inset-x-4 bottom-4 rounded-3xl bg-white p-4 shadow-lift">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-marigold-100 font-display font-bold text-marigold-700">C</span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 font-bold">
                Coal City Phones <BadgeCheck className="size-4 text-brand-600" />
              </p>
              <p className="text-xs text-stone-500">Ogui Road · 380 m · <span className="font-semibold text-brand-700">Open now</span></p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <span className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-brand-700 text-xs font-semibold text-white">
              <Navigation className="size-3.5" /> Directions
            </span>
            <span className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-brand-50 text-xs font-semibold text-brand-800">
              <Phone className="size-3.5" /> Call
            </span>
          </div>
        </div>
      </div>
      {/* Floating receipt */}
      <div className="absolute -left-6 top-1/3 hidden w-52 -rotate-3 rounded-3xl bg-white p-4 shadow-float ring-1 ring-stone-900/5 sm:block lg:-left-16">
        <div className="flex items-center gap-2 text-brand-700">
          <CheckCircle2 className="size-5" />
          <span className="text-sm font-bold">Paid · RCT-0042</span>
        </div>
        <div className="mt-3 space-y-1.5 text-xs text-stone-500">
          <div className="flex justify-between"><span>iPhone 13 × 1</span><span className="font-semibold text-ink">₦520,000</span></div>
          <div className="flex justify-between"><span>Fast charger × 2</span><span className="font-semibold text-ink">₦16,000</span></div>
        </div>
        <div className="mt-3 flex justify-between border-t border-dashed border-stone-200 pt-2 text-sm font-bold">
          <span>Total</span>
          <span>₦536,000</span>
        </div>
      </div>
      {/* Floating stat */}
      <div className="absolute -right-3 top-[18%] hidden rotate-2 rounded-3xl bg-brand-800 p-4 text-white shadow-float sm:block lg:-right-8">
        <p className="text-xs text-brand-200">Sales today</p>
        <p className="font-display text-2xl font-bold">₦1.2m</p>
        <p className="flex items-center gap-1 text-xs text-brand-200">
          <TrendingUp className="size-3" /> 14 sales
        </p>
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

function MapVisual() {
  return (
    <div className="relative aspect-[5/4] overflow-hidden rounded-[36px] bg-[#f4f1ea] shadow-lift ring-1 ring-stone-900/5" aria-hidden>
      <MapSketch />
      <Pin x="30%" y="35%" letter="A" tone="bg-sky-100 text-sky-800" />
      <Pin x="62%" y="30%" letter="G" tone="bg-lime-100 text-lime-800" />
      <Pin x="48%" y="62%" letter="L" tone="bg-rose-100 text-rose-800" selected />
      <span className="absolute left-[78%] top-[56%] flex size-12 items-center justify-center rounded-full border-[3px] border-white bg-brand-700 font-bold text-white shadow-[0_0_0_6px_rgb(18_128_86/0.2)]">12</span>
      <div className="absolute bottom-4 left-4 right-4 flex gap-2 overflow-hidden sm:right-auto">
        {["Phones", "Fashion", "Groceries", "Auto"].map((c, i) => (
          <span key={c} className={`rounded-full px-3.5 py-2 text-xs font-semibold shadow-soft ${i === 0 ? "bg-brand-700 text-white" : "bg-white text-stone-700"}`}>{c}</span>
        ))}
      </div>
    </div>
  );
}

function SellerVisual() {
  const bars = [35, 55, 42, 70, 48, 82, 100];
  return (
    <div className="relative" aria-hidden>
      <div className="rounded-[32px] bg-canvas p-5 text-ink shadow-float">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-sky-100 font-display font-bold text-sky-800">A</span>
          <div className="flex-1">
            <p className="text-sm font-bold">Ada Fabrics</p>
            <p className="text-xs text-stone-500">2 branches</p>
          </div>
          <span className="rounded-full bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white">+ New sale</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-brand-800 p-4 text-white">
            <p className="text-xs text-brand-200">Sales today</p>
            <p className="font-display text-2xl font-bold">₦184,500</p>
          </div>
          <div className="rounded-2xl bg-white p-4 ring-1 ring-stone-900/5">
            <p className="text-xs text-stone-500">Unpaid</p>
            <p className="font-display text-2xl font-bold">₦62k</p>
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
              <span className={`flex size-9 items-center justify-center rounded-xl text-xs font-bold ${r.paid ? "bg-brand-50 text-brand-700" : "bg-marigold-50 text-marigold-700"}`}>{r.n[0]}</span>
              <div className="flex-1">
                <p className="text-sm font-semibold">{r.n}</p>
                <p className="text-xs text-stone-500">{r.s}</p>
              </div>
              <div className="text-right">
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
