import { NextRequest, NextResponse } from "next/server";
import { compare, hashSync } from "bcryptjs";
import { queryOne } from "@/lib/db";
import { signToken } from "@/lib/auth";
import {
  checkLoginLock,
  getClientIp,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/lib/rate-limit";

let dummyHash: string | null = null;
function getDummyHash(): string {
  if (!dummyHash) dummyHash = hashSync("timing-equalizer-not-a-real-password", 10);
  return dummyHash;
}

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json();

    if (!username || !password || typeof username !== "string" || typeof password !== "string") {
      return NextResponse.json({ error: "請填寫使用者名稱和密碼" }, { status: 400 });
    }

    const name = username.trim().toLowerCase();
    const ip = getClientIp(req.headers);

    const lockSec = checkLoginLock(name, ip);
    if (lockSec > 0) {
      return NextResponse.json(
        { error: `登入失敗次數過多，已暫時鎖定，請於 ${Math.ceil(lockSec / 60)} 分鐘後再試` },
        { status: 429, headers: { "Retry-After": String(lockSec) } }
      );
    }

    const user = await queryOne<{ id: number; password_hash: string; is_admin: boolean }>(
      "SELECT id, password_hash, COALESCE(is_admin, false) as is_admin FROM users WHERE username = $1",
      [name]
    );

    // Always run a bcrypt compare (dummy hash when user missing) to keep timing uniform
    const DUMMY_HASH = getDummyHash();
    const valid = await compare(password, user ? user.password_hash : DUMMY_HASH);

    if (!user || !valid) {
      recordLoginFailure(name, ip);
      return NextResponse.json({ error: "使用者不存在或密碼錯誤" }, { status: 401 });
    }

    recordLoginSuccess(name);
    const token = signToken({ userId: user.id, username: name, isAdmin: !!user.is_admin });
    const res = NextResponse.json({ ok: true, username: name });

    res.cookies.set("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  } catch (e) {
    console.error("Login error:", e);
    return NextResponse.json({ error: "伺服器錯誤" }, { status: 500 });
  }
}
