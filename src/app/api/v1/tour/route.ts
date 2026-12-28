import { getDeps } from "@/server/container";
import { empty, route } from "@/server/http";
import { tourSeen } from "@/services/profile";

/** The person has seen the tour of the home page, or skipped it for good. */
export const POST = route({ name: "/api/v1/tour", signedIn: true }, async ({ actor }) => {
  await tourSeen(getDeps(), actor);
  return empty();
});
