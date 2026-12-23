/**
 * Zero-dependency upstream HTTP/HTTPS proxy resolver and tunneling transport.
 *
 * Node.js `http.request` / `https.request` ignores OS system proxy settings
 * (Windows WinINet registry / macOS scutil) and `HTTP_PROXY` / `HTTPS_PROXY`
 * environment variables. Because the language-server binary patch routes
 * Google Cloud Code traffic through this local Node.js proxy, users running
 * Clash / v2rayN / FlClash in System Proxy mode (without TUN mode) would
 * otherwise hit `Google API request timed out`.
 */
import { execFileSync } from 'node:child_process';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';
import * as tls from 'node:tls';

export interface SystemProxyConfig {
  httpProxy?: string;
  httpsProxy?: string;
  bypassList: string[];
}

export interface ResolvedUpstreamProxy {
  url: URL;
  authHeader?: string;
}

const SYSTEM_PROXY_CACHE_TTL_MS = 5_000;
const CONNECT_TIMEOUT_MS = 15_000;
const MAX_CACHED_AGENTS = 16;

let cachedSystemProxy: { expiresAt: number; value: SystemProxyConfig | null } | undefined;
let customSystemProxyReader: (() => SystemProxyConfig | null) | undefined;

const agentCache = new Map<string, https.Agent>();

/** Override OS system proxy detection in unit tests; pass undefined to restore. */
export function setSystemProxyReaderForTests(reader?: () => SystemProxyConfig | null): void {
  customSystemProxyReader = reader;
  cachedSystemProxy = undefined;
}

/** Reset cached OS system proxy lookups and pooled proxy agents (used by tests). */
export function clearUpstreamProxyCache(): void {
  cachedSystemProxy = undefined;
  for (const agent of agentCache.values()) {
    agent.destroy();
  }
  agentCache.clear();
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return false;
  if (
    normalized === 'localhost' ||
    normalized === '::1' ||
    normalized === '0.0.0.0' ||
    normalized === '::' ||
    normalized.endsWith('.localhost')
  ) {
    return true;
  }
  // Entire 127.0.0.0/8 IPv4 loopback block
  return /^127(?:\.\d{1,3}){3}$/.test(normalized);
}

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function splitBypassEntries(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[;,\s]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function matchesProxyBypass(targetUrl: URL, bypassEntries: readonly string[]): boolean {
  const hostname = targetUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const port = targetUrl.port || (targetUrl.protocol === 'https:' ? '443' : '80');

  for (const rawEntry of bypassEntries) {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) continue;
    if (entry === '*') return true;
    if (entry === '<local>') {
      if (!hostname.includes('.')) return true;
      continue;
    }

    // Strip optional scheme prefix (e.g. "http://*.example.com")
    const withoutScheme = entry.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');

    // Split optional trailing :port (avoid breaking bare IPv6 literals)
    let patternHost = withoutScheme;
    let patternPort: string | undefined;
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(withoutScheme);
    if (bracketed) {
      patternHost = bracketed[1];
      patternPort = bracketed[2];
    } else {
      const colonIdx = withoutScheme.lastIndexOf(':');
      if (colonIdx > 0 && !withoutScheme.slice(0, colonIdx).includes(':')) {
        const maybePort = withoutScheme.slice(colonIdx + 1);
        if (/^\d+$/.test(maybePort)) {
          patternHost = withoutScheme.slice(0, colonIdx);
          patternPort = maybePort;
        }
      }
    }

    if (patternPort && patternPort !== port) continue;

    if (patternHost.includes('*')) {
      const regex = new RegExp(`^${patternHost.split('*').map(escapeRegexLiteral).join('.*')}$`, 'i');
      if (regex.test(hostname)) return true;
      continue;
    }

    const cleanHost = patternHost.startsWith('.') ? patternHost.slice(1) : patternHost;
    if (!cleanHost) continue;
    if (hostname === cleanHost || hostname.endsWith(`.${cleanHost}`)) {
      return true;
    }
  }
  return false;
}

export function parseHttpProxyUrl(raw?: string): ResolvedUpstreamProxy | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Reject non-HTTP(S) proxy schemes such as socks5:// / socks4:// cleanly.
  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(trimmed);
  if (schemeMatch && !/^https?$/i.test(schemeMatch[1])) {
    return undefined;
  }

  const normalized = schemeMatch ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return undefined;
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
    return undefined;
  }

  let authHeader: string | undefined;
  if (parsed.username || parsed.password) {
    const user = decodeURIComponent(parsed.username);
    const pass = decodeURIComponent(parsed.password);
    authHeader = `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
  }
  return { url: parsed, authHeader };
}

/**
 * Parse Windows Registry `ProxyServer` value:
 * - Single proxy: "127.0.0.1:7897" or "http://127.0.0.1:7897"
 * - Per-protocol: "http=127.0.0.1:7897;https=127.0.0.1:7897;socks=127.0.0.1:7898"
 */
export function parseWindowsProxyServer(raw?: string): { httpProxy?: string; httpsProxy?: string } {
  if (!raw) return {};
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (!trimmed.includes('=')) {
    return { httpProxy: trimmed, httpsProxy: trimmed };
  }
  const byProto: Record<string, string> = {};
  for (const segment of trimmed.split(';')) {
    const eq = segment.indexOf('=');
    if (eq <= 0) continue;
    const key = segment.slice(0, eq).trim().toLowerCase();
    const value = segment.slice(eq + 1).trim();
    if (key && value) byProto[key] = value;
  }
  return {
    httpProxy: byProto['http'],
    httpsProxy: byProto['https'] || byProto['http'],
  };
}

export function parseWindowsRegQueryOutput(output: string): SystemProxyConfig | null {
  const enableMatch = /^\s*ProxyEnable\s+REG_DWORD\s+(0x[0-9a-f]+|\d+)/im.exec(output);
  if (!enableMatch) return null;
  const enabled = Number.parseInt(enableMatch[1], enableMatch[1].toLowerCase().startsWith('0x') ? 16 : 10);
  if (!enabled) return null;

  const serverMatch = /^\s*ProxyServer\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)$/im.exec(output);
  if (!serverMatch) return null;
  const { httpProxy, httpsProxy } = parseWindowsProxyServer(serverMatch[1].trim());
  if (!httpProxy && !httpsProxy) return null;

  const overrideMatch = /^\s*ProxyOverride\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)$/im.exec(output);
  const bypassList = splitBypassEntries(overrideMatch?.[1]);
  return { httpProxy, httpsProxy, bypassList };
}

export function parseMacScutilProxyOutput(output: string): SystemProxyConfig | null {
  const readVal = (key: string): string | undefined => {
    const m = new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'm').exec(output);
    return m ? m[1].trim() : undefined;
  };
  let httpProxy: string | undefined;
  let httpsProxy: string | undefined;
  if (readVal('HTTPEnable') === '1') {
    const host = readVal('HTTPProxy');
    const port = readVal('HTTPPort');
    if (host && port) httpProxy = `http://${host}:${port}`;
  }
  if (readVal('HTTPSEnable') === '1') {
    const host = readVal('HTTPSProxy');
    const port = readVal('HTTPSPort');
    if (host && port) httpsProxy = `http://${host}:${port}`;
  }
  if (!httpProxy && !httpsProxy) return null;

  const bypassList: string[] = [];
  const excBlock = /ExceptionsList\s*:\s*<array>\s*\{([\s\S]*?)\}/m.exec(output);
  if (excBlock) {
    for (const line of excBlock[1].split(/\r?\n/)) {
      const item = /^\s*\d+\s*:\s*(.+)$/.exec(line);
      if (item && item[1].trim()) bypassList.push(item[1].trim());
    }
  }
  return {
    httpProxy,
    httpsProxy: httpsProxy || httpProxy,
    bypassList,
  };
}

function readOsSystemProxyUncached(): SystemProxyConfig | null {
  if (customSystemProxyReader) {
    return customSystemProxyReader();
  }
  // Keep Vitest runs deterministic and isolated from the host machine's proxy state.
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    return null;
  }
  try {
    if (process.platform === 'win32') {
      const output = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
        { encoding: 'utf8', timeout: 1500, windowsHide: true },
      );
      return parseWindowsRegQueryOutput(output);
    }
    if (process.platform === 'darwin') {
      const output = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', timeout: 1500 });
      return parseMacScutilProxyOutput(output);
    }
  } catch {
    // Ignore OS proxy probe failures and fall back to direct connections.
  }
  return null;
}

function getCachedSystemProxy(now = Date.now()): SystemProxyConfig | null {
  if (cachedSystemProxy && cachedSystemProxy.expiresAt > now) {
    return cachedSystemProxy.value;
  }
  const value = readOsSystemProxyUncached();
  cachedSystemProxy = { value, expiresAt: now + SYSTEM_PROXY_CACHE_TTL_MS };
  return value;
}

export function resolveUpstreamProxy(
  targetUrl: URL,
  env: NodeJS.ProcessEnv = process.env,
  systemProxyOverride?: SystemProxyConfig | null,
): ResolvedUpstreamProxy | undefined {
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    return undefined;
  }
  if (isLoopbackHostname(targetUrl.hostname)) {
    return undefined;
  }

  const envNoProxy = splitBypassEntries(env.NO_PROXY || env.no_proxy);
  if (envNoProxy.length > 0 && matchesProxyBypass(targetUrl, envNoProxy)) {
    return undefined;
  }

  const isHttps = targetUrl.protocol === 'https:';
  const envRaw = isHttps
    ? env.HTTPS_PROXY || env.https_proxy || env.ALL_PROXY || env.all_proxy
    : env.HTTP_PROXY || env.http_proxy || env.ALL_PROXY || env.all_proxy;

  if (envRaw && envRaw.trim()) {
    return parseHttpProxyUrl(envRaw);
  }

  const sysProxy = systemProxyOverride !== undefined ? systemProxyOverride : getCachedSystemProxy();
  if (!sysProxy) return undefined;
  if (sysProxy.bypassList.length > 0 && matchesProxyBypass(targetUrl, sysProxy.bypassList)) {
    return undefined;
  }
  return parseHttpProxyUrl(isHttps ? sysProxy.httpsProxy || sysProxy.httpProxy : sysProxy.httpProxy);
}

function createHttpConnectHttpsAgent(proxy: ResolvedUpstreamProxy, options: https.AgentOptions = {}): https.Agent {
  // Instantiate subclass lazily so unit tests that mock `node:https` with only `{ request }` can still load this module.
  class HttpConnectHttpsAgent extends https.Agent {
    override createConnection(
      reqOptions: https.RequestOptions & { host?: string; hostname?: string; port?: number | string; servername?: string },
      callback?: (err: Error | null, socket?: net.Socket) => void,
    ): net.Socket {
      const done = (() => {
        let settled = false;
        return (err: Error | null, socket?: net.Socket) => {
          if (settled) return;
          settled = true;
          callback?.(err, socket);
        };
      })();

      const targetHost = String(reqOptions.host || reqOptions.hostname || '').replace(/^\[|\]$/g, '');
      const targetPort = Number(reqOptions.port) || 443;
      const authority = targetHost.includes(':') ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;

      const proxyUrl = proxy.url;
      const proxyPort = Number(proxyUrl.port) || (proxyUrl.protocol === 'https:' ? 443 : 80);
      const proxyTransport = proxyUrl.protocol === 'https:' ? https : http;

      const connectHeaders: Record<string, string> = {
        Host: authority,
      };
      if (proxy.authHeader) {
        connectHeaders['Proxy-Authorization'] = proxy.authHeader;
      }

      const connectReq = proxyTransport.request({
        host: proxyUrl.hostname,
        port: proxyPort,
        method: 'CONNECT',
        path: authority,
        headers: connectHeaders,
        agent: false,
      });

      const timer = setTimeout(() => {
        const err = new Error(`Upstream proxy CONNECT to ${authority} timed out`);
        connectReq.destroy(err);
        done(err);
      }, CONNECT_TIMEOUT_MS);

      const clearTimer = () => clearTimeout(timer);

      connectReq.once('error', (err) => {
        clearTimer();
        done(err);
      });

      connectReq.once('connect', (proxyRes, socket, head) => {
        clearTimer();
        if (proxyRes.statusCode !== 200) {
          socket.destroy();
          done(new Error(`Upstream proxy CONNECT to ${authority} failed with HTTP ${proxyRes.statusCode || 'unknown'}`));
          return;
        }
        if (head && head.length > 0) {
          socket.unshift(head);
        }
        const servername =
          typeof reqOptions.servername === 'string' && reqOptions.servername
            ? reqOptions.servername
            : net.isIP(targetHost)
              ? undefined
              : targetHost;
        const tlsSocket = tls.connect({
          socket,
          ...(servername ? { servername } : {}),
          rejectUnauthorized: reqOptions.rejectUnauthorized !== false,
          ALPNProtocols: ['http/1.1'],
        });
        done(null, tlsSocket);
      });

      connectReq.end();
      return undefined as unknown as net.Socket;
    }
  }
  return new HttpConnectHttpsAgent(options);
}

function getHttpsProxyAgent(proxy: ResolvedUpstreamProxy, rejectUnauthorized: boolean, freshSocket: boolean): https.Agent {
  if (freshSocket) {
    return createHttpConnectHttpsAgent(proxy, { keepAlive: false, rejectUnauthorized });
  }
  const cacheKey = `${proxy.url.href}|${rejectUnauthorized ? '1' : '0'}`;
  let agent = agentCache.get(cacheKey);
  if (!agent) {
    if (agentCache.size >= MAX_CACHED_AGENTS) {
      const oldestKey = agentCache.keys().next().value;
      if (oldestKey !== undefined) {
        agentCache.get(oldestKey)?.destroy();
        agentCache.delete(oldestKey);
      }
    }
    agent = createHttpConnectHttpsAgent(proxy, {
      keepAlive: true,
      maxSockets: 32,
      rejectUnauthorized,
    });
    agentCache.set(cacheKey, agent);
  }
  return agent;
}

/**
 * Drop-in replacement for `(url.protocol === 'https:' ? https : http).request(url, options, callback)`
 * that transparently honors `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` and OS system proxy settings
 * (Windows Registry / macOS scutil) while keeping loopback targets direct.
 */
export function upstreamRequest(
  target: string | URL,
  options: https.RequestOptions,
  callback?: (res: http.IncomingMessage) => void,
): http.ClientRequest {
  const targetUrl = typeof target === 'string' ? new URL(target) : target;
  const proxy = resolveUpstreamProxy(targetUrl);
  if (!proxy) {
    return (targetUrl.protocol === 'https:' ? https : http).request(target, options, callback);
  }

  const freshSocket = options.agent === false;
  if (targetUrl.protocol === 'https:') {
    let hasHttpsAgent = false;
    try {
      hasHttpsAgent = typeof https.Agent === 'function';
    } catch {
      hasHttpsAgent = false;
    }
    if (!hasHttpsAgent) {
      return https.request(target, options, callback);
    }
    const rejectUnauthorized = options.rejectUnauthorized !== false;
    const agent = getHttpsProxyAgent(proxy, rejectUnauthorized, freshSocket);
    return https.request(target, { ...options, agent }, callback);
  }

  // Plain HTTP target via HTTP/HTTPS proxy: send absolute-URI request to the proxy server.
  const proxyUrl = proxy.url;
  const proxyPort = Number(proxyUrl.port) || (proxyUrl.protocol === 'https:' ? 443 : 80);
  const headers: http.OutgoingHttpHeaders =
    options.headers && !Array.isArray(options.headers) ? { ...(options.headers as http.OutgoingHttpHeaders) } : {};
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'host')) {
    headers['host'] = targetUrl.host;
  }
  if (proxy.authHeader && !Object.keys(headers).some((k) => k.toLowerCase() === 'proxy-authorization')) {
    headers['proxy-authorization'] = proxy.authHeader;
  }
  const proxyTransport = proxyUrl.protocol === 'https:' ? https : http;
  return proxyTransport.request(
    {
      ...options,
      protocol: proxyUrl.protocol,
      hostname: proxyUrl.hostname,
      port: proxyPort,
      path: targetUrl.href,
      headers,
    },
    callback,
  );
}
