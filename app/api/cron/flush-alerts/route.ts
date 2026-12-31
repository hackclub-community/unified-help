import { timingSafeEqual } from "node:crypto";
import { type NextRequest } from "next/server";
import { flushAdminAlerts } from "@/app/lib/alert-throttle";
import { jsonResponse } from "@/app/lib/tools";

function authorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(req: NextRequest) {
  const secret = process.env["CRON_SECRET"];
  if (!secret) {
    return jsonResponse({ status: "Not configured" }, { status: 503 });
  }
  if (!authorized(req.headers.get("authorization"), secret)) {
    return jsonResponse({ status: "Unauthorized" }, { status: 401 });
  }

  const sent = await flushAdminAlerts();
  return jsonResponse({ status: "ok", sent });
}
