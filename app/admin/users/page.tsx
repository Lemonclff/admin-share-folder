"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface UserRow {
  id: number;
  username: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  createdAt: string;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");

  async function loadUsers() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "無法載入帳號列表");
        return;
      }
      setUsers(data.users || []);
    } catch {
      setError("網路錯誤，請稍後再試");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function toggleAdmin(u: UserRow) {
    setBusyId(u.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: u.id, isAdmin: !u.isAdmin }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "更新失敗");
        return;
      }
      setNotice(`已更新「${u.username}」的權限`);
      await loadUsers();
    } finally {
      setBusyId(null);
    }
  }

  async function resetPassword(u: UserRow) {
    const pwd = prompt(`請輸入「${u.username}」的新密碼（至少 6 字元）：`);
    if (pwd === null) return;
    if (pwd.length < 6) {
      setError("新密碼需至少 6 字元");
      return;
    }
    setBusyId(u.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: u.id, newPassword: pwd }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "重設密碼失敗");
        return;
      }
      setNotice(`已重設「${u.username}」的密碼`);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteUser(u: UserRow) {
    if (!confirm(`確定要刪除帳號「${u.username}」嗎？此操作無法復原。`)) return;
    setBusyId(u.id);
    setError("");
    try {
      const res = await fetch(`/api/admin/users?id=${u.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "刪除失敗");
        return;
      }
      await loadUsers();
    } finally {
      setBusyId(null);
    }
  }

  const filtered = users.filter((u) =>
    u.username.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#ffe17c] p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="bg-[#171e19] text-white border-2 border-black rounded-2xl shadow-[8px_8px_0px_0px_#000] p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black">帳號與權限管理</h1>
            <p className="text-sm text-[#b7c6c2] font-semibold mt-1">
              管理註冊帳號的角色權限（僅 Super Admin 可存取）
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/share"
              className="px-4 py-2 bg-[#ffe17c] text-black font-black text-sm rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0px_0px_#000] transition-all"
            >
              ← 返回共享資料夾
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-100 border-2 border-black rounded-xl text-red-900 font-bold text-sm shadow-[4px_4px_0px_0px_#000]">
            {error}
          </div>
        )}

        {notice && (
          <div className="p-4 bg-green-100 border-2 border-black rounded-xl text-green-900 font-bold text-sm shadow-[4px_4px_0px_0px_#000]">
            {notice}
          </div>
        )}

        <div className="bg-white border-2 border-black rounded-2xl shadow-[6px_6px_0px_0px_#000] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋使用者名稱…"
              className="w-full sm:w-72 px-3.5 py-2 border-2 border-black rounded-xl font-semibold text-sm focus:outline-none"
            />
            <button
              onClick={loadUsers}
              className="px-4 py-2 bg-[#b7c6c2] text-black font-black text-sm rounded-xl border-2 border-black shadow-[3px_3px_0px_0px_#000]"
            >
              ↻ 重新整理
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center font-bold text-neutral-600">
              載入中…
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center font-bold text-neutral-600">
              沒有符合的帳號
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-black text-xs uppercase font-black text-neutral-600">
                    <th className="py-2.5 px-3">ID</th>
                    <th className="py-2.5 px-3">使用者名稱</th>
                    <th className="py-2.5 px-3">角色</th>
                    <th className="py-2.5 px-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((u) => (
                    <tr
                      key={u.id}
                      className="border-b border-neutral-200 last:border-0 text-sm font-bold"
                    >
                      <td className="py-3 px-3 font-mono">{u.id}</td>
                      <td className="py-3 px-3">{u.username}</td>
                      <td className="py-3 px-3">
                        {u.isSuperAdmin ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#ffe17c] border-2 border-black text-xs font-black">
                            Super Admin
                          </span>
                        ) : u.isAdmin ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-green-100 border-2 border-black text-xs font-black text-green-900">
                            Admin
                          </span>
                        ) : (
                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-neutral-100 border-2 border-black text-xs font-black text-neutral-700">
                            一般使用者
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right space-x-2">
                        <button
                          disabled={busyId === u.id}
                          onClick={() => resetPassword(u)}
                          className="px-3 py-1 bg-[#ffe17c] border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_0px_#000] disabled:opacity-50"
                        >
                          重設密碼
                        </button>
                        {!u.isSuperAdmin && (
                          <>
                            <button
                              disabled={busyId === u.id}
                              onClick={() => toggleAdmin(u)}
                              className="px-3 py-1 bg-white border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_0px_#000] disabled:opacity-50"
                            >
                              {u.isAdmin ? "降為一般" : "設為 Admin"}
                            </button>
                            <button
                              disabled={busyId === u.id}
                              onClick={() => deleteUser(u)}
                              className="px-3 py-1 bg-[#ff5f57] border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_0px_#000] disabled:opacity-50"
                            >
                              刪除
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
