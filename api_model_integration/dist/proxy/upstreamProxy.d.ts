import * as http from 'node:http';
import * as https from 'node:https';
export interface SystemProxyConfig {
    httpProxy?: string;
    httpsProxy?: string;
    bypassList: string[];
}
export interface ResolvedUpstreamProxy {
    url: URL;
    authHeader?: string;
}
/** Override OS system proxy detection in unit tests; pass undefined to restore. */
export declare function setSystemProxyReaderForTests(reader?: () => SystemProxyConfig | null): void;
/** Reset cached OS system proxy lookups and pooled proxy agents (used by tests). */
export declare function clearUpstreamProxyCache(): void;
export declare function isLoopbackHostname(hostname: string): boolean;
export declare function matchesProxyBypass(targetUrl: URL, bypassEntries: readonly string[]): boolean;
export declare function parseHttpProxyUrl(raw?: string): ResolvedUpstreamProxy | undefined;
/**
 * Parse Windows Registry `ProxyServer` value:
 * - Single proxy: "127.0.0.1:7897" or "http://127.0.0.1:7897"
 * - Per-protocol: "http=127.0.0.1:7897;https=127.0.0.1:7897;socks=127.0.0.1:7898"
 */
export declare function parseWindowsProxyServer(raw?: string): {
    httpProxy?: string;
    httpsProxy?: string;
};
export declare function parseWindowsRegQueryOutput(output: string): SystemProxyConfig | null;
export declare function parseMacScutilProxyOutput(output: string): SystemProxyConfig | null;
export declare function resolveUpstreamProxy(targetUrl: URL, env?: NodeJS.ProcessEnv, systemProxyOverride?: SystemProxyConfig | null): ResolvedUpstreamProxy | undefined;
/**
 * Drop-in replacement for `(url.protocol === 'https:' ? https : http).request(url, options, callback)`
 * that transparently honors `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` and OS system proxy settings
 * (Windows Registry / macOS scutil) while keeping loopback targets direct.
 */
export declare function upstreamRequest(target: string | URL, options: https.RequestOptions, callback?: (res: http.IncomingMessage) => void): http.ClientRequest;
//# sourceMappingURL=upstreamProxy.d.ts.map