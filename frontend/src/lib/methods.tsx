import { Banknote, CreditCard, Landmark } from "lucide-react";
import type { PaymentMethod } from "./types";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: React.ReactNode }[] = [
  { value: "CASH", label: "Cash", icon: <Banknote className="size-5" /> },
  { value: "TRANSFER", label: "Transfer", icon: <Landmark className="size-5" /> },
  { value: "POS", label: "POS", icon: <CreditCard className="size-5" /> },
];
