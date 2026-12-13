"use client";

import { useState } from "react";
import { Copy, Download, Share2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { DailyPost } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

// Shares the 9:16 picture through the phone's share sheet (pick WhatsApp → My status) with the
// caption copied first, because WhatsApp drops text sent alongside a Status picture. Afia never
// posts for the seller: WhatsApp has no official way to, and unofficial tools get numbers banned.
export default function SharePost({ post, onShared }: { post: DailyPost; onShared: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(post.caption);
      return true;
    } catch {
      return false;
    }
  };
  const picture = async () => {
    const res = await fetch(post.imageUrl);
    if (!res.ok) throw new Error("Couldn't get the picture. Try again.");
    return new File([await res.blob()], `afia-post-${post.day}.png`, { type: "image/png" });
  };
  const mark = () =>
    api(shopPath(`/posts/${post.id}/shared`), { method: "POST", auth: true })
      .then(onShared)
      .catch(() => {});

  const share = async () => {
    setBusy(true);
    try {
      const copied = await copy();
      const file = await picture();
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: post.caption });
        toast(copied ? "Caption copied. Paste it on your status." : "Shared");
        mark();
      } else {
        // Computers and older phones: save the picture, then post it from WhatsApp.
        const url = URL.createObjectURL(file);
        const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
        a.click();
        URL.revokeObjectURL(url);
        toast(copied ? "Picture saved and caption copied" : "Picture saved");
        mark();
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-2 gap-2">
      <Button className="col-span-2" icon={<Share2 className="size-4" />} loading={busy} onClick={share}>
        Share to WhatsApp Status
      </Button>
      <Button variant="secondary" icon={<Copy className="size-4" />} onClick={async () => ((await copy()) ? toast("Caption copied") : toast("Couldn't copy. Hold the caption to copy it.", "error"))}>
        Copy caption
      </Button>
      <a className="inline-flex items-center justify-center gap-2 rounded-2xl bg-stone-100 px-4 py-3 text-sm font-semibold text-stone-800 hover:bg-stone-200" href={post.imageUrl} download={`afia-post-${post.day}.png`}>
        <Download className="size-4" /> Save picture
      </a>
    </div>
  );
}
