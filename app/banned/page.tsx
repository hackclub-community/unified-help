import BannedNotice from "../ui/banned-notice";
import { redirect } from "next/navigation";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Banned",
  description: "Your Unified Help account has been banned.",
};

export default async function BannedPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  if (error !== "USER_BANNED") redirect("/");
  return <BannedNotice />;
}
