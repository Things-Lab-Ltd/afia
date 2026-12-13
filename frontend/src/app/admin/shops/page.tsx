import { Suspense } from "react";
import AdminShops from "./AdminShops";

export default function Page() {
  return (
    <Suspense>
      <AdminShops />
    </Suspense>
  );
}
