"use client";

import { Suspense, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveReferral } from "@/lib/referral";

const Spinner = () => (
  <main className="flex min-h-dvh items-center justify-center">
    <Loader2 className="size-6 animate-spin text-brand-700" />
  </main>
);

export default function JoinPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Join />
    </Suspense>
  );
}

// Invite link from another trader: remember who invited, then sign up as usual.
function Join() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  useEffect(() => {
    if (/^[A-Za-z0-9]{6}$/.test(code)) saveReferral(code);
    router.replace("/login?as=seller&new=1&next=/dashboard");
  }, [code, router]);
  return <Spinner />;
}
