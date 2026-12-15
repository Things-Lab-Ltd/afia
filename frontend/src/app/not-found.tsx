import type { Metadata } from "next";
import NotFoundView from "@/components/brand/NotFoundView";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <NotFoundView
      title="We couldn’t find that page"
      message="The link may be wrong, or the page may have moved. Check the address, or carry on from the Afia home page."
    />
  );
}
