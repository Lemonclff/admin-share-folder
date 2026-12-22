"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function RegisterPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (password !== confirm) {
      setError("兩次輸入的密碼不一致");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "註冊失敗");
        return;
      }
      router.push("/share");
      router.refresh();
    } catch {
      setError("網路錯誤，請稍後再試");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#ffe17c] p-4">
      <div className="w-full max-w-md bg-white border-2 border-black rounded-2xl shadow-[8px_8px_0px_0px_#000] p-8">
        <h1 className="text-2xl font-black text-black mb-1">建立帳號</h1>
        <p className="text-sm font-semibold text-neutral-600 mb-6">
          註冊後需由管理員授權方可存取共享資料夾
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-100 border-2 border-black text-red-900 text-sm font-bold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-extrabold uppercase mb-1.5">
              使用者名稱
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={30}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="3-30 字元（英數字、._-）"
              className="w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold uppercase mb-1.5">
              密碼
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 字元"
              className="w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold uppercase mb-1.5">
              確認密碼
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="再次輸入密碼"
              className="w-full px-3.5 py-2.5 border-2 border-black rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-black"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-black text-[#ffe17c] font-black rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_#000] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0px_0px_#000] transition-all disabled:opacity-50"
          >
            {loading ? "註冊中…" : "註冊帳號"}
          </button>
        </form>

        <div className="mt-6 text-center text-sm font-bold text-neutral-700">
          已有帳號？{" "}
          <Link href="/login" className="underline text-black hover:opacity-75">
            前往登入
          </Link>
        </div>
      </div>
    </div>
  );
}
