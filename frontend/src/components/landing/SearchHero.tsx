"use client";

import { ArrowRight, MapPinned, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

// Things people in Enugu actually come looking for. The empty box types them out one by one.
const EXAMPLES = ["ankara wax print", "iPhone 13 charger", "brake pads", "a bag of rice", "school sandals", "paint, 20 litres", "baby formula"];
const POPULAR = ["Phone charger", "Ankara", "Brake pads", "Rice"];

// The home page's one job: a big search box in the middle of the page. Under it, a few searches
// to tap, and the map for people who'd rather walk the market.
export default function SearchHero() {
  const [hint, setHint] = useState(EXAMPLES[0]);
  const [typing, setTyping] = useState(false);

  // Types each example out and erases it, until the shopper starts typing. Off for reduced motion.
  useEffect(() => {
    if (typing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let item = 0;
    let chars = EXAMPLES[0].length;
    let erasing = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const word = EXAMPLES[item];
      if (!erasing && chars === word.length) {
        erasing = true;
        timer = setTimeout(tick, 1900);
        return;
      }
      if (erasing && chars === 0) {
        erasing = false;
        item = (item + 1) % EXAMPLES.length;
      }
      chars += erasing ? -1 : 1;
      setHint(EXAMPLES[item].slice(0, chars));
      timer = setTimeout(tick, erasing ? 28 : 62);
    };
    timer = setTimeout(tick, 1900);
    return () => clearTimeout(timer);
  }, [typing]);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <form action="/search" id="search" role="search" className="scroll-mt-24">
        <label className="group relative flex h-16 items-center rounded-[22px] bg-white pl-5 pr-2 shadow-lift ring-1 ring-stone-900/10 transition focus-within:ring-2 focus-within:ring-brand-600 sm:h-[4.5rem] sm:pl-6">
          <Search className="size-5 shrink-0 text-stone-400 transition group-focus-within:text-brand-700 sm:size-6" aria-hidden />
          <span className="sr-only">What are you looking for?</span>
          <input
            type="search"
            name="q"
            required
            minLength={2}
            autoComplete="off"
            enterKeyHint="search"
            placeholder={`Search for ${hint}`}
            onChange={(e) => setTyping(e.target.value.length > 0)}
            className="h-full min-w-0 flex-1 bg-transparent px-3 text-base text-ink outline-none placeholder:text-stone-400 sm:px-4 sm:text-lg [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            type="submit"
            aria-label="Search"
            className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-700 text-white transition hover:bg-brand-800 active:scale-95 sm:h-14 sm:w-auto sm:gap-2 sm:px-6 sm:[grid-auto-flow:column]"
          >
            <span className="hidden font-semibold sm:inline">Find it</span>
            <ArrowRight className="size-5" aria-hidden />
          </button>
        </label>
      </form>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 px-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-stone-500">Try</span>
          {POPULAR.map((q) => (
            <Link
              key={q}
              href={`/search?q=${encodeURIComponent(q)}`}
              className="rounded-full bg-white/70 px-3.5 py-1.5 font-medium text-stone-700 ring-1 ring-stone-900/10 transition hover:bg-white hover:text-brand-800 hover:ring-brand-600"
            >
              {q}
            </Link>
          ))}
        </div>
        <Link href="/explore" className="flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-800">
          <MapPinned className="size-4" /> Find shops on the map
        </Link>
      </div>
    </div>
  );
}
