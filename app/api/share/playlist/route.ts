import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  requireAdmin,
  resolveSafe,
  relJoin,
  kindOf,
  signStreamToken,
  handleError,
  ShareError,
  SHARE_ROOT,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolvePublicOrigin(req: NextRequest): string {
  const fwdHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const fwdProto = req.headers.get("x-forwarded-proto");
  if (fwdHost) {
    const proto =
      fwdProto?.split(",")[0].trim() ||
      (fwdHost.includes("localhost") || fwdHost.startsWith("127.") ? "http" : "https");
    return `${proto}://${fwdHost.split(",")[0].trim()}`;
  }
  return req.nextUrl.origin;
}

/**
 * GET /api/share/playlist?path=a/b[&media=all]
 * Generates a signed #EXTM3U playlist (6-hour per-file HMAC stream tokens)
 * so VLC / nPlayer / Infuse can play every video in the folder back-to-back.
 */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const { abs, segs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isDirectory()) throw new ShareError("Not a folder", 400);

    const includeAudio = req.nextUrl.searchParams.get("media") === "all";
    const dirents = await fs.promises.readdir(abs, { withFileTypes: true });

    const mediaFiles: Array<{ name: string; relPath: string }> = [];
    for (const d of dirents) {
      if (d.name.startsWith(".")) continue;
      const k = kindOf(d.name);
      if (k !== "video" && !(includeAudio && k === "audio")) continue;
      const relPath = relJoin([...segs, d.name]);
      try {
        const resolved = await resolveSafe(relPath, { mustExist: true });
        const fst = await fs.promises.stat(resolved.abs);
        if (!fst.isFile()) continue;
        mediaFiles.push({ name: d.name, relPath });
      } catch {
        /* skip escaping or unreadable */
      }
    }

    mediaFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const origin = resolvePublicOrigin(req);
    const lines = ["#EXTM3U"];
    for (const item of mediaFiles) {
      const token = signStreamToken(item.relPath);
      const url = `${origin}/api/share/file?path=${encodeURIComponent(item.relPath)}&st=${encodeURIComponent(token)}`;
      lines.push(`#EXTINF:-1,${item.name}`);
      lines.push(url);
    }

    const folderLabel = segs.length > 0 ? segs[segs.length - 1] : path.basename(SHARE_ROOT);
    const filename = `${folderLabel || "share"}-playlist.m3u`;

    return new NextResponse(lines.join("\r\n") + "\r\n", {
      status: 200,
      headers: {
        "Content-Type": "audio/x-mpegurl; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
