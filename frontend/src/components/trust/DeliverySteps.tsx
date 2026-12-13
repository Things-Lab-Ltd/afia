import type { DeliveryStatus } from "@/lib/types";

// Rider assigned → on the way → delivered.
export function DeliverySteps({ status }: { status: DeliveryStatus }) {
  const at = { ASSIGNED: 0, PICKED_UP: 1, DELIVERED: 2 }[status];
  return (
    <ol className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
      {["Rider assigned", "On the way", "Delivered"].map((label, i) => (
        <li key={label} className={`rounded-xl px-2 py-2 ${i <= at ? "bg-brand-600 text-white" : "bg-stone-200 text-stone-500"}`}>{label}</li>
      ))}
    </ol>
  );
}
