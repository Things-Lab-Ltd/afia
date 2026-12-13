import { Suspense } from "react";
import EditProduct from "./EditProduct";

export default function Page() {
  return (
    <Suspense>
      <EditProduct />
    </Suspense>
  );
}
