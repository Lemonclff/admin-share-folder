import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  requireAdminOrStreamToken,
  resolveSafe,
  handleError,
  ShareError,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function srtToWebVtt(srtRaw: string): string {
  const cleaned = srtRaw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  // Convert SRT timestamp commas (00:01:23,456 --> 00:01:25,789) to WebVTT dots
  const converted = cleaned.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  return `WEBVTT\n\n${converted.trim()}\n`;
}

async function findMatchingSubtitle(videoAbs: string): Promise<{ abs: string; isVtt: boolean } | null> {
  const dir = path.dirname(videoAbs);
  const ext = path.extname(videoAbs);
  const stem = path.basename(videoAbs, ext);

  const candidates = [
    `${stem}.vtt`,
    `${stem}.zh.vtt`,
    `${stem}.cht.vtt`,
    `${stem}.srt`,
    `${stem}.zh.srt`,
    `${stem}.cht.srt`,
    `${stem}.chs.srt`,
    `${stem}.en.srt`,
  ];

  for (const name of candidates) {
    const full = path.join(dir, name);
    try {
      const st = await fs.promises.stat(full);
      if (st.isFile() && st.size > 0 && st.size <= 5 * 1024 * 1024) {
        return { abs: full, isVtt: name.endsWith(".vtt") };
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

/**
 * GET /api/share/subtitle?path=a/b/video.mp4
 * Auto-detects matching sidecar .vtt or .srt in the same folder and returns WebVTT (or 204 if none).
 */
export async function GET(req: NextRequest) {
  const rawPath = req.nextUrl.searchParams.get("path");
  const auth = requireAdminOrStreamToken(req, rawPath);
  if (!auth.ok) return auth.res;

  try {
    const { abs } = await resolveSafe(rawPath, { mustExist: true });
    const st = await fs.promises.stat(abs);
    if (!st.isFile()) throw new ShareError("Not a file", 400);

    const sub = await findMatchingSubtitle(abs);
    if (!sub) {
      return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }

    const rawText = await fs.promises.readFile(sub.abs, "utf8");
    const vtt = sub.isVtt ? rawText : srtToWebVtt(rawText);

    return new NextResponse(vtt, {
      status: 200,
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
