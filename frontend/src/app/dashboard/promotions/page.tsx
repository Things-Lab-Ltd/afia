import { Suspense } from "react";
import PromotionsView from "./PromotionsView";

export default function Page() {
  return (
    <Suspense>
      <PromotionsView />
    </Suspense>
  );
}
