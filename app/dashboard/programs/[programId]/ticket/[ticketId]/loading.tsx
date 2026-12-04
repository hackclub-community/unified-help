import { Card } from "@heroui/react";
import { TicketSkeleton } from "@/app/ui/ticket";

export default function LoadingPage() {
  return (
    <Card className="m-2 p-0 gap-0 overflow-hidden h-full min-h-0 flex flex-col">
      <TicketSkeleton showReply />
    </Card>
  );
}
