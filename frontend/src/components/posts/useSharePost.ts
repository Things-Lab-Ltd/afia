"use client";

import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { DailyPost } from "@/lib/types";
import { useToast } from "@/components/ui/Toast";

const copyText = (text: string) =>
  navigator.clipboard.writeText(text).then(
    () => true,
    () => false
  );

async function pictureFile(post: DailyPost) {
  const res = await fetch(post.imageUrl);
  if (!res.ok) throw new Error("Couldn't get the picture. Try again.");
  return new File([await res.blob()], `afia-post-${post.day}-${post.code}.png`, { type: "image/png" });
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Shares a post's picture through the phone's share sheet (pick WhatsApp → My status) with the
// caption copied first, because WhatsApp drops text sent alongside a Status picture. Afia never
// posts for the seller: WhatsApp has no official way to, and unofficial tools get numbers banned.
//
// latest: waits for changes still being saved, so what's shared is what's on screen.
export function useSharePost(latest: () => Promise<DailyPost> | DailyPost) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [busy, setBusy] = useState<"share" | "save" | null>(null);

  const run = async (kind: "share" | "save", job: () => Promise<void>) => {
    setBusy(kind);
    try {
      await job();
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  };

  const share = (caption?: string) =>
    run("share", async () => {
      const copied = caption ? await copyText(caption) : false;
      const post = await latest();
      const text = caption ?? post.caption;
      const file = await pictureFile(post);
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
        toast(copied ? "Caption copied. Paste it on your status." : "Shared");
      } else {
        // Computers and older phones: save the picture, then post it from WhatsApp.
        download(file);
        toast(copied ? "Picture saved and caption copied" : "Picture saved");
      }
      api(shopPath(`/posts/${post.id}/shared`), { method: "POST", auth: true }).catch(() => {});
    });

  const save = () =>
    run("save", async () => {
      download(await pictureFile(await latest()));
      toast("Picture saved");
    });

  const copy = async (caption: string) => {
    if (await copyText(caption)) toast("Caption copied");
    else toast("Couldn't copy. Hold the caption to copy it.", "error");
  };

  return { share, save, copy, busy };
}
