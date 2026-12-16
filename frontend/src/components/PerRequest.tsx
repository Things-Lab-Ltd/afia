import { connection } from "next/server";

// Marks a page as built for each visit. Pages whose link-preview title and picture come from the
// URL (a store, a product) need this, or Next.js reports that their metadata blocks prerendering.
// Render it inside <Suspense>.
export default async function PerRequest() {
  await connection();
  return null;
}
