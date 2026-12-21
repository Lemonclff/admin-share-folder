import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  requireAdmin,
  resolveSafe,
  relJoin,
  cleanName,
  kindOf,
  extOf,
  handleError,
  ShareError,
  uniqueName,
  SHARE_ROOT,
  MAX_UPLOAD_BYTES,
  type FileKind,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Entry {
  name: string;
  path: string;
  kind: FileKind;
  ext: string;
  size: number;
  mtime: number;
}

/** GET /api/share?path=a/b  → directory listing */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const { abs, segs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isDirectory()) throw new ShareError("Not a folder", 400);

    const dirents = await fs.promises.readdir(abs, { withFileTypes: true });
    const entries: Entry[] = [];
    await Promise.all(
      dirents.map(async (d) => {
        if (d.name.startsWith(".")) return;
        try {
          const full = path.join(abs, d.name);
          const s = await fs.promises.stat(full); // follows links; realpath check below
          const isDir = s.isDirectory();
          if (!isDir && !s.isFile()) return;
          if (d.isSymbolicLink()) {
            // Don't expose links that point outside the share
            await resolveSafe(relJoin([...segs, d.name]), { mustExist: true });
          }
          entries.push({
            name: d.name,
            path: relJoin([...segs, d.name]),
            kind: isDir ? "folder" : kindOf(d.name),
            ext: isDir ? "" : extOf(d.name),
            size: isDir ? 0 : s.size,
            mtime: s.mtimeMs,
          });
        } catch {
          /* skip unreadable / escaping entries */
        }
      })
    );

    let total = 0;
    let folders = 0;
    for (const e of entries) {
      if (e.kind === "folder") folders++;
      else total += e.size;
    }

    return NextResponse.json({
      path: relJoin(segs),
      root: path.basename(SHARE_ROOT),
      maxUploadBytes: MAX_UPLOAD_BYTES,
      entries,
      stats: { files: entries.length - folders, folders, bytes: total },
    });
  } catch (e) {
    return handleError(e);
  }
}

/** POST /api/share  { action: "mkdir" | "rename" | "delete", path, name?, paths? } */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "mkdir") {
      const { abs: parent, segs } = await resolveSafe(body.path, { mustExist: true });
      const name = cleanName(String(body.name || ""));
      if (name.startsWith(".")) throw new ShareError("Invalid name");
      const target = path.join(parent, name);
      try {
        await fs.promises.mkdir(target);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new ShareError("Already exists", 409);
        throw e;
      }
      console.info(`[share] ${auth.user.username} mkdir ${relJoin([...segs, name])}`);
      return NextResponse.json({ ok: true });
    }

    if (action === "rename") {
      const { abs, segs } = await resolveSafe(body.path, { mustExist: true });
      if (segs.length === 0) throw new ShareError("Cannot rename root", 400);
      const name = cleanName(String(body.name || ""));
      if (name.startsWith(".")) throw new ShareError("Invalid name");
      const target = path.join(path.dirname(abs), name);
      if (target.toLowerCase() !== abs.toLowerCase()) {
        try {
          await fs.promises.access(target);
          throw new ShareError("Name already exists", 409);
        } catch (e) {
          if (e instanceof ShareError) throw e;
        }
      }
      await fs.promises.rename(abs, target);
      console.info(`[share] ${auth.user.username} rename ${relJoin(segs)} -> ${name}`);
      return NextResponse.json({ ok: true, name });
    }

    if (action === "delete") {
      const list: string[] = Array.isArray(body.paths) ? body.paths : [body.path];
      if (list.length === 0 || list.length > 500) throw new ShareError("Invalid selection");
      let deleted = 0;
      for (const p of list) {
        const { abs, segs } = await resolveSafe(String(p), { mustExist: true });
        if (segs.length === 0) throw new ShareError("Cannot delete root", 400);
        await fs.promises.rm(abs, { recursive: true, force: false });
        deleted++;
        console.info(`[share] ${auth.user.username} delete ${relJoin(segs)}`);
      }
      return NextResponse.json({ ok: true, deleted });
    }

    throw new ShareError("Unknown action");
  } catch (e) {
    return handleError(e);
  }
}

// Silence unused import warnings for helpers kept for future use
void uniqueName;
