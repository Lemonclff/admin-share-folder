import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import {
  requireAdmin,
  resolveSafe,
  kindOf,
  extOf,
  MIME,
  handleError,
  ShareError,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const THUMB_CACHE_DIR = path.join(os.tmpdir(), "admin-share-thumbs");

let cachedFfmpegPath: string | null | undefined = undefined;
async function findFfmpeg(): Promise<string | null> {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;
  const candidates = [
    process.env.FFMPEG_BIN,
    "ffmpeg",
    "C:\\ffmpeg\\bin\\ffmpeg.exe",
    "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe",
  ].filter(Boolean) as string[];
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ["-version"], { timeout: 3000 });
      cachedFfmpegPath = bin;
      return bin;
    } catch {
      // try next
    }
  }
  cachedFfmpegPath = null;
  return null;
}

let cachedPythonPillow: string | null | undefined = undefined;
async function findPythonWithPillow(): Promise<string | null> {
  if (cachedPythonPillow !== undefined) return cachedPythonPillow;
  const candidates = [process.env.PYTHON_BIN, "python", "python3"].filter(Boolean) as string[];
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ["-c", "import PIL.Image"], { timeout: 3000 });
      cachedPythonPillow = bin;
      return bin;
    } catch {
      // try next
    }
  }
  cachedPythonPillow = null;
  return null;
}

/**
 * GET /api/share/thumb?path=a/b.jpg
 * Returns a lightweight cached JPEG thumbnail (~15KB) for grid views so large
 * photos and videos never saturate uplink bandwidth or Cloudflare Tunnel.
 * - Images: resized to max 420px JPEG via Python Pillow if available (falls back to original image).
 * - Videos: 1-frame 420px JPEG via ffmpeg (returns 204 if ffmpeg unavailable so client shows clean Play card without opening <video> streams).
 */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const { abs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isFile()) throw new ShareError("Not a file", 400);

    const name = path.basename(abs);
    const kind = kindOf(name);
    if (kind !== "image" && kind !== "video") {
      return new NextResponse(null, { status: 204 });
    }

    const etag = `"thumb-${st.size}-${Math.floor(st.mtimeMs)}"`;
    if (req.headers.get("if-none-match") === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: { ETag: etag, "Cache-Control": "private, max-age=86400" },
      });
    }

    await fs.promises.mkdir(THUMB_CACHE_DIR, { recursive: true });
    const cacheKey = crypto
      .createHash("sha1")
      .update(`${abs}|${st.size}|${Math.floor(st.mtimeMs)}`)
      .digest("hex");
    const cachePath = path.join(THUMB_CACHE_DIR, `${cacheKey}.jpg`);

    try {
      const buf = await fs.promises.readFile(cachePath);
      if (buf.length > 0) {
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "image/jpeg",
            "Content-Length": String(buf.length),
            "Cache-Control": "private, max-age=86400",
            ETag: etag,
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
    } catch {
      // cache miss
    }

    if (kind === "video") {
      const ffmpeg = await findFfmpeg();
      if (!ffmpeg) {
        return new NextResponse(null, {
          status: 204,
          headers: { "Cache-Control": "private, max-age=3600" },
        });
      }
      const tmpOut = `${cachePath}.${process.pid}.${Date.now()}.tmp.jpg`;
      try {
        await execFileAsync(
          ffmpeg,
          [
            "-ss",
            "00:00:01",
            "-i",
            abs,
            "-frames:v",
            "1",
            "-vf",
            "scale=420:-2:force_original_aspect_ratio=decrease",
            "-q:v",
            "5",
            "-y",
            tmpOut,
          ],
          { timeout: 10000 }
        );
        await fs.promises.rename(tmpOut, cachePath).catch(async () => {
          await fs.promises.rm(tmpOut, { force: true }).catch(() => {});
        });
        const buf = await fs.promises.readFile(cachePath);
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "image/jpeg",
            "Content-Length": String(buf.length),
            "Cache-Control": "private, max-age=86400",
            ETag: etag,
            "X-Content-Type-Options": "nosniff",
          },
        });
      } catch {
        await fs.promises.rm(tmpOut, { force: true }).catch(() => {});
        return new NextResponse(null, { status: 204 });
      }
    }

    if (st.size > 120 * 1024) {
      const py = await findPythonWithPillow();
      if (py) {
        const tmpOut = `${cachePath}.${process.pid}.${Date.now()}.tmp.jpg`;
        try {
          const pyScript = [
            "import sys",
            "from PIL import Image, ImageOps",
            "img = ImageOps.exif_transpose(Image.open(sys.argv[1]))",
            "img = img.convert('RGB')",
            "img.thumbnail((420, 420))",
            "img.save(sys.argv[2], 'JPEG', quality=78, optimize=True)",
          ].join("; ");
          await execFileAsync(py, ["-c", pyScript, abs, tmpOut], { timeout: 8000 });
          await fs.promises.rename(tmpOut, cachePath).catch(async () => {
            await fs.promises.rm(tmpOut, { force: true }).catch(() => {});
          });
          const buf = await fs.promises.readFile(cachePath);
          return new NextResponse(buf, {
            status: 200,
            headers: {
              "Content-Type": "image/jpeg",
              "Content-Length": String(buf.length),
              "Cache-Control": "private, max-age=86400",
              ETag: etag,
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch {
          await fs.promises.rm(tmpOut, { force: true }).catch(() => {});
        }
      }
    }

    const rawBuf = await fs.promises.readFile(abs);
    const mime = MIME[extOf(name)] || "application/octet-stream";
    return new NextResponse(rawBuf, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(rawBuf.length),
        "Cache-Control": "private, max-age=86400",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
