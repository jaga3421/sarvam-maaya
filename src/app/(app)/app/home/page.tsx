import { redirect } from "next/navigation";
import { Home } from "@/features/home/Home";
import { ownerOfVisitor, placeOfVisitor } from "@/server/session";

export default async function HomePage() {
  const place = await placeOfVisitor();
  const owner = await ownerOfVisitor();
  if (place !== "/app/home" || !owner) redirect(place ?? "/login");
  return <Home owner={owner} />;
}
