/**
 * Single source of truth for Hermes-style provider identity, aliases, and wire-mode routing.
 * Ported directly from Hermes Agent (`hermes_cli/auth.py`, `hermes_cli/providers.py`,
 * `hermes_cli/config_providers.py`, `hermes_cli/runtime_provider.py`).
 */
export type ApiFormat = 'openai' | 'anthropic' | 'google';
export type HermesApiMode = 'chat_completions' | 'anthropic_messages' | 'codex_responses' | 'gemini_native';
export type ThinkingLevelKey = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export declare const THINKING_LEVEL_ORDER: readonly ThinkingLevelKey[];
export declare const DEFAULT_THINKING_LEVELS: readonly ThinkingLevelKey[];
export declare const THINKING_LEVEL_SUFFIX: Record<ThinkingLevelKey, string>;
export declare const NATIVE_THINKING_LEVEL_VALUE: Record<ThinkingLevelKey, number>;
export interface HermesProviderDef {
    id: string;
    name: string;
    defaultBaseUrl: string;
    apiKeyEnvVars: readonly string[];
    baseUrlEnvVar?: string;
    apiMode: HermesApiMode;
    keyRequired: boolean;
    defaultHeaders?: Record<string, string>;
    description?: string;
    staticFallbackModels?: readonly string[];
}
export declare const HERMES_PROVIDERS: readonly HermesProviderDef[];
export declare function normalizeProviderId(raw?: string): string;
export declare function getHermesProvider(id?: string): HermesProviderDef | undefined;
export declare function canonicalApiMode(raw?: string): HermesApiMode | undefined;
export declare function isVertexExpressUrl(baseUrl: string): boolean;
/** Auto-detect Hermes transport mode from base URL (mirrors `runtime_provider._detect_api_mode_for_url`). */
export declare function detectApiModeForUrl(baseUrl: string): HermesApiMode | undefined;
export declare function isOpenAIResponsesMode(apiMode?: HermesApiMode, apiUrl?: string): boolean;
export declare function apiModeToFormat(apiMode?: HermesApiMode): ApiFormat;
export declare function resolveApiFormat(provider: string, override?: ApiFormat, apiUrl?: string): ApiFormat;
export declare function isThinkingModelCandidate(modelId: string, apiFormat?: ApiFormat): boolean;
export declare function isVisionModelCandidate(modelId: string, apiFormat?: ApiFormat): boolean;
export declare const SHORT_PROVIDER_TAGS: Record<string, string>;
/** Strip redundant `models/` or `vendor/` namespace prefixes when unambiguous. */
export declare function compactModelName(modelKey: string, preserveNamespace?: boolean): string;
export declare function resolveShortProviderTag(opts: {
    scopeKey?: string;
    providerId?: string;
    providerName?: string;
    apiUrl?: string;
}): string;
export declare function formatCompactModelDisplayName(opts: {
    modelKey: string;
    scopeKey?: string;
    providerId?: string;
    providerName?: string;
    apiUrl?: string;
    preserveNamespace?: boolean;
}): string;
//# sourceMappingURL=providerRegistry.d.ts.map