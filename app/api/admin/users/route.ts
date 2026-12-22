import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { verifyToken } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { isSuperAdmin } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

function requireSuperAdmin(req: NextRequest) {
  const token = req.cookies.get("auth_token")?.value;
  const user = token ? verifyToken(token) : null;
  if (!user) {
    return {
      error: NextResponse.json(
        { ok: false, error: "未登入" },
        { status: 401, headers: NO_STORE }
      ),
    };
  }
  if (!isSuperAdmin(user.username)) {
    return {
      error: NextResponse.json(
        { ok: false, error: "僅限 Super Admin 存取" },
        { status: 403, headers: NO_STORE }
      ),
    };
  }
  return { user };
}

export async function GET(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth.error) return auth.error;

  try {
    const res = await query<{
      id: number;
      username: string;
      is_admin: boolean;
      created_at: string;
    }>(
      `SELECT id, username, COALESCE(is_admin, false) AS is_admin, created_at
       FROM users
       ORDER BY COALESCE(is_admin, false) DESC, id ASC`
    );

    const users = res.rows.map((r) => {
      const superAdm = isSuperAdmin(r.username);
      return {
        id: Number(r.id),
        username: String(r.username),
        isAdmin: superAdm || Boolean(r.is_admin),
        isSuperAdmin: superAdm,
        createdAt: r.created_at,
      };
    });

    users.sort(
      (a, b) =>
        Number(b.isSuperAdmin) - Number(a.isSuperAdmin) ||
        Number(b.isAdmin) - Number(a.isAdmin) ||
        a.id - b.id
    );

    return NextResponse.json({ ok: true, users }, { headers: NO_STORE });
  } catch (e) {
    console.error("GET /api/admin/users error:", e);
    return NextResponse.json(
      { ok: false, error: "讀取帳號列表失敗" },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth.error) return auth.error;

  try {
    const { userId, isAdmin, newPassword } = await req.json();
    const id = Number(userId);
    if (!Number.isFinite(id)) {
      return NextResponse.json(
        { ok: false, error: "參數格式錯誤" },
        { status: 400, headers: NO_STORE }
      );
    }

    const target = await queryOne<{ id: number; username: string }>(
      "SELECT id, username FROM users WHERE id = $1",
      [id]
    );
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "找不到該使用者" },
        { status: 404, headers: NO_STORE }
      );
    }

    if (typeof isAdmin === "boolean") {
      if (isSuperAdmin(target.username)) {
        return NextResponse.json(
          { ok: false, error: "Super Admin 帳號不可被降級或限制" },
          { status: 403, headers: NO_STORE }
        );
      }
      await query("UPDATE users SET is_admin = $1 WHERE id = $2", [isAdmin, id]);
    }

    if (typeof newPassword === "string" && newPassword.length > 0) {
      if (newPassword.length < 6) {
        return NextResponse.json(
          { ok: false, error: "新密碼需至少 6 字元" },
          { status: 400, headers: NO_STORE }
        );
      }
      const passwordHash = await hash(newPassword, 10);
      await query("UPDATE users SET password_hash = $1 WHERE id = $2", [
        passwordHash,
        id,
      ]);
    }

    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    console.error("PATCH /api/admin/users error:", e);
    return NextResponse.json(
      { ok: false, error: "更新權限失敗" },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireSuperAdmin(req);
  if (auth.error) return auth.error;

  try {
    const idParam = req.nextUrl.searchParams.get("id");
    const id = Number(idParam);
    if (!Number.isFinite(id)) {
      return NextResponse.json(
        { ok: false, error: "無效的使用者 ID" },
        { status: 400, headers: NO_STORE }
      );
    }

    const target = await queryOne<{ id: number; username: string }>(
      "SELECT id, username FROM users WHERE id = $1",
      [id]
    );
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "找不到該使用者" },
        { status: 404, headers: NO_STORE }
      );
    }

    if (isSuperAdmin(target.username)) {
      return NextResponse.json(
        { ok: false, error: "不可刪除 Super Admin 帳號" },
        { status: 403, headers: NO_STORE }
      );
    }

    await query("DELETE FROM users WHERE id = $1", [id]);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    console.error("DELETE /api/admin/users error:", e);
    return NextResponse.json(
      { ok: false, error: "刪除使用者失敗" },
      { status: 500, headers: NO_STORE }
    );
  }
}
