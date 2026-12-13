import { Suspense } from "react";
import NewSale from "./NewSale";

export default function Page() {
  return (
    <Suspense>
      <NewSale />
    </Suspense>
  );
}
