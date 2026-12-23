/**
 * Share folder helpers — admin-only file sharing rooted at SHARE_ROOT.
 * Every path coming from a client is treated as hostile:
 *  - must be a relative, forward-slash path with no "..", drive letters,
 *    colons (NTFS ADS), backslashes or control chars
 *  - resolved path (after realpath) must remain inside the share root
 */
import fs from "fs";
import path from "path";
import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyToken, type TokenPayload } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/permissions";

export const SHARE_ROOT: string = path.resolve(
  process.env.SHARE_ROOT ||
    (process.platform === "win32" ? "C:\\ShareDashboard" : "/mnt/c/ShareDashboard")
);

/** Max single upload in MB (default 8 GB). Set SHARE_MAX_UPLOAD_MB to change. */
export const MAX_UPLOAD_BYTES =
  (Number(process.env.SHARE_MAX_UPLOAD_MB) || 8192) * 1024 * 1024;

export type FileKind = "folder" | "image" | "video" | "audio" | "pdf" | "text" | "other";

const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "heic", "heif"]);
const VIDEO_EXT = new Set(["mp4", "mov", "m4v", "webm", "mkv", "avi", "3gp", "mpeg", "mpg", "ogv"]);
const AUDIO_EXT = new Set(["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus"]);
const TEXT_EXT = new Set([
  "txt", "md", "log", "json", "csv",
  "yml", "yaml", "xml", "ini", "toml",
  "ts", "tsx", "js", "jsx", "py", "sh", "ps1", "sql", "css", "srt", "vtt",
]);

export const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
  webp: "image/webp", bmp: "image/bmp", avif: "image/avif",
  heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mkv: "video/x-matroska", avi: "video/x-msvideo", "3gp": "video/3gpp",
  mpeg: "video/mpeg", mpg: "video/mpeg", ogv: "video/ogg",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav",
  flac: "audio/flac", ogg: "audio/ogg", opus: "audio/ogg",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8", md: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8", json: "text/plain; charset=utf-8",
  csv: "text/plain; charset=utf-8", yml: "text/plain; charset=utf-8",
  yaml: "text/plain; charset=utf-8", xml: "text/plain; charset=utf-8",
  ini: "text/plain; charset=utf-8", toml: "text/plain; charset=utf-8",
  ts: "text/plain; charset=utf-8", tsx: "text/plain; charset=utf-8",
  js: "text/plain; charset=utf-8", jsx: "text/plain; charset=utf-8",
  py: "text/plain; charset=utf-8", sh: "text/plain; charset=utf-8",
  ps1: "text/plain; charset=utf-8", sql: "text/plain; charset=utf-8",
  css: "text/plain; charset=utf-8", srt: "text/plain; charset=utf-8",
  vtt: "text/vtt; charset=utf-8",
};

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

export function kindOf(name: string): FileKind {
  const e = extOf(name);
  if (IMAGE_EXT.has(e)) return "image";
  if (VIDEO_EXT.has(e)) return "video";
  if (AUDIO_EXT.has(e)) return "audio";
  if (e === "pdf") return "pdf";
  if (TEXT_EXT.has(e)) return "text";
  return "other";
}

/** Types safe to render inline; everything else is forced to download. */
export function isInlineSafe(name: string): boolean {
  const k = kindOf(name);
  return k === "image" || k === "video" || k === "audio" || k === "pdf" || k === "text";
}

/* ---------------- Auth ---------------- */

export function requireAdmin(
  req: NextRequest
): { ok: true; user: TokenPayload } | { ok: false; res: NextResponse } {
  const token = req.cookies.get("auth_token")?.value;
  if (!token) {
    return { ok: false, res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const payload = verifyToken(token);
  if (!payload) {
    return { ok: false, res: NextResponse.json({ error: "Invalid token" }, { status: 401 }) };
  }
  // Share folder is restricted to Super Admins (lemon / lemonclf) only.
  // Username comes from the HMAC-signed token, so it cannot be forged; Super Admins cannot be demoted.
  if (!isSuperAdmin(payload.username)) {
    return { ok: false, res: NextResponse.json({ error: "Super Admin only" }, { status: 403 }) };
  }
  return { ok: true, user: payload };
}

const STREAM_SECRET = process.env.ACCESS_PASSWORD || "change-me-in-env-local";

/** Mint a short-lived HMAC-SHA256 token bound to a single file path (for VLC / external players). */
export function signStreamToken(relPath: string, ttlMs = 6 * 60 * 60 * 1000): string {
  const norm = parseRel(relPath).join("/");
  const payload = JSON.stringify({ p: norm, exp: Date.now() + ttlMs, k: "share-stream" });
  const b64 = Buffer.from(payload).toString("base64url");
  const sig = createHmac("sha256", STREAM_SECRET).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyStreamToken(token: string, expectedRelPath: string): boolean {
  try {
    const [b64, sig] = token.split(".");
    if (!b64 || !sig) return false;
    const expectedSig = createHmac("sha256", STREAM_SECRET).update(b64).digest("base64url");
    if (
      sig.length !== expectedSig.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
    ) {
      return false;
    }
    const data = JSON.parse(Buffer.from(b64, "base64url").toString()) as {
      p?: string;
      exp?: number;
      k?: string;
    };
    if (data.k !== "share-stream" || !data.exp || data.exp < Date.now()) return false;
    const normExpected = parseRel(expectedRelPath).join("/");
    return data.p === normExpected;
  } catch {
    return false;
  }
}

export function requireAdminOrStreamToken(
  req: NextRequest,
  rawPath: string | null
): { ok: true } | { ok: false; res: NextResponse } {
  const st = req.nextUrl.searchParams.get("st");
  if (st && rawPath && verifyStreamToken(st, rawPath)) {
    return { ok: true };
  }
  const admin = requireAdmin(req);
  if (admin.ok) return { ok: true };
  return { ok: false, res: admin.res };
}

/* ---------------- Path safety ---------------- */

const BAD_CHARS = /[\x00-\x1f<>:"|?*\\]/;
const RESERVED_WIN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export class ShareError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Validate a single file/folder name (no separators). */
export function cleanName(raw: string): string {
  let n = (raw || "").normalize("NFC").trim();
  n = n.replace(/[/\\]/g, "_").replace(/[\x00-\x1f<>:"|?*]/g, "_");
  n = n.replace(/[. ]+$/g, "");
  if (!n || n === "." || n === "..") throw new ShareError("Invalid name");
  if (RESERVED_WIN.test(n)) n = "_" + n;
  if (n.length > 180) {
    const e = extOf(n);
    n = n.slice(0, 160) + (e ? "." + e : "");
  }
  return n;
}

/** Turn client "a/b/c" into validated segments. */
export function parseRel(rel: string | null | undefined): string[] {
  const s = (rel || "").replace(/^\/+|\/+$/g, "");
  if (!s) return [];
  const segs = s.split("/");
  for (const seg of segs) {
    if (!seg || seg === "." || seg === ".." || BAD_CHARS.test(seg) || /[. ]$/.test(seg)) {
      throw new ShareError("Invalid path");
    }
    if (seg.startsWith(".")) throw new ShareError("Hidden paths are not accessible", 403);
  }
  return segs;
}

export function relJoin(segs: string[]): string {
  return segs.join("/");
}

function inside(root: string, target: string): boolean {
  const r = process.platform === "win32" ? root.toLowerCase() : root;
  const t = process.platform === "win32" ? target.toLowerCase() : target;
  return t === r || t.startsWith(r + path.sep);
}

export async function ensureRoot(): Promise<string> {
  await fs.promises.mkdir(SHARE_ROOT, { recursive: true });
  return fs.promises.realpath(SHARE_ROOT);
}

/**
 * Resolve client path to an absolute path guaranteed (post-realpath) to be
 * within the share root. If the target doesn't exist yet, its parent is
 * verified instead (used for upload / mkdir / rename destinations).
 */
export async function resolveSafe(
  rel: string | null | undefined,
  opts: { mustExist?: boolean } = {}
): Promise<{ abs: string; segs: string[]; root: string }> {
  const root = await ensureRoot();
  const segs = parseRel(rel);
  const abs = path.join(root, ...segs);
  if (!inside(root, abs)) throw new ShareError("Path escapes share root", 403);

  try {
    const real = await fs.promises.realpath(abs);
    if (!inside(root, real)) throw new ShareError("Path escapes share root", 403);
  } catch (e) {
    if (e instanceof ShareError) throw e;
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    if (opts.mustExist) throw new ShareError("Not found", 404);
    const parentReal = await fs.promises.realpath(path.dirname(abs)).catch(() => null);
    if (!parentReal || !inside(root, parentReal)) throw new ShareError("Parent not found", 404);
  }
  return { abs, segs, root };
}

/** Pick "name (1).ext" style non-conflicting filename inside dir. */
export async function uniqueName(dir: string, name: string): Promise<string> {
  const e = extOf(name);
  const base = e ? name.slice(0, -(e.length + 1)) : name;
  let candidate = name;
  let i = 1;
  for (;;) {
    try {
      await fs.promises.access(path.join(dir, candidate));
      candidate = `${base} (${i++})${e ? "." + e : ""}`;
    } catch {
      return candidate;
    }
  }
}

export function handleError(e: unknown): NextResponse {
  if (e instanceof ShareError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  const err = e as NodeJS.ErrnoException;
  if (err?.code === "ENOENT") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (err?.code === "ENOSPC") return NextResponse.json({ error: "Disk full" }, { status: 507 });
  if (err?.code === "EPERM" || err?.code === "EACCES" || err?.code === "EBUSY") {
    return NextResponse.json({ error: "File is locked or permission denied" }, { status: 423 });
  }
  console.error("[share] error:", e);
  return NextResponse.json({ error: "Server error" }, { status: 500 });
}
