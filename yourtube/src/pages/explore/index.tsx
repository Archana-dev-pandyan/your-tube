import CategoryTabs from "@/components/category-tab";
import Videogrid from "@/components/Videogrid";

export default function Explore() {
  return (
    <main className="flex-1 p-4">
      <h1 className="text-2xl font-bold mb-4">Explore</h1>
      <CategoryTabs />
      <Videogrid />
    </main>
  );
}