/**
 * Zero-dependency image metadata & integrity inspector:
 * - SHA-256 digest (Web Crypto API)
 * - JPEG EXIF IFD0/ExifIFD parser (Make, Model, Software, DateTime, etc.)
 * - PNG chunk parser (IHDR, tEXt, iTXt, tIME, pHYs, iCCP)
 */

const EXIF_TAGS = {
  0x010f: 'Make',
  0x0110: 'Model',
  0x0112: 'Orientation',
  0x0131: 'Software',
  0x0132: 'DateTime',
  0x013b: 'Artist',
  0x8298: 'Copyright',
  0x829a: 'ExposureTime',
  0x829d: 'FNumber',
  0x8827: 'ISO',
  0x9003: 'DateTimeOriginal',
  0x920a: 'FocalLength',
  0xa001: 'ColorSpace',
};

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readAscii(view, start, len) {
  let out = '';
  const end = Math.min(view.byteLength, start + len);
  for (let i = start; i < end; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) out += String.fromCharCode(ch);
  }
  return out.trim();
}

function parseIfd(view, tiffStart, ifdOffset, little, tags) {
  const base = tiffStart + ifdOffset;
  if (base + 2 > view.byteLength) return null;
  const count = view.getUint16(base, little);
  let exifSubOffset = null;

  for (let i = 0; i < count; i++) {
    const entry = base + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, little);
    const type = view.getUint16(entry + 2, little);
    const num = view.getUint32(entry + 4, little);
    const valOff = view.getUint32(entry + 8, little);

    if (tag === 0x8769) {
      exifSubOffset = valOff;
      continue;
    }

    const name = EXIF_TAGS[tag];
    if (!name) continue;

    if (type === 2) {
      const strPos = num <= 4 ? entry + 8 : tiffStart + valOff;
      const val = readAscii(view, strPos, num);
      if (val) tags[name] = val;
    } else if (type === 3) {
      tags[name] = String(view.getUint16(entry + 8, little));
    } else if (type === 4) {
      tags[name] = String(valOff);
    } else if (type === 5 && tiffStart + valOff + 8 <= view.byteLength) {
      const n = view.getUint32(tiffStart + valOff, little);
      const d = view.getUint32(tiffStart + valOff + 4, little);
      if (d) {
        if (tag === 0x829a && n < d) tags[name] = `${n}/${d} s`;
        else if (tag === 0x829d) tags[name] = `f/${(n / d).toFixed(1)}`;
        else if (tag === 0x920a) tags[name] = `${(n / d).toFixed(1)} mm`;
        else tags[name] = (n / d).toFixed(2);
      }
    }
  }
  return exifSubOffset;
}

function parseJpegExif(buffer) {
  const view = new DataView(buffer);
  const tags = {};
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) return tags;
  let off = 2;
  while (off + 4 < view.byteLength) {
    const marker = view.getUint16(off, false);
    if (marker === 0xffda || marker === 0xffd9) break;
    const len = view.getUint16(off + 2, false);
    if (marker === 0xffe1 && len >= 14) {
      const header = readAscii(view, off + 4, 4);
      if (header === 'Exif') {
        const tiffStart = off + 10;
        const endian = view.getUint16(tiffStart, false);
        const little = endian === 0x4949;
        if (endian === 0x4949 || endian === 0x4d4d) {
          const ifd0 = view.getUint32(tiffStart + 4, little);
          const sub = parseIfd(view, tiffStart, ifd0, little, tags);
          if (sub) parseIfd(view, tiffStart, sub, little, tags);
        }
        break;
      }
    }
    off += 2 + len;
  }
  return tags;
}

function parsePngChunks(buffer) {
  const view = new DataView(buffer);
  const tags = {};
  const chunks = [];
  if (view.byteLength < 8 || view.getUint32(0, false) !== 0x89504e47) return { tags, chunks };

  let off = 8;
  while (off + 12 <= view.byteLength) {
    const len = view.getUint32(off, false);
    const type = readAscii(view, off + 4, 4);
    chunks.push(type);
    const dataStart = off + 8;

    if (type === 'IHDR' && len >= 13) {
      const bitDepth = view.getUint8(dataStart + 8);
      const colorType = view.getUint8(dataStart + 9);
      const map = { 0: 'Grayscale', 2: 'RGB', 3: 'Indexed', 4: 'Gray+Alpha', 6: 'RGBA' };
      tags['ColorType'] = `${map[colorType] ?? colorType} (${bitDepth}-bit)`;
    } else if (type === 'tEXt' && len > 2) {
      const raw = new Uint8Array(buffer, dataStart, Math.min(len, 256));
      const sep = raw.indexOf(0);
      if (sep > 0) {
        const key = new TextDecoder('latin1').decode(raw.slice(0, sep));
        const val = new TextDecoder('latin1').decode(raw.slice(sep + 1));
        tags[`PNG:${key}`] = val.slice(0, 80);
      }
    } else if (type === 'iCCP') {
      tags['ColorProfile'] = 'Embedded ICC';
    } else if (type === 'tIME' && len === 7) {
      const y = view.getUint16(dataStart, false);
      const m = String(view.getUint8(dataStart + 2)).padStart(2, '0');
      const d = String(view.getUint8(dataStart + 3)).padStart(2, '0');
      tags['PNG:Modified'] = `${y}-${m}-${d}`;
    }

    off += 12 + len;
    if (type === 'IEND') break;
  }
  return { tags, chunks };
}

export async function inspectMetadata(file, buffer, img) {
  const hash = await sha256Hex(buffer);
  const mime = file.type || 'unknown';
  let tags = {};
  let formatNote = '';
  const flags = [];

  if (mime.includes('jpeg') || mime.includes('jpg')) {
    tags = parseJpegExif(buffer);
    if (Object.keys(tags).length === 0) {
      flags.push({ level: 'warn', text: 'No EXIF metadata (stripped or synthetic)' });
    } else if (tags.Software) {
      flags.push({ level: 'warn', text: `Edited/saved with: ${tags.Software}` });
    } else {
      flags.push({ level: 'ok', text: 'Camera EXIF tags present' });
    }
  } else if (mime.includes('png')) {
    const res = parsePngChunks(buffer);
    tags = res.tags;
    formatNote = `${res.chunks.length} chunks (${[...new Set(res.chunks)].slice(0, 6).join(', ')})`;
    if (Object.keys(tags).some((k) => k.toLowerCase().includes('software') || k.toLowerCase().includes('comment'))) {
      flags.push({ level: 'warn', text: 'Software/comment PNG text chunk detected' });
    } else {
      flags.push({ level: 'ok', text: 'Clean PNG container structure' });
    }
  } else {
    flags.push({ level: 'info', text: `Limited container parser for ${mime}` });
  }

  return {
    name: file.name,
    type: mime,
    sizeBytes: buffer.byteLength,
    width: img.naturalWidth,
    height: img.naturalHeight,
    megapixels: ((img.naturalWidth * img.naturalHeight) / 1e6).toFixed(2),
    sha256: hash,
    formatNote,
    tags,
    flags,
  };
}
