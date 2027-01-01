import { statusCard } from "@/lib/ogCard";
import type { PostCardData } from "@/lib/types";

const API = process.env.INTERNAL_API_URL || process.env.API_PROXY_TARGET || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// The Daily Post picture. Public: it only shows what the store shows anyway.
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let post: PostCardData | null = null;
  if (/^[A-Za-z0-9_-]{6,16}$/.test(code)) {
    try {
      const res = await fetch(`${API}/api/public/posts/${code}`, { signal: AbortSignal.timeout(4000), cache: "no-store" });
      if (res.ok) post = (await res.json()).post;
    } catch {}
  }
  if (!post) return new Response("Not found", { status: 404 });
  return statusCard(post);
}
