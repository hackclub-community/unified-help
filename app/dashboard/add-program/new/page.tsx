import { auth } from "@/app/lib/auth";
import {
  canCreateManagedProgram,
  getAllProgramChannelIds,
  getUser,
} from "@/app/lib/data";
import { logUnauthorizedPageAccess } from "@/app/lib/security";
import AddProgramUI from "@/app/ui/add-new";
import NotLoggedIn from "@/app/ui/not-logged-in";
import Unauthorized from "@/app/ui/unauthorized";
import { headers } from "next/headers";

export default async function AddProgram() {
  const session = await auth.api.getSession({
    // from better auth docs
    headers: await headers(), // you need to pass the headers object.
  });
  let user;
  if (session?.user.id) user = await getUser(session?.user.id);
  if (!user) {
    await logUnauthorizedPageAccess("/dashboard/add-program/new");
    return <NotLoggedIn />;
  }
  if (!(await canCreateManagedProgram())) {
    await logUnauthorizedPageAccess("/dashboard/add-program/new");
    return <Unauthorized />;
  }

  const existingChannelIds = await getAllProgramChannelIds();

  return <AddProgramUI existingChannelIds={existingChannelIds} />;
}
