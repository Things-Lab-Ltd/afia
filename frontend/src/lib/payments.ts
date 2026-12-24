import type { PaymentStart } from "@/lib/types";

// Sends the browser to the payment page the server started (the provider's, or the dev test page).
export const goToPayment = (p: PaymentStart) => {
  const next = new URL(p.authorizationUrl, window.location.href);
  if (next.protocol !== "https:" && next.hostname !== "localhost") throw new Error("Unexpected payment address");
  window.location.assign(next.toString());
};
