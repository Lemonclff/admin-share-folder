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

const VALID_UPLOAD_ID = /^[a-zA-Z0-9_-]{8,64}$/;
const STALE_PART_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Best-effort background cleanup of orphaned .chunk-*.part / .upload-*.part older than 24h */
async function sweepStalePartFiles(dir: string) {
  try {
    const names = await fs.promises.readdir(dir);
    const cutoff = Date.now() - STALE_PART_MAX_AGE_MS;
    await Promise.all(
      names
        .filter((n) => (n.startsWith(".chunk-") || n.startsWith(".upload-")) && n.endsWith(".part"))
        .map(async (n) => {
          const full = path.join(dir, n);
          const s = await fs.promises.stat(full).catch(() => null);
          if (s && s.isFile() && s.mtimeMs < cutoff) {
            await fs.promises.rm(full, { force: true }).catch(() => {});
          }
        })
    );
  } catch {
    /* ignore */
  }
}

/**
 * PUT /api/share/upload?path=<dir>&name=<filename>[&uploadId=<id>&chunkIndex=<i>&totalChunks=<n>]
 * Supports both:
 * 1. Single-shot streaming PUT (files <= 45MB)
 * 2. Sequential Chunked PUT (each chunk <= 45MB, bypasses Cloudflare Tunnel 100MB limit for multi-GB videos)
 */
export async function PUT(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  let singleTmp = "";
  try {
    const { abs: dir, segs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(dir);
    if (!st.isDirectory()) throw new ShareError("Target is not a folder");

    const chunkIdxPreview = Number(req.nextUrl.searchParams.get("chunkIndex") || 0);
    if (chunkIdxPreview === 0) {
      void sweepStalePartFiles(dir);
    }

    const name = cleanName(req.nextUrl.searchParams.get("name") || "");
    if (name.startsWith(".")) throw new ShareError("Invalid file name");
    if (!req.body) throw new ShareError("Empty body");

    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_UPLOAD_BYTES) throw new ShareError("File too large", 413);

    const uploadId = req.nextUrl.searchParams.get("uploadId");
    const totalChunks = Number(req.nextUrl.searchParams.get("totalChunks") || 1);
    const chunkIndex = Number(req.nextUrl.searchParams.get("chunkIndex") || 0);

    // ---- Chunked Upload Mode (bypasses Cloudflare 100MB single-request limit) ----
    if (uploadId && totalChunks > 1) {
      if (!VALID_UPLOAD_ID.test(uploadId)) {
        throw new ShareError("Invalid uploadId", 400);
      }
      if (
        !Number.isInteger(chunkIndex) ||
        !Number.isInteger(totalChunks) ||
        chunkIndex < 0 ||
        chunkIndex >= totalChunks ||
        totalChunks > 500
      ) {
        throw new ShareError("Invalid chunk index", 400);
      }

      const partFile = path.join(dir, `.chunk-${uploadId}.part`);
      let existingSize = 0;
      if (chunkIndex === 0) {
        await fs.promises.rm(partFile, { force: true }).catch(() => {});
      } else {
        const pst = await fs.promises.stat(partFile).catch(() => null);
        if (!pst || !pst.isFile()) {
          throw new ShareError("Upload session expired or missing previous chunk", 409);
        }
        existingSize = pst.size;
      }

      let received = 0;
      const limiter = new Transform({
        transform(chunk, _enc, cb) {
          received += chunk.length;
          if (existingSize + received > MAX_UPLOAD_BYTES) {
            cb(new ShareError("File too large", 413));
          } else {
            cb(null, chunk);
          }
        },
      });

      await pipeline(
        Readable.fromWeb(req.body as unknown as import("stream/web").ReadableStream),
        limiter,
        fs.createWriteStream(partFile, { flags: chunkIndex === 0 ? "wx" : "a" })
      );

      const totalReceived = existingSize + received;
      if (chunkIndex < totalChunks - 1) {
        return NextResponse.json({
          ok: true,
          done: false,
          chunkIndex,
          totalChunks,
          received: totalReceived,
        });
      }

      // Final chunk -> atomically rename to unique non-conflicting filename
      const finalName = await uniqueName(dir, name);
      await fs.promises.rename(partFile, path.join(dir, finalName));
      console.info(
        `[share] ${auth.user.username} chunked-upload ${relJoin([...segs, finalName])} (${totalReceived} bytes, ${totalChunks} chunks)`
      );
      return NextResponse.json({
        ok: true,
        done: true,
        name: finalName,
        size: totalReceived,
      });
    }

    // ---- Single-Shot Streaming Upload Mode ----
    singleTmp = path.join(dir, `.upload-${Date.now()}-${Math.random().toString(36).slice(2)}.part`);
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
      fs.createWriteStream(singleTmp, { flags: "wx" })
    );

    const finalName = await uniqueName(dir, name);
    await fs.promises.rename(singleTmp, path.join(dir, finalName));
    singleTmp = "";
    console.info(
      `[share] ${auth.user.username} upload ${relJoin([...segs, finalName])} (${received} bytes)`
    );
    return NextResponse.json({ ok: true, done: true, name: finalName, size: received });
  } catch (e) {
    if (singleTmp) await fs.promises.rm(singleTmp, { force: true }).catch(() => {});
    return handleError(e);
  }
}

/** DELETE /api/share/upload?path=<dir>&uploadId=<id> — clean up cancelled chunked upload */
export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;
  try {
    const uploadId = req.nextUrl.searchParams.get("uploadId") || "";
    if (!VALID_UPLOAD_ID.test(uploadId)) throw new ShareError("Invalid uploadId", 400);
    const { abs: dir } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const partFile = path.join(dir, `.chunk-${uploadId}.part`);
    await fs.promises.rm(partFile, { force: true }).catch(() => {});
    return NextResponse.json({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
