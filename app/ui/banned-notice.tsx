"use client";
import { Button } from "@heroui/react";
import { BanIcon, LogOutIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { authClient } from "../lib/auth-client";

export default function BannedNotice() {
  const router = useRouter();
  async function handleSignOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }
  return (
    <div className="w-full h-full p-4 items-center justify-center flex gap-4 bg-radial-[at_25%_25%] dark:from-[#3e0e15] light:from-[#ec3750] to-transparent to-75%">
      <div className="flex flex-col gap-4">
        <BanIcon className="text-red-500" />
        <p className="font-bold text-2xl">Your account has been banned</p>
        <p className="max-w-96">
          You can no longer use Unified Help. If you think this is a mistake,
          contact Unified Help support.
        </p>
        <Button variant="secondary" onClick={handleSignOut}>
          <LogOutIcon />
          Sign out
        </Button>
      </div>
    </div>
  );
}
