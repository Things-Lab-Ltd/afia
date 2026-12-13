"use client";

import { useParams } from "next/navigation";
import CartView from "@/components/store/CartView";

export default function CartPage() {
  const { slug } = useParams<{ slug: string }>();
  return <CartView slug={slug} />;
}
