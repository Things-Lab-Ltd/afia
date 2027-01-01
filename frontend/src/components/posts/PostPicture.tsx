import localFont from "next/font/local";
import { PostCard } from "@/lib/postCard";
import type { PostCardData } from "@/lib/types";
import { cn } from "@/components/ui/cn";

// The same font the shared picture is drawn with (cut down to the letters we use), so the preview
// breaks lines in the same places. Downloaded only where a preview is shown.
const noto = localFont({
  src: [
    { path: "./post-Regular.woff2", weight: "400" },
    { path: "./post-Bold.woff2", weight: "700" },
  ],
  preload: false,
});

// A post's picture, drawn by the browser: changes at once and costs the server nothing.
export default function PostPicture({ picture, className }: { picture: PostCardData; className?: string }) {
  const title = picture.product?.name ?? picture.shop.name;
  return (
    <div role="img" aria-label={`Status picture: ${title}`} className={cn("@container aspect-[4/5] shrink-0 overflow-hidden bg-stone-100", className)}>
      <PostCard post={picture} photo={picture.product?.image ?? null} logo={picture.shop.logoUrl} font={noto.style.fontFamily} unit={(n) => `${n / 10.8}cqw`} />
    </div>
  );
}
