import { Suspense } from "react";
import PublicDocumentView from "./PublicDocumentView";

export default function Page() {
  return (
    <Suspense>
      <PublicDocumentView />
    </Suspense>
  );
}
