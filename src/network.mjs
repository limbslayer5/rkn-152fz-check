import { lookup } from 'node:dns/promises';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import net from 'node:net';

export const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

const DENIED_NETS = new net.BlockList();
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '168.63.129.16/32',
  '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.31.196.0/24',
  '192.52.193.0/24', '192.88.99.0/24', '192.168.0.0/16', '192.175.48.0/24',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '::/128', '::1/128', 'fc00::/7', 'fe80::/10', 'ff00::/8',
  '64:ff9b::/96', '100::/64', '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20', '3ffe::/16',
]) {
  const [base, bits] = range.split('/');
  DENIED_NETS.addSubnet(base, Number(bits), net.isIP(base) === 4 ? 'ipv4' : 'ipv6');
}

export function isPrivateIp(ip) {
  const raw = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw || raw.includes('%')) return true;
  if (raw.startsWith('::ffff:')) {
    const v4 = raw.slice(7);
    if (net.isIPv4(v4)) return DENIED_NETS.check(v4, 'ipv4');
    return true;
  }
  if (net.isIPv4(raw)) return DENIED_NETS.check(raw, 'ipv4');
  if (net.isIPv6(raw)) return DENIED_NETS.check(raw, 'ipv6') || !/^[23][a-f0-9]{3}:/i.test(raw);
  return true;
}

export function publicUrl(rawUrl, base, allowPrivate = false) {
  let parsed;
  try {
    parsed = new URL(rawUrl, base);
  } catch {
    throw new Error('Некорректный URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('Укажите адрес HTTP(S) без данных для входа');
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (!allowPrivate && (!host || /(?:^|\.)(?:localhost|local|localdomain|internal|lan|home|arpa|onion|invalid|test)$/.test(host)
    || (net.isIP(host) && isPrivateIp(host)))) {
    throw new Error('Заблокирован локальный или служебный адрес');
  }
  return parsed;
}

async function resolveTarget(url, resolveHost, allowPrivate) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = net.isIP(host);
  if (family) return { address: host, family };
  const records = await resolveHost(host, { all: true });
  if (!Array.isArray(records) || !records.length ||
      records.some(r => !net.isIP(r?.address) || (!allowPrivate && isPrivateIp(r.address)))) {
    throw new Error('Заблокирован или некорректен адрес DNS');
  }
  const { address } = records.find(r => net.isIPv4(r.address)) ?? records[0];
  return { address, family: net.isIP(address) };
}

export async function assertSafeUrl(rawUrl, { allowPrivate = false, resolveHost = lookup } = {}) {
  const parsed = publicUrl(rawUrl, undefined, allowPrivate);
  if (!allowPrivate) await resolveTarget(parsed, resolveHost, false);
  return parsed;
}

// Pin the verified address without replacing the hostname used for TLS and Host.
// The resolver runs once per hop, including same-origin redirects.
function pinnedRequest(url, options, target, get) {
  return new Promise((resolve, reject) => {
    const { address, family } = target;
    const req = get(url, {
      ...options, family, agent: false, autoSelectFamily: false,
      lookup: (_name, _options, done) => done(null, address, family),
    }, res => {
      res.on('error', reject);
      resolve({
        status: res.statusCode,
        headers: { get: key => res.headers[key] },
        body: res,
      });
    });
    req.on('error', reject);
  });
}

async function readBody(res) {
  const sizeError = () => new Error('Размер ответа превышает лимит в 2 МиБ');
  if (Number(res.headers.get('content-length')) > MAX_HTML_BYTES) throw sizeError();
  if (!res.body?.[Symbol.asyncIterator]) {
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_HTML_BYTES) throw sizeError();
    return data;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > MAX_HTML_BYTES) throw sizeError();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export async function readPublicUrl(value, {
  resolveHost = lookup, get, fetchImpl, allowPrivate = false, timeoutMs = 15000, sitemap = false,
} = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) {
    throw new Error('Недопустимый таймаут');
  }
  let url = publicUrl(value, undefined, allowPrivate);
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Истекло время ожидания'));
      controller.abort();
    }, timeoutMs);
  });
  const timed = task => Promise.race([task, deadline]);
  const headers = {
    'user-agent': 'rkn-152fz-check/1.3.0',
    accept: sitemap ? 'application/xml,text/xml;q=0.9,*/*;q=0.1' : 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
    'accept-language': 'ru-RU,ru;q=0.9',
    'accept-encoding': 'identity',
  };
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = await timed(resolveTarget(url, resolveHost, allowPrivate));
      const options = { method: 'GET', headers, signal: controller.signal };
      const res = await timed(fetchImpl
        ? fetchImpl(url.href, { ...options, redirect: 'manual' })
        : pinnedRequest(url, options, target, get ?? (url.protocol === 'https:' ? httpsGet : httpGet)));
      try {
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location) throw new Error('Перенаправление без заголовка Location');
          url = publicUrl(location, url, allowPrivate);
          continue;
        }
        if (!Number.isInteger(res.status) || res.status < 200 || res.status >= 300) throw new Error('HTTP ' + res.status);
        if (res.status === 206 || res.headers.get('content-range')) throw new Error('Пустой или неполный ответ');
        const encoding = res.headers.get('content-encoding');
        if (!fetchImpl && encoding && encoding !== 'identity') throw new Error('Неподдерживаемое сжатие ответа');
        const contentType = res.headers.get('content-type') || '';
        const data = await timed(readBody(res));
        const length = res.headers.get('content-length');
        if (!data.length || (!encoding && length != null && Number(length) !== data.length)) {
          throw new Error('Пустой или неполный ответ');
        }
        return { url: url.href, status: res.status, data, contentType };
      } finally {
        res.body?.destroy?.();
        if (res.body?.cancel && !res.body.locked) void res.body.cancel().catch(() => {});
      }
    }
    throw new Error('Слишком много перенаправлений');
  } finally {
    clearTimeout(timer);
  }
}
