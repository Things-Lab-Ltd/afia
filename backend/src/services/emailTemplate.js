const { appUrl } = require("../utils/appUrl");

// Afia's branded email layout. Built for email clients, not browsers: tables, inline styles, no
// scripts or web fonts, and readable with images blocked (the logo has text beside it). Every email
// also carries a plain-text copy, which spam filters and some apps (and screen readers) prefer.

const C = {
  canvas: "#f7f6f2",
  card: "#ffffff",
  line: "#e7e5e4",
  ink: "#17150f",
  text: "#44403c",
  muted: "#78716c",
  brand: "#0e513a",
  brandSoft: "#effaf4",
  brandLine: "#b3e6cc",
  marigold: "#fbb53c",
  alertBg: "#fff8eb",
  alertText: "#b45309",
};
const FONT = "'Plus Jakarta Sans','Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Links in the layout are always our own pages, but check anyway: only http(s).
const safeUrl = (url) => (/^https?:\/\//i.test(url) ? url : appUrl("/"));

const codeBlock = (code) => `
  <tr><td style="padding:8px 32px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.brandSoft};border:2px dashed ${C.brandLine};border-radius:16px">
      <tr><td align="center" style="padding:22px 12px">
        <div style="font-family:'SFMono-Regular',Menlo,Consolas,'Courier New',monospace;font-size:38px;line-height:44px;font-weight:700;letter-spacing:10px;color:${C.brand};padding-left:10px">${esc(code)}</div>
      </td></tr>
    </table>
  </td></tr>`;

const detailsBlock = (details) => `
  <tr><td style="padding:12px 32px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.line};border-radius:14px">
      ${details
        .map(
          ([label, value], i) => `
      <tr><td style="padding:12px 16px;${i ? `border-top:1px solid ${C.line};` : ""}font-family:${FONT};font-size:14px;line-height:20px">
        <span style="color:${C.muted}">${esc(label)}</span><br><span style="color:${C.ink};font-weight:600">${esc(value)}</span>
      </td></tr>`
        )
        .join("")}
    </table>
  </td></tr>`;

const buttonBlock = ({ label, url }) => `
  <tr><td style="padding:20px 32px 4px">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="background:${C.brand};border-radius:14px">
        <a href="${esc(safeUrl(url))}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:14px">${esc(label)}</a>
      </td>
    </tr></table>
  </td></tr>`;

/**
 * Renders one email.
 * @param {object} o
 * @param {string} o.preheader   The grey preview line inbox lists show after the subject.
 * @param {string} [o.tag]       Small label above the heading, e.g. "Security alert".
 * @param {"brand"|"alert"} [o.tone]
 * @param {string} o.heading
 * @param {string[]} o.paragraphs  Plain text; escaped here.
 * @param {string} [o.code]        A one-time code, shown large.
 * @param {[string, string][]} [o.details]  Label/value rows.
 * @param {{label: string, url: string}} [o.button]
 * @param {string[]} [o.after]     Paragraphs under the code, details or button.
 * @param {string} o.reason        Why they got it, in the footer.
 * @param {string} o.text          The plain-text copy.
 * @returns {{ html: string, text: string }}
 */
const renderEmail = (o) => {
  const home = appUrl("/");
  const para = (p, extra = "") => `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text}${extra}">${esc(p)}</p>`;
  const tag = o.tag
    ? `<tr><td style="padding:28px 32px 0"><span style="display:inline-block;padding:5px 11px;border-radius:999px;background:${o.tone === "alert" ? C.alertBg : C.brandSoft};color:${o.tone === "alert" ? C.alertText : C.brand};font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase">${esc(o.tag)}</span></td></tr>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${esc(o.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${C.canvas};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.canvas}">${esc(o.preheader)}${"&#8199;&#65279;&#847;".repeat(30)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.canvas}">
  <tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">

      <tr><td style="background:${C.brand};border-radius:22px 22px 0 0;padding:22px 32px">
        <a href="${esc(home)}" style="font-family:${FONT};font-size:30px;line-height:32px;font-weight:800;letter-spacing:-0.6px;color:#ffffff;text-decoration:none">afia<span style="color:${C.marigold}">.</span></a>
        <div style="padding-top:4px;font-family:${FONT};font-size:13px;line-height:18px;color:${C.brandLine}">Your store online and on the map</div>
      </td></tr>
      <tr><td style="background:${C.marigold};height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>

      <tr><td style="background:${C.card};border-radius:0 0 22px 22px;border:1px solid ${C.line};border-top:0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${tag}
          <tr><td style="padding:${o.tag ? "14px" : "30px"} 32px 6px">
            <h1 style="margin:0 0 12px;font-family:${FONT};font-size:24px;line-height:30px;font-weight:800;letter-spacing:-0.3px;color:${C.ink}">${esc(o.heading)}</h1>
            ${o.paragraphs.map((p) => para(p)).join("")}
          </td></tr>
          ${o.code ? codeBlock(o.code) : ""}
          ${o.details?.length ? detailsBlock(o.details) : ""}
          ${o.button ? buttonBlock(o.button) : ""}
          <tr><td style="padding:18px 32px 28px">
            ${(o.after ?? []).map((p) => para(p, `;font-size:14px;line-height:22px;color:${C.muted}`)).join("")}
          </td></tr>
        </table>
      </td></tr>

      <tr><td align="center" style="padding:22px 24px 8px;font-family:${FONT};font-size:12px;line-height:19px;color:${C.muted}">
        <a href="${esc(home)}" style="color:${C.brand};font-weight:700;text-decoration:none">Afia</a>, a Things Lab product · Enugu, Nigeria<br>
        ${esc(o.reason)}
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;

  return { html, text: o.text };
};

module.exports = { renderEmail };
