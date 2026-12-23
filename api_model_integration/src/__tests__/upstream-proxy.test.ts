import * as http from 'node:http';
import * as net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearUpstreamProxyCache,
  isLoopbackHostname,
  matchesProxyBypass,
  parseHttpProxyUrl,
  parseMacScutilProxyOutput,
  parseWindowsProxyServer,
  parseWindowsRegQueryOutput,
  resolveUpstreamProxy,
  setSystemProxyReaderForTests,
  upstreamRequest,
} from '../proxy/upstreamProxy';

describe('upstreamProxy resolver & tunneling transport', () => {
  const servers: http.Server[] = [];
  const origEnv = { ...process.env };

  afterEach(async () => {
    setSystemProxyReaderForTests(undefined);
    clearUpstreamProxyCache();
    for (const key of ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy']) {
      if (origEnv[key] === undefined) delete process.env[key];
      else process.env[key] = origEnv[key];
    }
    while (servers.length > 0) {
      const srv = servers.pop()!;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('detects loopback hostnames so local proxies/LS always bypass upstream proxy', () => {
    expect(isLoopbackHostname('localhost')).toBe(true);
    expect(isLoopbackHostname('127.0.0.1')).toBe(true);
    expect(isLoopbackHostname('127.0.1.5')).toBe(true);
    expect(isLoopbackHostname('::1')).toBe(true);
    expect(isLoopbackHostname('[::1]')).toBe(true);
    expect(isLoopbackHostname('sub.localhost')).toBe(true);
    expect(isLoopbackHostname('daily-cloudcode-pa.googleapis.com')).toBe(false);
    expect(isLoopbackHostname('api.openai.com')).toBe(false);
  });

  it('parses Windows Registry ProxyEnable/ProxyServer/ProxyOverride formats', () => {
    const enabled = parseWindowsRegQueryOutput(`
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings
    ProxyEnable    REG_DWORD    0x1
    ProxyServer    REG_SZ    127.0.0.1:7897
    ProxyOverride    REG_SZ    localhost;127.*;192.168.*;*.local;<local>
`);
    expect(enabled).toEqual({
      httpProxy: '127.0.0.1:7897',
      httpsProxy: '127.0.0.1:7897',
      bypassList: ['localhost', '127.*', '192.168.*', '*.local', '<local>'],
    });

    const disabled = parseWindowsRegQueryOutput(`
    ProxyEnable    REG_DWORD    0x0
    ProxyServer    REG_SZ    127.0.0.1:7897
`);
    expect(disabled).toBeNull();

    expect(parseWindowsProxyServer('http=127.0.0.1:7890;https=127.0.0.1:7891;socks=127.0.0.1:7892')).toEqual({
      httpProxy: '127.0.0.1:7890',
      httpsProxy: '127.0.0.1:7891',
    });
  });

  it('parses macOS scutil --proxy output', () => {
    const cfg = parseMacScutilProxyOutput(`
<dictionary> {
  ExceptionsList : <array> {
    0 : 127.0.0.1
    1 : *.local
  }
  HTTPEnable : 1
  HTTPPort : 7897
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7897
  HTTPSProxy : 127.0.0.1
}
`);
    expect(cfg).toEqual({
      httpProxy: 'http://127.0.0.1:7897',
      httpsProxy: 'http://127.0.0.1:7897',
      bypassList: ['127.0.0.1', '*.local'],
    });
  });

  it('matches NO_PROXY and Windows ProxyOverride patterns', () => {
    expect(matchesProxyBypass(new URL('https://192.168.1.10/v1'), ['192.168.*'])).toBe(true);
    expect(matchesProxyBypass(new URL('https://foo.local/v1'), ['*.local'])).toBe(true);
    expect(matchesProxyBypass(new URL('http://intranet/api'), ['<local>'])).toBe(true);
    expect(matchesProxyBypass(new URL('https://daily-cloudcode-pa.googleapis.com/v1'), ['<local>', '127.*', '*.local'])).toBe(false);
    expect(matchesProxyBypass(new URL('https://api.deepseek.com/v1'), ['.deepseek.com'])).toBe(true);
    expect(matchesProxyBypass(new URL('https://api.deepseek.com:8443/v1'), ['api.deepseek.com:443'])).toBe(false);
  });

  it('resolves env proxy, falls back to OS system proxy, ignores socks5, and keeps loopback direct', () => {
    const googleUrl = new URL('https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist');
    const localUrl = new URL('http://127.0.0.1:8317/v1/chat/completions');

    // Loopback is always direct even when HTTPS_PROXY / HTTP_PROXY is set
    expect(resolveUpstreamProxy(localUrl, { HTTP_PROXY: 'http://127.0.0.1:7897' })).toBeUndefined();

    // Env HTTPS_PROXY takes precedence over OS system proxy
    const fromEnv = resolveUpstreamProxy(
      googleUrl,
      { HTTPS_PROXY: 'http://user:pass@127.0.0.1:8080' },
      { httpProxy: '127.0.0.1:7897', httpsProxy: '127.0.0.1:7897', bypassList: [] },
    );
    expect(fromEnv?.url.href).toBe('http://user:pass@127.0.0.1:8080/');
    expect(fromEnv?.authHeader).toBe(`Basic ${Buffer.from('user:pass').toString('base64')}`);

    // Falls back to OS system proxy when env is unset
    const fromSys = resolveUpstreamProxy(
      googleUrl,
      {},
      { httpProxy: '127.0.0.1:7897', httpsProxy: '127.0.0.1:7897', bypassList: ['localhost', '127.*'] },
    );
    expect(fromSys?.url.hostname).toBe('127.0.0.1');
    expect(fromSys?.url.port).toBe('7897');

    // Ignores non-HTTP(S) schemes like socks5:// gracefully
    expect(parseHttpProxyUrl('socks5://127.0.0.1:7898')).toBeUndefined();
    expect(resolveUpstreamProxy(googleUrl, { HTTPS_PROXY: 'socks5://127.0.0.1:7898' }, null)).toBeUndefined();
  });

  it('routes plain HTTP requests through an upstream HTTP proxy with Proxy-Authorization', async () => {
    let seenUrl = '';
    let seenHost = '';
    let seenProxyAuth = '';
    const proxyServer = http.createServer((req, res) => {
      seenUrl = req.url || '';
      seenHost = String(req.headers.host || '');
      seenProxyAuth = String(req.headers['proxy-authorization'] || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    servers.push(proxyServer);
    await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = proxyServer.address() as net.AddressInfo;

    process.env.HTTP_PROXY = `http://alice:secret@127.0.0.1:${port}`;
    const body = await new Promise<string>((resolve, reject) => {
      const req = upstreamRequest(new URL('http://api.example.test/v1/models'), { method: 'GET' }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve(data));
      });
      req.on('error', reject);
      req.end();
    });

    expect(JSON.parse(body)).toEqual({ ok: true });
    expect(seenUrl).toBe('http://api.example.test/v1/models');
    expect(seenHost).toBe('api.example.test');
    expect(seenProxyAuth).toBe(`Basic ${Buffer.from('alice:secret').toString('base64')}`);
  });

  it('initiates HTTP CONNECT tunnel for HTTPS requests when OS system proxy is active', async () => {
    let connectTarget = '';
    let connectHostHeader = '';
    const proxyServer = http.createServer((_req, res) => {
      res.writeHead(405);
      res.end();
    });
    proxyServer.on('connect', (req, clientSocket) => {
      connectTarget = req.url || '';
      connectHostHeader = String(req.headers.host || '');
      // Return 502 cleanly after verifying CONNECT reached the proxy with the expected target authority.
      clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      clientSocket.destroy();
    });
    servers.push(proxyServer);
    await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = proxyServer.address() as net.AddressInfo;

    setSystemProxyReaderForTests(() => ({
      httpProxy: `127.0.0.1:${port}`,
      httpsProxy: `127.0.0.1:${port}`,
      bypassList: ['localhost', '127.*'],
    }));

    await expect(
      new Promise<void>((resolve, reject) => {
        const req = upstreamRequest(
          new URL('https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist'),
          { method: 'POST', agent: false },
          () => resolve(),
        );
        req.on('error', reject);
        req.end('{}');
      }),
    ).rejects.toThrow(/Upstream proxy CONNECT to daily-cloudcode-pa\.googleapis\.com:443 failed with HTTP 502/);

    expect(connectTarget).toBe('daily-cloudcode-pa.googleapis.com:443');
    expect(connectHostHeader).toBe('daily-cloudcode-pa.googleapis.com:443');
  });
});
