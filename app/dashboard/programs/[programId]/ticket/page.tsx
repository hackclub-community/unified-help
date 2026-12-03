import { InboxIcon } from "lucide-react";

export default function TicketPlaceholderPage() {
  return (
    <div className='w-full h-full flex justify-center items-center flex-col gap-4 text-muted'>
      <InboxIcon />
      <p>Choose a ticket to see its replies</p>
    </div>
  )
}