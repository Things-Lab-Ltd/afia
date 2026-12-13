import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ui/Display";

// Shown when a page needs a permission the user doesn't have in this shop. The API refuses it anyway.
export default function NoAccess({ what = "this page" }: { what?: string }) {
  return (
    <EmptyState
      className="mt-16"
      icon={<Lock className="size-7" />}
      title="Owner only"
      body={`Only the shop owner can open ${what}. Ask them if you need access.`}
    />
  );
}
