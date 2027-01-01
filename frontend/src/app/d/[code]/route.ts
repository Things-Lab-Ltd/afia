import { mainUrl } from "@/lib/config";

const API = process.env.INTERNAL_API_URL || process.env.API_PROXY_TARGET || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// A Daily Post's short link (gaafia.ng/d/CODE), as it appears in the caption: opens the product or
// the store, tagged so the visit counts for that post.
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let target = mainUrl("/explore");
  if (/^[A-Za-z0-9_-]{6,16}$/.test(code)) {
    try {
      const res = await fetch(`${API}/api/public/posts/${code}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (res.ok) target = ((await res.json()) as { post: { target: string } }).post.target;
    } catch {}
  }
  return new Response(null, { status: 307, headers: { Location: target, "Cache-Control": "no-store" } });
}
