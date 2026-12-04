import { getSlackUser } from "./data";

export function jsonResponse(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
}

export function getShortTitle(str: string) {
  let cutoff = str.length;
  const KEYWORDS = [",", ".", "-", ":", ";", " and ", " or ", "?"];
  KEYWORDS.forEach((k) => {
    const index = str.indexOf(k);
    if (index === -1) return;
    if (index < cutoff) cutoff = index;
  });
  return str.substring(0, cutoff);
}

export function timeAgo(date: Date): string {
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, secs] of units) {
    if (Math.abs(seconds) >= secs) {
      return rtf.format(Math.round(seconds / secs), unit);
    }
  }
  return rtf.format(seconds, "second");
}

export async function getResolver(str: string) {
  const firstPart = str.substring(str.indexOf("<@") + 2);
  const userId = firstPart.substring(0, firstPart.indexOf(">"));
  return await getSlackUser(userId);
}
