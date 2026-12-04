import { headers } from "next/headers";
import { auth } from "@/app/lib/auth";
import { getUser } from "@/app/lib/data";
import NotLoggedIn from "@/app/ui/not-logged-in";
import ProgramLeaderboard from "@/app/ui/program-leaderboard";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "All programs leaderboard",
  description:
    "View the top helpers across all programs on Unified Help.",
};

export default async function AllLeaderboardPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  let user;
  if (session?.user.id) user = await getUser(session.user.id);
  if (!user) return <NotLoggedIn />;

  return <ProgramLeaderboard programId="all" />;
}
