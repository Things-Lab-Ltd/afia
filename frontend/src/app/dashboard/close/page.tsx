import { Suspense } from "react";
import CloseOfDay from "./CloseOfDay";

export default function Page() {
  return (
    <Suspense>
      <CloseOfDay />
    </Suspense>
  );
}
