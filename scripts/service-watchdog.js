#!/usr/bin/env node
/**
 * Admin Share Folder — Local Service Watchdog & Scheduled Guardian
 * Listens ONLY on 127.0.0.1:3998 (configurable via WATCHDOG_PORT).
 * Monitors & auto-heals:
 *  1. PostgreSQL (127.0.0.1:5432)
 *  2. Admin Share Folder Next.js Server (port 3000, configurable via APP_PORT)
 */

const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");

const HOST = "127.0.0.1";
const PORT = Number(process.env.WATCHDOG_PORT || 3998);
const APP_PORT = Number(process.env.APP_PORT || 3000);
const PG_PORT = Number(process.env.PG_PORT || 5432);
const PG_SERVICE_NAME = process.env.PG_SERVICE_NAME || "postgresql-x64-16";

const PROJECT_DIR = path.resolve(__dirname, "..");
const NEXT_BIN = path.join(PROJECT_DIR, "node_modules", "next", "dist", "bin", "next");
const NODE_EXE = process.execPath;

const state = {
  intervalMinutes: 5,
  autoHeal: true,
  lastCheckAt: null,
  nextCheckAt: Date.now() + 5 * 60 * 1000,
  checking: false,
  appPort: APP_PORT,
  services: {
    postgres: {
      id: "postgres",
      name: "PostgreSQL 資料庫",
      detail: `127.0.0.1:${PG_PORT} · ${PG_SERVICE_NAME}`,
      running: false,
      pid: null,
      latencyMs: null,
      lastAction: "尚未檢查",
      lastCheckedAt: null,
    },
    nextjs: {
      id: "nextjs",
      name: "Admin Share Folder (Next.js)",
      detail: `0.0.0.0:${APP_PORT} · next start / dev`,
      running: false,
      pid: null,
      latencyMs: null,
      lastAction: "尚未檢查",
      lastCheckedAt: null,
    },
  },
  logs: [],
};

function addLog(level, message) {
  const entry = {
    ts: new Date().toISOString(),
    time: new Date().toLocaleTimeString("zh-Hant", { hour12: false }),
    level,
    message,
  };
  state.logs.unshift(entry);
  if (state.logs.length > 80) state.logs.length = 80;
  console.log(`[${entry.time}] [${level.toUpperCase()}] ${message}`);
}

function runPs(cmd, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd],
      { timeout: timeoutMs, windowsHide: true },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: (stdout || "").trim(),
          stderr: (stderr || "").trim(),
          error: err ? err.message : null,
        });
      }
    );
  });
}

function checkTcp(port, host = "127.0.0.1", timeoutMs = 2000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ok, latencyMs: ok ? Date.now() - start : null });
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, host);
  });
}

async function getListeningPid(port) {
  const res = await runPs(
    `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess)`
  );
  const pid = parseInt(res.stdout, 10);
  return Number.isFinite(pid) ? pid : null;
}

async function checkPostgres() {
  const tcp = await checkTcp(PG_PORT);
  const pid = tcp.ok ? await getListeningPid(PG_PORT) : null;
  const svc = state.services.postgres;
  svc.running = tcp.ok;
  svc.pid = pid;
  svc.latencyMs = tcp.latencyMs;
  svc.lastCheckedAt = new Date().toISOString();
  if (tcp.ok && svc.lastAction === "尚未檢查") {
    svc.lastAction = "正常運行中";
  }
  return tcp.ok;
}

async function checkNextjs() {
  const tcp = await checkTcp(APP_PORT);
  const pid = tcp.ok ? await getListeningPid(APP_PORT) : null;
  const svc = state.services.nextjs;
  svc.running = tcp.ok;
  svc.pid = pid;
  svc.latencyMs = tcp.latencyMs;
  svc.lastCheckedAt = new Date().toISOString();
  if (tcp.ok && svc.lastAction === "尚未檢查") {
    svc.lastAction = "正常運行中";
  }
  return tcp.ok;
}

async function startPostgres() {
  addLog("info", `正在啟動 PostgreSQL (${PG_SERVICE_NAME})…`);
  const res = await runPs(`Start-Service -Name '${PG_SERVICE_NAME}' -ErrorAction Stop`);
  await new Promise((r) => setTimeout(r, 1500));
  const ok = await checkPostgres();
  state.services.postgres.lastAction = ok ? "已啟動" : `啟動失敗: ${res.stderr || res.error || "請確認權限"}`;
  addLog(ok ? "ok" : "error", ok ? "PostgreSQL 啟動成功" : `PostgreSQL 啟動失敗: ${res.stderr || res.error}`);
  return ok;
}

async function stopPostgres() {
  addLog("warn", `正在停止 PostgreSQL (${PG_SERVICE_NAME})…`);
  await runPs(`Stop-Service -Name '${PG_SERVICE_NAME}' -Force -ErrorAction SilentlyContinue`);
  await new Promise((r) => setTimeout(r, 1000));
  await checkPostgres();
  state.services.postgres.lastAction = "已手動停止";
  addLog("warn", "PostgreSQL 已停止");
}

async function startNextjs() {
  if (!fs.existsSync(NEXT_BIN)) {
    const msg = "找不到 next 執行檔，請先在專案目錄執行 npm install";
    state.services.nextjs.lastAction = msg;
    addLog("error", msg);
    return false;
  }
  const hasBuild = fs.existsSync(path.join(PROJECT_DIR, ".next", "BUILD_ID"));
  const mode = hasBuild ? "start" : "dev";
  addLog("info", `正在啟動 Admin Share Folder (next ${mode} -p ${APP_PORT})…`);

  const child = spawn(NODE_EXE, [NEXT_BIN, mode, "-p", String(APP_PORT)], {
    cwd: PROJECT_DIR,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, NODE_ENV: hasBuild ? "production" : "development" },
  });
  child.unref();

  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await checkNextjs()) {
      state.services.nextjs.lastAction = `已啟動 (next ${mode})`;
      addLog("ok", `Admin Share Folder 已啟動於 port ${APP_PORT}`);
      return true;
    }
  }
  state.services.nextjs.lastAction = "啟動逾時";
  addLog("error", "Admin Share Folder 啟動逾時");
  return false;
}

async function stopNextjs() {
  const pid = await getListeningPid(APP_PORT);
  if (pid) {
    addLog("warn", `正在停止 Admin Share Folder (PID ${pid})…`);
    await runPs(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  await checkNextjs();
  state.services.nextjs.lastAction = "已手動停止";
  addLog("warn", "Admin Share Folder 已停止");
}

async function runCheck(heal = state.autoHeal) {
  if (state.checking) return;
  state.checking = true;
  try {
    const pgOk = await checkPostgres();
    if (!pgOk && heal) {
      await startPostgres();
    } else if (!pgOk) {
      state.services.postgres.lastAction = "已停止（未啟用自動修復）";
    }

    const nextOk = await checkNextjs();
    if (!nextOk && heal) {
      await startNextjs();
    } else if (!nextOk) {
      state.services.nextjs.lastAction = "已停止（未啟用自動修復）";
    }

    state.lastCheckAt = new Date().toISOString();
    state.nextCheckAt = Date.now() + state.intervalMinutes * 60 * 1000;
  } finally {
    state.checking = false;
  }
}

let timer = null;
function resetSchedule() {
  if (timer) clearInterval(timer);
  state.nextCheckAt = Date.now() + state.intervalMinutes * 60 * 1000;
  timer = setInterval(() => {
    addLog("info", `執行排程巡檢（每 ${state.intervalMinutes} 分鐘）`);
    runCheck(state.autoHeal);
  }, state.intervalMinutes * 60 * 1000);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    return sendJson(res, 204, {});
  }
  const urlPath = (req.url || "/").split("?")[0];

  if (req.method === "GET" && urlPath === "/api/status") {
    await checkPostgres();
    await checkNextjs();
    return sendJson(res, 200, state);
  }

  if (req.method === "POST" && urlPath === "/api/check") {
    const body = await readJsonBody(req);
    const heal = typeof body.heal === "boolean" ? body.heal : state.autoHeal;
    addLog("info", `手動觸發立即檢查（自動修復：${heal ? "開啟" : "關閉"}）`);
    await runCheck(heal);
    return sendJson(res, 200, state);
  }

  if (req.method === "POST" && urlPath === "/api/start-all") {
    addLog("info", "執行一鍵全部啟動…");
    if (!(await checkPostgres())) await startPostgres();
    if (!(await checkNextjs())) await startNextjs();
    state.lastCheckAt = new Date().toISOString();
    return sendJson(res, 200, state);
  }

  if (req.method === "POST" && urlPath === "/api/settings") {
    const body = await readJsonBody(req);
    if (typeof body.autoHeal === "boolean") state.autoHeal = body.autoHeal;
    if (Number.isFinite(body.intervalMinutes) && body.intervalMinutes >= 1) {
      state.intervalMinutes = Math.min(60, Math.floor(body.intervalMinutes));
      resetSchedule();
    }
    addLog("info", `更新設定：自動修復=${state.autoHeal ? "開" : "關"}，間隔=${state.intervalMinutes} 分鐘`);
    return sendJson(res, 200, state);
  }

  const svcMatch = urlPath.match(/^\/api\/service\/(postgres|nextjs)\/(start|stop|restart)$/);
  if (req.method === "POST" && svcMatch) {
    const [, id, action] = svcMatch;
    if (id === "postgres") {
      if (action === "start") await startPostgres();
      else if (action === "stop") await stopPostgres();
      else { await stopPostgres(); await startPostgres(); }
    } else if (id === "nextjs") {
      if (action === "start") await startNextjs();
      else if (action === "stop") await stopNextjs();
      else { await stopNextjs(); await startNextjs(); }
    }
    return sendJson(res, 200, state);
  }

  sendJson(res, 404, { error: "Not Found" });
});

server.listen(PORT, HOST, async () => {
  addLog("ok", `Admin Share Folder 守護程式已啟動於 http://${HOST}:${PORT}`);
  await runCheck(state.autoHeal);
  resetSchedule();
});
