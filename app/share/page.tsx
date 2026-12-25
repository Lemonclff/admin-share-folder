"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Folder,
  FolderPlus,
  FileText,
  FileAudio,
  File as FileIcon,
  Image as ImageIcon,
  Film,
  Upload,
  Camera,
  Download,
  Trash2,
  Pencil,
  X,
  ChevronRight,
  ChevronLeft,
  LayoutGrid,
  List as ListIcon,
  Search,
  CheckSquare,
  RefreshCw,
  Play,
  Lock,
  ShieldAlert,
  HardDrive,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  RotateCcw,
  RotateCw,
  Loader2,
  ZoomIn,
  ZoomOut,
  FolderInput,
  ListVideo,
  Subtitles,
  Copy,
  Check,
  Clock,
  Globe,
  SkipForward,
  Star,
  Archive,
  PictureInPicture2,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PageContainer, PageHeader, EmptyState } from "@/components/ui/layout-components";
import { Badge } from "@/components/ui/badge";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/* ---------------- types & helpers ---------------- */

type Kind = "folder" | "image" | "video" | "audio" | "pdf" | "text" | "other";

interface Entry {
  name: string;
  path: string;
  parentDir?: string;
  kind: Kind;
  ext: string;
  size: number;
  mtime: number;
}

interface Listing {
  path: string;
  root: string;
  maxUploadBytes: number;
  entries: Entry[];
  stats: { files: number; folders: number; bytes: number };
  diskFreeBytes?: number;
  diskTotalBytes?: number;
  searchMode?: boolean;
  searchQuery?: string;
}

interface WatchMeta {
  path: string;
  name: string;
  pos: number;
  duration: number;
  updatedAt: number;
  size: number;
  mtime: number;
  ext: string;
}

interface FolderChoice {
  path: string;
  name: string;
  depth: number;
}

const WATCH_META_KEY = "share-vid-meta-v1";
const FAV_META_KEY = "share-favs-v1";

interface FavItem {
  path: string;
  name: string;
  kind: Kind;
  ext: string;
  size: number;
  mtime: number;
  pinnedAt: number;
}

function loadFavMap(): Record<string, FavItem> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(FAV_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, FavItem>) : {};
  } catch {
    return {};
  }
}

function saveFavMap(map: Record<string, FavItem>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(FAV_META_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

function migratePathInStorage(oldPath: string, newPath: string, newName: string) {
  if (typeof window === "undefined") return;
  try {
    const wMap = loadWatchMap();
    if (wMap[oldPath]) {
      const oldPos = localStorage.getItem(`share-vid-pos:${oldPath}`);
      if (oldPos) {
        localStorage.setItem(`share-vid-pos:${newPath}`, oldPos);
        localStorage.removeItem(`share-vid-pos:${oldPath}`);
      }
      wMap[newPath] = { ...wMap[oldPath], path: newPath, name: newName };
      delete wMap[oldPath];
      localStorage.setItem(WATCH_META_KEY, JSON.stringify(wMap));
    }
    const fMap = loadFavMap();
    if (fMap[oldPath]) {
      fMap[newPath] = { ...fMap[oldPath], path: newPath, name: newName };
      delete fMap[oldPath];
      saveFavMap(fMap);
    }
  } catch {
    /* ignore */
  }
}

function loadWatchMap(): Record<string, WatchMeta> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(WATCH_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, WatchMeta>) : {};
  } catch {
    return {};
  }
}

function saveWatchProgress(item: Entry, pos: number, duration: number) {
  if (typeof window === "undefined" || !Number.isFinite(pos) || pos < 3) return;
  try {
    const map = loadWatchMap();
    map[item.path] = {
      path: item.path,
      name: item.name,
      pos: Math.floor(pos),
      duration: Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : 0,
      updatedAt: Date.now(),
      size: item.size,
      mtime: item.mtime,
      ext: item.ext,
    };
    // Keep at most 40 most recent videos
    const entries = Object.values(map).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40);
    const trimmed: Record<string, WatchMeta> = {};
    for (const e of entries) trimmed[e.path] = e;
    localStorage.setItem(WATCH_META_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore storage quota */
  }
}

function removeWatchProgress(filePath: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(`share-vid-pos:${filePath}`);
    const map = loadWatchMap();
    if (filePath in map) {
      delete map[filePath];
      localStorage.setItem(WATCH_META_KEY, JSON.stringify(map));
    }
  } catch {
    /* ignore */
  }
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}

interface UploadItem {
  id: number;
  name: string;
  size: number;
  progress: number; // 0..1
  speedBps?: number;
  etaSec?: number;
  status: "queued" | "uploading" | "done" | "error";
  error?: string;
}

type Filter = "all" | "fav" | "image" | "video" | "other";
type Sort = "name" | "date" | "size";

const fileUrl = (p: string, download = false) =>
  `/api/share/file?path=${encodeURIComponent(p)}${download ? "&download=1" : ""}`;

const thumbUrl = (p: string, mtime?: number) =>
  `/api/share/thumb?path=${encodeURIComponent(p)}${mtime ? `&v=${Math.floor(mtime)}` : ""}`;

const playlistUrl = (p: string) =>
  `/api/share/playlist?path=${encodeURIComponent(p)}`;

const subtitleUrl = (p: string) =>
  `/api/share/subtitle?path=${encodeURIComponent(p)}`;

function buildVlcUrl(signedAbsUrl: string): string {
  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent || "";
    const isIos =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIos) {
      // Official VLC for Mobile x-callback URL preserves query strings (?path=...&st=...) safely
      return `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(signedAbsUrl)}`;
    }
    if (/Android/i.test(ua)) {
      const scheme = signedAbsUrl.startsWith("https://") ? "https" : "http";
      const withoutScheme = signedAbsUrl.replace(/^https?:\/\//, "");
      return `intent://${withoutScheme}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;end`;
    }
  }
  return `vlc://${signedAbsUrl}`;
}

async function fetchSignedAbsUrl(p: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/share/sign?path=${encodeURIComponent(p)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const j = await res.json();
    if (j?.ok && j.token) {
      return `${window.location.origin}${fileUrl(p)}&st=${encodeURIComponent(j.token)}`;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** 45MB per chunk — safely under Cloudflare Free's 100MB single-request upload limit */
const CHUNK_SIZE_BYTES = 45 * 1024 * 1024;

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${u[i]}`;
}

function fmtDate(ms: number): string {
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function isMedia(k: Kind) {
  return k === "image" || k === "video" || k === "audio" || k === "text" || k === "pdf";
}

/** Mount children only once scrolled near viewport (keeps big grids light). */
function InView({ children, className }: { children: (visible: boolean) => ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setVis(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setVis(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={className}>
      {children(vis)}
    </div>
  );
}

function KindIcon({ kind, size = 28 }: { kind: Kind; size?: number }) {
  const p = { size, strokeWidth: 2.2 };
  switch (kind) {
    case "folder": return <Folder {...p} />;
    case "image": return <ImageIcon {...p} />;
    case "video": return <Film {...p} />;
    case "audio": return <FileAudio {...p} />;
    case "pdf":
    case "text": return <FileText {...p} />;
    default: return <FileIcon {...p} />;
  }
}

/* ---------------- Thumbnail ---------------- */

function Thumb({ e, compact, progress }: { e: Entry; compact?: boolean; progress?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [e.path, e.mtime]);
  const icon = (
    <div
      className={cn(
        "w-full h-full flex items-center justify-center",
        e.kind === "folder" ? "bg-[#ffe17c] text-black" : "bg-[#b7c6c2] text-black"
      )}
    >
      <KindIcon kind={e.kind} size={compact ? 22 : 34} />
    </div>
  );

  if (e.kind === "image" && !failed) {
    return (
      <InView className="w-full h-full bg-[#f4f4f5]">
        {(v) =>
          v ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbUrl(e.path, e.mtime)}
              alt={e.name}
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : null
        }
      </InView>
    );
  }

  if (e.kind === "video") {
    return (
      <InView className="relative w-full h-full bg-[#171e19]">
        {(v) => (
          <>
            {v && !failed && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbUrl(e.path, e.mtime)}
                alt={e.name}
                loading="lazy"
                decoding="async"
                onError={() => setFailed(true)}
                className="w-full h-full object-cover"
              />
            )}
            <span className="absolute inset-0 flex items-center justify-center">
              <span
                className={cn(
                  "rounded-full bg-[#ffe17c] border-2 border-black flex items-center justify-center shadow-[2px_2px_0px_0px_#000]",
                  compact ? "w-7 h-7" : "w-10 h-10"
                )}
              >
                <Play size={compact ? 12 : 16} className="text-black fill-black ml-0.5" />
              </span>
            </span>
            {!compact && e.ext && (
              <span className="absolute bottom-2 left-1.5 rounded-md border border-black bg-[#171e19]/90 text-[#ffe17c] px-1.5 py-0.5 text-[9px] font-mono font-extrabold uppercase">
                {e.ext}
              </span>
            )}
            {typeof progress === "number" && progress > 0.01 && progress < 0.98 && (
              <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/80 border-t border-black">
                <div
                  className="h-full bg-[#ffe17c]"
                  style={{ width: `${Math.min(100, Math.max(4, Math.round(progress * 100)))}%` }}
                />
              </div>
            )}
          </>
        )}
      </InView>
    );
  }
  return icon;
}

/* ---------------- Page ---------------- */

export default function SharePage() {
  const toast = useToast();
  const [auth, setAuth] = useState<"loading" | "admin" | "denied">("loading");
  const [path, setPath] = useState("");
  const [data, setData] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [query, setQuery] = useState("");
  const [globalSearch, setGlobalSearch] = useState(false);
  const [searchData, setSearchData] = useState<Listing | null>(null);
  const [searching, setSearching] = useState(false);
  const [view, setView] = useState<"grid" | "list">("grid");

  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [viewerIdx, setViewerIdx] = useState<number | null>(null);
  const [directViewerEntry, setDirectViewerEntry] = useState<Entry | null>(null);
  const [watchMap, setWatchMap] = useState<Record<string, WatchMeta>>({});
  const [favMap, setFavMap] = useState<Record<string, FavItem>>({});
  const [cardMenuPath, setCardMenuPath] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<Entry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTargets, setDeleteTargets] = useState<Entry[] | null>(null);
  const [moveTargets, setMoveTargets] = useState<Entry[] | null>(null);
  const [folderChoices, setFolderChoices] = useState<FolderChoice[]>([]);
  const [moveDest, setMoveDest] = useState("");
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const refreshWatchMap = useCallback(() => {
    setWatchMap(loadWatchMap());
    setFavMap(loadFavMap());
  }, []);

  const toggleFav = useCallback(
    (e: Entry) => {
      setFavMap((prev) => {
        const next = { ...prev };
        if (next[e.path]) {
          delete next[e.path];
          toast.info(`已取消收藏「${e.name}」`);
        } else {
          next[e.path] = {
            path: e.path,
            name: e.name,
            kind: e.kind,
            ext: e.ext,
            size: e.size,
            mtime: e.mtime,
            pinnedAt: Date.now(),
          };
          toast.success(`已收藏「${e.name}」⭐`);
        }
        saveFavMap(next);
        return next;
      });
    },
    [toast]
  );

  useEffect(() => {
    refreshWatchMap();
  }, [refreshWatchMap]);

  useEffect(() => {
    if (!cardMenuPath) return;
    const close = () => setCardMenuPath(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [cardMenuPath]);

  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadId = useRef(0);
  const xhrs = useRef<Map<number, { abort: () => void }>>(new Map());
  const dirInitialized = useRef(false);

  /* ---- sync folder path with URL ?dir=... so mobile Back button steps up folders ---- */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const initialDir = sp.get("dir") || "";
    if (initialDir) setPath(initialDir);
    dirInitialized.current = true;

    const onPop = () => {
      const nextDir = new URLSearchParams(window.location.search).get("dir") || "";
      setPath(nextDir);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!dirInitialized.current || typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const current = url.searchParams.get("dir") || "";
    if (current !== path) {
      if (path) url.searchParams.set("dir", path);
      else url.searchParams.delete("dir");
      window.history.pushState({ dir: path }, "", url.toString());
    }
  }, [path]);

  /* ---- persist view pref ---- */
  useEffect(() => {
    try {
      const v = localStorage.getItem("share-view");
      if (v === "grid" || v === "list") setView(v);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("share-view", view); } catch { /* ignore */ }
  }, [view]);

  /* ---- load listing ---- */
  const load = useCallback(async (p: string, silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/share?path=${encodeURIComponent(p)}`, { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuth("denied");
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setAuth("admin");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(path);
    setSelected(new Set());
    setSelectMode(false);
    setSearchData(null);
  }, [path, load]);

  /* ---- global recursive search (debounced) ---- */
  useEffect(() => {
    const q = query.trim();
    if (!globalSearch || !q) {
      setSearchData(null);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/share?path=${encodeURIComponent(path)}&search=${encodeURIComponent(q)}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (alive && res.ok) setSearchData(json);
      } catch {
        /* ignore */
      } finally {
        if (alive) setSearching(false);
      }
    }, 280);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [globalSearch, query, path]);

  const activeData = globalSearch && query.trim() && searchData ? searchData : data;

  /* ---- derived list ---- */
  const visible = useMemo(() => {
    if (!activeData) return [];
    const q = query.trim().toLowerCase();
    const isServerSearch = Boolean(activeData.searchMode);
    let list = activeData.entries.filter((e) => {
      if (!isServerSearch && q && !e.name.toLowerCase().includes(q)) return false;
      if (filter === "fav") return Boolean(favMap[e.path]);
      if (e.kind === "folder") return filter === "all";
      if (filter === "image") return e.kind === "image";
      if (filter === "video") return e.kind === "video";
      if (filter === "other") return e.kind !== "image" && e.kind !== "video";
      return true;
    });
    const dirMul = sortDir === "asc" ? 1 : -1;
    list = [...list].sort((a, b) => {
      if (a.kind === "folder" && b.kind !== "folder") return -1;
      if (a.kind !== "folder" && b.kind === "folder") return 1;
      if (sort === "name") return a.name.localeCompare(b.name, undefined, { numeric: true }) * dirMul;
      if (sort === "size") return (a.size - b.size) * dirMul;
      return (a.mtime - b.mtime) * dirMul;
    });
    return list;
  }, [activeData, filter, sort, sortDir, query, favMap]);

  const pinnedFavs = useMemo(
    () => Object.values(favMap).sort((a, b) => b.pinnedAt - a.pinnedAt).slice(0, 12),
    [favMap]
  );

  const mediaList = useMemo(() => visible.filter((e) => isMedia(e.kind)), [visible]);

  const counts = useMemo(() => {
    const c = { image: 0, video: 0 };
    activeData?.entries.forEach((e) => {
      if (e.kind === "image") c.image++;
      if (e.kind === "video") c.video++;
    });
    return c;
  }, [activeData]);

  const recentWatches = useMemo(() => {
    return Object.values(watchMap)
      .filter((w) => w.pos >= 5 && (!w.duration || w.pos / w.duration < 0.96))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 8);
  }, [watchMap]);

  const handleSortClick = (next: Sort) => {
    if (sort === next) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSort(next);
      setSortDir(next === "name" ? "asc" : "desc");
    }
  };

  const crumbs = useMemo(() => {
    const segs = path ? path.split("/") : [];
    return segs.map((s, i) => ({ label: s, path: segs.slice(0, i + 1).join("/") }));
  }, [path]);

  /* ---- upload (auto-switches to 45MB chunked upload + real-time Speed/ETA + accurate counts) ---- */
  const uploadOne = useCallback(
    (file: File, dir: string, item: UploadItem) =>
      new Promise<boolean>(async (resolve) => {
        const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
        const chunkUploadId =
          totalChunks > 1
            ? `u${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
            : null;
        let aborted = false;
        let activeXhr: XMLHttpRequest | null = null;
        const startedAt = Date.now();

        xhrs.current.set(item.id, {
          abort: () => {
            aborted = true;
            activeXhr?.abort();
            if (chunkUploadId) {
              fetch(
                `/api/share/upload?path=${encodeURIComponent(dir)}&uploadId=${encodeURIComponent(chunkUploadId)}`,
                { method: "DELETE" }
              ).catch(() => {});
            }
          },
        });

        const finish = (status: UploadItem["status"], error?: string) => {
          xhrs.current.delete(item.id);
          setUploads((u) =>
            u.map((x) =>
              x.id === item.id
                ? {
                    ...x,
                    status,
                    error,
                    progress: status === "done" ? 1 : x.progress,
                    speedBps: undefined,
                    etaSec: undefined,
                  }
                : x
            )
          );
          resolve(status === "done");
        };

        const sendSlice = (blob: Blob, chunkIndex: number, offsetBytes: number) =>
          new Promise<void>((resSlice, rejSlice) => {
            const xhr = new XMLHttpRequest();
            activeXhr = xhr;
            const qs = chunkUploadId
              ? `path=${encodeURIComponent(dir)}&name=${encodeURIComponent(file.name)}&uploadId=${encodeURIComponent(chunkUploadId)}&chunkIndex=${chunkIndex}&totalChunks=${totalChunks}`
              : `path=${encodeURIComponent(dir)}&name=${encodeURIComponent(file.name)}`;
            xhr.open("PUT", `/api/share/upload?${qs}`);
            xhr.setRequestHeader("Content-Type", "application/octet-stream");
            xhr.upload.onprogress = (ev) => {
              if (!ev.lengthComputable || file.size <= 0) return;
              const uploadedBytes = Math.min(file.size, offsetBytes + ev.loaded);
              const overall = Math.min(1, uploadedBytes / file.size);
              const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
              const speedBps = uploadedBytes / elapsedSec;
              const remainBytes = Math.max(0, file.size - uploadedBytes);
              const etaSec = speedBps > 0 ? Math.ceil(remainBytes / speedBps) : undefined;
              setUploads((u) =>
                u.map((x) =>
                  x.id === item.id
                    ? { ...x, status: "uploading", progress: overall, speedBps, etaSec }
                    : x
                )
              );
            };
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) resSlice();
              else {
                let msg = `HTTP ${xhr.status}`;
                try {
                  msg = JSON.parse(xhr.responseText).error || msg;
                } catch {
                  /* ignore */
                }
                rejSlice(new Error(msg));
              }
            };
            xhr.onerror = () => rejSlice(new Error("Network error"));
            xhr.onabort = () => rejSlice(new Error("Cancelled"));
            xhr.send(blob);
          });

        try {
          for (let i = 0; i < totalChunks; i++) {
            if (aborted) throw new Error("Cancelled");
            const start = i * CHUNK_SIZE_BYTES;
            const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
            const slice = totalChunks === 1 ? file : file.slice(start, end);
            await sendSlice(slice, i, start);
          }
          finish("done");
        } catch (err) {
          finish("error", err instanceof Error ? err.message : "Upload failed");
        }
      }),
    []
  );

  const startUploads = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const dir = path;
      const items: UploadItem[] = files.map((f) => ({
        id: ++uploadId.current,
        name: f.name,
        size: f.size,
        progress: 0,
        status: "queued",
      }));
      setUploads((u) => [...items, ...u].slice(0, 30));

      let okCount = 0;
      let failCount = 0;
      const queue = files.map((f, i) => ({ f, item: items[i] }));
      const worker = async () => {
        for (;;) {
          const next = queue.shift();
          if (!next) return;
          if (data && next.f.size > data.maxUploadBytes) {
            failCount++;
            setUploads((u) =>
              u.map((x) => (x.id === next.item.id ? { ...x, status: "error", error: "File too large" } : x))
            );
            continue;
          }
          const ok = await uploadOne(next.f, dir, next.item);
          if (ok) okCount++;
          else failCount++;
        }
      };
      await Promise.all([worker(), worker()]);
      if (okCount > 0 && failCount === 0) {
        toast.success(`已成功上傳 ${okCount} 個檔案 ✓`);
      } else if (okCount > 0 && failCount > 0) {
        toast.error(`上傳完成：成功 ${okCount} 個，失敗 ${failCount} 個`);
      } else {
        toast.error(`上傳失敗或已取消（${failCount} 個）`);
      }
      if (okCount > 0) load(dir, true);
    },
    [path, data, uploadOne, load, toast]
  );

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    startUploads(files);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    startUploads(Array.from(e.dataTransfer.files || []));
  };

  const cancelUpload = (id: number) => xhrs.current.get(id)?.abort();

  /* ---- actions ---- */
  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json;
  };

  const doMkdir = async () => {
    if (!folderName.trim()) return;
    setBusy(true);
    try {
      await post({ action: "mkdir", path, name: folderName });
      setMkdirOpen(false);
      setFolderName("");
      toast.success("Folder created");
      load(path, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const doRename = async () => {
    if (!renameTarget || !renameValue.trim()) return;
    setBusy(true);
    try {
      const res = await post({ action: "rename", path: renameTarget.path, name: renameValue });
      const finalName = String(res.name || renameValue.trim());
      const parent = renameTarget.path.split("/").slice(0, -1).join("/");
      const nextPath = parent ? `${parent}/${finalName}` : finalName;
      migratePathInStorage(renameTarget.path, nextPath, finalName);
      refreshWatchMap();
      setRenameTarget(null);
      setViewerIdx(null);
      setDirectViewerEntry(null);
      toast.success("已重新命名 ✓");
      load(path, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    if (!deleteTargets) return;
    setBusy(true);
    try {
      await post({ action: "delete", paths: deleteTargets.map((t) => t.path) });
      const nextFav = loadFavMap();
      for (const t of deleteTargets) {
        removeWatchProgress(t.path);
        delete nextFav[t.path];
      }
      saveFavMap(nextFav);
      refreshWatchMap();
      toast.success(`已刪除 ${deleteTargets.length} 項`);
      setDeleteTargets(null);
      setSelected(new Set());
      setSelectMode(false);
      setViewerIdx(null);
      setDirectViewerEntry(null);
      load(path, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const doBatchZipDownload = async () => {
    const paths = Array.from(selected);
    if (!paths.length || zipping) return;
    setZipping(true);
    try {
      const res = await fetch("/api/share/zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `share-bundle-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`已打包下載 ${paths.length} 個項目 (ZIP) ✓`);
    } catch (e) {
      toast.error(`打包下載失敗：${e instanceof Error ? e.message : "未知錯誤"}`);
    } finally {
      setZipping(false);
    }
  };

  const openMoveModal = async (entries: Entry[]) => {
    if (!entries.length) return;
    setMoveTargets(entries);
    setMoveDest(path);
    setFoldersLoading(true);
    try {
      const res = await fetch("/api/share?foldersOnly=1", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && Array.isArray(json.folders)) {
        setFolderChoices(json.folders);
      } else {
        setFolderChoices([{ path: "", name: data?.root ?? "Share", depth: 0 }]);
      }
    } catch {
      setFolderChoices([{ path: "", name: data?.root ?? "Share", depth: 0 }]);
    } finally {
      setFoldersLoading(false);
    }
  };

  const doMove = async () => {
    if (!moveTargets || !moveTargets.length) return;
    setBusy(true);
    try {
      const res = await post({
        action: "move",
        paths: moveTargets.map((t) => t.path),
        destDir: moveDest,
      });
      const movedCount = typeof res.moved === "number" ? res.moved : moveTargets.length;
      for (const t of moveTargets) {
        const newP = moveDest ? `${moveDest}/${t.name}` : t.name;
        if (newP !== t.path) migratePathInStorage(t.path, newP, t.name);
      }
      refreshWatchMap();
      toast.success(movedCount > 0 ? `已移動 ${movedCount} 個項目` : "項目已在該資料夾內");
      setMoveTargets(null);
      setSelected(new Set());
      setSelectMode(false);
      setViewerIdx(null);
      setDirectViewerEntry(null);
      load(path, true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Move failed");
    } finally {
      setBusy(false);
    }
  };

  const openEntry = (e: Entry) => {
    if (selectMode) {
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(e.path)) n.delete(e.path);
        else n.add(e.path);
        return n;
      });
      return;
    }
    if (e.kind === "folder") {
      setPath(e.path);
      setQuery("");
      return;
    }
    if (isMedia(e.kind)) {
      setDirectViewerEntry(null);
      setViewerIdx(mediaList.findIndex((m) => m.path === e.path));
      return;
    }
    window.open(fileUrl(e.path), "_blank", "noopener");
  };

  const goUp = () => setPath(path.split("/").slice(0, -1).join("/"));

  const [vlcOpeningPath, setVlcOpeningPath] = useState<string | null>(null);
  const openInVlc = useCallback(
    async (e: Entry) => {
      if (vlcOpeningPath === e.path) return;
      setVlcOpeningPath(e.path);
      try {
        const signed = await fetchSignedAbsUrl(e.path);
        if (!signed) {
          toast.error("取得 VLC 串流連結失敗，請確認已登入 Admin");
          return;
        }
        const vlcLink = buildVlcUrl(signed);
        window.location.href = vlcLink;
        toast.success("正在喚起 VLC 播放器…（若未安裝，可點影片內複製連結）");
      } finally {
        setVlcOpeningPath(null);
      }
    },
    [vlcOpeningPath, toast]
  );

  /* ---- gate ---- */
  if (auth === "denied") {
    return (
      <PageContainer>
        <div className="max-w-md mx-auto mt-10 rounded-2xl border-2 border-black bg-[#ff5f57] text-black p-6 shadow-[8px_8px_0px_0px_#000] text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-xl bg-black text-[#ffe17c] border-2 border-black flex items-center justify-center">
            <Lock size={26} />
          </div>
          <h1 className="font-display text-2xl font-extrabold">Admin only</h1>
          <p className="text-sm font-bold">此頁面只限管理員存取。請使用 Admin 帳號登入。</p>
        </div>
      </PageContainer>
    );
  }

  const uploadingCount = uploads.filter((u) => u.status === "uploading" || u.status === "queued").length;
  const viewer = directViewerEntry ?? (viewerIdx !== null && viewerIdx >= 0 ? mediaList[viewerIdx] : null);
  const viewerTotal = directViewerEntry ? 1 : mediaList.length;
  const viewerIndex = directViewerEntry ? 0 : (viewerIdx ?? 0);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
      className="relative"
    >
      <PageContainer className="pb-28 md:pb-8">
        <PageHeader
          badge={
            <Badge variant="accent" size="sm" className="gap-1.5">
              <ShieldAlert size={11} /> ADMIN ONLY · VPN
            </Badge>
          }
          title="共享資料夾"
          description={`${data?.root ?? "ShareDashboard"} — 手機瀏覽、上傳圖片與影片`}
          actions={
            <div className="hidden sm:flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => fileInput.current?.click()}>
                <Upload size={15} /> 上傳
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setMkdirOpen(true)}>
                <FolderPlus size={15} /> 新資料夾
              </Button>
            </div>
          }
        />

        {/* Breadcrumb + stats */}
        <div className="rounded-2xl border-2 border-black bg-[var(--color-surface-secondary)] shadow-[4px_4px_0px_0px_#000] p-3 sm:p-4 space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none whitespace-nowrap">
            {path && (
              <button
                type="button"
                onClick={goUp}
                className="shrink-0 w-9 h-9 rounded-lg bg-white text-black border-2 border-black shadow-[2px_2px_0px_0px_#000] flex items-center justify-center active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                aria-label="Up"
              >
                <ArrowUp size={16} strokeWidth={2.5} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setPath("")}
              className={cn(
                "shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border-2 border-black text-xs font-extrabold",
                path === "" ? "bg-[#ffe17c] text-black" : "bg-white text-black"
              )}
            >
              <HardDrive size={13} /> {data?.root ?? "Share"}
            </button>
            {crumbs.map((c, i) => (
              <span key={c.path} className="flex items-center gap-1.5 shrink-0">
                <ChevronRight size={14} className="text-[var(--color-text-muted)]" />
                <button
                  type="button"
                  onClick={() => setPath(c.path)}
                  className={cn(
                    "px-2.5 py-1.5 rounded-lg border-2 border-black text-xs font-extrabold max-w-[180px] truncate",
                    i === crumbs.length - 1 ? "bg-[#ffe17c] text-black" : "bg-white text-black"
                  )}
                >
                  {c.label}
                </button>
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono font-bold text-[var(--color-text-secondary)]">
            <span>{activeData?.stats.folders ?? 0} 資料夾</span>
            <span>·</span>
            <span>{activeData?.stats.files ?? 0} 檔案</span>
            <span>·</span>
            <span>{fmtSize(activeData?.stats.bytes ?? 0)}</span>
            {typeof data?.diskFreeBytes === "number" && (
              <>
                <span>·</span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-black text-[10px] font-extrabold",
                    data.diskFreeBytes < 10 * 1024 * 1024 * 1024
                      ? "bg-[#ff5f57] text-black"
                      : "bg-[#b7c6c2] text-black"
                  )}
                  title={
                    data.diskTotalBytes
                      ? `磁碟總容量 ${fmtSize(data.diskTotalBytes)}`
                      : undefined
                  }
                >
                  <HardDrive size={10} /> 可用 {fmtSize(data.diskFreeBytes)}
                </span>
              </>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              {!activeData?.searchMode && counts.video >= 1 && (
                <a
                  href={playlistUrl(path)}
                  download
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border-2 border-black bg-[#171e19] text-[#ffe17c] text-[11px] font-extrabold shadow-[2px_2px_0px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none"
                  title="下載整個資料夾的 VLC 連播清單 (.m3u，6 小時有效)"
                >
                  <ListVideo size={12} /> VLC 連播 ({counts.video})
                </a>
              )}
              <button
                type="button"
                onClick={() => load(path)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border-2 border-black bg-white text-black"
              >
                <RefreshCw size={12} className={cn(loading && "animate-spin")} /> 重新整理
              </button>
            </div>
          </div>
        </div>

        {/* Pinned Favorites Quick-Jump Strip */}
        {pinnedFavs.length > 0 && !query.trim() && (
          <div className="rounded-2xl border-2 border-black bg-[var(--color-surface-secondary)] shadow-[4px_4px_0px_0px_#000] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--color-text-primary)]">
                <Star size={14} className="fill-[#ffe17c] text-black" /> 常用收藏
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-black bg-[#ffe17c] text-black">
                  {pinnedFavs.length}
                </span>
              </div>
              <span className="text-[10px] font-mono text-[var(--color-text-muted)]">點擊快速直達</span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
              {pinnedFavs.map((f) => {
                const entryObj: Entry = {
                  name: f.name,
                  path: f.path,
                  kind: f.kind,
                  ext: f.ext,
                  size: f.size,
                  mtime: f.mtime,
                };
                return (
                  <div
                    key={f.path}
                    className="shrink-0 inline-flex items-center gap-1 rounded-xl border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_#000] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (f.kind === "folder") {
                          setPath(f.path);
                          setQuery("");
                        } else if (isMedia(f.kind)) {
                          setViewerIdx(null);
                          setDirectViewerEntry(entryObj);
                        } else {
                          window.open(fileUrl(f.path), "_blank", "noopener");
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-extrabold hover:bg-[#ffe17c]/50 max-w-[190px]"
                    >
                      <KindIcon kind={f.kind} size={13} />
                      <span className="truncate">{f.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFav(entryObj)}
                      aria-label={`Unstar ${f.name}`}
                      className="px-1.5 py-1.5 border-l border-black/20 hover:bg-[#ff5f57]"
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Continue Watching Strip */}
        {recentWatches.length > 0 && !query.trim() && (
          <div className="rounded-2xl border-2 border-black bg-[var(--color-surface-secondary)] shadow-[4px_4px_0px_0px_#000] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--color-text-primary)]">
                <Clock size={14} strokeWidth={2.5} /> 繼續觀看
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-black bg-[#ffe17c] text-black">
                  {recentWatches.length}
                </span>
              </div>
              <span className="text-[10px] font-mono text-[var(--color-text-muted)]">
                自動記憶本機進度
              </span>
            </div>
            <div className="flex items-stretch gap-2.5 overflow-x-auto scrollbar-none pb-1">
              {recentWatches.map((w) => {
                const ratio = w.duration > 0 ? Math.min(0.99, w.pos / w.duration) : 0.15;
                const entryObj: Entry = {
                  name: w.name,
                  path: w.path,
                  kind: "video",
                  ext: w.ext || "mp4",
                  size: w.size || 0,
                  mtime: w.mtime || w.updatedAt,
                };
                return (
                  <div
                    key={w.path}
                    className="relative shrink-0 w-44 sm:w-52 rounded-xl border-2 border-black bg-[var(--color-surface)] overflow-hidden shadow-[3px_3px_0px_0px_#000] flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setViewerIdx(null);
                        setDirectViewerEntry(entryObj);
                      }}
                      className="block w-full text-left"
                    >
                      <div className="aspect-video w-full border-b-2 border-black overflow-hidden">
                        <Thumb e={entryObj} compact progress={ratio} />
                      </div>
                      <div className="px-2 py-1.5 min-w-0">
                        <div className="text-[11px] font-extrabold truncate text-[var(--color-text-primary)]">
                          {w.name}
                        </div>
                        <div className="text-[10px] font-mono font-bold text-[var(--color-text-muted)] mt-0.5">
                          {fmtTime(w.pos)}
                          {w.duration > 0 ? ` / ${fmtTime(w.duration)}` : ""}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        openInVlc(entryObj);
                      }}
                      disabled={vlcOpeningPath === w.path}
                      className="absolute bottom-[46px] right-1.5 z-10 inline-flex items-center gap-0.5 rounded-md border border-black bg-[#171e19]/95 px-1.5 py-0.5 text-[9px] font-extrabold text-[#ffe17c]"
                      title="用 VLC 開啟"
                    >
                      <Play size={8} fill="currentColor" /> VLC
                    </button>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        removeWatchProgress(w.path);
                        refreshWatchMap();
                      }}
                      aria-label={`Remove ${w.name} from continue watching`}
                      className="absolute top-1.5 left-1.5 z-10 w-5 h-5 rounded-md border border-black bg-black/80 text-white flex items-center justify-center hover:bg-[#ff5f57] hover:text-black"
                      title="從繼續觀看移除"
                    >
                      <X size={11} strokeWidth={2.5} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Toolbar */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              {searching ? (
                <Loader2 size={15} className="absolute left-3 top-1/2 -translate-y-1/2 animate-spin text-black" />
              ) : (
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
              )}
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={globalSearch ? "遞迴搜尋子資料夾檔名…" : "搜尋本層檔名…"}
                className="w-full pl-9 pr-8 py-2 rounded-xl border-2 border-black bg-[var(--color-surface)] text-base sm:text-sm font-medium shadow-[3px_3px_0px_0px_#000] min-h-[44px] focus:outline-none focus:bg-[#ffe17c]/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-black"
                >
                  <X size={15} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setGlobalSearch((v) => !v)}
              title={globalSearch ? "目前為遞迴搜尋所有子資料夾，點擊切回本層" : "點擊切換為遞迴搜尋所有子資料夾"}
              className={cn(
                "shrink-0 h-11 px-2.5 sm:px-3 rounded-xl border-2 border-black shadow-[3px_3px_0px_0px_#000] inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
                globalSearch ? "bg-[#ffe17c] text-black" : "bg-white text-black"
              )}
            >
              <Globe size={14} />
              <span>{globalSearch ? "全層" : "本層"}</span>
            </button>
            <button
              type="button"
              onClick={() => setView(view === "grid" ? "list" : "grid")}
              className="shrink-0 w-11 h-11 rounded-xl bg-white text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] flex items-center justify-center active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
              aria-label="Toggle view"
            >
              {view === "grid" ? <ListIcon size={18} /> : <LayoutGrid size={18} />}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelected(new Set());
              }}
              className={cn(
                "shrink-0 w-11 h-11 rounded-xl border-2 border-black shadow-[3px_3px_0px_0px_#000] flex items-center justify-center active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
                selectMode ? "bg-black text-[#ffe17c]" : "bg-white text-black"
              )}
              aria-label="Select mode"
            >
              <CheckSquare size={18} />
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto scrollbar-none py-1 px-0.5">
            {(
              [
                ["all", "全部"],
                ["fav", `⭐ 收藏 ${pinnedFavs.length}`],
                ["image", `圖片 ${counts.image}`],
                ["video", `影片 ${counts.video}`],
                ["other", "其他"],
              ] as [Filter, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={cn(
                  "shrink-0 px-3.5 py-1.5 rounded-xl border-2 border-black text-xs font-extrabold min-h-[38px]",
                  filter === k
                    ? "bg-[#ffe17c] text-black shadow-[3px_3px_0px_0px_#000]"
                    : "bg-[var(--color-surface-secondary)] text-[var(--color-text-primary)] hover:bg-[#b7c6c2] hover:text-black"
                )}
              >
                {label}
              </button>
            ))}
            <span className="w-px h-6 bg-black/30 shrink-0" />
            {(
              [
                ["date", "時間"],
                ["name", "名稱"],
                ["size", "大小"],
              ] as [Sort, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => handleSortClick(k)}
                className={cn(
                  "shrink-0 px-3 py-1.5 rounded-xl border-2 text-xs font-bold min-h-[38px] inline-flex items-center gap-1",
                  sort === k
                    ? "bg-black text-[#ffe17c] border-black"
                    : "bg-transparent text-[var(--color-text-secondary)] border-transparent hover:border-black"
                )}
              >
                {label}
                {sort === k && (sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
              </button>
            ))}
          </div>
        </div>

        {/* Selection bar */}
        {selectMode && (
          <div className="sticky top-[4.5rem] sm:top-[5.5rem] z-20 rounded-xl border-2 border-black bg-black text-[#ffe17c] px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-[4px_4px_0px_0px_#000]">
            <span className="text-xs font-extrabold">已選 {selected.size} 項</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="text-xs font-bold underline"
                onClick={() =>
                  setSelected(
                    selected.size === visible.length ? new Set() : new Set(visible.map((v) => v.path))
                  )
                }
              >
                {selected.size === visible.length ? "取消全選" : "全選"}
              </button>
              <button
                type="button"
                disabled={selected.size === 0 || zipping}
                onClick={doBatchZipDownload}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b7c6c2] text-black border-2 border-black text-xs font-extrabold disabled:opacity-40"
              >
                {zipping ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
                {zipping ? "打包中…" : "打包 ZIP"}
              </button>
              <button
                type="button"
                disabled={selected.size === 0}
                onClick={() => openMoveModal(visible.filter((v) => selected.has(v.path)))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#ffe17c] text-black border-2 border-black text-xs font-extrabold disabled:opacity-40"
              >
                <FolderInput size={13} /> 移動
              </button>
              <button
                type="button"
                disabled={selected.size === 0}
                onClick={() => setDeleteTargets(visible.filter((v) => selected.has(v.path)))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#ff5f57] text-black border-2 border-black text-xs font-extrabold disabled:opacity-40"
              >
                <Trash2 size={13} /> 刪除
              </button>
            </div>
          </div>
        )}

        {/* Content */}
        {error && (
          <div className="rounded-xl border-2 border-black bg-[#ff5f57] text-black p-3 text-sm font-bold">{error}</div>
        )}

        {auth === "loading" && !data ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="aspect-square skeleton" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<Folder size={28} />}
            title={query || filter !== "all" ? "沒有符合的項目" : "這個資料夾是空的"}
            description="按下「上傳」把手機的相片與影片傳到電腦。"
            action={
              <Button variant="yellow" size="md" onClick={() => fileInput.current?.click()}>
                <Upload size={16} /> 上傳檔案
              </Button>
            }
          />
        ) : view === "grid" ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {visible.map((e) => {
              const sel = selected.has(e.path);
              const wm = e.kind === "video" ? watchMap[e.path] : undefined;
              const prog = wm && wm.duration > 0 ? wm.pos / wm.duration : undefined;
              return (
                <div
                  key={e.path}
                  className={cn(
                    "group relative rounded-xl border-2 border-black bg-[var(--color-surface-secondary)] overflow-hidden shadow-[4px_4px_0px_0px_#000] transition-all",
                    "hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0px_0px_#000]",
                    sel && "ring-4 ring-[#ffe17c] -translate-y-0.5"
                  )}
                >
                  <button type="button" onClick={() => openEntry(e)} className="block w-full text-left">
                    <div className="aspect-square w-full border-b-2 border-black overflow-hidden">
                      <Thumb e={e} progress={prog} />
                    </div>
                    <div className="px-2.5 py-2 min-w-0">
                      <div className="text-xs font-extrabold truncate text-[var(--color-text-primary)]">{e.name}</div>
                      <div className="text-[10px] font-mono font-bold text-[var(--color-text-muted)] mt-0.5 truncate">
                        {e.kind === "folder" ? "資料夾" : fmtSize(e.size)}
                      </div>
                      {activeData?.searchMode && e.parentDir !== undefined && (
                        <div className="text-[9px] font-mono font-bold text-black bg-[#ffe17c]/70 border border-black rounded px-1 py-0.5 mt-1 truncate">
                          📁 {e.parentDir || data?.root || "根目錄"}
                        </div>
                      )}
                    </div>
                  </button>
                  {!selectMode && (
                    <>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggleFav(e);
                        }}
                        title={favMap[e.path] ? "取消收藏" : "加入收藏"}
                        aria-label={`Star ${e.name}`}
                        className={cn(
                          "absolute top-1.5 left-1.5 z-10 w-7 h-7 rounded-lg border-2 border-black flex items-center justify-center transition",
                          favMap[e.path]
                            ? "bg-[#ffe17c] text-black"
                            : "bg-black/65 text-white opacity-85 sm:opacity-0 sm:group-hover:opacity-100"
                        )}
                      >
                        <Star size={13} className={cn(favMap[e.path] && "fill-black")} />
                      </button>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setCardMenuPath((cur) => (cur === e.path ? null : e.path));
                        }}
                        title="更多操作"
                        aria-label={`Actions for ${e.name}`}
                        className="absolute top-1.5 right-1.5 z-10 w-7 h-7 rounded-lg border-2 border-black bg-white/90 text-black flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <MoreHorizontal size={14} />
                      </button>
                      {cardMenuPath === e.path && (
                        <div
                          onClick={(ev) => ev.stopPropagation()}
                          className="absolute top-10 right-1.5 z-20 w-32 rounded-xl border-2 border-black bg-white text-black shadow-[4px_4px_0px_0px_#000] overflow-hidden text-xs font-extrabold"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setCardMenuPath(null);
                              openMoveModal([e]);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-[#ffe17c]/50 flex items-center gap-1.5 border-b border-black/15"
                          >
                            <FolderInput size={12} /> 移動
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCardMenuPath(null);
                              setRenameTarget(e);
                              setRenameValue(e.name);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-[#ffe17c]/50 flex items-center gap-1.5 border-b border-black/15"
                          >
                            <Pencil size={12} /> 改名
                          </button>
                          {e.kind !== "folder" && (
                            <a
                              href={fileUrl(e.path, true)}
                              download={e.name}
                              onClick={() => setCardMenuPath(null)}
                              className="w-full px-3 py-2 text-left hover:bg-[#ffe17c]/50 flex items-center gap-1.5 border-b border-black/15"
                            >
                              <Download size={12} /> 下載
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCardMenuPath(null);
                              setDeleteTargets([e]);
                            }}
                            className="w-full px-3 py-2 text-left text-red-700 hover:bg-red-50 flex items-center gap-1.5"
                          >
                            <Trash2 size={12} /> 刪除
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {!selectMode && e.kind === "video" && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        openInVlc(e);
                      }}
                      disabled={vlcOpeningPath === e.path}
                      title="用 VLC 開啟觀看"
                      aria-label={`Open ${e.name} in VLC`}
                      className="absolute bottom-[54px] right-1.5 z-10 inline-flex items-center gap-1 rounded-md border-2 border-black bg-[#171e19]/95 px-2 py-0.5 text-[10px] font-extrabold text-[#ffe17c] shadow-[2px_2px_0px_0px_#000] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none disabled:opacity-60"
                    >
                      {vlcOpeningPath === e.path ? (
                        <Loader2 size={10} className="animate-spin" />
                      ) : (
                        <Play size={10} fill="currentColor" />
                      )}
                      VLC
                    </button>
                  )}
                  {selectMode && (
                    <span
                      className={cn(
                        "absolute top-2 left-2 w-6 h-6 rounded-md border-2 border-black flex items-center justify-center text-black font-black text-xs",
                        sel ? "bg-[#ffe17c]" : "bg-white"
                      )}
                    >
                      {sel ? "✓" : ""}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-black bg-[var(--color-surface-secondary)] shadow-[4px_4px_0px_0px_#000] divide-y-2 divide-black/15 overflow-hidden">
            {visible.map((e) => {
              const sel = selected.has(e.path);
              const wm = e.kind === "video" ? watchMap[e.path] : undefined;
              const prog = wm && wm.duration > 0 ? wm.pos / wm.duration : undefined;
              return (
                <div key={e.path} className={cn("flex items-center gap-3 p-2.5 sm:p-3", sel && "bg-[#ffe17c]/40")}>
                  <button type="button" onClick={() => openEntry(e)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                    <div className="w-12 h-12 rounded-lg border-2 border-black overflow-hidden shrink-0">
                      <Thumb e={e} compact progress={prog} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold truncate">{e.name}</div>
                      <div className="text-[11px] font-mono font-bold text-[var(--color-text-muted)] truncate">
                        {e.kind === "folder" ? "資料夾" : fmtSize(e.size)} · {fmtDate(e.mtime)}
                      </div>
                      {activeData?.searchMode && e.parentDir !== undefined && (
                        <div className="inline-block text-[10px] font-mono font-bold text-black bg-[#ffe17c]/75 border border-black rounded px-1.5 py-0.5 mt-0.5 max-w-full truncate">
                          📁 {e.parentDir || data?.root || "根目錄"}
                        </div>
                      )}
                    </div>
                  </button>
                  {selectMode ? (
                    <span
                      className={cn(
                        "w-6 h-6 rounded-md border-2 border-black flex items-center justify-center font-black text-xs shrink-0",
                        sel ? "bg-[#ffe17c] text-black" : "bg-white text-black"
                      )}
                    >
                      {sel ? "✓" : ""}
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleFav(e)}
                        className={cn(
                          "w-9 h-9 rounded-lg border-2 border-black flex items-center justify-center",
                          favMap[e.path] ? "bg-[#ffe17c] text-black" : "bg-white text-black"
                        )}
                        title={favMap[e.path] ? "取消收藏" : "加入收藏"}
                        aria-label={`Star ${e.name}`}
                      >
                        <Star size={14} className={cn(favMap[e.path] && "fill-black")} />
                      </button>
                      {e.kind === "video" && (
                        <button
                          type="button"
                          onClick={() => openInVlc(e)}
                          disabled={vlcOpeningPath === e.path}
                          className="h-9 px-2.5 rounded-lg bg-[#171e19] text-[#ffe17c] border-2 border-black inline-flex items-center gap-1 text-[11px] font-extrabold disabled:opacity-60"
                          title="用 VLC 開啟觀看"
                          aria-label={`Open ${e.name} in VLC`}
                        >
                          {vlcOpeningPath === e.path ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Play size={12} fill="currentColor" />
                          )}
                          VLC
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openMoveModal([e])}
                        className="w-9 h-9 rounded-lg bg-[#ffe17c] text-black border-2 border-black flex items-center justify-center"
                        title="移動至其他資料夾"
                        aria-label="Move"
                      >
                        <FolderInput size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenameTarget(e);
                          setRenameValue(e.name);
                        }}
                        className="w-9 h-9 rounded-lg bg-white text-black border-2 border-black flex items-center justify-center"
                        aria-label="Rename"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTargets([e])}
                        className="w-9 h-9 rounded-lg bg-[#ff5f57] text-black border-2 border-black flex items-center justify-center"
                        aria-label="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {/* Safe bottom spacer so mobile FAB never covers bottom file cards */}
        <div className="h-36 sm:h-8" aria-hidden="true" />
      </PageContainer>

      {/* hidden inputs */}
      <input ref={fileInput} type="file" multiple onChange={onPick} className="hidden" />
      <input ref={cameraInput} type="file" accept="image/*,video/*" capture="environment" onChange={onPick} className="hidden" />

      {/* Mobile floating action buttons */}
      <div
        className="sm:hidden fixed right-3 z-40 flex flex-col items-end gap-2.5"
        style={{ bottom: "calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px) + 14px)" }}
      >
        <button
          type="button"
          onClick={() => setMkdirOpen(true)}
          className="w-12 h-12 rounded-xl bg-white text-black border-2 border-black shadow-[4px_4px_0px_0px_#000] flex items-center justify-center active:translate-x-[4px] active:translate-y-[4px] active:shadow-none"
          aria-label="New folder"
        >
          <FolderPlus size={20} />
        </button>
        <button
          type="button"
          onClick={() => cameraInput.current?.click()}
          className="w-12 h-12 rounded-xl bg-[#b7c6c2] text-black border-2 border-black shadow-[4px_4px_0px_0px_#000] flex items-center justify-center active:translate-x-[4px] active:translate-y-[4px] active:shadow-none"
          aria-label="Camera"
        >
          <Camera size={20} />
        </button>
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="h-14 px-5 rounded-xl bg-[#ffe17c] text-black border-2 border-black shadow-[6px_6px_0px_0px_#000] inline-flex items-center gap-2 font-extrabold active:translate-x-[6px] active:translate-y-[6px] active:shadow-none"
        >
          <Upload size={20} strokeWidth={2.5} />
          上傳
        </button>
      </div>

      {/* Drag overlay */}
      {dragOver && (
        <div className="fixed inset-0 z-[90] bg-[#ffe17c]/90 border-4 border-dashed border-black flex items-center justify-center pointer-events-none">
          <div className="font-display text-4xl font-extrabold text-black flex items-center gap-3">
            <Upload size={40} /> 放開以上傳至此資料夾
          </div>
        </div>
      )}

      {/* Upload queue */}
      {uploads.length > 0 && (
        <div
          className="fixed left-3 right-3 sm:left-auto sm:right-5 sm:w-96 z-[60] rounded-2xl border-2 border-black bg-white text-black shadow-[6px_6px_0px_0px_#000] overflow-hidden"
          style={{ bottom: "calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px) + 88px)" }}
        >
          <div className="flex items-center justify-between bg-black text-[#ffe17c] px-3 py-2">
            <span className="text-xs font-extrabold">
              上傳{uploadingCount > 0 ? `中 (${uploadingCount})` : "完成"}
            </span>
            <button
              type="button"
              onClick={() => setUploads((u) => u.filter((x) => x.status === "uploading" || x.status === "queued"))}
              aria-label="Clear"
            >
              <X size={15} />
            </button>
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-black/15">
            {uploads.map((u) => (
              <div key={u.id} className="px-3 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                  <span className="truncate">{u.name}</span>
                  <span className="shrink-0 font-mono">
                    {u.status === "error" ? (
                      <span className="text-red-700">{u.error}</span>
                    ) : u.status === "done" ? (
                      "✓"
                    ) : (
                      `${Math.round(u.progress * 100)}%`
                    )}
                  </span>
                  {(u.status === "uploading" || u.status === "queued") && (
                    <button type="button" onClick={() => cancelUpload(u.id)} aria-label="Cancel">
                      <X size={13} />
                    </button>
                  )}
                </div>
                <div className="h-2.5 rounded-full border-2 border-black bg-[#f4f4f5] overflow-hidden">
                  <div
                    className={cn("h-full", u.status === "error" ? "bg-[#ff5f57]" : "bg-[#ffe17c]")}
                    style={{ width: `${Math.max(4, u.progress * 100)}%` }}
                  />
                </div>
                <div className="text-[10px] font-mono text-black/60 flex items-center justify-between gap-2">
                  <span>{fmtSize(u.size)}</span>
                  {u.status === "uploading" && u.speedBps && u.speedBps > 0 && (
                    <span>
                      {fmtSize(u.speedBps)}/s
                      {typeof u.etaSec === "number" ? ` · 剩 ${fmtTime(u.etaSec)}` : ""}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lightbox viewer */}
      {viewer && (
        <Viewer
          item={viewer}
          index={viewerIndex}
          total={viewerTotal}
          onClose={() => {
            setViewerIdx(null);
            setDirectViewerEntry(null);
          }}
          onPrev={() =>
            setViewerIdx((i) => (i === null ? i : (i - 1 + mediaList.length) % mediaList.length))
          }
          onNext={() =>
            setViewerIdx((i) => (i === null ? i : (i + 1) % mediaList.length))
          }
          onDelete={() => setDeleteTargets([viewer])}
          onRename={() => {
            setRenameTarget(viewer);
            setRenameValue(viewer.name);
          }}
          onMove={() => openMoveModal([viewer])}
          onWatchProgressChange={refreshWatchMap}
        />
      )}

      {/* Modals */}
      <Modal open={mkdirOpen} onClose={() => setMkdirOpen(false)} title="新增資料夾" size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            doMkdir();
          }}
          className="space-y-4"
        >
          <Input label="資料夾名稱" value={folderName} onChange={(e) => setFolderName(e.target.value)} autoFocus maxLength={120} />
          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!folderName.trim()}>
            建立
          </Button>
        </form>
      </Modal>

      <Modal open={!!renameTarget} onClose={() => setRenameTarget(null)} title="重新命名" size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            doRename();
          }}
          className="space-y-4"
        >
          <Input label="新名稱" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} autoFocus maxLength={180} />
          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!renameValue.trim()}>
            儲存
          </Button>
        </form>
      </Modal>

      <Modal open={!!moveTargets} onClose={() => setMoveTargets(null)} title="移動至資料夾" size="sm">
        <div className="space-y-3">
          <p className="text-xs font-bold text-[var(--color-text-secondary)]">
            {moveTargets && moveTargets.length === 1
              ? `將「${moveTargets[0].name}」移動到：`
              : `將已選的 ${moveTargets?.length ?? 0} 個項目移動到：`}
          </p>
          <div className="max-h-64 overflow-y-auto rounded-xl border-2 border-black divide-y divide-black/15 bg-[var(--color-surface)]">
            {foldersLoading ? (
              <div className="p-6 flex items-center justify-center gap-2 text-xs font-bold">
                <Loader2 size={15} className="animate-spin" /> 載入資料夾清單…
              </div>
            ) : (
              folderChoices.map((fc) => {
                const blocked = Boolean(
                  moveTargets?.some(
                    (t) =>
                      t.kind === "folder" &&
                      (fc.path === t.path || fc.path.startsWith(t.path + "/"))
                  )
                );
                const active = moveDest === fc.path;
                return (
                  <button
                    key={fc.path || "__root__"}
                    type="button"
                    disabled={blocked}
                    onClick={() => setMoveDest(fc.path)}
                    style={{ paddingLeft: `${12 + fc.depth * 14}px` }}
                    className={cn(
                      "w-full pr-3 py-2.5 text-left text-xs font-extrabold flex items-center gap-2 transition-colors disabled:opacity-35 disabled:cursor-not-allowed",
                      active
                        ? "bg-[#ffe17c] text-black"
                        : "hover:bg-[#b7c6c2]/40 text-[var(--color-text-primary)]"
                    )}
                  >
                    <Folder size={14} className="shrink-0" />
                    <span className="truncate">{fc.depth === 0 ? `${fc.name}（根目錄）` : fc.name}</span>
                    {fc.path === path && (
                      <span className="ml-auto shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded border border-black bg-white text-black">
                        目前
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
          <Button
            type="button"
            variant="primary"
            className="w-full"
            loading={busy}
            disabled={foldersLoading}
            onClick={doMove}
          >
            <FolderInput size={15} /> 確認移動
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTargets}
        onClose={() => setDeleteTargets(null)}
        onConfirm={doDelete}
        title="確認刪除"
        message={
          deleteTargets
            ? `確定要永久刪除 ${deleteTargets.length === 1 ? `「${deleteTargets[0].name}」` : `${deleteTargets.length} 個項目`}？資料夾會連同內容一併刪除，此操作無法復原。`
            : ""
        }
        confirmLabel="刪除"
        cancelLabel="取消"
        variant="danger"
        loading={busy}
      />
    </div>
  );
}

/* ---------------- Lightbox ---------------- */

function Viewer({
  item,
  index,
  total,
  onClose,
  onPrev,
  onNext,
  onDelete,
  onRename,
  onMove,
  onWatchProgressChange,
}: {
  item: Entry;
  index: number;
  total: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onDelete: () => void;
  onRename: () => void;
  onMove: () => void;
  onWatchProgressChange: () => void;
}) {
  const touch = useRef<{ x: number; y: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef<{ time: number; side: "left" | "right" } | null>(null);
  const lastSavedSecRef = useRef<number>(-10);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [videoErr, setVideoErr] = useState<string | null>(null);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [zoomed, setZoomed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [signedToken, setSignedToken] = useState<string | null>(null);
  const [vlcLaunching, setVlcLaunching] = useState(false);

  // Feature 5: Sidecar subtitles
  const [subTrackUrl, setSubTrackUrl] = useState<string | null>(null);
  const [subVisible, setSubVisible] = useState(true);

  // Feature 7: Auto-next video & double-tap seek HUD
  const [autoNext, setAutoNext] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("share-autonext") === "1";
    } catch {
      return false;
    }
  });
  const [seekHud, setSeekHud] = useState<{ side: "left" | "right"; label: string; key: number } | null>(null);

  // Feature 8: Inline text / code reader
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [textTruncated, setTextTruncated] = useState(false);
  const [textErr, setTextErr] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [wrapText, setWrapText] = useState(true);

  const posKey = `share-vid-pos:${item.path}`;

  useEffect(() => {
    try {
      localStorage.setItem("share-autonext", autoNext ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [autoNext]);

  // Reset per-item state + sign stream token + probe sidecar subtitle + load inline text
  useEffect(() => {
    setVideoErr(null);
    setVideoBuffering(item.kind === "video");
    setPlaybackRate(1);
    setZoomed(false);
    setMoreOpen(false);
    setCopiedUrl(false);
    setSignedToken(null);
    setSubTrackUrl(null);
    setSubVisible(true);
    setSeekHud(null);
    setTextContent(null);
    setTextTruncated(false);
    setTextErr(null);
    setCopiedText(false);
    lastSavedSecRef.current = -10;

    let alive = true;
    let createdBlobUrl: string | null = null;

    if (item.kind === "video" || item.kind === "audio") {
      fetch(`/api/share/sign?path=${encodeURIComponent(item.path)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (alive && j?.ok && j.token) setSignedToken(j.token);
        })
        .catch(() => {});
    }

    if (item.kind === "video") {
      fetch(subtitleUrl(item.path), { cache: "no-store" })
        .then(async (r) => {
          if (!alive || r.status !== 200) return;
          const vtt = await r.text();
          if (!alive || !vtt.trim()) return;
          createdBlobUrl = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
          setSubTrackUrl(createdBlobUrl);
        })
        .catch(() => {});
    }

    if (item.kind === "text") {
      setTextLoading(true);
      const maxPreview = 512 * 1024;
      const truncated = item.size > maxPreview;
      setTextTruncated(truncated);
      fetch(fileUrl(item.path), {
        cache: "no-store",
        headers: truncated ? { Range: `bytes=0-${maxPreview - 1}` } : undefined,
      })
        .then(async (r) => {
          if (!r.ok && r.status !== 206) throw new Error(`HTTP ${r.status}`);
          const txt = await r.text();
          if (alive) setTextContent(txt);
        })
        .catch((err) => {
          if (alive) setTextErr(err instanceof Error ? err.message : "無法載入文字內容");
        })
        .finally(() => {
          if (alive) setTextLoading(false);
        });
    }

    return () => {
      alive = false;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    };
  }, [item.path, item.kind, item.size]);

  // Sync textTrack mode when user toggles CC button
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !v.textTracks || v.textTracks.length === 0) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = subVisible ? "showing" : "hidden";
    }
  }, [subVisible, subTrackUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Do NOT hijack keyboard events while user is typing in Rename / Move / Search inputs!
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "Escape") {
        persistVideoProgress(videoRef.current, true);
        onClose();
        return;
      }
      if (item.kind === "video" && videoRef.current) {
        const v = videoRef.current;
        if (e.key === " " || e.code === "Space") {
          e.preventDefault();
          if (v.paused) v.play().catch(() => {});
          else v.pause();
          return;
        }
        if (e.key === "j" || e.key === "J") {
          skipVideo(-10, true);
          return;
        }
        if (e.key === "l" || e.key === "L") {
          skipVideo(10, true);
          return;
        }
        if (e.key === "m" || e.key === "M") {
          v.muted = !v.muted;
          triggerSeekHud("right", v.muted ? "靜音" : "取消靜音");
          return;
        }
        if (e.key === "f" || e.key === "F") {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          else v.requestFullscreen?.().catch(() => {});
          return;
        }
      }
      if (total > 1 && e.key === "ArrowLeft") onPrev();
      if (total > 1 && e.key === "ArrowRight") onNext();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, onPrev, onNext, total, item.kind]);

  const persistVideoProgress = (v: HTMLVideoElement | null, force = false) => {
    if (!v || item.kind !== "video") return;
    const t = v.currentTime;
    const d = v.duration;
    if (!Number.isFinite(t) || t < 3) return;
    if (!force && Math.abs(t - lastSavedSecRef.current) < 3) return;
    lastSavedSecRef.current = t;
    try {
      localStorage.setItem(posKey, String(Math.floor(t)));
    } catch {
      /* ignore */
    }
    saveWatchProgress(item, t, d);
    onWatchProgressChange();
  };

  const absSignedUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${fileUrl(item.path)}${signedToken ? `&st=${encodeURIComponent(signedToken)}` : ""}`
      : fileUrl(item.path);

  const handleOpenVlc = async (useLegacyScheme = false) => {
    if (vlcLaunching) return;
    setVlcLaunching(true);
    try {
      let targetUrl = absSignedUrl;
      if (!signedToken) {
        const fetched = await fetchSignedAbsUrl(item.path);
        if (fetched) {
          targetUrl = fetched;
          const m = fetched.match(/[?&]st=([^&]+)/);
          if (m) setSignedToken(decodeURIComponent(m[1]));
        }
      }
      window.location.href = useLegacyScheme ? `vlc://${targetUrl}` : buildVlcUrl(targetUrl);
    } finally {
      setVlcLaunching(false);
    }
  };

  const handleCopyUrl = async () => {
    let urlToCopy = absSignedUrl;
    if (!signedToken && (item.kind === "video" || item.kind === "audio")) {
      try {
        const res = await fetch(`/api/share/sign?path=${encodeURIComponent(item.path)}`, { cache: "no-store" });
        const j = await res.json();
        if (j?.ok && j.token) {
          setSignedToken(j.token);
          urlToCopy = `${window.location.origin}${fileUrl(item.path)}&st=${encodeURIComponent(j.token)}`;
        }
      } catch {
        // fallback
      }
    }
    navigator.clipboard?.writeText(urlToCopy).then(() => {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2200);
    });
  };

  const triggerSeekHud = (side: "left" | "right", label: string) => {
    setSeekHud({ side, label, key: Date.now() });
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setSeekHud(null), 650);
  };

  const skipVideo = (deltaSec: number, showHud = false) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 1e9, v.currentTime + deltaSec));
    if (showHud) {
      triggerSeekHud(deltaSec < 0 ? "left" : "right", deltaSec < 0 ? "« -10s" : "+10s »");
    }
  };

  const handleVideoStageTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    if (!t) return;
    const rect = e.currentTarget.getBoundingClientRect();
    // Ignore bottom 64px where native video controls live
    if (t.clientY > rect.bottom - 64) return;
    const relX = (t.clientX - rect.left) / Math.max(1, rect.width);
    const side: "left" | "right" | null = relX < 0.32 ? "left" : relX > 0.68 ? "right" : null;
    if (!side) {
      lastTapRef.current = null;
      return;
    }
    const now = Date.now();
    const prev = lastTapRef.current;
    if (prev && prev.side === side && now - prev.time < 320) {
      lastTapRef.current = null;
      skipVideo(side === "left" ? -10 : 10, true);
    } else {
      lastTapRef.current = { time: now, side };
    }
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const togglePip = async () => {
    const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {
      /* browser unsupported */
    }
  };

  const captureVideoFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      const stem = item.name.replace(/\.[^.]+$/, "");
      a.href = dataUrl;
      a.download = `${stem}_${fmtTime(v.currentTime).replace(/:/g, "-")}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      triggerSeekHud("right", "📸 已存截圖");
    } catch {
      /* ignore tainted canvas */
    }
  };

  const content = (
    <div
      className="fixed inset-x-0 top-0 z-[120] w-full h-[100dvh] max-h-[100dvh] bg-black flex flex-col overflow-hidden"
      onTouchStart={(e) => {
        // Disable horizontal swipe-to-switch on videos, text readers, or zoomed images
        if (item.kind === "video" || item.kind === "text" || zoomed) return;
        const t = e.touches[0];
        touch.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const s = touch.current;
        touch.current = null;
        if (!s || item.kind === "video" || item.kind === "text" || zoomed || total <= 1) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x;
        const dy = t.clientY - s.y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          if (dx > 0) onPrev();
          else onNext();
        }
      }}
    >
      {/* top bar */}
      <div
        className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-[#ffe17c] border-b-2 border-black text-black"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <div className="min-w-0">
          <div className="text-sm font-extrabold truncate">{item.name}</div>
          <div className="text-[10px] font-mono font-bold">
            {index + 1} / {total} · {fmtSize(item.size)} · {fmtDate(item.mtime)}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {item.kind === "image" && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="w-10 h-10 rounded-lg bg-white text-black border-2 border-black flex items-center justify-center"
              aria-label={zoomed ? "Zoom out" : "Zoom in"}
            >
              {zoomed ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              persistVideoProgress(videoRef.current, true);
              onClose();
            }}
            className="w-10 h-10 rounded-lg bg-black text-[#ffe17c] border-2 border-black flex items-center justify-center"
            aria-label="Close"
          >
            <X size={18} strokeWidth={2.5} />
          </button>
        </div>
      </div>

      {/* stage */}
      <div
        className={cn(
          "relative flex-1 min-h-0 min-w-0 flex items-center justify-center bg-[#171e19] p-2",
          zoomed ? "overflow-auto items-start justify-start" : "overflow-hidden"
        )}
      >
        {item.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={item.path}
            src={fileUrl(item.path)}
            alt={item.name}
            onDoubleClick={() => setZoomed((z) => !z)}
            className={cn(
              "transition-transform cursor-zoom-in select-none",
              zoomed ? "w-[200%] max-w-none cursor-zoom-out" : "max-w-full max-h-full object-contain"
            )}
          />
        ) : item.kind === "video" ? (
          videoErr ? (
            <div className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl border-2 border-black bg-[#ffe17c] text-black p-4 sm:p-5 shadow-[6px_6px_0px_0px_#000] space-y-2.5 text-center">
              <div className="font-display text-base font-extrabold">
                瀏覽器無法直接解碼此影片格式
              </div>
              <p className="text-xs font-bold leading-relaxed text-black/80">
                {videoErr}
              </p>
              <p className="text-[11px] font-bold text-black/70">
                常見原因：影片採用 H.265 / HEVC（hev1）編碼或非瀏覽器支援的音訊格式。建議直接下載，或在手機使用 VLC / nPlayer 開啟。
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleOpenVlc(false)}
                  disabled={vlcLaunching}
                  className="neo-btn inline-flex items-center gap-1.5 bg-[#171e19] text-[#ffe17c] px-4 min-h-[40px] text-xs font-extrabold disabled:opacity-60"
                >
                  {vlcLaunching ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} fill="currentColor" />}
                  用 VLC 開啟（推薦）
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenVlc(true)}
                  disabled={vlcLaunching}
                  className="neo-btn inline-flex items-center gap-1.5 bg-[#ff8800] text-black px-3.5 min-h-[40px] text-xs font-extrabold disabled:opacity-60"
                >
                  備用 vlc://
                </button>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="neo-btn inline-flex items-center gap-1.5 bg-white text-black px-4 min-h-[40px] text-xs font-extrabold"
                >
                  {copiedUrl ? "已複製 VLC 連結 ✓" : "複製 VLC 連結（6h 有效）"}
                </button>
                <a
                  href={fileUrl(item.path, true)}
                  download={item.name}
                  className="neo-btn inline-flex items-center gap-1.5 bg-[#b7c6c2] text-black px-4 min-h-[40px] text-xs font-extrabold"
                >
                  <Download size={14} /> 下載
                </a>
              </div>
            </div>
          ) : (
            <div
              onTouchEnd={handleVideoStageTouchEnd}
              className="relative w-full h-full min-h-0 min-w-0 flex items-center justify-center overflow-hidden"
            >
              {videoBuffering && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                  <div className="rounded-xl border-2 border-black bg-[#ffe17c] text-black px-3.5 py-2 text-xs font-extrabold inline-flex items-center gap-2 shadow-[4px_4px_0px_0px_#000]">
                    <Loader2 size={15} className="animate-spin" />
                    影片緩衝中…
                  </div>
                </div>
              )}
              {seekHud && (
                <div
                  key={seekHud.key}
                  className={cn(
                    "pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 rounded-xl border-2 border-black bg-[#ffe17c] text-black px-4 py-2 font-mono text-sm font-black shadow-[4px_4px_0px_0px_#000]",
                    seekHud.side === "left" ? "left-6 sm:left-12" : "right-6 sm:right-12"
                  )}
                >
                  {seekHud.label}
                </div>
              )}
              <video
                ref={videoRef}
                key={item.path}
                src={fileUrl(item.path)}
                controls
                autoPlay
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  v.playbackRate = playbackRate;
                  try {
                    const meta = loadWatchMap()[item.path];
                    const saved = meta?.pos || Number(localStorage.getItem(posKey) || 0);
                    if (saved > 5 && v.duration && saved < v.duration - 8) {
                      v.currentTime = saved;
                    }
                  } catch {
                    /* ignore */
                  }
                }}
                onWaiting={() => setVideoBuffering(true)}
                onCanPlay={() => setVideoBuffering(false)}
                onPlaying={() => setVideoBuffering(false)}
                onPause={(e) => persistVideoProgress(e.currentTarget, true)}
                onTimeUpdate={(e) => persistVideoProgress(e.currentTarget, false)}
                onEnded={() => {
                  removeWatchProgress(item.path);
                  onWatchProgressChange();
                  if (autoNext && total > 1) {
                    onNext();
                  }
                }}
                onError={(e) => {
                  setVideoBuffering(false);
                  const err = e.currentTarget.error;
                  const codeMap: Record<number, string> = {
                    1: "載入中斷（MEDIA_ERR_ABORTED）",
                    2: "網路連線中斷（MEDIA_ERR_NETWORK）",
                    3: "影片解碼失敗（MEDIA_ERR_DECODE — 常見於 H.265 / HEVC 編碼）",
                    4: "瀏覽器不支援此影片編碼（MEDIA_ERR_SRC_NOT_SUPPORTED — 例如 HEVC hev1 / MKV）",
                  };
                  setVideoErr(codeMap[err?.code || 4] || "無法載入影片");
                }}
                className="w-full h-full max-w-full max-h-full object-contain rounded-xl border-2 border-black bg-black"
              >
                {subTrackUrl && (
                  <track
                    key={subTrackUrl}
                    kind="subtitles"
                    src={subTrackUrl}
                    srcLang="zh"
                    label="外掛字幕"
                    default
                  />
                )}
              </video>
            </div>
          )
        ) : item.kind === "text" ? (
          <div className="w-full max-w-4xl h-full max-h-full flex flex-col rounded-2xl border-2 border-black bg-[#0f1411] text-[#e6f0ec] shadow-[6px_6px_0px_0px_#000] overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#1c2620] border-b-2 border-black">
              <div className="flex items-center gap-2 min-w-0">
                <FileText size={14} className="text-[#ffe17c] shrink-0" />
                <span className="font-mono text-xs font-extrabold uppercase px-1.5 py-0.5 rounded border border-black bg-[#ffe17c] text-black">
                  {item.ext || "TXT"}
                </span>
                {textTruncated && (
                  <span className="text-[10px] font-bold text-[#ffe17c]">
                    僅預覽前 512 KB（完整請下載）
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWrapText((w) => !w)}
                  className={cn(
                    "h-8 px-2.5 rounded-lg border-2 border-black text-[11px] font-extrabold",
                    wrapText ? "bg-[#b7c6c2] text-black" : "bg-white text-black"
                  )}
                >
                  {wrapText ? "自動換行 ✓" : "不換行"}
                </button>
                <button
                  type="button"
                  disabled={textContent === null}
                  onClick={() => {
                    if (textContent === null) return;
                    navigator.clipboard?.writeText(textContent).then(() => {
                      setCopiedText(true);
                      setTimeout(() => setCopiedText(false), 2000);
                    });
                  }}
                  className="h-8 px-2.5 rounded-lg border-2 border-black bg-[#ffe17c] text-black inline-flex items-center gap-1 text-[11px] font-extrabold disabled:opacity-50"
                >
                  {copiedText ? <Check size={13} /> : <Copy size={13} />}
                  {copiedText ? "已複製" : "複製全文"}
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-4">
              {textLoading ? (
                <div className="h-full flex items-center justify-center gap-2 text-xs font-bold text-[#ffe17c]">
                  <Loader2 size={16} className="animate-spin" /> 載入檔案內容…
                </div>
              ) : textErr ? (
                <div className="text-xs font-bold text-[#ff5f57]">{textErr}</div>
              ) : (
                <pre
                  className={cn(
                    "font-mono text-xs sm:text-sm leading-relaxed select-text",
                    wrapText ? "whitespace-pre-wrap break-words" : "whitespace-pre"
                  )}
                >
                  {textContent}
                </pre>
              )}
            </div>
          </div>
        ) : item.kind === "pdf" ? (
          <div className="w-full max-w-5xl h-full max-h-full flex flex-col rounded-2xl border-2 border-black bg-white overflow-hidden shadow-[6px_6px_0px_0px_#000]">
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-[#1c2620] text-white border-b-2 border-black">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                <FileText size={14} className="text-[#ffe17c]" /> PDF 線上預覽
              </span>
              <a
                href={fileUrl(item.path)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-2.5 rounded-lg border-2 border-black bg-[#ffe17c] text-black inline-flex items-center gap-1 text-[11px] font-extrabold"
              >
                <ExternalLink size={12} /> 新分頁開啟
              </a>
            </div>
            <iframe
              src={fileUrl(item.path)}
              title={item.name}
              className="flex-1 w-full h-full border-0 bg-white"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 p-6">
            <div className="w-24 h-24 rounded-2xl bg-[#b7c6c2] border-2 border-black flex items-center justify-center">
              <FileAudio size={44} />
            </div>
            <audio key={item.path} src={fileUrl(item.path)} controls autoPlay className="w-72 max-w-full" />
          </div>
        )}

        {total > 1 && (
          <>
            <button
              type="button"
              onClick={onPrev}
              className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-12 h-12 rounded-xl bg-[#ffe17c] text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] items-center justify-center"
              aria-label="Previous"
            >
              <ChevronLeft size={22} strokeWidth={2.5} />
            </button>
            <button
              type="button"
              onClick={onNext}
              className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-12 h-12 rounded-xl bg-[#ffe17c] text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] items-center justify-center"
              aria-label="Next"
            >
              <ChevronRight size={22} strokeWidth={2.5} />
            </button>
          </>
        )}
      </div>

      {/* Quick Video Controls Strip (±10s, Speed, CC Subtitles, Auto-Next, Direct VLC Launch) */}
      {item.kind === "video" && !videoErr && (
        <div className="shrink-0 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 bg-[#222b25] border-t-2 border-black">
          <button
            type="button"
            onClick={() => skipVideo(-10, true)}
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-white text-black border-2 border-black inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap"
          >
            <RotateCcw size={13} /> -10s
          </button>
          <button
            type="button"
            onClick={cycleSpeed}
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-[#ffe17c] text-black border-2 border-black font-mono text-xs font-extrabold min-w-[50px]"
          >
            {playbackRate}×
          </button>
          <button
            type="button"
            onClick={() => skipVideo(10, true)}
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-white text-black border-2 border-black inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap"
          >
            +10s <RotateCw size={13} />
          </button>
          {subTrackUrl && (
            <button
              type="button"
              onClick={() => setSubVisible((s) => !s)}
              className={cn(
                "h-9 px-2.5 rounded-lg border-2 border-black inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap",
                subVisible ? "bg-[#ffe17c] text-black" : "bg-[#171e19] text-white/75"
              )}
              title="切換外掛字幕顯示"
            >
              <Subtitles size={13} /> CC {subVisible ? "✓" : "關"}
            </button>
          )}
          {total > 1 && (
            <button
              type="button"
              onClick={() => setAutoNext((a) => !a)}
              className={cn(
                "h-9 px-2.5 rounded-lg border-2 border-black inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap",
                autoNext ? "bg-[#b7c6c2] text-black" : "bg-[#171e19] text-white/80"
              )}
              title="播完自動切換下一部"
            >
              <SkipForward size={13} /> 連播 {autoNext ? "ON" : "OFF"}
            </button>
          )}
          <button
            type="button"
            onClick={captureVideoFrame}
            className="h-9 px-2.5 rounded-lg bg-white text-black border-2 border-black inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap"
            title="擷取目前影片畫面並下載 PNG"
          >
            <Camera size={13} /> 截圖
          </button>
          <button
            type="button"
            onClick={togglePip}
            className="hidden sm:inline-flex h-9 px-2.5 rounded-lg bg-white text-black border-2 border-black items-center gap-1 text-xs font-extrabold whitespace-nowrap"
            title="畫中畫模式 (PiP)"
          >
            <PictureInPicture2 size={13} /> PiP
          </button>
          <button
            type="button"
            onClick={() => handleOpenVlc(false)}
            disabled={vlcLaunching}
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-[#ff8800] text-black border-2 border-black shadow-[2px_2px_0px_0px_#000] inline-flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-60"
          >
            {vlcLaunching ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Play size={12} fill="currentColor" />
            )}
            用 VLC 開啟
          </button>
        </div>
      )}

      {/* bottom actions (mobile-safe, zero overflow on 360px screens) */}
      <div
        className="shrink-0 relative flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2 bg-[#171e19] border-t-2 border-black"
        style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}
      >
        {total > 1 && (
          <button
            type="button"
            onClick={onPrev}
            className="sm:hidden h-11 w-11 shrink-0 rounded-xl bg-white text-black border-2 border-black flex items-center justify-center"
            aria-label="Previous"
          >
            <ChevronLeft size={18} />
          </button>
        )}
        {(item.kind === "video" || item.kind === "audio") && (
          <button
            type="button"
            onClick={handleCopyUrl}
            className="h-11 px-3 rounded-xl bg-[#b7c6c2] text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] inline-flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
          >
            <Play size={14} /> {copiedUrl ? "已複製 ✓" : "複製連結"}
          </button>
        )}
        <a
          href={fileUrl(item.path, true)}
          download={item.name}
          className="h-11 px-3.5 rounded-xl bg-[#ffe17c] text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] inline-flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
        >
          <Download size={15} /> 下載
        </a>

        {/* Desktop shows Move, Rename & Delete inline; Mobile tucks them into More popover */}
        <button
          type="button"
          onClick={onMove}
          className="hidden sm:inline-flex h-11 px-4 rounded-xl bg-[#b7c6c2] text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] items-center gap-2 text-xs font-extrabold"
        >
          <FolderInput size={15} /> 移動
        </button>
        <button
          type="button"
          onClick={onRename}
          className="hidden sm:inline-flex h-11 px-4 rounded-xl bg-white text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] items-center gap-2 text-xs font-extrabold"
        >
          <Pencil size={15} /> 改名
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="hidden sm:inline-flex h-11 px-4 rounded-xl bg-[#ff5f57] text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] items-center gap-2 text-xs font-extrabold"
        >
          <Trash2 size={15} /> 刪除
        </button>

        <div className="relative sm:hidden">
          <button
            type="button"
            onClick={() => setMoreOpen((m) => !m)}
            className="h-11 w-11 rounded-xl bg-white text-black border-2 border-black shadow-[3px_3px_0px_0px_#000] flex items-center justify-center"
            aria-label="More actions"
          >
            <MoreHorizontal size={18} />
          </button>
          {moreOpen && (
            <div className="absolute right-0 bottom-14 w-36 rounded-xl border-2 border-black bg-white text-black shadow-[4px_4px_0px_0px_#000] overflow-hidden z-20">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onMove();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold flex items-center gap-2 hover:bg-[#ffe17c]/50 border-b border-black/15"
              >
                <FolderInput size={14} /> 移動至…
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onRename();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold flex items-center gap-2 hover:bg-[#ffe17c]/50 border-b border-black/15"
              >
                <Pencil size={14} /> 重新命名
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onDelete();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-extrabold text-red-700 flex items-center gap-2 hover:bg-red-50"
              >
                <Trash2 size={14} /> 刪除檔案
              </button>
            </div>
          )}
        </div>

        {total > 1 && (
          <button
            type="button"
            onClick={onNext}
            className="sm:hidden h-11 w-11 shrink-0 rounded-xl bg-white text-black border-2 border-black flex items-center justify-center"
            aria-label="Next"
          >
            <ChevronRight size={18} />
          </button>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
}
