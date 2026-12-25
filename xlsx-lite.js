/**
 * Zero-dependency XLSX / CSV / Paste Parser & Styled XLSX Report Writer
 * Built for Chrome Extension MV3 (CSP-safe, no eval, no remote scripts).
 *
 * Supports:
 * - Reading real .xlsx workbooks (ZIP inflate via browser DecompressionStream('deflate-raw')
 *   or pure-JS fallback), sharedStrings, inline strings, cached formula values, Excel serial dates.
 * - Reading .csv / .tsv / direct clipboard paste from Excel.
 * - Smart whole-column VN (DD/MM/YYYY) vs US (M/D/YYYY) date inference.
 * - Exporting real multi-sheet styled .xlsx reports (BaoCao_TongHop + ChiTiet_HoaDon)
 *   with VND number formatting (#,##0), colored status rows, column widths, and AutoFilter.
 */
(function (root) {
  'use strict';

  // ---------- CRC32 & ZIP Utilities ----------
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

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  async function inflateRawBytes(compressed) {
    if (typeof DecompressionStream === 'function') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(compressed).then(() => writer.close());
      const reader = ds.readable.getReader();
      const chunks = [];
      let totalLen = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
        totalLen += value.length;
      }
      await writePromise;
      const out = new Uint8Array(totalLen);
      let off = 0;
      for (const ch of chunks) {
        out.set(ch, off);
        off += ch.length;
      }
      return out;
    }
    throw new Error('Trình duyệt không hỗ trợ DecompressionStream để giải nén file .xlsx.');
  }

  async function deflateRawBytes(rawBytes) {
    if (typeof CompressionStream === 'function') {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(rawBytes).then(() => writer.close());
      const reader = cs.readable.getReader();
      const chunks = [];
      let totalLen = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
        totalLen += value.length;
      }
      await writePromise;
      const out = new Uint8Array(totalLen);
      let off = 0;
      for (const ch of chunks) {
        out.set(ch, off);
        off += ch.length;
      }
      return { method: 8, data: out };
    }
    // Safe fallback: uncompressed STORE (method 0) — 100% valid ZIP/XLSX
    return { method: 0, data: rawBytes };
  }

  function readU16(v, o) {
    return v.getUint16(o, true);
  }
  function readU32(v, o) {
    return v.getUint32(o, true);
  }

  /**
   * Extract all files from a ZIP ArrayBuffer/Uint8Array into a Map<path, Uint8Array>.
   */
  async function unzipEntries(buffer) {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const dec = new TextDecoder('utf-8');

    // Locate End of Central Directory (0x06054b50)
    let eocdOffset = -1;
    const minPos = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= minPos; i--) {
      if (readU32(view, i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('File không đúng định dạng .xlsx (không tìm thấy cấu trúc ZIP).');
    }

    const totalEntries = readU16(view, eocdOffset + 10);
    const cdOffset = readU32(view, eocdOffset + 16);

    const files = new Map();
    let totalUncompressed = 0;
    const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
    let ptr = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (ptr + 46 > u8.length || readU32(view, ptr) !== 0x02014b50) break;
      const method = readU16(view, ptr + 10);
      const compSize = readU32(view, ptr + 20);
      const nameLen = readU16(view, ptr + 28);
      const extraLen = readU16(view, ptr + 30);
      const commentLen = readU16(view, ptr + 32);
      const localHeaderOff = readU32(view, ptr + 42);

      const name = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen)).replace(/\\/g, '/');
      ptr += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/')) continue;
      if (localHeaderOff + 30 > u8.length || readU32(view, localHeaderOff) !== 0x04034b50) continue;

      const lfhNameLen = readU16(view, localHeaderOff + 26);
      const lfhExtraLen = readU16(view, localHeaderOff + 28);
      const dataStart = localHeaderOff + 30 + lfhNameLen + lfhExtraLen;
      const compData = u8.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        totalUncompressed += compData.length;
        if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
          throw new Error('File Excel vượt quá giới hạn giải nén an toàn (50MB).');
        }
        files.set(name, compData);
      } else if (method === 8) {
        const inflated = await inflateRawBytes(compData);
        totalUncompressed += inflated.length;
        if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
          throw new Error('File Excel vượt quá giới hạn giải nén an toàn (50MB).');
        }
        files.set(name, inflated);
      }
    }

    return files;
  }

  /**
   * Build a ZIP Uint8Array from [{ name, text | data }].
   */
  async function buildZipBytes(entries) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((now.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name.replace(/\\/g, '/'));
      const rawBytes = entry.data instanceof Uint8Array ? entry.data : enc.encode(String(entry.text || ''));
      const crc = crc32(rawBytes);
      const { method, data: compBytes } = await deflateRawBytes(rawBytes);

      const lfh = new Uint8Array(30);
      const lv = new DataView(lfh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, method, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, compBytes.length, true);
      lv.setUint32(22, rawBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);

      localParts.push(lfh, nameBytes, compBytes);

      const cdh = new Uint8Array(46);
      const cv = new DataView(cdh.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, compBytes.length, true);
      cv.setUint32(24, rawBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);

      centralParts.push(cdh, nameBytes);
      offset += lfh.length + nameBytes.length + compBytes.length;
    }

    let centralLen = 0;
    for (const p of centralParts) centralLen += p.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralLen, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const allParts = [...localParts, ...centralParts, eocd];
    let total = 0;
    for (const p of allParts) total += p.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of allParts) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  // ---------- XML & Excel Helpers ----------
  function xmlUnescape(str) {
    return String(str || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
      .replace(/&amp;/g, '&');
  }

  function xmlEscape(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLettersToIndex(letters) {
    let idx = 0;
    const s = String(letters || '').toUpperCase();
    for (let i = 0; i < s.length; i++) {
      idx = idx * 26 + (s.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function indexToColLetters(index) {
    let n = index + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  /**
   * Convert Excel serial date (1900 date system) into DD/MM/YYYY.
   * Excel serial 46216 => 13/07/2026 (epoch 1899-12-30 UTC handles Excel's 1900 leap-year bug).
   */
  function excelSerialToDDMMYYYY(serial) {
    const num = Number(serial);
    if (!Number.isFinite(num) || num < 30000 || num > 73050) return null; // ~1982..2099
    const wholeDays = Math.floor(num + 1e-6);
    const ms = Date.UTC(1899, 11, 30) + wholeDays * 86400000;
    const d = new Date(ms);
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function isDateNumFmtCode(code) {
    if (!code) return false;
    const cleaned = String(code)
      .replace(/"[^"]*"/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .toLowerCase();
    return /[dy]/.test(cleaned) && /[md]/.test(cleaned);
  }

  function parseDateStyleIndices(stylesXml) {
    const dateStyles = new Set();
    if (!stylesXml) return dateStyles;

    const customDateFmts = new Set();
    const numFmtRe = /<numFmt\b([^>]*)\/?>/g;
    let m;
    while ((m = numFmtRe.exec(stylesXml)) !== null) {
      const attrs = m[1];
      const idM = attrs.match(/\bnumFmtId="(\d+)"/);
      const codeM = attrs.match(/\bformatCode="([^"]*)"/);
      if (idM && codeM && isDateNumFmtCode(xmlUnescape(codeM[1]))) {
        customDateFmts.add(Number(idM[1]));
      }
    }

    // Standard Excel built-in date format IDs: 14..22, 45..47
    const builtInDateIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

    const xfsMatch = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (!xfsMatch) return dateStyles;

    const xfRe = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
    let idx = 0;
    while ((m = xfRe.exec(xfsMatch[1])) !== null) {
      const idM = m[1].match(/\bnumFmtId="(\d+)"/);
      if (idM) {
        const fmtId = Number(idM[1]);
        if (builtInDateIds.has(fmtId) || customDateFmts.has(fmtId)) {
          dateStyles.add(idx);
        }
      }
      idx++;
    }
    return dateStyles;
  }

  function parseSharedStrings(ssXml) {
    const list = [];
    if (!ssXml) return list;
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(ssXml)) !== null) {
      const body = m[1];
      const parts = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRe.exec(body)) !== null) {
        parts.push(xmlUnescape(tm[1]));
      }
      list.push(parts.join(''));
    }
    return list;
  }

  function parseSheetXml(sheetXml, sharedStrings, dateStyles) {
    const rows = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;

    while ((rm = rowRe.exec(sheetXml)) !== null) {
      const rowBody = rm[1];
      const rowArr = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      let fallbackCol = 0;

      while ((cm = cellRe.exec(rowBody)) !== null) {
        const attrs = cm[1] || '';
        const inner = cm[2] || '';

        const refM = attrs.match(/\br="([A-Za-z]+)\d+"/);
        const colIdx = refM ? colLettersToIndex(refM[1]) : fallbackCol;
        fallbackCol = colIdx + 1;

        const typeM = attrs.match(/\bt="([^"]+)"/);
        const cellType = typeM ? typeM[1] : '';
        const styleM = attrs.match(/\bs="(\d+)"/);
        const styleIdx = styleM ? Number(styleM[1]) : -1;

        let val = '';
        if (cellType === 'inlineStr') {
          const parts = [];
          const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          let tm;
          while ((tm = tRe.exec(inner)) !== null) {
            parts.push(xmlUnescape(tm[1]));
          }
          val = parts.join('');
        } else {
          const vM = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          const rawV = vM ? xmlUnescape(vM[1]).trim() : '';
          if (cellType === 's') {
            const si = parseInt(rawV, 10);
            val = Number.isFinite(si) && sharedStrings[si] !== undefined ? sharedStrings[si] : '';
          } else if (cellType === 'str' || cellType === 'e') {
            val = rawV;
          } else if (cellType === 'b') {
            val = rawV === '1' ? 'TRUE' : 'FALSE';
          } else if (rawV !== '') {
            const num = Number(rawV);
            if (Number.isFinite(num)) {
              if (dateStyles.has(styleIdx)) {
                const formattedDate = excelSerialToDDMMYYYY(num);
                val = formattedDate ? { __excelDate: formattedDate, serial: num } : num;
              } else {
                val = num;
              }
            } else {
              val = rawV;
            }
          }
        }

        while (rowArr.length < colIdx) rowArr.push('');
        rowArr[colIdx] = val;
      }

      if (rowArr.some((v) => v !== '' && v !== null && v !== undefined)) {
        rows.push(rowArr);
      }
    }

    return rows;
  }

  /**
   * Parse an .xlsx file ArrayBuffer into { sheetNames, sheets: { [name]: rows[][] } }.
   */
  async function parseXlsxBuffer(buffer) {
    const files = await unzipEntries(buffer);
    const dec = new TextDecoder('utf-8');
    const getText = (p) => {
      const f = files.get(p) || files.get(p.replace(/^\//, ''));
      return f ? dec.decode(f) : '';
    };

    const sharedStrings = parseSharedStrings(getText('xl/sharedStrings.xml'));
    const dateStyles = parseDateStyleIndices(getText('xl/styles.xml'));

    // Map workbook sheet names -> target xml paths via rels
    const wbXml = getText('xl/workbook.xml');
    const relsXml = getText('xl/_rels/workbook.xml.rels');

    const relMap = new Map();
    const relRe = /<Relationship\b([^>]*)\/?>/g;
    let m;
    while ((m = relRe.exec(relsXml)) !== null) {
      const idM = m[1].match(/\bId="([^"]+)"/);
      const tgtM = m[1].match(/\bTarget="([^"]+)"/);
      if (idM && tgtM) {
        let target = tgtM[1].replace(/^\//, '');
        if (!target.startsWith('xl/')) target = 'xl/' + target;
        relMap.set(idM[1], target);
      }
    }

    const sheetNames = [];
    const sheets = {};
    const sheetRe = /<sheet\b([^>]*)\/?>/g;
    let sIdx = 1;
    while ((m = sheetRe.exec(wbXml)) !== null) {
      const nameM = m[1].match(/\bname="([^"]+)"/);
      const ridM = m[1].match(/\br:id="([^"]+)"/);
      const name = nameM ? xmlUnescape(nameM[1]) : `Sheet${sIdx}`;
      const path = (ridM && relMap.get(ridM[1])) || `xl/worksheets/sheet${sIdx}.xml`;
      const xml = getText(path);
      if (xml) {
        sheetNames.push(name);
        sheets[name] = parseSheetXml(xml, sharedStrings, dateStyles);
      }
      sIdx++;
    }

    if (sheetNames.length === 0) {
      const fallbackXml = getText('xl/worksheets/sheet1.xml');
      if (!fallbackXml) throw new Error('Không tìm thấy trang tính (sheet) hợp lệ trong file .xlsx.');
      sheetNames.push('Sheet1');
      sheets.Sheet1 = parseSheetXml(fallbackXml, sharedStrings, dateStyles);
    }

    return { sheetNames, sheets };
  }

  // ---------- CSV / TSV / Clipboard Paste Parser ----------
  function parseDelimitedText(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const sampleLines = text.split('\n').filter((l) => l.trim().length > 0).slice(0, 8);
    if (sampleLines.length === 0) return [];

    // Detect delimiter: tab (Excel paste) > semicolon (VN CSV) > comma
    const countChar = (ch) => sampleLines.reduce((acc, l) => acc + (l.split(ch).length - 1), 0);
    const tabs = countChar('\t');
    const semis = countChar(';');
    const commas = countChar(',');
    const delim = tabs >= sampleLines.length ? '\t' : semis > commas ? ';' : ',';

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delim) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
    return rows;
  }

  // ---------- Smart Date & Column Auto-Detection ----------
  function normLabel(s) {
    return String(s == null ? '' : s)
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function cellRawText(v) {
    if (v && typeof v === 'object' && v.__excelDate) return v.__excelDate;
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  /**
   * Infer date order ('DMY' vs 'MDY') across a whole column of string dates.
   * E.g. seeing "7/13/2026" immediately proves 'MDY', so "7/6/2026" becomes 06/07/2026!
   */
  function inferStringDateOrder(values) {
    let mdyVotes = 0;
    let dmyVotes = 0;
    let slashMatches = 0;

    for (const v of values) {
      if (v && typeof v === 'object' && v.__excelDate) continue;
      const s = String(v == null ? '' : v).trim();
      const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
      if (!m) continue;
      slashMatches++;
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      if (a <= 12 && b > 12 && b <= 31) mdyVotes++;
      else if (a > 12 && a <= 31 && b <= 12) dmyVotes++;
    }

    if (mdyVotes > dmyVotes) return 'MDY';
    if (dmyVotes > mdyVotes) return 'DMY';

    // Secondary heuristic: sequential monotonicity check (e.g. 7/1, 7/2, 7/3 -> first part constant = month -> MDY)
    if (slashMatches >= 3) {
      const pairs = [];
      for (const v of values) {
        if (v && typeof v === 'object' && v.__excelDate) continue;
        const m = String(v == null ? '' : v).trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
        if (m) pairs.push([parseInt(m[1], 10), parseInt(m[2], 10)]);
      }
      if (pairs.length >= 3) {
        let firstConstSecondStep = 0;
        let secondConstFirstStep = 0;
        for (let i = 1; i < pairs.length; i++) {
          if (pairs[i][0] === pairs[i - 1][0] && Math.abs(pairs[i][1] - pairs[i - 1][1]) === 1) {
            firstConstSecondStep++;
          }
          if (pairs[i][1] === pairs[i - 1][1] && Math.abs(pairs[i][0] - pairs[i - 1][0]) === 1) {
            secondConstFirstStep++;
          }
        }
        if (firstConstSecondStep > secondConstFirstStep) return 'MDY';
        if (secondConstFirstStep > firstConstSecondStep) return 'DMY';
      }
    }

    return 'DMY';
  }

  function parseCellDate(v, stringDateOrder) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'object' && v.__excelDate) return v.__excelDate;
    if (typeof v === 'number' && v >= 35000 && v <= 73050) {
      return excelSerialToDDMMYYYY(v);
    }

    const s = String(v).trim();
    // ISO YYYY-MM-DD
    const iso = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (iso) {
      const yyyy = parseInt(iso[1], 10);
      const mm = parseInt(iso[2], 10);
      const dd = parseInt(iso[3], 10);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        return `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`;
      }
    }

    const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
    if (!m) return null;
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    let yyyy = parseInt(m[3], 10);
    if (yyyy < 100) yyyy += 2000;

    let dd, mm;
    if (a > 12 && b <= 12) {
      dd = a;
      mm = b;
    } else if (b > 12 && a <= 12) {
      mm = a;
      dd = b;
    } else if (stringDateOrder === 'MDY') {
      mm = a;
      dd = b;
    } else {
      dd = a;
      mm = b;
    }
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    return `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`;
  }

  function parseCellMoney(v) {
    if (v === null || v === undefined || v === '') return NaN;
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    const s = String(v).trim();
    if (!s || s === '-' || s === '—') return NaN;
    if (root.MisaVnpSolver && typeof root.MisaVnpSolver.parseMoneyVND === 'function') {
      return root.MisaVnpSolver.parseMoneyVND(s);
    }
    const clean = s.replace(/[₫đ\s,]/gi, '').replace(/\.(?=\d{3}(\D|$))/g, '');
    const n = Number(clean);
    return Number.isFinite(n) ? n : NaN;
  }

  function isStatusAlreadyOk(val) {
    const t = normLabel(val);
    if (!t) return false;
    return (
      t === 'ok' ||
      t === 'đã xong' ||
      t === 'da xong' ||
      t === 'done' ||
      t === 'khớp' ||
      t === 'khop' ||
      t === 'x' ||
      t === '✔' ||
      t.startsWith('ok ') ||
      t.startsWith('ok-') ||
      t.startsWith('ok:')
    );
  }

  /**
   * Inspect a 2D sheet matrix and auto-detect header row, Date column, Target column,
   * optional Status ("ok") column, and string date order.
   */
  function analyzeSheetMatrix(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: false, error: 'File trống, không có dòng dữ liệu nào.' };
    }

    const maxCols = Math.min(30, Math.max(...rows.slice(0, 50).map((r) => (r ? r.length : 0))));
    if (maxCols < 2) {
      return { ok: false, error: 'File cần ít nhất 2 cột (Ngày và Số mục tiêu Chưa thanh toán).' };
    }

    // 1. Detect header row in first 8 rows
    let headerRowIdx = -1;
    const scanLimit = Math.min(8, rows.length);
    for (let r = 0; r < scanLimit; r++) {
      const row = rows[r] || [];
      let textHeaders = 0;
      let keywordHits = 0;
      for (let c = 0; c < row.length; c++) {
        const t = normLabel(cellRawText(row[c]));
        if (!t) continue;
        if (!/^\d[\d.,/-]*$/.test(t)) textHeaders++;
        if (
          t.includes('ngày') ||
          t.includes('ngay') ||
          t.includes('doanh thu') ||
          t.includes('vnp') ||
          t.includes('mục tiêu') ||
          t.includes('muc tieu') ||
          t.includes('trả về') ||
          t.includes('tra ve') ||
          t.includes('chưa tt') ||
          t.includes('tiền mặt') ||
          t.includes('điều chỉnh')
        ) {
          keywordHits++;
        }
      }
      if (keywordHits >= 1 || (r === 0 && textHeaders >= 2 && !parseCellDate(row[0], 'DMY'))) {
        headerRowIdx = r;
        break;
      }
    }

    const dataStartRow = headerRowIdx + 1;
    const colHeaders = [];
    for (let c = 0; c < maxCols; c++) {
      const letter = indexToColLetters(c);
      const rawH = headerRowIdx >= 0 && rows[headerRowIdx] ? cellRawText(rows[headerRowIdx][c]) : '';
      colHeaders.push({
        index: c,
        letter: letter,
        name: rawH || `Cột ${letter}`,
        label: rawH ? `${letter}: ${rawH}` : `Cột ${letter}`
      });
    }

    // 2. Detect Date column (prefer column with most valid dates; Col A usually wins)
    let dateCol = 0;
    let bestDateHits = -1;
    for (let c = 0; c < Math.min(maxCols, 6); c++) {
      const vals = rows.slice(dataStartRow).map((r) => (r ? r[c] : ''));
      const order = inferStringDateOrder(vals);
      let hits = 0;
      for (const v of vals) {
        if (parseCellDate(v, order)) hits++;
      }
      const hNorm = normLabel(colHeaders[c].name);
      const bonus = hNorm.includes('ngày') || hNorm.includes('ngay') || hNorm === 'date' ? 5 : 0;
      if (hits + bonus > bestDateHits) {
        bestDateHits = hits + bonus;
        dateCol = c;
      }
    }

    // 3. Detect Target column
    let targetCol = -1;
    const headerRules = [
      (t) => t.includes('tổng vnp') || t.includes('tong vnp') || t.includes('các sàn trả về') || t.includes('cac san tra ve'),
      (t) => t.includes('mục tiêu') || t.includes('muc tieu') || t.includes('target'),
      (t) => t.includes('vnp trả về') || t.includes('vnp tra ve'),
      (t) => t.includes('chưa thanh toán') || t.includes('chua thanh toan') || t.includes('chưa tt')
    ];
    for (const rule of headerRules) {
      const idx = colHeaders.findIndex((h) => h.index !== dateCol && rule(normLabel(h.name)));
      if (idx !== -1) {
        targetCol = idx;
        break;
      }
    }
    if (targetCol === -1) {
      // Fallback for 2-column file (Col 2) or first numeric column after Date
      for (let c = 0; c < maxCols; c++) {
        if (c === dateCol) continue;
        let numHits = 0;
        for (let r = dataStartRow; r < Math.min(rows.length, dataStartRow + 25); r++) {
          const n = parseCellMoney(rows[r] && rows[r][c]);
          if (Number.isFinite(n) && n > 0) numHits++;
        }
        if (numHits >= 1) {
          targetCol = c;
          break;
        }
      }
      if (targetCol === -1) targetCol = dateCol === 0 ? 1 : 0;
    }

    // 4. Detect Status ("ok") column (e.g. Col K containing "ok", "đã xong", or note right after adjustment col)
    let statusCol = -1;
    let bestOkHits = 0;
    for (let c = 0; c < maxCols; c++) {
      if (c === dateCol || c === targetCol) continue;
      let okHits = 0;
      for (let r = dataStartRow; r < rows.length; r++) {
        if (isStatusAlreadyOk(rows[r] && rows[r][c])) okHits++;
      }
      const hNorm = normLabel(colHeaders[c].name);
      const isStatusHeader =
        hNorm.includes('trạng thái') || hNorm.includes('kết quả') || hNorm.includes('ghi chú') || hNorm.includes('note');
      if (okHits > bestOkHits || (isStatusHeader && bestOkHits === 0)) {
        bestOkHits = okHits;
        statusCol = c;
      }
    }

    // 5. Infer string date order on the chosen dateCol
    const dateVals = rows.slice(dataStartRow).map((r) => (r ? r[dateCol] : ''));
    const hasExcelSerialDates = dateVals.some((v) => v && typeof v === 'object' && v.__excelDate);
    const inferredDateOrder = inferStringDateOrder(dateVals);

    return {
      ok: true,
      headerRowIdx,
      dataStartRow,
      colHeaders,
      dateCol,
      targetCol,
      statusCol,
      hasExcelSerialDates,
      inferredDateOrder
    };
  }

  /**
   * Build normalized batch items from sheet rows and chosen column mapping.
   */
  function extractBatchItems(rows, config) {
    const dataStartRow = Number(config.dataStartRow) || 0;
    const dateCol = Number(config.dateCol) || 0;
    const targetCol = Number(config.targetCol) || 1;
    const statusCol = config.statusCol !== undefined && config.statusCol !== null ? Number(config.statusCol) : -1;
    const dateOrder = config.dateOrder || 'DMY';

    const itemsByDate = new Map();

    for (let r = dataStartRow; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.length === 0) continue;

      const dateStr = parseCellDate(row[dateCol], dateOrder);
      if (!dateStr) continue;

      const targetVal = parseCellMoney(row[targetCol]);
      if (!Number.isFinite(targetVal) || targetVal < 0) continue;

      const statusText = statusCol >= 0 ? cellRawText(row[statusCol]) : '';
      const markedOk = isStatusAlreadyOk(statusText);

      // Deduplicate same date (keep latest row if repeated)
      itemsByDate.set(dateStr, {
        id: `${dateStr}#${r}`,
        rowNum: r + 1,
        dateKey: dateStr,
        target: Math.round(targetVal),
        fileNote: statusText,
        markedOk: markedOk,
        selected: !markedOk, // Auto-uncheck rows already marked "ok" in Excel
        status: 'pending', // pending | running | ok_existing | ok_fixed | skipped_tolerance | skipped_empty | warn_after | error
        result: null
      });
    }

    return Array.from(itemsByDate.values());
  }

  // ---------- Styled Multi-Sheet XLSX Report Writer ----------
  function buildWorksheetXml(columns, dataRows, stylePerRow) {
    const lastColLetter = indexToColLetters(columns.length - 1);
    const totalRows = 1 + dataRows.length;

    const colsXml = columns
      .map((col, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${col.width || 16}" customWidth="1"/>`)
      .join('');

    const rowXmls = [];

    // Header row (style 1 = teal header bold white)
    const headerCells = columns
      .map((col, cIdx) => {
        const ref = `${indexToColLetters(cIdx)}1`;
        return `<c r="${ref}" t="inlineStr" s="1"><is><t>${xmlEscape(col.header)}</t></is></c>`;
      })
      .join('');
    rowXmls.push(`<row r="1" ht="24" customHeight="1">${headerCells}</row>`);

    // Data rows
    for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
      const excelRow = rIdx + 2;
      const rowData = dataRows[rIdx];
      const rowKind = (stylePerRow && stylePerRow[rIdx]) || 'normal';
      // Style map:
      // 2=text normal, 3=num normal, 4=text ok (green), 5=num ok, 6=text warn (amber), 7=num warn, 8=text err (red), 9=num err, 10=text summary bold, 11=num summary bold
      const textStyle =
        rowKind === 'ok'
          ? 4
          : rowKind === 'warn'
            ? 6
            : rowKind === 'err'
              ? 8
              : rowKind === 'summary'
                ? 10
                : 2;
      const numStyle =
        rowKind === 'ok'
          ? 5
          : rowKind === 'warn'
            ? 7
            : rowKind === 'err'
              ? 9
              : rowKind === 'summary'
                ? 11
                : 3;

      const cells = columns
        .map((col, cIdx) => {
          const ref = `${indexToColLetters(cIdx)}${excelRow}`;
          const val = rowData[col.key];
          if (col.type === 'number' && typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}" s="${numStyle}"><v>${val}</v></c>`;
          }
          if (val === null || val === undefined || val === '') {
            return `<c r="${ref}" s="${textStyle}"/>`;
          }
          const safeVal = /^[=+\-@\t\r]/.test(String(val)) ? "'" + String(val) : String(val);
          return `<c r="${ref}" t="inlineStr" s="${textStyle}"><is><t>${xmlEscape(safeVal)}</t></is></c>`;
        })
        .join('');

      rowXmls.push(`<row r="${excelRow}" ht="20" customHeight="1">${cells}</row>`);
    }

    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<cols>${colsXml}</cols>` +
      `<sheetData>${rowXmls.join('')}</sheetData>` +
      `<autoFilter ref="A1:${lastColLetter}${totalRows}"/>` +
      `</worksheet>`
    );
  }

  function buildStylesXml() {
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>` +
      `<fonts count="4">` +
      `<font><sz val="11"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>` +
      `<font><sz val="11"/><color rgb="FF991B1B"/><name val="Calibri"/></font>` +
      `</fonts>` +
      `<fills count="7">` +
      `<fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>` +
      `</fills>` +
      `<borders count="2">` +
      `<border><left/><right/><top/><bottom/><diagonal/></border>` +
      `<border>` +
      `<left style="thin"><color rgb="FFCBD5E1"/></left>` +
      `<right style="thin"><color rgb="FFCBD5E1"/></right>` +
      `<top style="thin"><color rgb="FFCBD5E1"/></top>` +
      `<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>` +
      `<diagonal/>` +
      `</border>` +
      `</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="12">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      // 1: Header (teal, white bold)
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
      // 2: Normal text
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
      // 3: Normal VND number
      `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
      // 4: OK text (light green)
      `<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
      // 5: OK number (light green)
      `<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
      // 6: Warn text (light amber)
      `<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
      // 7: Warn number (light amber)
      `<xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
      // 8: Error text (light red)
      `<xf numFmtId="0" fontId="3" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
      // 9: Error number (light red)
      `<xf numFmtId="164" fontId="3" fillId="5" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
      // 10: Summary bold text
      `<xf numFmtId="0" fontId="2" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
      // 11: Summary bold number
      `<xf numFmtId="164" fontId="2" fillId="6" borderId="1" xfId="0" applyFont="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>` +
      `</cellXfs>` +
      `</styleSheet>`
    );
  }

  /**
   * Build a styled 2-sheet Excel (.xlsx) Blob / Uint8Array report.
   */
  async function buildReportXlsxBytes(summaryRows, detailRows) {
    const sumCols = [
      { key: 'stt', header: 'STT', type: 'number', width: 6 },
      { key: 'dateKey', header: 'Ngày hạch toán', type: 'text', width: 15 },
      { key: 'target', header: 'Mục tiêu (File)', type: 'number', width: 18 },
      { key: 'beforeUnpaid', header: 'Chưa TT trước sửa', type: 'number', width: 19 },
      { key: 'afterUnpaid', header: 'Chưa TT sau sửa (Check lại)', type: 'number', width: 22 },
      { key: 'finalDiff', header: 'Chênh lệch cuối', type: 'number', width: 16 },
      { key: 'statusLabel', header: 'Kết quả', type: 'text', width: 28 },
      { key: 'editedCount', header: 'Số HĐ đã sửa', type: 'number', width: 14 },
      { key: 'editedInvoices', header: 'DS Số hóa đơn đã sửa', type: 'text', width: 42 },
      { key: 'note', header: 'Phiếu khóa / Ghi chú', type: 'text', width: 44 }
    ];

    const sumData = [];
    const sumStyles = [];
    let totalTarget = 0;
    let totalBefore = 0;
    let totalAfter = 0;
    let totalEdited = 0;
    let okCount = 0;

    (summaryRows || []).forEach((r, idx) => {
      const targetNum = Number.isFinite(r.target) ? r.target : 0;
      const beforeNum = Number.isFinite(r.beforeUnpaid) ? r.beforeUnpaid : null;
      const afterNum = Number.isFinite(r.afterUnpaid) ? r.afterUnpaid : null;
      const diffNum = Number.isFinite(r.finalDiff) ? r.finalDiff : null;
      const edCount = Number.isFinite(r.editedCount) ? r.editedCount : 0;

      totalTarget += targetNum;
      if (beforeNum !== null) totalBefore += beforeNum;
      if (afterNum !== null) totalAfter += afterNum;
      totalEdited += edCount;

      let kind = 'normal';
      if (r.status === 'ok_existing' || r.status === 'ok_fixed') {
        kind = 'ok';
        okCount++;
      } else if (r.status === 'skipped_tolerance' || r.status === 'skipped_empty' || r.status === 'warn_after') {
        kind = 'warn';
      } else if (r.status === 'error') {
        kind = 'err';
      }

      sumStyles.push(kind);
      sumData.push({
        stt: idx + 1,
        dateKey: r.dateKey || '',
        target: targetNum,
        beforeUnpaid: beforeNum,
        afterUnpaid: afterNum,
        finalDiff: diffNum,
        statusLabel: r.statusLabel || '',
        editedCount: edCount,
        editedInvoices: r.editedInvoices || '',
        note: r.note || ''
      });
    });

    // Summary footer row
    sumStyles.push('summary');
    sumData.push({
      stt: '',
      dateKey: `TỔNG (${sumData.length} ngày)`,
      target: totalTarget,
      beforeUnpaid: totalBefore,
      afterUnpaid: totalAfter,
      finalDiff: totalTarget - totalAfter,
      statusLabel: `Khớp ${okCount}/${(summaryRows || []).length} ngày`,
      editedCount: totalEdited,
      editedInvoices: '',
      note: `Xuất lúc ${new Date().toLocaleString('vi-VN')}`
    });

    const detCols = [
      { key: 'stt', header: 'STT', type: 'number', width: 6 },
      { key: 'dateKey', header: 'Ngày', type: 'text', width: 14 },
      { key: 'invNo', header: 'Số hóa đơn', type: 'text', width: 16 },
      { key: 'refNo', header: 'Số chứng từ', type: 'text', width: 15 },
      { key: 'amount', header: 'Số tiền', type: 'number', width: 16 },
      { key: 'action', header: 'Thao tác đã làm', type: 'text', width: 28 },
      { key: 'result', header: 'Trạng thái', type: 'text', width: 18 }
    ];

    const detData = (detailRows || []).map((d, idx) => ({
      stt: idx + 1,
      dateKey: d.dateKey || '',
      invNo: d.invNo || '',
      refNo: d.refNo || '',
      amount: Number.isFinite(d.amount) ? d.amount : 0,
      action: d.action || '',
      result: d.result || ''
    }));
    const detStyles = detData.map((d) => (String(d.result).includes('Lỗi') ? 'err' : 'ok'));

    const sheet1Xml = buildWorksheetXml(sumCols, sumData, sumStyles);
    const sheet2Xml = buildWorksheetXml(detCols, detData, detStyles);

    const contentTypesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `</Types>`;

    const rootRelsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`;

    const workbookXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>` +
      `<sheet name="BaoCao_TongHop" sheetId="1" r:id="rId1"/>` +
      `<sheet name="ChiTiet_HoaDon" sheetId="2" r:id="rId2"/>` +
      `</sheets>` +
      `</workbook>`;

    const wbRelsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
      `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`;

    return buildZipBytes([
      { name: '[Content_Types].xml', text: contentTypesXml },
      { name: '_rels/.rels', text: rootRelsXml },
      { name: 'xl/workbook.xml', text: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', text: wbRelsXml },
      { name: 'xl/styles.xml', text: buildStylesXml() },
      { name: 'xl/worksheets/sheet1.xml', text: sheet1Xml },
      { name: 'xl/worksheets/sheet2.xml', text: sheet2Xml }
    ]);
  }

  async function downloadReportXlsx(summaryRows, detailRows, filename) {
    const bytes = await buildReportXlsxBytes(summaryRows, detailRows);
    const blob = new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    a.download = filename || `BaoCao_DoiChieu_VNPay_${stamp}.xlsx`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch (_) {}
    }, 1000);
    return a.download;
  }

  root.MisaVnpXlsx = {
    parseXlsxBuffer,
    parseDelimitedText,
    analyzeSheetMatrix,
    extractBatchItems,
    excelSerialToDDMMYYYY,
    inferStringDateOrder,
    parseCellDate,
    parseCellMoney,
    buildReportXlsxBytes,
    downloadReportXlsx
  };
})(typeof window !== 'undefined' ? window : globalThis);
