// ZIP без библиотек: чтение (KMZ, Shapefile в .zip, XLSX) и запись (KMZ, Shapefile, XLSX).
// Сжатие — встроенные в браузер DecompressionStream / CompressionStream ("deflate-raw").
// ZIP64 (архивы больше 4 ГБ) не поддерживается. Работает только в браузере.

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Имена в архивах Windows без флага UTF-8 — в кодировке DOS (cp866)
function entryName(bytes, utf8) {
  if (utf8) return new TextDecoder().decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("ibm866").decode(bytes);
  }
}

// Содержимое архива: [{ name, size, read(): Promise<Uint8Array>, text(): Promise<string> }].
// Папки пропускаются. Бросает Error("zip"), если это не ZIP.
export async function readZip(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const v = new DataView(buf.buffer);
  // Конец центрального каталога — с конца файла (за ним может быть комментарий до 64 КБ)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (u32(v, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("zip");
  const count = u16(v, eocd + 10);
  let p = u32(v, eocd + 16);
  const entries = [];
  for (let k = 0; k < count; k++) {
    if (u32(v, p) !== 0x02014b50) throw new Error("zip");
    const flags = u16(v, p + 8);
    const method = u16(v, p + 10);
    const csize = u32(v, p + 20);
    const size = u32(v, p + 24);
    const nlen = u16(v, p + 28);
    const xlen = u16(v, p + 30);
    const clen = u16(v, p + 32);
    const local = u32(v, p + 42);
    const name = entryName(buf.subarray(p + 46, p + 46 + nlen), flags & 0x800);
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue;
    const read = async () => {
      if (u32(v, local) !== 0x04034b50) throw new Error("zip");
      const start = local + 30 + u16(v, local + 26) + u16(v, local + 28);
      const data = buf.subarray(start, start + csize);
      if (flags & 1) throw new Error("zipEncrypted");
      if (method === 0) return data;
      if (method === 8) return inflate(data);
      throw new Error("zipMethod");
    };
    entries.push({ name, size, read, text: async () => new TextDecoder().decode(await read()) });
  }
  return entries;
}

// Файл архива по расширению (без учёта регистра и папок)
export const findEntry = (entries, ext) => entries.find((e) => e.name.toLowerCase().endsWith(ext));
export const baseName = (name) => name.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");

// ---------- Запись ----------

let crcTable;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const toBytes = async (d) =>
  typeof d === "string" ? new TextEncoder().encode(d) : d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : d instanceof ArrayBuffer ? new Uint8Array(d) : d;

// files: [{ name, data: string | Uint8Array | ArrayBuffer | Blob, store?: true — без сжатия }] → Blob
export async function writeZip(files, type = "application/zip") {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const raw = await toBytes(f.data);
    const name = enc.encode(f.name);
    const packed = f.store ? raw : await deflate(raw);
    const method = f.store || packed.length >= raw.length ? 0 : 8;
    const body = method === 0 ? raw : packed;
    const crc = crc32(raw);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x800, true); // имена в UTF-8
    head.setUint16(8, method, true);
    head.setUint16(10, dosTime, true);
    head.setUint16(12, dosDate, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, body.length, true);
    head.setUint32(22, raw.length, true);
    head.setUint16(26, name.length, true);
    parts.push(head, name, body);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x800, true);
    cd.setUint16(10, method, true);
    cd.setUint16(12, dosTime, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, body.length, true);
    cd.setUint32(24, raw.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(cd, name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((s, x) => s + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type });
}
