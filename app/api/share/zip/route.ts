import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  requireAdmin,
  resolveSafe,
  handleError,
  ShareError,
} from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ZIP_FILES = 200;
const MAX_ZIP_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB safety cap for single ZIP

// Precomputed standard IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32Update(crc: number, buf: Buffer): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosTime, dosDate };
}

interface ZipEntrySpec {
  abs: string;
  zipName: string;
  size: number;
  mtime: Date;
}

async function collectFiles(
  absPath: string,
  zipPrefix: string,
  out: ZipEntrySpec[],
  state: { totalBytes: number },
  depth = 0
): Promise<void> {
  if (depth > 5 || out.length >= MAX_ZIP_FILES) return;
  const st = await fs.promises.stat(absPath);
  if (st.isFile()) {
    if (state.totalBytes + st.size > MAX_ZIP_BYTES) {
      throw new ShareError("勾選檔案總大小超過 2 GB 打包上限，請分批下載或單獨下載大影片", 413);
    }
    state.totalBytes += st.size;
    out.push({ abs: absPath, zipName: zipPrefix, size: st.size, mtime: st.mtime });
    return;
  }
  if (st.isDirectory()) {
    const dirents = await fs.promises.readdir(absPath, { withFileTypes: true });
    for (const d of dirents) {
      if (d.name.startsWith(".") || out.length >= MAX_ZIP_FILES) continue;
      await collectFiles(
        path.join(absPath, d.name),
        `${zipPrefix}/${d.name}`,
        out,
        state,
        depth + 1
      );
    }
  }
}

/**
 * POST /api/share/zip  { paths: string[] }
 * Zero-dependency streaming ZIP (STORE mode + UTF-8 filenames + Data Descriptor)
 * Restricted strictly to Super Admins via requireAdmin().
 */
export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.res;

  try {
    const body = await req.json();
    const rawPaths: unknown[] = Array.isArray(body?.paths) ? body.paths : [];
    if (rawPaths.length === 0 || rawPaths.length > MAX_ZIP_FILES) {
      throw new ShareError("請勾選 1 至 200 個項目", 400);
    }

    const entries: ZipEntrySpec[] = [];
    const state = { totalBytes: 0 };
    const seenNames = new Set<string>();

    for (const p of rawPaths) {
      const { abs, segs } = await resolveSafe(String(p), { mustExist: true });
      if (segs.length === 0) throw new ShareError("不可打包根目錄", 400);
      const base = path.basename(abs);
      let uniqueTop = base;
      let n = 1;
      while (seenNames.has(uniqueTop.toLowerCase())) {
        uniqueTop = `${n++}_${base}`;
      }
      seenNames.add(uniqueTop.toLowerCase());
      await collectFiles(abs, uniqueTop, entries, state);
    }

    if (entries.length === 0) {
      throw new ShareError("所選項目中沒有可下載的檔案", 400);
    }

    // Stream ZIP archive using Data Descriptors (flag bit 3) so CRC32 is computed on the fly in 1 pass
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const centralRecords: Buffer[] = [];
        let offset = 0;

        try {
          for (const entry of entries) {
            const nameBuf = Buffer.from(entry.zipName.replace(/\\/g, "/"), "utf8");
            const { dosTime, dosDate } = dosDateTime(entry.mtime);
            const localHeaderOffset = offset;

            // Local File Header (30 bytes + name) — flags = 0x0808 (UTF-8 + Data Descriptor)
            const lfh = Buffer.alloc(30);
            lfh.writeUInt32LE(0x04034b50, 0);
            lfh.writeUInt16LE(20, 4); // version needed 2.0
            lfh.writeUInt16LE(0x0808, 6); // general purpose bit flag: bit 3 (data desc) + bit 11 (UTF-8)
            lfh.writeUInt16LE(0, 8); // compression: 0 (STORE)
            lfh.writeUInt16LE(dosTime, 10);
            lfh.writeUInt16LE(dosDate, 12);
            lfh.writeUInt32LE(0, 14); // crc32 in descriptor
            lfh.writeUInt32LE(0, 18); // comp size in descriptor
            lfh.writeUInt32LE(0, 22); // uncomp size in descriptor
            lfh.writeUInt16LE(nameBuf.length, 26);
            lfh.writeUInt16LE(0, 28);

            controller.enqueue(new Uint8Array(lfh));
            controller.enqueue(new Uint8Array(nameBuf));
            offset += lfh.length + nameBuf.length;

            // Stream file contents while computing CRC32
            let crc = 0;
            let written = 0;
            const rs = fs.createReadStream(entry.abs, { highWaterMark: 256 * 1024 });
            for await (const chunk of rs) {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              crc = crc32Update(crc, buf);
              written += buf.length;
              controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
            }
            offset += written;

            // Data Descriptor (16 bytes with optional signature 0x08074b50)
            const dd = Buffer.alloc(16);
            dd.writeUInt32LE(0x08074b50, 0);
            dd.writeUInt32LE(crc >>> 0, 4);
            dd.writeUInt32LE(written >>> 0, 8);
            dd.writeUInt32LE(written >>> 0, 12);
            controller.enqueue(new Uint8Array(dd));
            offset += dd.length;

            // Central Directory File Header (46 bytes + name)
            const cdfh = Buffer.alloc(46);
            cdfh.writeUInt32LE(0x02014b50, 0);
            cdfh.writeUInt16LE(20, 4); // version made by
            cdfh.writeUInt16LE(20, 6); // version needed
            cdfh.writeUInt16LE(0x0808, 8); // flags
            cdfh.writeUInt16LE(0, 10); // STORE
            cdfh.writeUInt16LE(dosTime, 12);
            cdfh.writeUInt16LE(dosDate, 14);
            cdfh.writeUInt32LE(crc >>> 0, 16);
            cdfh.writeUInt32LE(written >>> 0, 20);
            cdfh.writeUInt32LE(written >>> 0, 24);
            cdfh.writeUInt16LE(nameBuf.length, 28);
            cdfh.writeUInt16LE(0, 30);
            cdfh.writeUInt16LE(0, 32);
            cdfh.writeUInt16LE(0, 34);
            cdfh.writeUInt16LE(0, 36);
            cdfh.writeUInt32LE(0, 38);
            cdfh.writeUInt32LE(localHeaderOffset >>> 0, 42);
            centralRecords.push(Buffer.concat([cdfh, nameBuf]));
          }

          const centralDirOffset = offset;
          let centralDirSize = 0;
          for (const rec of centralRecords) {
            controller.enqueue(new Uint8Array(rec));
            centralDirSize += rec.length;
          }

          // End of Central Directory Record (22 bytes)
          const eocd = Buffer.alloc(22);
          eocd.writeUInt32LE(0x06054b50, 0);
          eocd.writeUInt16LE(0, 4);
          eocd.writeUInt16LE(0, 6);
          eocd.writeUInt16LE(centralRecords.length, 8);
          eocd.writeUInt16LE(centralRecords.length, 10);
          eocd.writeUInt32LE(centralDirSize >>> 0, 12);
          eocd.writeUInt32LE(centralDirOffset >>> 0, 16);
          eocd.writeUInt16LE(0, 20);
          controller.enqueue(new Uint8Array(eocd));

          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });

    const filename = `share-bundle-${new Date().toISOString().slice(0, 10)}.zip`;
    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
