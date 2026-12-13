import { API_URL } from "./config";

// Downloads the server-made A4 PDF of an invoice or receipt (a real PDF, not a printout of the page).
// Throws an Error with a plain message the caller can show in a toast.
export async function downloadDocumentPdf(token: string) {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/public/documents/${encodeURIComponent(token)}/pdf`);
  } catch {
    throw new Error("Couldn't download the PDF. Check your connection and try again.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || (res.status === 404 ? "This document no longer exists." : "Couldn't make the PDF. Please try again."));
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "document.pdf";
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
