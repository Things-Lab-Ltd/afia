import { money } from "./format";

// "12 days" since the goods were taken, for how old a debt is.
export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
export const owingFor = (iso: string) => {
  const d = daysSince(iso);
  return d === 0 ? "Taken today" : `Owing for ${d === 1 ? "1 day" : `${d} days`}`;
};

// Polite, plain reminder. The shop sends it from their own WhatsApp.
export const reminderMessage = ({ name, shopName, owedKobo, link }: { name: string; shopName: string; owedKobo: number; link?: string }) =>
  `Good day ${name}, this is ${shopName}. A gentle reminder that ${money(owedKobo)} is still owing from your purchase${
    link ? `. Details: ${link}` : ""
  }. Thank you for your custom!`;
