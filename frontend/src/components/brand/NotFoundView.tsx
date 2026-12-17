import { Home, Search } from "lucide-react";
import Logo from "@/components/brand/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { mainUrl } from "@/lib/config";

// Afia's "not found" screen, for a missing page and for a store link nobody uses. Links are full
// addresses on the main site: on a store address, "/" would open that (missing) store again.
export default function NotFoundView({ title, message }: { title: string; message: string }) {
  return (
    <main className="flex min-h-dvh flex-col px-6 pb-safe-8 pt-6">
      <a href={mainUrl("/")} aria-label="Afia home" className="self-center sm:self-start">
        <Logo className="text-2xl" />
      </a>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center py-12 text-center">
        <p aria-hidden className="font-display text-7xl font-semibold tracking-tight text-brand-700 sm:text-8xl">
          4<span className="text-marigold-500">0</span>4
        </p>
        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-balance text-stone-600">{message}</p>
        <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
          <ButtonLink href={mainUrl("/")} icon={<Home className="size-4" />}>
            Go to Afia home
          </ButtonLink>
          <ButtonLink href={mainUrl("/explore")} variant="secondary" icon={<Search className="size-4" />}>
            Search shops
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
