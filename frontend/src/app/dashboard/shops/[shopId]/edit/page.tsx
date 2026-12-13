import { Suspense } from "react";
import PageLoading from "@/components/PageLoading";
import EditShopPage from "./EditShopPage";

// The client view reads the URL with useParams(), which streams in after the static shell.
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <EditShopPage />
    </Suspense>
  );
}
