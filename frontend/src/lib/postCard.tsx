// The Daily Post picture, drawn twice from this one layout: by next/og for the file people share
// (ogCard.tsx) and by the browser for the preview. So: inline styles only, and only what next/og
// understands (flex on every box with more than one child, no line clamping).
//
// 4:5, not full-screen 9:16: WhatsApp centres it, which leaves room under it for the caption.
import { ACCENTS } from "./storeDesign";
import type { PostCardData } from "./types";

export const POST_SIZE = { width: 1080, height: 1350 };
const PHOTO_HEIGHT = 890;
const PAD = 56;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
// The biggest size, up to max, at which a line of bold text fits the width.
const fit = (chars: number, max: number, widthPerChar: number) => Math.min(max, Math.floor((POST_SIZE.width - PAD * 2) / (chars * widthPerChar)));

export function PostCard({
  post,
  photo,
  logo,
  font,
  unit: u,
}: {
  post: PostCardData;
  photo: string | null;
  logo: string | null;
  font: string;
  // Turns a length in the 1080-wide picture into a CSS length.
  unit: (n: number) => number | string;
}) {
  const { color, ink } = ACCENTS[post.shop.accent ?? "green"] ?? ACCENTS.green;
  const name = clip(post.product?.name ?? post.shop.name, 60);
  const price = post.product ? post.product.price.replace(/^./, (c) => c.toUpperCase()) : null;
  const link = clip(post.shop.link, 60);
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", position: "relative", overflow: "hidden", background: color, color: ink, fontFamily: font }}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" style={{ width: "100%", height: u(PHOTO_HEIGHT), objectFit: "cover", flexShrink: 0 }} />
      ) : (
        <div style={{ width: "100%", height: u(PHOTO_HEIGHT), flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(255,255,255,0.18)", fontSize: u(260), fontWeight: 700 }}>{initials(name)}</div>
      )}
      <div style={{ position: "absolute", left: u(44), top: u(44), display: "flex", alignItems: "center", background: "#ffffff", color: "#17150f", borderRadius: u(60), padding: `${px(u(14))} ${px(u(38))} ${px(u(14))} ${px(u(14))}`, fontSize: u(38), fontWeight: 700, lineHeight: 1.2, boxShadow: `0 ${px(u(4))} ${px(u(24))} rgba(0,0,0,0.18)` }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="" style={{ width: u(72), height: u(72), borderRadius: u(36), objectFit: "cover", marginRight: u(20) }} />
        ) : (
          <div style={{ width: u(72), height: u(72), borderRadius: u(36), marginRight: u(20), display: "flex", alignItems: "center", justifyContent: "center", background: color, color: ink, fontSize: u(30) }}>{initials(post.shop.name)}</div>
        )}
        <div style={{ whiteSpace: "nowrap" }}>{clip(post.shop.name, 30)}</div>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: `${px(u(40))} ${px(u(PAD))} ${px(u(46))}` }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: u(name.length > 30 ? 50 : 58), fontWeight: 700, lineHeight: 1.15 }}>{name}</div>
          {price && <div style={{ fontSize: u(fit(price.length, 128, 0.6)), fontWeight: 700, lineHeight: 1.15, letterSpacing: "-0.02em", whiteSpace: "nowrap" }}>{price}</div>}
        </div>
        <div style={{ display: "flex", fontSize: u(fit(link.length + 9, 40, 0.58)), lineHeight: 1.3, whiteSpace: "nowrap" }}>
          <div style={{ marginRight: u(12) }}>Order at</div>
          <div style={{ fontWeight: 700 }}>{link}</div>
        </div>
      </div>
    </div>
  );
}

const px = (v: number | string) => (typeof v === "number" ? `${v}px` : v);
