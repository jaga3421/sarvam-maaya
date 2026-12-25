import { redirect } from "next/navigation";
import { Home } from "@/features/home/Home";
import { placeOfVisitor } from "@/server/session";

export default async function HomePage() {
  const place = await placeOfVisitor();
  if (place !== "/app/home") redirect(place ?? "/login");
  return <Home />;
}
