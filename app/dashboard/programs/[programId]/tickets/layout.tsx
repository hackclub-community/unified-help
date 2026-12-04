import TicketsLayout from "@/app/ui/tickets-layout";

export default async function ProgramTicketsLayout({
  params,
  children,
}: Readonly<{
  params: Promise<{ programId: string }>;
  children: React.ReactNode;
}>) {
  const { programId } = await params;
  return <TicketsLayout programId={programId}>{children}</TicketsLayout>;
}
