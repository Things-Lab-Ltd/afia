import { Suspense } from "react";
import Approvals from "./Approvals";

export default function Page() {
  return (
    <Suspense>
      <Approvals />
    </Suspense>
  );
}
