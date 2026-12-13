import { Suspense } from "react";
import SalesView from "./SalesView";

export default function Page() {
  return (
    <Suspense>
      <SalesView />
    </Suspense>
  );
}
