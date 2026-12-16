"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

// Things people in Enugu actually come looking for. The blank types them out one by one.
const EXAMPLES = ["ankara wax print", "iPhone 13 charger", "brake pads", "a bag of rice", "school sandals", "paint, 20 litres", "baby formula"];

// The home page's headline is the search itself: "Who sells ____ in Enugu?", where the blank is the box.
export default function HeroSearch() {
  const [hint, setHint] = useState(EXAMPLES[0]);
  const [typing, setTyping] = useState(false);
  const input = useRef<HTMLInputElement>(null);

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

  const line = "block font-display font-bold leading-[0.9] tracking-[-0.035em] text-brand-950 [font-stretch:78%] text-[clamp(3.2rem,10.5vw,5.6rem)]";

  return (
    <form action="/search" id="search" className="scroll-mt-24" role="search">
      <h1 className="sr-only">Find who sells what you need in Enugu</h1>
      <span className={line} aria-hidden>
        Who sells
      </span>
      <label className="group relative mt-1 block">
        <span className="sr-only">What are you looking for?</span>
        <input
          ref={input}
          type="search"
          name="q"
          required
          minLength={2}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={hint}
          onChange={(e) => setTyping(e.target.value.length > 0)}
          className={`${line} w-full rounded-none border-b-[6px] border-marigold-400 bg-transparent pb-2 text-brand-700 caret-marigold-500 outline-none transition-colors placeholder:text-brand-700/35 focus:border-brand-600 sm:border-b-8`}
        />
      </label>
      <span className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
        <span className={line} aria-hidden>
          in Enugu?
        </span>
        <button type="submit" className="mb-1 inline-flex h-14 items-center gap-2 rounded-full bg-brand-700 pl-7 pr-5 text-lg font-semibold text-white shadow-lift transition hover:bg-brand-800 active:scale-[0.98]">
          Find it <ArrowRight className="size-5 transition group-hover:translate-x-0.5" />
        </button>
      </span>
    </form>
  );
}
