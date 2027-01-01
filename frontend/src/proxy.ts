import { NextResponse, type NextRequest } from "next/server";

// Maps <name>.<root domain> to that seller's storefront. Kept self-contained (no shared modules), as
// the Next docs advise for proxy code.
const ROOT = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000").toLowerCase();
// Off on an address without wildcard subdomains (stores are then at /store/<name>; nothing to map).
const SUBDOMAINS = process.env.NEXT_PUBLIC_STORE_SUBDOMAINS !== "false";
const NAME = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
// Seller and account screens belong on the main domain only.
const MAIN_ONLY = ["/dashboard", "/admin", "/login", "/shop-phone", "/explore", "/search", "/account", "/pay", "/r", "/agent", "/join", "/d"];
const SCHEME = ROOT.startsWith("localhost") ? "http" : "https";
// Next shortens a redirect to its own address into a relative path. In local dev the main site *is*
// its own address (localhost:3000), so a redirect would loop back to the store host; there a tiny page
// forwards the browser instead. In production Next runs on an internal address, so 308 stays absolute.
const DEV = ROOT.startsWith("localhost");
const toMain = (request: NextRequest) => {
  const target = `${SCHEME}://${ROOT}${request.nextUrl.pathname}${request.nextUrl.search}`;
  if (!DEV) return NextResponse.redirect(target, 308);
  const safe = target.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(`<!doctype html><meta http-equiv="refresh" content="0;url=${safe}"><a href="${safe}">Continue</a>`, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
};

export function proxy(request: NextRequest) {
  if (!SUBDOMAINS) return NextResponse.next();
  const host = (request.headers.get("host") || "").toLowerCase();
  if (!host.endsWith(`.${ROOT}`)) return NextResponse.next();
  const sub = host.slice(0, -(ROOT.length + 1));
  if (sub === "www") return toMain(request);
  if (!NAME.test(sub) || sub.includes("--")) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (MAIN_ONLY.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return toMain(request);
  // The store's own pages: "/" is its home; "/cart" etc. live under /store/<name>/.
  if (pathname === "/" || pathname === "/cart" || pathname.startsWith("/cart/")) {
    const url = request.nextUrl.clone();
    url.pathname = `/store/${sub}${pathname === "/" ? "" : pathname}`;
    return NextResponse.rewrite(url);
  }
  return NextResponse.next();
}

export const config = {
  // Pages only: not build files, images or anything with a file extension.
  matcher: ["/((?!_next/|api/|uploads/|favicon.ico|sw.js|.*\\.[a-z0-9]+$).*)"],
};
