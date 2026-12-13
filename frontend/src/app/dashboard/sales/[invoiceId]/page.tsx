import { Suspense } from "react";
import InvoiceDetail from "./InvoiceDetail";

export default function Page() {
  return (
    <Suspense>
      <InvoiceDetail />
    </Suspense>
  );
}
