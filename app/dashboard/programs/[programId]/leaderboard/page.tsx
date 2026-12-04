import { getProgram, isOrg } from "@/app/lib/data";
import ProgramLeaderboard from "@/app/ui/program-leaderboard";
import Unauthorized from "@/app/ui/unauthorized";
import { notFound } from "next/navigation";

export default async function Leaderboard({
  params,
}: {
  params: Promise<{ programId: string }>;
}) {
  const { programId } = await params;

  const org = await isOrg(programId);
  if (!org) return <Unauthorized />;

  const program = await getProgram(programId);

  if (!program) notFound();
  return <ProgramLeaderboard programId={programId} />
}
