import type { Metadata } from "next";
import { Suspense } from "react";
import LoginMethods from "./LoginMethods";

export const metadata: Metadata = { title: "Login & security · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <LoginMethods />
    </Suspense>
  );
}
