"use client";

import { fetcher } from "@/app/lib/swr";
import { ProgramWithAssignees } from "@/app/lib/types";
import Sidebar from "@/app/ui/sidebar";
import { useParams } from "next/navigation";
import { Suspense } from "react";
import useSWR from "swr";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const params = useParams();
  const {
    data: program,
    error: programError,
    isLoading: programIsLoading,
  } = useSWR<ProgramWithAssignees>(
    params.programId && params.programId !== "all"
      ? `/api/programs/${params.programId}/info`
      : null,
    fetcher,
  );
  return (
    <div className="flex flex-col md:flex-row w-full text-sm flex-1 min-h-0">
      <Suspense>
        <Sidebar
          programId={params.programId ? String(params.programId) : undefined}
          programName={program?.name}
        />
      </Suspense>

      <div className="flex flex-col gap-4 flex-1 min-w-0 min-h-0 overflow-hidden">
        {children}
      </div>
    </div>
  );
}
