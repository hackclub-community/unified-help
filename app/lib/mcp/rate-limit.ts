// Per-user limit on MCP tool calls: a token bucket that holds BURST calls and
// refills at PER_MINUTE. Buckets live in this process, so with several server
// instances each one enforces its own limit.
const BURST = 30;
const PER_MINUTE = 60;
const PRUNE_AFTER_MS = 5 * 60 * 1000;
const PRUNE_ABOVE = 10_000;

type Bucket = { tokens: number; updated: number };
const buckets = new Map<string, Bucket>();

// Takes `count` tokens for the user. Returns 0 if allowed, otherwise the
// number of seconds until enough tokens have refilled.
export function takeToolCalls(userId: string, count: number, now = Date.now()) {
  if (buckets.size > PRUNE_ABOVE) {
    for (const [id, b] of buckets) {
      if (now - b.updated > PRUNE_AFTER_MS) buckets.delete(id);
    }
  }
  const refillPerMs = PER_MINUTE / 60_000;
  const bucket = buckets.get(userId) ?? { tokens: BURST, updated: now };
  bucket.tokens = Math.min(
    BURST,
    bucket.tokens + (now - bucket.updated) * refillPerMs,
  );
  bucket.updated = now;
  buckets.set(userId, bucket);
  if (bucket.tokens < count) {
    return Math.ceil((count - bucket.tokens) / refillPerMs / 1000);
  }
  bucket.tokens -= count;
  return 0;
}

// Returns a 429 response when the request's tool calls exceed the user's
// limit, or null when the request may proceed. Only tools/call messages count;
// initialize, tools/list and other requests are free.
export async function limitToolCalls(
  req: Request,
  userId: string | undefined,
): Promise<Response | null> {
  if (!userId || req.method !== "POST") return null;
  let body: unknown;
  try {
    body = await req.clone().json();
  } catch {
    return null;
  }
  const messages = (Array.isArray(body) ? body : [body]) as {
    id?: unknown;
    method?: unknown;
  }[];
  const calls = messages.filter((m) => m?.method === "tools/call");
  if (calls.length === 0) return null;

  const wait = takeToolCalls(userId, calls.length);
  if (wait === 0) return null;
  return Response.json(
    {
      jsonrpc: "2.0",
      id: calls.length === 1 ? (calls[0]?.id ?? null) : null,
      error: {
        code: -32000,
        message: `Too many tool calls. Try again in ${wait} seconds.`,
      },
    },
    { status: 429, headers: { "Retry-After": String(wait) } },
  );
}
