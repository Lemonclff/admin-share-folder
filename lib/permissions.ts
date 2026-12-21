/**
 * Super Admin access control for Admin Share Folder.
 * Defaults to ["admin"].
 * Optionally override via SHARE_SUPER_ADMINS="admin,alice" in .env.local.
 */

function parseSuperAdmins(): Set<string> {
  const raw = process.env.SHARE_SUPER_ADMINS;
  if (raw && raw.trim()) {
    return new Set(
      raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }
  return new Set(["admin"]);
}

export const SUPER_ADMIN_USERNAMES = parseSuperAdmins();

export function isSuperAdmin(username?: string | null): boolean {
  if (!username) return false;
  return SUPER_ADMIN_USERNAMES.has(username.trim().toLowerCase());
}
