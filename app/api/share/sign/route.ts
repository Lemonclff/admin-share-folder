import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import {
  requireAdmin,
  resolveSafe,
  signStreamToken,
  handleError,
  ShareError,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/share/sign?path=a/b.mp4 — Admin-only endpoint that mints a 6-hour single-file stream token for VLC/external players */
export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const { abs, segs } = await resolveSafe(req.nextUrl.searchParams.get("path"), {
      mustExist: true,
    });
    const st = await fs.promises.stat(abs);
    if (!st.isFile()) throw new ShareError("Not a file", 400);

    const rel = segs.join("/");
    const ttlMs = 6 * 60 * 60 * 1000;
    const token = signStreamToken(rel, ttlMs);
    return NextResponse.json(
      {
        ok: true,
        path: rel,
        token,
        expiresInSec: Math.floor(ttlMs / 1000),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    return handleError(e);
  }
}
