import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { AppHttpError } from '../../security/crypto.js';
import { WEB_TO_FRAME_LIMITS } from '../../../../../packages/editor-core/src/webToFrame/constants.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const BLOCKED_HOST_SUFFIXES = [
  '.local',
  '.localhost',
  '.internal',
  '.localdomain',
  '.home.arpa',
  '.arpa',
  '.lan',
  '.home',
];

function ipv4ToInt(ip) {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidr4(ipInt, baseStr, prefix) {
  const baseInt = ipv4ToInt(baseStr);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Return true if an IPv4 address belongs to any private, loopback, link-local,
 * CGNAT, documentation, multicast, broadcast, or reserved space.
 */
export function isRestrictedIpv4(ip) {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  return (
    inCidr4(n, '0.0.0.0', 8)          // Current network
    || inCidr4(n, '10.0.0.0', 8)       // Private RFC 1918
    || inCidr4(n, '100.64.0.0', 10)    // CGNAT RFC 6598
    || inCidr4(n, '127.0.0.0', 8)      // Loopback
    || inCidr4(n, '169.254.0.0', 16)   // Link-local & cloud metadata (169.254.169.254)
    || inCidr4(n, '172.16.0.0', 12)    // Private RFC 1918
    || inCidr4(n, '192.0.0.0', 24)     // IETF protocol assignments
    || inCidr4(n, '192.0.2.0', 24)     // TEST-NET-1
    || inCidr4(n, '192.88.99.0', 24)   // 6to4 relay anycast
    || inCidr4(n, '192.168.0.0', 16)   // Private RFC 1918
    || inCidr4(n, '198.18.0.0', 15)    // Benchmarking
    || inCidr4(n, '198.51.100.0', 24)  // TEST-NET-2
    || inCidr4(n, '203.0.113.0', 24)   // TEST-NET-3
    || inCidr4(n, '224.0.0.0', 4)      // Multicast
    || inCidr4(n, '240.0.0.0', 4)      // Reserved / Broadcast (incl. 255.255.255.255)
  );
}

/**
 * Expand compressed IPv6 text into 8 numeric 16-bit hextets.
 */
function parseIpv6Hextets(rawIp) {
  let ip = String(rawIp || '').toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);
  if (!net.isIPv6(ip)) return null;

  // Handle IPv4-embedded IPv6 suffix (e.g. ::ffff:127.0.0.1 or ::127.0.0.1)
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = ipv4ToInt(tail);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = ip.split('::');
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(':').filter(Boolean) : [];
  const right = parts[1] !== undefined ? (parts[1] ? parts[1].split(':').filter(Boolean) : []) : [];
  if (parts.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;

  const full = [
    ...left.map((h) => parseInt(h, 16)),
    ...Array(parts.length === 2 ? missing : 0).fill(0),
    ...right.map((h) => parseInt(h, 16)),
  ];
  if (full.length !== 8 || full.some((v) => !Number.isInteger(v) || v < 0 || v > 0xffff)) {
    return null;
  }
  return full;
}

/**
 * Return true if an IPv6 address is loopback, unspecified, ULA (fc00::/7),
 * link-local (fe80::/10), multicast (ff00::/8), or IPv4-mapped/compatible private IP.
 */
export function isRestrictedIpv6(ip) {
  const h = parseIpv6Hextets(ip);
  if (!h) return true;

  // :: or ::1
  const allZeroPrefix = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
  if (allZeroPrefix && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
    return true;
  }

  // IPv4-mapped ::ffff:a.b.c.d
  const isV4Mapped = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff;
  if (isV4Mapped) {
    const v4 = `${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`;
    return isRestrictedIpv4(v4);
  }
  // IPv4-compatible ::a.b.c.d
  if (allZeroPrefix && (h[6] !== 0 || h[7] > 1)) {
    const v4 = `${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`;
    return isRestrictedIpv4(v4);
  }
  // Discard/NAT64 well-known 64:ff9b::/96 -> block embedded v4 or reserve
  if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
  // Documentation 2001:db8::/32
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  // ULA fc00::/7
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  // Multicast ff00::/8
  if ((h[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isRestrictedIpAddress(ip) {
  const family = net.isIP(ip);
  if (family === 4) return isRestrictedIpv4(ip);
  if (family === 6) return isRestrictedIpv6(ip);
  return true;
}

/**
 * Resolve an asset reference (absolute, root-relative, path-relative, protocol-relative,
 * encoded, Unicode, or query-parameterized URL) strictly via the standard URL API against
 * `baseUrl` (the final post-redirect page URL). Preserves `data:` URLs as-is and rejects
 * invalid, empty, fragment-only, or non-http(s) schemes.
 */
export function resolveAssetUrl(rawRef, baseUrl) {
  if (typeof rawRef !== 'string') {
    return { ok: false, url: null, reason: 'Asset URL reference must be a string.' };
  }
  const trimmed = rawRef.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return { ok: false, url: null, reason: 'Asset URL reference is empty or fragment-only.' };
  }
  if (/^data:/i.test(trimmed)) {
    return { ok: true, url: trimmed, isDataUri: true };
  }
  if (/^(javascript|vbscript|blob|file|about|chrome|data):/i.test(trimmed)) {
    return { ok: false, url: null, reason: `Unsupported URL scheme in asset reference.` };
  }

  let parsed;
  try {
    if (typeof baseUrl === 'string' && baseUrl.trim()) {
      parsed = new URL(trimmed, baseUrl.trim());
    } else {
      parsed = new URL(trimmed);
    }
  } catch {
    return { ok: false, url: null, reason: 'Invalid URL format. Include http:// or https://.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, url: null, reason: 'Only http:// and https:// asset URLs are supported.' };
  }

  if (parsed.href.length > WEB_TO_FRAME_LIMITS.MAX_URL_LENGTH) {
    return { ok: false, url: null, reason: 'Resolved asset URL exceeds maximum allowed length.' };
  }

  return { ok: true, url: parsed.href, isDataUri: false };
}

/**
 * Validate external URL syntax, scheme, credentials, port, hostname, and resolved DNS IP addresses.
 * Note: `allowLocalTestUrls` is strictly an internal programmatic parameter for automated test fixtures
 * and must NEVER be configurable from HTTP request inputs.
 */
export async function validatePublicWebUrl(rawUrl, {
  allowLocalTestUrls = false,
  lookupFn = dns.promises.lookup,
} = {}) {
  if (typeof rawUrl !== 'string') {
    throw new AppHttpError(400, 'Please provide a website URL.', 'INVALID_URL');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > WEB_TO_FRAME_LIMITS.MAX_URL_LENGTH) {
    throw new AppHttpError(400, 'URL is empty or exceeds the maximum length limit.', 'INVALID_URL');
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppHttpError(400, 'Invalid URL format. Include http:// or https://.', 'INVALID_URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppHttpError(400, 'Only http:// and https:// website URLs are supported.', 'INVALID_URL_SCHEME');
  }

  if (parsed.username || parsed.password) {
    throw new AppHttpError(400, 'URLs containing embedded credentials are not allowed.', 'URL_CREDENTIALS_BLOCKED');
  }

  const effectivePort = parsed.port
    ? Number(parsed.port)
    : (parsed.protocol === 'https:' ? 443 : 80);

  if (!allowLocalTestUrls) {
    const standardPort = parsed.protocol === 'https:' ? 443 : 80;
    if (effectivePort !== standardPort) {
      throw new AppHttpError(
        400,
        'Non-standard ports are not allowed for Web to Frame capture.',
        'BLOCKED_URL_PORT',
      );
    }
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!hostname) {
    throw new AppHttpError(400, 'URL must include a valid hostname.', 'INVALID_URL');
  }

  if (!allowLocalTestUrls) {
    if (BLOCKED_HOSTNAMES.has(hostname) || BLOCKED_HOST_SUFFIXES.some((sfx) => hostname.endsWith(sfx))) {
      throw new AppHttpError(403, 'Local and internal hostnames cannot be captured.', 'SSRF_BLOCKED_HOST');
    }

    const ipFamily = net.isIP(hostname);
    if (ipFamily) {
      if (isRestrictedIpAddress(hostname)) {
        throw new AppHttpError(403, 'Private, loopback, and reserved IP addresses cannot be captured.', 'SSRF_BLOCKED_IP');
      }
      return {
        normalizedUrl: parsed.toString(),
        parsed,
        hostname,
        port: effectivePort,
        pinnedAddress: { address: hostname, family: ipFamily },
      };
    }

    // Reject single-label hostnames (e.g. "redis", "db", "metadata") or integer IP encodings
    if (!hostname.includes('.') || /^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
      throw new AppHttpError(403, 'Single-label or non-public hostnames cannot be captured.', 'SSRF_BLOCKED_HOST');
    }

    let records;
    try {
      records = await lookupFn(hostname, { all: true, verbatim: true });
    } catch {
      throw new AppHttpError(422, `Could not resolve hostname "${hostname}".`, 'DNS_RESOLUTION_FAILED');
    }

    if (!Array.isArray(records) || records.length === 0) {
      throw new AppHttpError(422, `Hostname "${hostname}" did not resolve to any IP address.`, 'DNS_RESOLUTION_FAILED');
    }

    for (const rec of records) {
      if (!rec?.address || isRestrictedIpAddress(rec.address)) {
        throw new AppHttpError(
          403,
          `Target host "${hostname}" resolved to a restricted network address and was blocked.`,
          'SSRF_BLOCKED_RESOLVED_IP',
        );
      }
    }

    return {
      normalizedUrl: parsed.toString(),
      parsed,
      hostname,
      port: effectivePort,
      pinnedAddress: {
        address: records[0].address,
        family: records[0].family || net.isIP(records[0].address) || 4,
      },
    };
  }

  // Test fixture mode (internal only)
  const testFamily = net.isIP(hostname) || 4;
  return {
    normalizedUrl: parsed.toString(),
    parsed,
    hostname,
    port: effectivePort,
    pinnedAddress: net.isIP(hostname)
      ? { address: hostname, family: testFamily }
      : { address: '127.0.0.1', family: 4 },
  };
}

/**
 * Fetch binary resource safely with SSRF validation, IP-pinned DNS lookup (prevents DNS rebinding),
 * redirect re-validation (max MAX_REDIRECTS), strict timeout, and streaming byte size cap.
 */
export async function fetchSafelyWithLimits(rawUrl, {
  allowLocalTestUrls = false,
  maxBytes = WEB_TO_FRAME_LIMITS.MAX_SINGLE_ASSET_BYTES,
  timeoutMs = WEB_TO_FRAME_LIMITS.ASSET_FETCH_TIMEOUT_MS,
  maxRedirects = WEB_TO_FRAME_LIMITS.MAX_REDIRECTS,
  accept = '*/*',
  userAgent = 'HF-Studio-WebToFrame/1.0',
  lookupFn = dns.promises.lookup,
} = {}) {
  let currentUrl = rawUrl;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const validated = await validatePublicWebUrl(currentUrl, { allowLocalTestUrls, lookupFn });
    const parsed = validated.parsed;
    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;

    const pinnedLookup = (_hostname, options, cb) => {
      const fn = typeof options === 'function' ? options : cb;
      if (options && typeof options === 'object' && options.all) {
        fn(null, [{ address: validated.pinnedAddress.address, family: validated.pinnedAddress.family }]);
        return;
      }
      fn(null, validated.pinnedAddress.address, validated.pinnedAddress.family);
    };

    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const req = transport.request({
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: validated.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        lookup: pinnedLookup,
        servername: net.isIP(parsed.hostname) ? undefined : parsed.hostname,
        headers: {
          Accept: accept,
          'User-Agent': userAgent,
        },
        timeout: timeoutMs,
      }, (res) => {
        const status = Number(res.statusCode || 0);
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          try {
            const nextUrl = new URL(res.headers.location, parsed).toString();
            settled = true;
            resolve({ redirectTo: nextUrl });
          } catch {
            fail(new AppHttpError(400, 'Redirect location is invalid.', 'INVALID_REDIRECT'));
          }
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          fail(new AppHttpError(502, `Upstream returned HTTP ${status}`, 'UPSTREAM_HTTP_ERROR', { status }));
          return;
        }

        const chunks = [];
        let total = 0;

        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            fail(new AppHttpError(413, 'Remote asset exceeds maximum allowed byte size.', 'ASSET_TOO_LARGE'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            redirectTo: null,
            status,
            headers: res.headers,
            finalUrl: validated.normalizedUrl,
            buffer: Buffer.concat(chunks, total),
          });
        });

        res.on('error', (err) => fail(err));
      });

      req.on('timeout', () => {
        req.destroy();
        fail(new AppHttpError(504, 'Remote resource request timed out.', 'UPSTREAM_TIMEOUT'));
      });
      req.on('error', (err) => fail(err));
      req.end();
    });

    if (result.redirectTo) {
      currentUrl = result.redirectTo;
      continue;
    }

    return {
      finalUrl: result.finalUrl,
      contentType: String(result.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase(),
      buffer: result.buffer,
    };
  }

  throw new AppHttpError(400, `Exceeded maximum redirect limit (${maxRedirects}).`, 'TOO_MANY_REDIRECTS');
}
