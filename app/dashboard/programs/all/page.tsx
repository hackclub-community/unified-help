import ProgramUI from "@/app/ui/program-home";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "All programs",
  description: "View tickets and stats across all programs on Unified Help.",
};

export default function AllProgramsPage() {
  return <ProgramUI programId="all" />;
}
