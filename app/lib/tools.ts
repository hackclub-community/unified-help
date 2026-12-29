import { getSlackUser } from "./data";
import { MAX_TITLE_LENGTH } from "./limits";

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
  const title = str.substring(0, cutoff);
  if (title.length <= MAX_TITLE_LENGTH) return title;
  return title.substring(0, MAX_TITLE_LENGTH).trimEnd() + "…";
}

export async function getResolver(str: string) {
  const firstPart = str.substring(str.indexOf("<@") + 2);
  const userId = firstPart.substring(0, firstPart.indexOf(">"));
  return await getSlackUser(userId);
}
