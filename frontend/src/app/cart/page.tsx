import type { Metadata } from "next";
import CartsPage from "./CartsPage";

export const metadata: Metadata = { title: "Your cart", robots: { index: false } };

export default function Page() {
  return <CartsPage />;
}
