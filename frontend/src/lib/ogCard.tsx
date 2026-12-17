// The picture shown when a store or product link is shared (1200×630). Inline styles only: this is
// drawn by next/og, not the browser.
import { stateLabel } from "@/lib/states";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { ACCENTS } from "./storeDesign";
import { priceLabel } from "./productPrice";
import type { PublicProduct, PublicShop, StoreAccent } from "./types";

export const OG_SIZE = { width: 1200, height: 630 };

// Photos are fetched here (not by the renderer) and only from where Afia stores uploads, with a time
// and size limit, so a stored URL can't make this server fetch anything else.
const API = process.env.INTERNAL_API_URL || process.env.API_PROXY_TARGET || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const MAX_BYTES = 4 * 1024 * 1024;
const trusted = (url: string) => {
  try {
    const u = new URL(url);
    if (u.origin === new URL(PUBLIC_API).origin && u.pathname.startsWith("/uploads/")) return `${API}${u.pathname}`;
    if (u.protocol === "https:" && u.hostname === "res.cloudinary.com") return u.href;
  } catch {}
  return null;
};
async function imageData(url: string | null | undefined) {
  const src = url && trusted(url);
  if (!src) return null;
  try {
    const res = await fetch(src, { signal: AbortSignal.timeout(4000), redirect: "error" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return null;
    // The renderer can't draw WebP (how uploads are stored), so hand it a small JPEG.
    const jpeg = await sharp(Buffer.from(buf), { limitInputPixels: 40_000_000 }).resize({ width: 840, height: 840, fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}
// Bundled (no download at request time) and has the naira sign, which the default font lacks.
let fontsLoading: Promise<{ name: string; data: Buffer; weight: 400 | 700; style: "normal" }[]> | null = null;
const fonts = () =>
  (fontsLoading ??= Promise.all(
    ([["NotoSans-Regular.ttf", 400], ["NotoSans-Bold.ttf", 700]] as const).map(async ([file, weight]) => ({
      name: "Noto Sans",
      data: await readFile(join(process.cwd(), "assets/fonts", file)),
      weight,
      style: "normal" as const,
    }))
  ));

// Previews are refetched now and then; an hour keeps them fresh without redrawing on every share.
const HEADERS = { "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400" };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

function Logo({ src, name, size, accent }: { src: string | null; name: string; size: number; accent: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img src={src} width={size} height={size} style={{ borderRadius: size / 4, objectFit: "cover", border: "6px solid white" }} />
  ) : (
    <div style={{ width: size, height: size, borderRadius: size / 4, background: "white", color: accent, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size / 2.4, fontWeight: 700 }}>
      {initials(name)}
    </div>
  );
}

// eslint-disable-next-line @next/next/no-img-element
const Photo = ({ src, width, height }: { src: string; width: number; height: number }) => <img src={src} alt="" width={width} height={height} style={{ width, height, borderRadius: 28, objectFit: "cover" }} />;

const Brand = ({ color }: { color: string }) => <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color, opacity: 0.9 }}>afia</div>;

export async function shopCard(shop: PublicShop | null) {
  if (!shop) return fallbackCard();
  const accent = ACCENTS[(shop.design?.accent ?? "green") as StoreAccent];
  const seen = new Set<string>();
  const candidates = [...shop.featured, ...shop.products].filter((p) => p.images[0] && !seen.has(p.id) && seen.add(p.id)).slice(0, 3);
  const [logo, ...fetched] = await Promise.all([imageData(shop.logoUrl), ...candidates.map((p) => imageData(p.images[0].url))]);
  const photos = candidates.map((p, i) => ({ id: p.id, src: fetched[i] })).filter((p): p is { id: string; src: string } => Boolean(p.src));
  const line = [shop.category?.name, shop.type === "PHYSICAL" ? [shop.area, stateLabel(shop.state)].filter(Boolean).join(", ") || null : shop.type === "ONLINE" ? ["Online store", stateLabel(shop.state)].filter(Boolean).join(", ") : null].filter(Boolean).join(" · ");
  return new ImageResponse(
    (
      <div style={{ fontFamily: "Noto Sans", width: "100%", height: "100%", display: "flex", background: accent.color, color: accent.ink, padding: 64 }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, paddingRight: photos.length ? 40 : 0 }}>
          <Logo src={logo} name={shop.name} size={150} accent={accent.color} />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: shop.name.length > 22 ? 64 : 80, fontWeight: 700, lineHeight: 1.05 }}>{shop.name}</div>
            {line && <div style={{ fontSize: 34, marginTop: 16, opacity: 0.85 }}>{line}</div>}
            <div style={{ fontSize: 30, marginTop: 10, opacity: 0.85 }}>{`${shop.productCount} product${shop.productCount === 1 ? "" : "s"}${shop.visitInStore ? " · Visit in store" : ""}`}</div>
          </div>
          <Brand color={accent.ink} />
        </div>
        {photos.length > 0 && (
          // One big photo, or one on top and up to two below. 502 = 630 − padding.
          <div style={{ display: "flex", flexDirection: "column", gap: 16, width: 420 }}>
            <Photo src={photos[0].src} width={420} height={photos.length === 1 ? 502 : 243} />
            {photos.length > 1 && (
              <div style={{ display: "flex", gap: 16 }}>
                {photos.slice(1).map((p) => (
                  <Photo key={p.id} src={p.src} width={photos.length === 2 ? 420 : 202} height={243} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    ),
    { ...OG_SIZE, headers: HEADERS, fonts: await fonts() }
  );
}

export async function productCard(product: PublicProduct | null) {
  if (!product) return fallbackCard();
  const [photo, logo] = await Promise.all([imageData(product.images[0]?.url), imageData(product.shop.logoUrl)]);
  const green = ACCENTS.green;
  return new ImageResponse(
    (
      <div style={{ fontFamily: "Noto Sans", width: "100%", height: "100%", display: "flex", background: "#f7f6f2", color: "#17150f" }}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" width={630} height={630} style={{ objectFit: "cover", width: 630, height: 630 }} />
        ) : (
          <div style={{ width: 630, height: 630, background: green.color, color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 140, fontWeight: 700 }}>
            {initials(product.name)}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, padding: 56 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <Logo src={logo} name={product.shop.name} size={72} accent={green.color} />
            <div style={{ fontSize: 30, fontWeight: 700 }}>{product.shop.name}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: product.name.length > 40 ? 44 : 56, fontWeight: 700, lineHeight: 1.1 }}>{product.name}</div>
            <div style={{ fontSize: 64, fontWeight: 700, marginTop: 20, color: green.color }}>{priceLabel(product)}</div>
            {product.quantity === 0 && <div style={{ fontSize: 30, marginTop: 8, color: "#b91c1c" }}>Out of stock</div>}
          </div>
          <Brand color={green.color} />
        </div>
      </div>
    ),
    { ...OG_SIZE, headers: HEADERS, fonts: await fonts() }
  );
}

async function fallbackCard() {
  return new ImageResponse(
    (
      <div style={{ fontFamily: "Noto Sans", width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: ACCENTS.green.color, color: "white", fontSize: 120, fontWeight: 700 }}>
        afia
      </div>
    ),
    { ...OG_SIZE, headers: HEADERS, fonts: await fonts() }
  );
}

// The Daily Post picture for a WhatsApp Status (9:16): product photo, name, price, store link,
// in the store's own colour.
export const STATUS_SIZE = { width: 1080, height: 1920 };
export interface StatusPost {
  shop: { name: string; logoUrl: string | null; accent: string | null; link: string };
  product: { name: string; price: string; image: string | null } | null;
}

export async function statusCard(post: StatusPost | null) {
  if (!post) return fallbackCard();
  const accent = ACCENTS[(post.shop.accent ?? "green") as StoreAccent] ?? ACCENTS.green;
  const [photo, logo] = await Promise.all([imageData(post.product?.image), imageData(post.shop.logoUrl)]);
  const title = post.product?.name ?? post.shop.name;
  return new ImageResponse(
    (
      <div style={{ fontFamily: "Noto Sans", width: "100%", height: "100%", display: "flex", flexDirection: "column", background: accent.color, color: accent.ink, padding: 72 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <Logo src={logo} name={post.shop.name} size={120} accent={accent.color} />
          <div style={{ fontSize: 52, fontWeight: 700, lineHeight: 1.1, maxWidth: 760 }}>{post.shop.name}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", marginTop: 72 }}>
          {photo ? (
            <Photo src={photo} width={936} height={936} />
          ) : (
            <div style={{ width: 936, height: 936, borderRadius: 28, background: "rgba(255,255,255,0.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 220, fontWeight: 700 }}>
              {initials(title)}
            </div>
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 64, flex: 1 }}>
          <div style={{ fontSize: title.length > 40 ? 64 : 84, fontWeight: 700, lineHeight: 1.08 }}>{title}</div>
          {post.product && <div style={{ fontSize: 96, fontWeight: 700, marginTop: 24 }}>{post.product.price}</div>}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "white", color: "#17150f", borderRadius: 40, padding: "36px 44px" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 34, opacity: 0.7 }}>Order here</div>
            <div style={{ fontSize: post.shop.link.length > 32 ? 38 : 46, fontWeight: 700 }}>{post.shop.link}</div>
          </div>
          <Brand color={ACCENTS.green.color} />
        </div>
      </div>
    ),
    { ...STATUS_SIZE, headers: HEADERS, fonts: await fonts() }
  );
}
