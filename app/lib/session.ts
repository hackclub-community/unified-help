import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "./auth";
import { type Actor, getActorByUserId } from "./services/actor";

export const getSession = cache(async () => {
  return await auth.api.getSession({
    headers: await headers(),
  });
});

// The signed-in web user as a service-layer actor; throws when signed out.
export async function requireWebActor(): Promise<Actor> {
  const session = await getSession();
  if (!session?.user?.id) throw new Error("unauthenticated");
  const actor = await getActorByUserId(session.user.id, "web");
  if (!actor) throw new Error("unauthenticated");
  return actor;
}
