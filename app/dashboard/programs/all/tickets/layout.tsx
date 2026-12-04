import TicketsLayout from "@/app/ui/tickets-layout";
import { Suspense } from "react";

export default function AllTicketsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Suspense>
      <TicketsLayout programId="all">{children}</TicketsLayout>
    </Suspense>
  );
}
