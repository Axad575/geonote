// Excel (.xlsx, Office Open XML): чтение листов в таблицу и запись книги из листов.
// Без библиотек — .xlsx это ZIP с XML (lib/zip.js). Старый .xls не читается.

import { ImportError } from "./geo";
import { readZip, writeZip } from "./zip";

// ---------- Чтение ----------

const xmlDoc = (text) => new DOMParser().parseFromString(text, "application/xml");
const byTag = (el, name) => [...el.getElementsByTagNameNS("*", name)];

// "BC12" → 54 (номер столбца с нуля)
function colIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

const textOf = (el) => byTag(el, "t").map((t) => t.textContent).join("");

// → [{ name, rows: [[строки ячеек]] }] (числа — как текст, как в CSV)
export async function readXlsx(file) {
  let entries;
  try {
    entries = await readZip(file);
  } catch {
    throw new ImportError("badFile");
  }
  const get = (path) => entries.find((e) => e.name.replace(/^\//, "") === path);
  const wb = get("xl/workbook.xml");
  if (!wb) throw new ImportError("badFile");
  const shared = get("xl/sharedStrings.xml");
  const strings = shared ? byTag(xmlDoc(await shared.text()), "si").map(textOf) : [];
  const rels = get("xl/_rels/workbook.xml.rels");
  const targets = {};
  if (rels) for (const r of byTag(xmlDoc(await rels.text()), "Relationship")) targets[r.getAttribute("Id")] = r.getAttribute("Target");
  const sheets = [];
  for (const s of byTag(xmlDoc(await wb.text()), "sheet")) {
    const rid = s.getAttribute("r:id") ?? s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    let target = targets[rid] ?? "";
    target = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const e = get(target.replace(/\/\.\//g, "/"));
    if (!e) continue;
    const doc = xmlDoc(await e.text());
    const rows = [];
    for (const row of byTag(doc, "row")) {
      const r = Number(row.getAttribute("r") ?? rows.length + 1) - 1;
      const cells = [];
      byTag(row, "c").forEach((c, k) => {
        const ref = c.getAttribute("r");
        const i = ref ? colIndex(ref) : k;
        const t = c.getAttribute("t");
        const v = byTag(c, "v")[0]?.textContent ?? "";
        cells[i] = t === "s" ? strings[Number(v)] ?? "" : t === "inlineStr" ? textOf(c) : t === "b" ? (v === "1" ? "TRUE" : "FALSE") : v;
      });
      rows[r] = Array.from(cells, (x) => x ?? "");
    }
    const clean = rows.filter((r) => r && r.some((x) => String(x).trim()));
    if (clean.length) sheets.push({ name: s.getAttribute("name") ?? `Sheet${sheets.length + 1}`, rows: clean });
  }
  if (!sheets.length) throw new ImportError("empty");
  return sheets;
}

// ---------- Запись ----------

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

function colName(i) {
  let s = "";
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function sheetXml(rows) {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const cols = Array.from({ length: width }, (_, i) => {
    const w = Math.min(60, Math.max(8, ...rows.slice(0, 200).map((r) => String(r[i] ?? "").length + 2)));
    return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
  }).join("");
  const body = rows
    .map((r, ri) => {
      const cells = r
        .map((v, ci) => {
          if (v == null || v === "") return "";
          const ref = `${colName(ci)}${ri + 1}`;
          const style = ri === 0 ? ' s="1"' : "";
          if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
          return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join("");
      return `<row r="${ri + 1}">${cells}</row>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${body}</sheetData></worksheet>`;
}

// sheets: [{ name, rows: [[значения]] }] — первая строка каждого листа — заголовок (жирным)
export function writeXlsx(sheets) {
  const names = sheets.map((s, i) => (s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  const files = [
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
        .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: "xl/styles.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
  ];
  return writeZip(files, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
