import { Suspense } from "react";
import ProductsView from "./ProductsView";

export default function Page() {
  return (
    <Suspense>
      <ProductsView />
    </Suspense>
  );
}
