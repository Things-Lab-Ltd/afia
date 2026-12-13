"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSeller } from "@/lib/seller";
import type { Shop } from "@/lib/types";
import ShopForm from "@/components/ShopForm";
import { useToast } from "@/components/ui/Toast";
import Logo from "@/components/brand/Logo";

export default function NewShopPage() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();
  const { shops, refresh, setActiveShop } = useSeller();

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-2xl items-center justify-between px-4 pt-4">
        <Logo className="text-2xl" />
        {shops.length > 0 && (
          <Link href="/dashboard/store" className="flex size-10 items-center justify-center rounded-full hover:bg-stone-100" aria-label="Close">
            <X className="size-5" />
          </Link>
        )}
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6">
        <ShopForm
          stepped
          defaultPhone={user?.phone ?? undefined}
          submitLabel={shops.length ? "Add this branch" : "Create my store"}
          onSubmit={async (payload) => {
            const { shop } = await api<{ shop: Shop }>("/api/shops", { method: "POST", auth: true, body: payload });
            await refresh();
            setActiveShop(shop.id);
            toast(shops.length ? "Branch added" : shop.type === "ONLINE" ? "Your store is live" : "Your shop is live on the map");
            router.replace("/dashboard");
          }}
        />
      </main>
    </div>
  );
}
