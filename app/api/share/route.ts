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
  parentDir?: string;
  kind: FileKind;
  ext: string;
  size: number;
  mtime: number;
}

async function getDiskStats(): Promise<{ diskFreeBytes?: number; diskTotalBytes?: number }> {
  try {
    const sf = await fs.promises.statfs(SHARE_ROOT);
    const bsize = Number(sf.bsize) || 0;
    const bavail = Number(sf.bavail) || 0;
    const blocks = Number(sf.blocks) || 0;
    if (bsize > 0 && blocks > 0) {
      return { diskFreeBytes: bavail * bsize, diskTotalBytes: blocks * bsize };
    }
  } catch {
    /* ignore on unsupported FS */
  }
  return {};
}

async function collectSubfolders(
  absDir: string,
  segs: string[],
  maxDepth = 4,
  out: Array<{ path: string; name: string; depth: number }> = [],
  depth = 0
): Promise<Array<{ path: string; name: string; depth: number }>> {
  if (depth >= maxDepth || out.length >= 250) return out;
  let dirents: fs.Dirent[];
  try {
    dirents = await fs.promises.readdir(absDir, { withFileTypes: true });
  } catch {
    return out;
  }
  const dirs = dirents
    .filter((d) => !d.name.startsWith(".") && (d.isDirectory() || d.isSymbolicLink()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  for (const d of dirs) {
    if (out.length >= 250) break;
    const nextSegs = [...segs, d.name];
    const nextRel = relJoin(nextSegs);
    try {
      const resolved = await resolveSafe(nextRel, { mustExist: true });
      const st = await fs.promises.stat(resolved.abs);
      if (!st.isDirectory()) continue;
      out.push({ path: nextRel, name: d.name, depth: depth + 1 });
      await collectSubfolders(resolved.abs, nextSegs, maxDepth, out, depth + 1);
    } catch {
      /* skip inaccessible or escaping links */
    }
  }
  return out;
}

async function recursiveSearch(
  absDir: string,
  segs: string[],
  needleLower: string,
  maxDepth = 6,
  maxResults = 200,
  out: Entry[] = [],
  depth = 0
): Promise<Entry[]> {
  if (depth > maxDepth || out.length >= maxResults) return out;
  let dirents: fs.Dirent[];
  try {
    dirents = await fs.promises.readdir(absDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of dirents) {
    if (out.length >= maxResults) break;
    if (d.name.startsWith(".")) continue;
    const nextSegs = [...segs, d.name];
    const nextRel = relJoin(nextSegs);
    try {
      const full = path.join(absDir, d.name);
      const s = await fs.promises.stat(full);
      const isDir = s.isDirectory();
      if (!isDir && !s.isFile()) continue;
      if (d.isSymbolicLink()) {
        await resolveSafe(nextRel, { mustExist: true });
      }
      if (d.name.toLowerCase().includes(needleLower)) {
        out.push({
          name: d.name,
          path: nextRel,
          parentDir: relJoin(segs),
          kind: isDir ? "folder" : kindOf(d.name),
          ext: isDir ? "" : extOf(d.name),
          size: isDir ? 0 : s.size,
          mtime: s.mtimeMs,
        });
      }
      if (isDir && depth < maxDepth) {
        await recursiveSearch(full, nextSegs, needleLower, maxDepth, maxResults, out, depth + 1);
      }
    } catch {
      /* skip */
    }
  }
  return out;
}

/** GET /api/share?path=a/b[&search=kw][&foldersOnly=1] */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const foldersOnly = req.nextUrl.searchParams.get("foldersOnly") === "1";
    if (foldersOnly) {
      const { abs: rootAbs } = await resolveSafe("", { mustExist: true });
      const folders = await collectSubfolders(rootAbs, [], 4);
      return NextResponse.json({
        root: path.basename(SHARE_ROOT),
        folders: [{ path: "", name: path.basename(SHARE_ROOT), depth: 0 }, ...folders],
      });
    }

    const { abs, segs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isDirectory()) throw new ShareError("Not a folder", 400);

    const searchRaw = (req.nextUrl.searchParams.get("search") || "").trim();
    if (searchRaw.length > 0) {
      const [entries, disk] = await Promise.all([
        recursiveSearch(abs, segs, searchRaw.toLowerCase(), 6, 200),
        getDiskStats(),
      ]);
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
        searchMode: true,
        searchQuery: searchRaw,
        entries,
        stats: { files: entries.length - folders, folders, bytes: total },
        ...disk,
      });
    }

    const [dirents, disk] = await Promise.all([
      fs.promises.readdir(abs, { withFileTypes: true }),
      getDiskStats(),
    ]);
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
      ...disk,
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

    if (action === "move") {
      const list: string[] = Array.isArray(body.paths) ? body.paths : [body.path];
      if (list.length === 0 || list.length > 500) throw new ShareError("Invalid selection");
      const { abs: destAbs, segs: destSegs } = await resolveSafe(String(body.destDir ?? ""), {
        mustExist: true,
      });
      const destSt = await fs.promises.stat(destAbs);
      if (!destSt.isDirectory()) throw new ShareError("Destination is not a folder", 400);

      let moved = 0;
      const destLow = process.platform === "win32" ? destAbs.toLowerCase() : destAbs;
      for (const p of list) {
        const { abs: srcAbs, segs: srcSegs } = await resolveSafe(String(p), { mustExist: true });
        if (srcSegs.length === 0) throw new ShareError("Cannot move root", 400);

        const srcLow = process.platform === "win32" ? srcAbs.toLowerCase() : srcAbs;
        // Prevent moving a folder into itself or its own descendant
        if (destLow === srcLow || destLow.startsWith(srcLow + path.sep)) {
          throw new ShareError(`Cannot move "${path.basename(srcAbs)}" into itself`, 400);
        }
        const parentLow =
          process.platform === "win32"
            ? path.dirname(srcAbs).toLowerCase()
            : path.dirname(srcAbs);
        if (parentLow === destLow) continue; // already in target folder

        const safeTargetName = await uniqueName(destAbs, path.basename(srcAbs));
        const targetAbs = path.join(destAbs, safeTargetName);
        await fs.promises.rename(srcAbs, targetAbs);
        moved++;
        console.info(
          `[share] ${auth.user.username} move ${relJoin(srcSegs)} -> ${relJoin([...destSegs, safeTargetName])}`
        );
      }
      return NextResponse.json({ ok: true, moved });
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
