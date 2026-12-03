const path = require('node:path');
const { inflateRawSync } = require('node:zlib');

const MAX_ARCHIVE = 32 * 1024 * 1024;
const MAX_DOCUMENT = 8 * 1024 * 1024;
const INVALID = '無法讀取 Word 文件，請確認檔案為有效的 .docx。';

// Read only the main document part. Central-directory sizes also support
// archives that write a data descriptor after each compressed entry.
function documentPart(bytes) {
  if (bytes.length > MAX_ARCHIVE) throw new Error('Word 文件超過 32 MB。');
  let end = bytes.length - 22;
  const lower = Math.max(0, end - 65535);
  for (; end >= lower; end--) {
    if (bytes.readUInt32LE(end) === 0x06054b50 &&
        end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
  }
  if (end < lower) throw new Error(INVALID);
  let entry = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < bytes.readUInt16LE(end + 10); index++) {
    if (entry + 46 > end || bytes.readUInt32LE(entry) !== 0x02014b50) throw new Error(INVALID);
    const nameEnd = entry + 46 + bytes.readUInt16LE(entry + 28);
    const next = nameEnd + bytes.readUInt16LE(entry + 30) + bytes.readUInt16LE(entry + 32);
    if (next > end) throw new Error(INVALID);
    if (bytes.toString('utf8', entry + 46, nameEnd) === 'word/document.xml') {
      const local = bytes.readUInt32LE(entry + 42);
      const size = bytes.readUInt32LE(entry + 24);
      if (size > MAX_DOCUMENT) throw new Error('Word 文件內文過大。');
      if ((bytes.readUInt16LE(entry + 8) & 1) || local + 30 > entry ||
          bytes.readUInt32LE(local) !== 0x04034b50) throw new Error(INVALID);
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const stop = start + bytes.readUInt32LE(entry + 20);
      if (stop > entry) throw new Error(INVALID);
      const compressed = bytes.subarray(start, stop);
      const method = bytes.readUInt16LE(entry + 10);
      let xml;
      if (method === 0) xml = compressed;
      else if (method === 8) xml = inflateRawSync(compressed, { maxOutputLength: MAX_DOCUMENT });
      else throw new Error(INVALID);
      if (xml.length !== size) throw new Error(INVALID);
      return xml.toString('utf8');
    }
    entry = next;
  }
  throw new Error(INVALID);
}

function decodeText(value) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (original, entity) => {
    if (entity in named) return named[entity];
    const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
  });
}

function parseWord(buffer, filename) {
  if (!(buffer instanceof Uint8Array)) throw new Error(INVALID);
  const file = path.win32.basename(String(filename || 'document.docx'));
  const xml = documentPart(Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength));
  const drafts = [];
  let group;
  let position = 0;
  let afterBlank = false;
  function finish() {
    if (!group) return;
    drafts.push({
      title: group.title,
      text: group.lines.join('\n'),
      source: file + ' · 段落 ' + group.start + '–' + group.end,
    });
    group = undefined;
  }
  for (const paragraph of xml.matchAll(/<w:p(?=[\s/>])[^>]*?\/>|<w:p(?=[\s>])[^>]*>([\s\S]*?)<\/w:p>/g)) {
    position++;
    const body = (paragraph[1] || '').replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '');
    const runs = [...body.matchAll(/<w:t(?=[\s>])[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)];
    const line = runs.map(run => run[2] ? ' ' : decodeText(run[1])).join('').trim();
    if (!line) {
      afterBlank = true;
      continue;
    }
    const heading = /<w:pStyle\b[^>]*w:val=["'](?:Heading\d*|Title|標題\d*)["']/i.test(body) ||
      /<w:outlineLvl\b/.test(body) || /^(?:project|專案|項目)\s*[:：]/i.test(line);
    if (heading || (afterBlank && !group?.heading)) finish();
    afterBlank = false;
    if (!group) group = { title: line.slice(0, 180), lines: [], start: position, heading };
    group.lines.push(line);
    group.end = position;
  }
  finish();
  if (!drafts.length) throw new Error('文件中找不到可審閱的文字段落。');
  return drafts;
}

module.exports = { parseWord };
