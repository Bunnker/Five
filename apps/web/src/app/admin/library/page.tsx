import { OutfitLibraryScreen } from "./library-screen";
import "./library.css";

export default async function OutfitLibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const query = await searchParams;
  return <OutfitLibraryScreen initialTab={query.tab === "images" ? "images" : "templates"} />;
}
