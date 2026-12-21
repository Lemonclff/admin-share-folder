import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import {
  requireAdmin,
  resolveSafe,
  cleanName,
  uniqueName,
  relJoin,
  handleError,
  ShareError,
  MAX_UPLOAD_BYTES,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PUT /api/share/upload?path=<dir>&name=<filename>
 * Body: raw file bytes (streamed to disk — no buffering, safe for large videos).
 * Written to a temp ".part" file then atomically renamed; existing names are
 * never overwritten (a " (1)" suffix is added instead).
 */
export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  let tmp = "";
  try {
    const { abs: dir, segs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(dir);
    if (!st.isDirectory()) throw new ShareError("Target is not a folder");

    const name = cleanName(req.nextUrl.searchParams.get("name") || "");
    if (name.startsWith(".")) throw new ShareError("Invalid file name");
    if (!req.body) throw new ShareError("Empty body");

    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_UPLOAD_BYTES) throw new ShareError("File too large", 413);

    tmp = path.join(dir, `.upload-${Date.now()}-${Math.random().toString(36).slice(2)}.part`);
    let received = 0;
    const limiter = new Transform({
      transform(chunk, _enc, cb) {
        received += chunk.length;
        if (received > MAX_UPLOAD_BYTES) cb(new ShareError("File too large", 413));
        else cb(null, chunk);
      },
    });

    await pipeline(
      Readable.fromWeb(req.body as unknown as import("stream/web").ReadableStream),
      limiter,
      fs.createWriteStream(tmp, { flags: "wx" })
    );

    const finalName = await uniqueName(dir, name);
    await fs.promises.rename(tmp, path.join(dir, finalName));
    tmp = "";
    console.info(
      `[share] ${auth.user.username} upload ${relJoin([...segs, finalName])} (${received} bytes)`
    );
    return NextResponse.json({ ok: true, name: finalName, size: received });
  } catch (e) {
    if (tmp) await fs.promises.rm(tmp, { force: true }).catch(() => {});
    return handleError(e);
  }
}
