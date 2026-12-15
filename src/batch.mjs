import { open, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { publicUrl, readPublicUrl } from './network.mjs';

export function pageLimit(value = 10) {
  if (!/^(?:[1-9]\d?|100)$/.test(String(value))) throw new Error('Укажите целое число от 1 до 100 для --max-pages');
  return Number(value);
}

export async function readLocal(file, limit = 2 * 1024 * 1024) {
  if (!(await stat(file)).isFile()) throw new Error('Ожидался обычный файл');
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error('Ожидался обычный файл в пределах допустимого размера');
    const data = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error('Файл изменился во время чтения');
    return data.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

async function childFile(parent, location, root) {
  if (!/^[\w.-]+(?:\/[\w.-]+)*\.xml$/i.test(location) || location.split('/').includes('..')) {
    throw new Error('В индексе укажите относительный путь к XML внутри каталога карты');
  }
  const file = await realpath(resolve(dirname(parent), location));
  const rel = relative(root, file);
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || !/\.xml$/i.test(file)) {
    throw new Error('Карта находится вне исходного каталога');
  }
  return file;
}

function decodeXml(text) {
  return text.replace(/&(?:#(\d+)|#x([\da-fA-F]+)|(amp|quot|apos|gt|lt));|&/g, (entity, decimal, hex, name) => {
    if (name) return { amp: '&', quot: '"', apos: "'", gt: '>', lt: '<' }[name];
    const n = decimal ? Number(decimal) : parseInt(hex, 16);
    if (!(n >= 32 && n <= 0x10ffff) || (n >= 0xd800 && n <= 0xdfff) || n === 0xfffe || n === 0xffff) {
      throw new Error('Недопустимая XML-сущность в карте сайта');
    }
    return String.fromCodePoint(n);
  });
}

// Read only direct sitemap/url loc elements. Extension metadata such as
// image:loc must never add fetch targets. No DTDs or external entities.
export function parseSitemap(xml) {
  const malformed = () => { throw new Error('Некорректный XML карты сайта'); };
  const tags = [];
  const locations = [];
  let root, entry, loc, text, found;
  const token = /<\?xml(?:-stylesheet)?\s+[^?]*\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<([\w.:-]+)(?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*\s*(\/?)>|<\/([\w.:-]+)\s*>|[^<]+/y;
  let pos = 0;
  while (pos < xml.length) {
    token.lastIndex = pos;
    const match = token.exec(xml);
    if (!match) malformed();
    pos = token.lastIndex;
    const [part, open, selfClosing, close] = match;
    if (part.startsWith('<!--')) continue;
    if (part.startsWith('<?xml')) {
      if (root) malformed();
      continue;
    }
    if (open) {
      if (tags.length >= 32 || text !== undefined) malformed();
      if (!tags.length) {
        if (root || !/^(?:[\w.-]+:)?(?:urlset|sitemapindex)$/.test(open)) malformed();
        root = open;
        const prefix = root.slice(0, root.lastIndexOf(':') + 1);
        entry = prefix + (root.endsWith('urlset') ? 'url' : 'sitemap');
        loc = prefix + 'loc';
      } else if (tags.length === 1) {
        if (open !== entry) malformed();
        found = false;
      } else if (tags.length === 2 && open === loc) {
        if (found) malformed();
        text = '';
      }
      tags.push(open);
      if (!selfClosing) continue;
    }
    if (close || selfClosing) {
      if (tags.pop() !== (close || open)) malformed();
      if (text !== undefined) {
        const value = text.trim();
        if (!value || value.length > 8192 || /[\u0000-\u001f]/.test(value)) malformed();
        locations.push(value);
        found = true;
        text = undefined;
      }
      if (tags.length === 1 && !found) malformed();
      continue;
    }
    const value = part.startsWith('<![CDATA[') ? part.slice(9, -3) : decodeXml(part);
    if (text !== undefined) text += value;
    else if (tags.length < 3 && value.trim()) malformed();
  }
  if (tags.length || !root) malformed();
  if (!locations.length) throw new Error('Карта сайта пуста');
  return { index: root.endsWith('sitemapindex'), locations };
}

export async function readLogo(file) {
  if (!file) return '';
  if (/^(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(file) && !/^[a-z]:[\\/]/i.test(file)) {
    throw new Error('Для --brand-logo укажите локальный файл PNG или JPEG');
  }
  const bytes = await readLocal(file, 512 * 1024);
  const png = bytes.length >= 45 && bytes.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452'
    && bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082';
  const jpeg = bytes.length > 12 && bytes.subarray(0, 3).toString('hex') === 'ffd8ff' && bytes.readUInt16BE(bytes.length - 2) === 0xffd9;
  if (!png && !jpeg) throw new Error('Для --brand-logo нужен PNG или JPEG');
  return 'data:image/' + (png ? 'png' : 'jpeg') + ';base64,' + bytes.toString('base64');
}

export async function collectUrls({
  urls = [], urlsFile, sitemap, maxPages, allowPrivate = false, timeoutMs,
}, read = readPublicUrl) {
  const limit = pageLimit(maxPages);
  const pages = new Set();
  const maps = new Set();
  const inputs = [];
  let directory;
  let truncated = false;
  const normalize = (value, base) => {
    if (value.length > 8192) throw new Error('Слишком длинный URL');
    const url = publicUrl(value, base, allowPrivate);
    url.hash = '';
    return url.href;
  };
  const full = () => {
    if (pages.size < limit) return false;
    truncated = true;
    return true;
  };

  async function visit(input, depth) {
    const remote = /^https?:\/\//i.test(input);
    const key = remote ? normalize(input) : await realpath(input);
    if (maps.has(key)) return;
    if (maps.size >= 16 || depth > 3) throw new Error('Превышен лимит вложенности или числа карт');
    maps.add(key);
    let data, base;
    if (remote) {
      const result = await read(key, { sitemap: true, timeoutMs, allowPrivate });
      data = result.data;
      base = result.url;
    } else {
      directory ??= dirname(key);
      inputs.push(key);
      data = await readLocal(key);
    }
    const { index, locations } = parseSitemap(new TextDecoder('utf-8', { fatal: true }).decode(data));
    for (const loc of locations) {
      if (full()) break;
      if (!index) pages.add(normalize(loc, base));
      else if (remote || /^https?:\/\//i.test(loc)) await visit(normalize(loc, base), depth + 1);
      else await visit(await childFile(key, loc, directory), depth + 1);
    }
  }

  for (const url of urls) {
    if (full()) break;
    pages.add(normalize(url));
  }
  if (urlsFile) {
    if (/^[/\\]{2}/.test(urlsFile)) throw new Error('Для --urls нужен локальный файл');
    inputs.push(urlsFile);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await readLocal(urlsFile));
    for (const line of text.split(/\r?\n/)) {
      const value = line.trim();
      if (!value || value.startsWith('#')) continue;
      if (full()) break;
      pages.add(normalize(value));
    }
  }
  if (sitemap && !full()) {
    if (/^[/\\]{2}/.test(sitemap) || /^[a-z][\w+.-]*:/i.test(sitemap) && !/^(?:https?:\/\/|[a-z]:[\\/])/i.test(sitemap)) {
      throw new Error('Неподдерживаемый источник карты сайта');
    }
    await visit(sitemap, 0);
  }
  if (!pages.size) throw new Error('Нет страниц для проверки');
  return { urls: [...pages], truncated, inputs };
}
