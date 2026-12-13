"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth";

// Field agent area. The API refuses anyone who isn't an active agent.
export default function AgentLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, loading } = useAuth();
  useEffect(() => {
    if (!loading && !user) router.replace("/login?next=/agent");
  }, [loading, user, router]);
  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-brand-700" />
      </div>
    );
  }
  return <div className="min-h-dvh bg-canvas">{children}</div>;
}
