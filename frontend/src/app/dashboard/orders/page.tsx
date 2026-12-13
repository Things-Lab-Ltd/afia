import { Suspense } from "react";
import OrdersView from "./OrdersView";

export default function Page() {
  return (
    <Suspense>
      <OrdersView />
    </Suspense>
  );
}
