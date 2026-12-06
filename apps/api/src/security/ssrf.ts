import dns from 'node:dns';
import net from 'node:net';
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici';

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return -1;
  }
  return (((parts[0]! << 24) >>> 0) + ((parts[1]! << 16) >>> 0) + ((parts[2]! << 8) >>> 0) + parts[3]!) >>> 0;
}

function isInCidr4(ipInt: number, baseIp: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function parseIpv6Hextets(ip: string): Uint16Array | null {
  if (!ip || ip.includes('%')) return null;
  let working = ip;

  // Handle embedded IPv4 suffix (e.g. ::ffff:127.0.0.1 or 0:0:0:0:0:ffff:127.0.0.1)
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Part = working.slice(lastColon + 1);
    const v4Int = ipv4ToInt(ipv4Part);
    if (v4Int < 0) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblParts = working.split('::');
  if (dblParts.length > 2) return null;

  const parseGroups = (seg: string): number[] | null => {
    if (!seg) return [];
    const parts = seg.split(':');
    const out: number[] = [];
    for (const p of parts) {
      if (!/^[0-9a-f]{1,4}$/i.test(p)) return null;
      out.push(parseInt(p, 16));
    }
    return out;
  };

  let groups: number[];
  if (dblParts.length === 2) {
    const left = parseGroups(dblParts[0]!);
    const right = parseGroups(dblParts[1]!);
    if (!left || !right || left.length + right.length >= 8) return null;
    const zeros = new Array<number>(8 - left.length - right.length).fill(0);
    groups = [...left, ...zeros, ...right];
  } else {
    const parsed = parseGroups(working);
    if (!parsed || parsed.length !== 8) return null;
    groups = parsed;
  }

  return Uint16Array.from(groups);
}

function hextetsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();

  if (net.isIPv4(normalized)) {
    const ipInt = ipv4ToInt(normalized);
    if (ipInt < 0) return true;
    const blockedCidrs: Array<[string, number]> = [
      ['0.0.0.0', 8],          // Current network
      ['10.0.0.0', 8],         // Private RFC1918
      ['100.64.0.0', 10],      // CGNAT
      ['127.0.0.0', 8],        // Loopback
      ['169.254.0.0', 16],     // Link-local & cloud metadata (169.254.169.254)
      ['172.16.0.0', 12],      // Private RFC1918
      ['192.0.0.0', 24],       // IETF protocol
      ['192.0.2.0', 24],       // TEST-NET-1
      ['192.168.0.0', 16],     // Private RFC1918
      ['198.18.0.0', 15],      // Benchmarking
      ['198.51.100.0', 24],    // TEST-NET-2
      ['203.0.113.0', 24],     // TEST-NET-3
      ['224.0.0.0', 4],        // Multicast
      ['240.0.0.0', 4],        // Reserved / Broadcast
    ];
    return blockedCidrs.some(([base, prefix]) => isInCidr4(ipInt, base, prefix));
  }

  if (net.isIPv6(normalized)) {
    const h = parseIpv6Hextets(normalized);
    if (!h) return true;

    const allZeroPrefix6 = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;
    // :: (unspecified) and ::1 (loopback)
    if (allZeroPrefix6 && h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
      return true;
    }
    // ::ffff:0:0/96 (IPv4-mapped) or ::/96 (IPv4-compatible) in any expanded or compressed form
    if (allZeroPrefix6 && (h[5] === 0xffff || h[5] === 0)) {
      return isPrivateOrReservedIp(hextetsToIpv4(h[6]!, h[7]!));
    }
    // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
    if (h[0] === 0x0064 && h[1] === 0xff9b && (h[2] === 0 || h[2] === 1)) {
      return true;
    }
    // 100::/64 (Discard-Only)
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) {
      return true;
    }
    // 2001::/32 (Teredo), 2001:2::/48 (Benchmarking), 2001:db8::/32 (Documentation)
    if (h[0] === 0x2001 && (h[1] === 0x0000 || (h[1] === 0x0002 && h[2] === 0x0000) || h[1] === 0x0db8)) {
      return true;
    }
    // 2002::/16 (6to4 encapsulating IPv4)
    if (h[0] === 0x2002) {
      return isPrivateOrReservedIp(hextetsToIpv4(h[1]!, h[2]!));
    }
    // fc00::/7 (Unique Local), fe80::/10 (Link-local), fec0::/10 (Site-local), ff00::/8 (Multicast)
    if (
      (h[0]! & 0xfe00) === 0xfc00 ||
      (h[0]! & 0xffc0) === 0xfe80 ||
      (h[0]! & 0xffc0) === 0xfec0 ||
      (h[0]! & 0xff00) === 0xff00
    ) {
      return true;
    }
    return false;
  }

  // Unknown / malformed IP -> fail closed
  return true;
}

export function validateOutboundUrl(rawUrl: string, allowLoopbackForTest = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError('Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfBlockedError(`Blocked protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new SsrfBlockedError('Credentials in URL are not allowed');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (!allowLoopbackForTest) {
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new SsrfBlockedError(`Blocked internal hostname: ${hostname}`);
    }
    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      throw new SsrfBlockedError(`Blocked private/reserved IP: ${hostname}`);
    }
  }
  return parsed;
}

// Custom undici Agent with DNS lookup validation to prevent DNS rebinding SSRF
export function createSafeDispatcher(options?: { allowLoopbackForTest?: boolean }): Agent {
  const allowLoopback = options?.allowLoopbackForTest ?? false;
  return new Agent({
    connect: {
      timeout: 10_000,
      lookup(hostname, lookupOpts, callback) {
        dns.lookup(hostname, { ...lookupOpts, all: true }, (err, addresses) => {
          if (err) {
            callback(err, []);
            return;
          }
          const list = Array.isArray(addresses) ? addresses : [addresses];
          if (!allowLoopback) {
            for (const entry of list) {
              if (isPrivateOrReservedIp(entry.address)) {
                callback(
                  new SsrfBlockedError(`SSRF blocked resolved IP ${entry.address} for ${hostname}`),
                  []
                );
                return;
              }
            }
          }
          if (lookupOpts.all) {
            callback(null, list);
          } else {
            const first = list[0];
            if (!first) {
              callback(new Error(`No DNS records for ${hostname}`), '', 4);
              return;
            }
            callback(null, first.address, first.family);
          }
        });
      },
    },
  });
}

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  allowLoopbackForTest?: boolean;
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<{ status: number; headers: Record<string, string>; bodyText: string }> {
  const allowLoopback = options.allowLoopbackForTest ?? false;
  const parsed = validateOutboundUrl(rawUrl, allowLoopback);
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024; // 2MB default cap

  const dispatcher = createSafeDispatcher({ allowLoopbackForTest: allowLoopback });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const init: UndiciRequestInit = {
      method: options.method ?? 'GET',
      headers: options.headers,
      body: options.body,
      redirect: 'manual', // Prevent open-redirect SSRF bypasses
      signal: controller.signal,
      dispatcher,
    };
    const res = await undiciFetch(parsed.toString(), init);

    // Follow at most 1 safe redirect if needed? Fail closed on private redirects:
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const nextUrl = new URL(res.headers.get('location')!, parsed).toString();
      validateOutboundUrl(nextUrl, allowLoopback);
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error(`Response exceeded max size of ${maxBytes} bytes`);
        }
        chunks.push(value);
      }
    }

    const bodyText = Buffer.concat(chunks).toString('utf8');
    const responseHeaders: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      responseHeaders[k] = v;
    });
    return { status: res.status, headers: responseHeaders, bodyText };
  } finally {
    clearTimeout(timer);
    await dispatcher.close();
  }
}

let sharedSafeDispatcher: Agent | null = null;
let sharedTestSafeDispatcher: Agent | null = null;
const initialGlobalFetch = globalThis.fetch;

function getSharedSafeDispatcher(allowLoopback: boolean): Agent {
  if (allowLoopback) {
    if (!sharedTestSafeDispatcher) {
      sharedTestSafeDispatcher = createSafeDispatcher({ allowLoopbackForTest: true });
    }
    return sharedTestSafeDispatcher;
  }
  if (!sharedSafeDispatcher) {
    sharedSafeDispatcher = createSafeDispatcher({ allowLoopbackForTest: false });
  }
  return sharedSafeDispatcher;
}

/**
 * Standard fetch-compatible wrapper enforcing anti-SSRF URL validation, DNS resolution
 * checks against private/reserved IPv4/IPv6 ranges, and manual redirect blocking.
 */
export function createSsrfSafeFetch(options?: { allowLoopbackForTest?: boolean }): typeof fetch {
  const allowLoopback = options?.allowLoopbackForTest ?? false;
  const dispatcher = getSharedSafeDispatcher(allowLoopback);

  return async (input, init) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = validateOutboundUrl(rawUrl, allowLoopback);

    // Allow Vitest global fetch mocks in test mode while still enforcing validateOutboundUrl
    if (process.env.NODE_ENV === 'test' && globalThis.fetch !== initialGlobalFetch) {
      return globalThis.fetch(parsed.toString(), init);
    }

    const undiciInit: UndiciRequestInit = {
      method: init?.method,
      headers: init?.headers as UndiciRequestInit['headers'],
      body: init?.body as UndiciRequestInit['body'],
      signal: init?.signal ?? undefined,
      redirect: 'manual',
      dispatcher,
    };
    const res = await undiciFetch(parsed.toString(), undiciInit);
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (location) {
        validateOutboundUrl(new URL(location, parsed).toString(), allowLoopback);
      }
      throw new SsrfBlockedError(`Outbound HTTP redirect blocked (${res.status})`);
    }
    return res as unknown as Response;
  };
}
