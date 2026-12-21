import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  requireAdminOrStreamToken,
  resolveSafe,
  extOf,
  MIME,
  isInlineSafe,
  handleError,
  ShareError,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cap open-ended Range requests (e.g. bytes=0-) to 8MB so high-bitrate MP4s stream smoothly with fewer Cloudflare Tunnel round-trips while keeping mobile seek snappy */
const OPEN_RANGE_CHUNK_BYTES = 8 * 1024 * 1024;

function buildCommonHeaders(name: string, st: fs.Stats, download: boolean) {
  const inline = !download && isInlineSafe(name);
  const mime = MIME[extOf(name)] || "application/octet-stream";
  const isMedia =
    mime.startsWith("video/") || mime.startsWith("audio/") || mime.startsWith("image/");

  const headers = new Headers();
  headers.set("Content-Type", inline ? mime : "application/octet-stream");
  headers.set("Accept-Ranges", "bytes");
  headers.set(
    "Cache-Control",
    mime.startsWith("image/") ? "private, max-age=3600" : "private, max-age=0, must-revalidate"
  );
  headers.set("ETag", `"${st.size}-${Math.floor(st.mtimeMs)}"`);
  headers.set("X-Content-Type-Options", "nosniff");
  if (!isMedia) {
    headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
  }
  headers.set(
    "Content-Disposition",
    `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`
  );
  return headers;
}

/** HEAD /api/share/file?path=a/b.mp4 — lets Safari / VLC / native players probe size & Range support */
export async function HEAD(req: NextRequest) {
  const rawPath = req.nextUrl.searchParams.get("path");
  const auth = requireAdminOrStreamToken(req, rawPath);
  if (!auth.ok) return auth.res;

  try {
    const { abs } = await resolveSafe(rawPath, {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isFile()) throw new ShareError("Not a file", 400);

    const name = path.basename(abs);
    const download = req.nextUrl.searchParams.get("download") === "1";
    const headers = buildCommonHeaders(name, st, download);
    headers.set("Content-Length", String(st.size));
    return new NextResponse(null, { status: 200, headers });
  } catch (e) {
    return handleError(e);
  }
}

/** GET /api/share/file?path=a/b.mp4[&download=1] — streams with bounded HTTP Range support */
export async function GET(req: NextRequest) {
  const rawPath = req.nextUrl.searchParams.get("path");
  const auth = requireAdminOrStreamToken(req, rawPath);
  if (!auth.ok) return auth.res;

  try {
    const { abs } = await resolveSafe(rawPath, {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isFile()) throw new ShareError("Not a file", 400);

    const name = path.basename(abs);
    const download = req.nextUrl.searchParams.get("download") === "1";
    const headers = buildCommonHeaders(name, st, download);

    if (!req.headers.get("range") && req.headers.get("if-none-match") === headers.get("ETag")) {
      return new NextResponse(null, { status: 304, headers });
    }

    let start = 0;
    let end = st.size - 1;
    let status = 200;

    const range = req.headers.get("range");
    if (range && st.size > 0) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!m || (m[1] === "" && m[2] === "")) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${st.size}` },
        });
      }
      if (m[1] === "") {
        const suffix = Number(m[2]);
        start = Math.max(0, st.size - suffix);
      } else {
        start = Number(m[1]);
        if (m[2] !== "") {
          end = Math.min(Number(m[2]), st.size - 1);
        } else if (!download) {
          // Bounded 4MB chunk for open-ended Range requests so mobile/Cloudflare seeking is instant
          end = Math.min(start + OPEN_RANGE_CHUNK_BYTES - 1, st.size - 1);
        }
      }
      if (start > end || start >= st.size) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${st.size}` },
        });
      }
      status = 206;
      headers.set("Content-Range", `bytes ${start}-${end}/${st.size}`);
    }

    headers.set("Content-Length", String(st.size === 0 ? 0 : end - start + 1));

    if (st.size === 0) return new NextResponse(null, { status: 200, headers });

    const nodeStream = fs.createReadStream(abs, {
      start,
      end,
      highWaterMark: 512 * 1024,
    });

    // Cancel-safe Web ReadableStream wrapper: prevents Node's Readable.toWeb()
    // ERR_INVALID_STATE ("Controller is already closed") crash when VLC/browser aborts on seek.
    let closed = false;
    const closeStream = () => {
      if (closed) return;
      closed = true;
      if (!nodeStream.destroyed) nodeStream.destroy();
    };

    const web = new ReadableStream<Uint8Array>({
      start(controller) {
        const onData = (chunk: Buffer | string) => {
          if (closed) {
            if (!nodeStream.destroyed) nodeStream.destroy();
            return;
          }
          try {
            const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
            controller.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
            if (controller.desiredSize !== null && controller.desiredSize <= 0) {
              nodeStream.pause();
            }
          } catch {
            closeStream();
          }
        };
        const onEnd = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        };
        const onError = (err: Error) => {
          if (closed) return;
          closed = true;
          try {
            controller.error(err);
          } catch {
            // already closed
          }
        };
        nodeStream.on("data", onData);
        nodeStream.once("end", onEnd);
        nodeStream.once("error", onError);
        req.signal.addEventListener("abort", closeStream, { once: true });
      },
      pull() {
        if (!closed && !nodeStream.destroyed) {
          nodeStream.resume();
        }
      },
      cancel() {
        closeStream();
      },
    });

    return new NextResponse(web, { status, headers });
  } catch (e) {
    return handleError(e);
  }
}
