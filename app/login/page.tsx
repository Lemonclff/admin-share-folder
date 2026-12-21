"use client";

import { useState, FormEvent, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Sun, Moon, HardDrive } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/ThemeProvider";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get("redirect") || "/share";
  const { theme, toggleTheme } = useTheme();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "登入失敗");
        setLoading(false);
        return;
      }

      router.push(redirect);
    } catch {
      setError("連線失敗，請重試");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-safe neo-dots-yellow relative flex items-center justify-center p-4 text-black">
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-4 right-4 z-20 w-11 h-11 rounded-xl bg-white text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] hover:translate-x-[3px] hover:translate-y-[3px] hover:shadow-none transition-all flex items-center justify-center"
        aria-label={theme === "dark" ? "切換至亮黃模式" : "切換至炭黑模式"}
      >
        {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <div className="relative z-10 w-full max-w-sm animate-fade-up">
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-xl bg-black border-2 border-black shadow-[4px_4px_0px_0px_#000] mb-4">
            <HardDrive size={30} className="text-[#ffe17c]" />
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tighter text-black">
            ADMIN SHARE FOLDER
          </h1>
          <p className="text-xs font-bold text-black/75 mt-1.5 uppercase tracking-wider font-mono">
            SHAREDASHBOARD · SIGN IN
          </p>
        </div>

        <div className="bg-white border-2 border-black rounded-2xl p-6 sm:p-7 shadow-[8px_8px_0px_0px_#000]">
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="使用者名稱"
              autoFocus
              autoComplete="username"
              required
              label="帳號"
            />

            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="密碼"
              autoComplete="current-password"
              required
              label="密碼"
            />

            {error && (
              <div
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#ff5f57] border-2 border-black text-xs font-bold text-black"
                role="alert"
              >
                <Lock size={14} className="shrink-0" />
                {error}
              </div>
            )}

            <Button
              type="submit"
              disabled={loading || !username || !password}
              loading={loading}
              variant="primary"
              size="lg"
              className="w-full mt-2"
            >
              {loading ? "驗證中..." : "立即登入"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
