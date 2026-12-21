/**
 * In-memory login brute-force protection (per process).
 * - Locks a username OR client IP for LOCK_MS after MAX_FAILS failures within WINDOW_MS.
 * - Successful login clears the username counter.
 */
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
// IP limit is looser (shared NAT) but still stops password spraying across usernames
const MAX_FAILS_IP = 20;

interface Bucket {
  fails: number;
  first: number;
  lockedUntil: number;
}

const buckets = new Map<string, Bucket>();

function get(key: string, now: number): Bucket {
  let b = buckets.get(key);
  if (!b || (b.lockedUntil < now && now - b.first > WINDOW_MS)) {
    b = { fails: 0, first: now, lockedUntil: 0 };
    buckets.set(key, b);
  }
  return b;
}

export function getClientIp(headers: Headers): string {
  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}

/** Returns remaining lock seconds (0 = allowed). */
export function checkLoginLock(username: string, ip: string): number {
  const now = Date.now();
  const u = get(`u:${username}`, now);
  const i = get(`i:${ip}`, now);
  const until = Math.max(u.lockedUntil, i.lockedUntil);
  return until > now ? Math.ceil((until - now) / 1000) : 0;
}

export function recordLoginFailure(username: string, ip: string): void {
  const now = Date.now();
  const u = get(`u:${username}`, now);
  u.fails += 1;
  if (u.fails >= MAX_FAILS) u.lockedUntil = now + LOCK_MS;
  const i = get(`i:${ip}`, now);
  i.fails += 1;
  if (i.fails >= MAX_FAILS_IP) i.lockedUntil = now + LOCK_MS;

  // Opportunistic cleanup
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) {
      if (b.lockedUntil < now && now - b.first > WINDOW_MS) buckets.delete(k);
    }
  }
}

export function recordLoginSuccess(username: string): void {
  buckets.delete(`u:${username}`);
}
