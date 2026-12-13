"use client";

import { Bell, BellRing, Bookmark, Heart } from "lucide-react";
import { useSaved } from "@/lib/buyer";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const round = "flex size-10 items-center justify-center rounded-full bg-white/90 text-stone-900 shadow-soft backdrop-blur";

// Save a shop and follow it (flash-sale alerts). Signed-out buyers are sent to sign in first.
export function ShopSaveButtons({ shopId }: { shopId: string }) {
  const s = useSaved();
  const toast = useToast();
  const saved = s.isSaved(shopId);
  const following = s.follows(shopId);
  const fail = (err: unknown) => toast(err instanceof Error ? err.message : "Couldn't save that", "error");
  return (
    <>
      <button
        type="button"
        disabled={s.signedIn && !s.ready}
        onClick={() =>
          s
            .setFollow(shopId, !following)
            .then((done) => done && toast(following ? "Stopped following" : "Following: you'll hear about their sales"))
            .catch(fail)
        }
        className={cn("flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold shadow-soft backdrop-blur", following ? "bg-ink text-white" : "bg-white/90 text-stone-900")}
        aria-pressed={following}
      >
        {following ? <BellRing className="size-4" /> : <Bell className="size-4" />}
        {following ? "Following" : "Follow"}
      </button>
      <button
        type="button"
        disabled={s.signedIn && !s.ready}
        onClick={() =>
          s
            .toggleShop(shopId)
            .then((done) => done && toast(saved ? "Removed from saved shops" : "Saved to your shops"))
            .catch(fail)
        }
        className={round}
        aria-label={saved ? "Remove from saved shops" : "Save shop"}
        aria-pressed={saved}
      >
        <Bookmark className={cn("size-4.5", saved && "fill-current")} />
      </button>
    </>
  );
}

export function WishlistButton({ productId }: { productId: string }) {
  const s = useSaved();
  const toast = useToast();
  const on = s.inWishlist(productId);
  return (
    <button
      type="button"
      disabled={s.signedIn && !s.ready}
      onClick={() =>
        s
          .toggleWishlist(productId)
          .then((done) => done && toast(on ? "Removed from your wishlist" : "Added to your wishlist"))
          .catch((err) => toast(err instanceof Error ? err.message : "Couldn't save that", "error"))
      }
      className={round}
      aria-label={on ? "Remove from wishlist" : "Add to wishlist"}
      aria-pressed={on}
    >
      <Heart className={cn("size-4.5", on && "fill-red-500 text-red-500")} />
    </button>
  );
}
