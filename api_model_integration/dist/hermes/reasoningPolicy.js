"use strict";
/**
 * Unified 5-level reasoning effort routing policy (Hermes clamp_effort parity)
 * plus runtime HTTP 400/422 downgrade cache for unknown / relay endpoints.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EFFORT_DISPLAY_LABEL = exports.UI_THINKING_LEVELS = exports.EFFORT_LADDER = void 0;
exports.normalizeEffortToken = normalizeEffortToken;
exports.clampEffort = clampEffort;
exports.getRuntimeEffortCap = getRuntimeEffortCap;
exports.recordRuntimeEffortCap = recordRuntimeEffortCap;
exports.clearRuntimeEffortCaps = clearRuntimeEffortCaps;
exports.levelsUpTo = levelsUpTo;
exports.resolveEffectiveEffort = resolveEffectiveEffort;
exports.getProviderEffortRouteMap = getProviderEffortRouteMap;
exports.isReasoningRejectionError = isReasoningRejectionError;
exports.parseAllowedEffortsFromError = parseAllowedEffortsFromError;
exports.computeNextDowngradeAttempt = computeNextDowngradeAttempt;
exports.formatEffortRouteNotice = formatEffortRouteNotice;
const providerRegistry_1 = require("./providerRegistry");
exports.EFFORT_LADDER = [
    'none',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
];
exports.UI_THINKING_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const STEP_DOWN_LADDER = ['low', 'medium', 'high', 'xhigh', 'max'];
exports.EFFORT_DISPLAY_LABEL = {
    none: 'Off',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    max: 'Max',
};
function normalizeEffortToken(raw) {
    const cleaned = (raw || '').trim().toLowerCase();
    if (!cleaned)
        return undefined;
    if (cleaned === 'off' || cleaned === 'disabled' || cleaned === 'false')
        return 'none';
    if (cleaned === 'extra')
        return 'xhigh';
    if (cleaned === 'ultra')
        return 'max';
    if (exports.EFFORT_LADDER.includes(cleaned))
        return cleaned;
    return undefined;
}
/** Clamp a requested effort onto the target model's supported ladder. */
function clampEffort(requested, supported, overrides) {
    const override = overrides?.[requested];
    if (override)
        return override;
    if (supported.includes(requested))
        return requested;
    const idx = exports.EFFORT_LADDER.indexOf(requested);
    const hasNonNone = supported.some((lvl) => lvl !== 'none');
    for (let i = idx - 1; i >= 0; i -= 1) {
        const candidate = exports.EFFORT_LADDER[i];
        if (requested !== 'none' && candidate === 'none' && hasNonNone)
            continue;
        if (supported.includes(candidate))
            return candidate;
    }
    for (let i = idx + 1; i < exports.EFFORT_LADDER.length; i += 1) {
        const candidate = exports.EFFORT_LADDER[i];
        if (supported.includes(candidate))
            return candidate;
    }
    return supported[0] ?? requested;
}
// ─── Runtime Learned Downgrade Registry ───────────────────────────────────
const MAX_RUNTIME_CAP_ENTRIES = 512;
const runtimeEffortCaps = new Map();
function normalizeCapKey(apiUrl, modelName) {
    const cleanUrl = (apiUrl || '').trim().replace(/\/+$/, '').toLowerCase();
    const bareModel = (modelName || '').trim().replace(/^models\//i, '').toLowerCase();
    return `${cleanUrl}::${bareModel}`;
}
function getRuntimeEffortCap(apiUrl, modelName) {
    const key = normalizeCapKey(apiUrl, modelName);
    return runtimeEffortCaps.get(key);
}
function recordRuntimeEffortCap(apiUrl, modelName, cap) {
    if (!modelName?.trim())
        return;
    const key = normalizeCapKey(apiUrl, modelName);
    if (runtimeEffortCaps.has(key))
        runtimeEffortCaps.delete(key);
    while (runtimeEffortCaps.size >= MAX_RUNTIME_CAP_ENTRIES) {
        const oldest = runtimeEffortCaps.keys().next().value;
        if (oldest === undefined)
            break;
        runtimeEffortCaps.delete(oldest);
    }
    runtimeEffortCaps.set(key, {
        ...cap,
        ...(cap.allowedLevels ? { allowedLevels: exports.EFFORT_LADDER.filter((lvl) => cap.allowedLevels.includes(lvl)) } : {}),
        updatedAt: Date.now(),
    });
}
function clearRuntimeEffortCaps() {
    runtimeEffortCaps.clear();
}
function levelsUpTo(maxEffort) {
    const idx = exports.EFFORT_LADDER.indexOf(maxEffort);
    if (idx < 0)
        return ['none', 'minimal', 'low', 'medium', 'high'];
    return exports.EFFORT_LADDER.slice(0, idx + 1);
}
const LEGACY_MANUAL_CLAUDE_SUBSTRINGS = [
    'claude-3',
    'claude-opus-4-0',
    'claude-opus-4.0',
    'claude-opus-4-1',
    'claude-opus-4.1',
    'claude-sonnet-4-0',
    'claude-sonnet-4.0',
    'claude-opus-4-2025',
    'claude-sonnet-4-2025',
    'claude-opus-4-5',
    'claude-opus-4.5',
    'claude-sonnet-4-5',
    'claude-sonnet-4.5',
    'claude-haiku-4-5',
    'claude-haiku-4.5',
];
const NO_XHIGH_CLAUDE_SUBSTRINGS = ['claude-opus-4-6', 'claude-opus-4.6', 'claude-sonnet-4-6', 'claude-sonnet-4.6'];
function extractHostname(apiUrl) {
    try {
        return new URL((apiUrl || '').trim()).hostname.toLowerCase();
    }
    catch {
        return '';
    }
}
function matchStaticPolicy(provider, modelName, apiUrl, apiFormat) {
    const prov = (0, providerRegistry_1.normalizeProviderId)(provider || '');
    const host = extractHostname(apiUrl);
    const bare = (modelName || '').trim().replace(/^models\//i, '').toLowerCase();
    const shortModel = bare.split('/').pop() ?? bare;
    if (apiFormat === 'google') {
        const verMatch = shortModel.match(/^gemini-(\d+)(?:[.-]|$)/);
        const isLevelGemini = (verMatch !== null && Number(verMatch[1]) >= 3) || /(?:argon|carbon|hydrogen|neon)/.test(shortModel);
        if (!isLevelGemini) {
            return { wireMode: 'reasoning_effort' };
        }
        if (/(?:hydrogen|neon)/.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['low', 'medium', 'high', 'xhigh'],
                reason: 'Gemini 4 Hydrogen/Neon 支持 low/medium/high/xhigh',
            };
        }
        if (/(?:^|\/)gemini-3-pro(?:-|$)/.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['low', 'high'],
                overrides: { medium: 'high' },
                reason: 'Gemini 3 Pro 仅支持 low/high',
            };
        }
        if (/(?:^|\/)gemini-(?:3-flash|3\.1-flash-lite|3\.5-flash-lite|3\.6-flash)(?:-|$)/.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['minimal', 'low', 'medium', 'high'],
                reason: 'Gemini 3/3.6 Flash 最高支持 high（含 minimal）',
            };
        }
        return {
            wireMode: 'reasoning_effort',
            supported: ['low', 'medium', 'high'],
            reason: 'Gemini 3+/4 Argon/Carbon 最高支持 high',
        };
    }
    if (apiFormat === 'anthropic') {
        if ((prov === 'minimax' || prov === 'minimax-cn' || host.includes('minimax.')) &&
            /minimax[-_.]?m3/i.test(shortModel)) {
            return {
                wireMode: 'minimax_adaptive',
                adaptiveOnly: true,
                reason: 'MiniMax M3 使用自适应思考模式（adaptive + reasoning_split）',
            };
        }
        if (!shortModel.includes('claude')) {
            return { wireMode: 'reasoning_effort' };
        }
        if (LEGACY_MANUAL_CLAUDE_SUBSTRINGS.some((sub) => bare.includes(sub))) {
            return { wireMode: 'reasoning_effort' };
        }
        if (NO_XHIGH_CLAUDE_SUBSTRINGS.some((sub) => bare.includes(sub))) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['none', 'low', 'medium', 'high', 'max'],
                overrides: { xhigh: 'max' },
                reason: 'Claude 4.6 adaptive 最高支持 max（xhigh → max）',
            };
        }
        return {
            wireMode: 'reasoning_effort',
            supported: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
            reason: 'Claude 4.7+ adaptive 支持全部 5 档',
        };
    }
    // OpenAI-compatible wire routing & vendor priors
    if (prov === 'openrouter' || host === 'openrouter.ai') {
        return { wireMode: 'openrouter_reasoning' };
    }
    if (prov === 'xiaomi' || host === 'api.xiaomimimo.com') {
        return {
            wireMode: 'reasoning_effort',
            supported: ['none', 'low', 'medium', 'high'],
            reason: 'Xiaomi MiMo 官方最高支持 high',
        };
    }
    if (prov === 'ollama-cloud' || host === 'ollama.com' || host.endsWith('.ollama.com')) {
        return {
            wireMode: 'reasoning_effort',
            supported: ['none', 'low', 'medium', 'high', 'max'],
            overrides: { xhigh: 'max' },
            reason: 'Ollama Cloud 支持 low/medium/high/max（xhigh → max）',
        };
    }
    if ((prov === 'deepseek' || host === 'api.deepseek.com') && /deepseek[-_.]?flash/i.test(shortModel)) {
        return {
            wireMode: 'deepseek_v4',
            supported: ['none', 'low', 'high', 'max'],
            overrides: { medium: 'high', xhigh: 'max' },
            reason: 'DeepSeek Flash (V4.1) 支持 low/high/max（medium → high，xhigh → max）',
        };
    }
    if ((prov === 'deepseek' || host === 'api.deepseek.com') && /deepseek[-_.]?v4/i.test(shortModel)) {
        return {
            wireMode: 'deepseek_v4',
            supported: ['none', 'low', 'medium', 'high', 'max'],
            overrides: { xhigh: 'max' },
            reason: 'DeepSeek V4 支持 low/medium/high/max（xhigh → max）',
        };
    }
    if (prov === 'zai' || host.includes('z.ai') || host.includes('bigmodel.cn')) {
        if (/glm[-_.]?5\.2/i.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['none', 'high', 'max'],
                overrides: { xhigh: 'max' },
                reason: 'GLM-5.2 支持 high/max（low/medium → high，xhigh → max）',
            };
        }
        if (/glm[-_.]?5\.3/i.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['none', 'low', 'medium', 'high', 'max'],
                overrides: { xhigh: 'max' },
                reason: 'GLM-5.3 支持 low/medium/high/max（xhigh → max）',
            };
        }
    }
    if (prov === 'kimi-coding' || prov === 'moonshot' || host.includes('moonshot.') || host.includes('kimi.com')) {
        if (/kimi[-_.]?k3/i.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['none', 'low', 'high', 'max'],
                overrides: { medium: 'high', xhigh: 'max' },
                reason: 'Kimi K3 支持 low/high/max（medium → high，xhigh → max）',
            };
        }
        if (/kimi[-_.]?k2/i.test(shortModel)) {
            return {
                wireMode: 'reasoning_effort',
                supported: ['none', 'low', 'medium', 'high'],
                reason: 'Kimi K2 最高支持 high',
            };
        }
    }
    if (prov === 'minimax' || prov === 'minimax-cn' || host.includes('minimax.')) {
        if (/minimax[-_.]?m3/i.test(shortModel)) {
            return {
                wireMode: 'minimax_adaptive',
                adaptiveOnly: true,
                reason: 'MiniMax M3 使用自适应思考模式（adaptive + reasoning_split）',
            };
        }
    }
    // Unknown providers, new models, NVIDIA NIM, or generic relays pass through verbatim.
    return { wireMode: 'reasoning_effort' };
}
function resolveEffectiveEffort(provider, modelName, apiUrl, requestedEffort, apiFormat = 'openai', bypassStaticClamp = false) {
    const staticPolicy = matchStaticPolicy(provider, modelName, apiUrl, apiFormat);
    const runtimeCap = getRuntimeEffortCap(apiUrl, modelName);
    if (runtimeCap?.unsupported) {
        return {
            requested: requestedEffort,
            stripped: true,
            redirected: true,
            source: 'runtime',
            wireMode: staticPolicy.wireMode,
            reason: runtimeCap.reason || '接口不支持思考强度参数，已自动剥离',
        };
    }
    if (!bypassStaticClamp && staticPolicy.adaptiveOnly) {
        const active = requestedEffort !== 'none';
        return {
            requested: requestedEffort,
            effective: requestedEffort,
            stripped: false,
            adaptiveOnly: active,
            redirected: active,
            source: 'static',
            wireMode: staticPolicy.wireMode,
            ...(active && staticPolicy.reason ? { reason: staticPolicy.reason } : {}),
        };
    }
    const staticEffective = !bypassStaticClamp && staticPolicy.supported
        ? clampEffort(requestedEffort, staticPolicy.supported, staticPolicy.overrides)
        : requestedEffort;
    const staticRedirected = staticEffective !== requestedEffort;
    if (!bypassStaticClamp && runtimeCap?.allowedLevels?.length) {
        const runtimeEffective = clampEffort(staticEffective, runtimeCap.allowedLevels);
        const runtimeChanged = runtimeEffective !== staticEffective;
        const totalRedirected = runtimeEffective !== requestedEffort;
        return {
            requested: requestedEffort,
            effective: runtimeEffective,
            stripped: false,
            redirected: totalRedirected,
            source: !totalRedirected ? 'passthrough' : runtimeChanged || !staticRedirected ? 'runtime' : 'static',
            wireMode: staticPolicy.wireMode,
            ...(!totalRedirected ? {} : { reason: runtimeChanged || !staticRedirected ? runtimeCap.reason : staticPolicy.reason }),
            supportedLevels: runtimeCap.allowedLevels,
        };
    }
    return {
        requested: requestedEffort,
        effective: staticEffective,
        stripped: false,
        redirected: staticRedirected,
        source: staticRedirected ? 'static' : 'passthrough',
        wireMode: staticPolicy.wireMode,
        ...(staticRedirected && staticPolicy.reason ? { reason: staticPolicy.reason } : {}),
        ...(!bypassStaticClamp && staticPolicy.supported ? { supportedLevels: staticPolicy.supported } : {}),
    };
}
function getProviderEffortRouteMap(provider, modelName, apiUrl, apiFormat = 'openai') {
    const out = {};
    for (const lvl of exports.UI_THINKING_LEVELS) {
        const res = resolveEffectiveEffort(provider, modelName, apiUrl, lvl, apiFormat);
        let badgeText;
        if (res.stripped) {
            badgeText = '→ 默认';
        }
        else if (res.adaptiveOnly) {
            badgeText = '→ 自适应';
        }
        else if (res.redirected && res.effective && res.effective !== lvl) {
            badgeText = `→ ${exports.EFFORT_DISPLAY_LABEL[res.effective]}`;
        }
        out[lvl] = {
            requested: lvl,
            ...(res.effective ? { effective: res.effective } : {}),
            redirected: res.redirected,
            stripped: res.stripped,
            ...(res.adaptiveOnly ? { adaptiveOnly: true } : {}),
            source: res.source,
            ...(badgeText ? { badgeText } : {}),
            ...(res.reason ? { reason: res.reason } : {}),
        };
    }
    return out;
}
// ─── Runtime HTTP 400 / 422 Error Classification & Recovery ────────────────
function extractErrorDetails(errorBody) {
    const trimmed = (errorBody || '').trim();
    if (!trimmed)
        return { text: '', param: '' };
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
            const parsed = JSON.parse(trimmed);
            const parts = [];
            let param = '';
            if (typeof parsed.message === 'string')
                parts.push(parsed.message);
            if (typeof parsed.error === 'string')
                parts.push(parsed.error);
            else if (parsed.error && typeof parsed.error === 'object') {
                if (typeof parsed.error.message === 'string')
                    parts.push(parsed.error.message);
                if (typeof parsed.error.param === 'string')
                    param = parsed.error.param;
            }
            if (typeof parsed.detail === 'string')
                parts.push(parsed.detail);
            else if (Array.isArray(parsed.detail)) {
                for (const item of parsed.detail) {
                    if (!item || typeof item !== 'object')
                        continue;
                    const entry = item;
                    if (typeof entry.msg === 'string')
                        parts.push(entry.msg);
                    if (typeof entry.message === 'string')
                        parts.push(entry.message);
                    if (!param && Array.isArray(entry.loc)) {
                        param = entry.loc.map(String).join('.');
                    }
                }
            }
            if (parts.length || param)
                return { text: parts.join('\n') || trimmed, param };
        }
        catch {
            // Fall back to plain text below.
        }
    }
    return { text: trimmed, param: '' };
}
const REASONING_FIELD_RE = /\b(?:reasoning_effort|reasoning\.effort|thinking_level|thinkingLevel|thinking_budget|thinkingBudget|output_config(?:\.effort)?)\b/i;
function isReasoningRejectionError(status, errorBody) {
    if (status !== 400 && status !== 422)
        return false;
    const { text, param } = extractErrorDetails(errorBody);
    const combined = `${param}\n${text}`;
    if (/thought[_\s-]*signature/i.test(combined))
        return false;
    const hasExplicitField = REASONING_FIELD_RE.test(combined);
    if (/\b(?:schema|parameters)\b/i.test(text) && !hasExplicitField)
        return false;
    if (hasExplicitField)
        return true;
    const mentionsReasoningWord = /\b(?:reasoning|thinking)\b/i.test(combined);
    const mentionsRejection = /\b(?:unsupported|unrecognized|unknown|invalid|must be|not allowed|not supported|not permitted|unexpected|extra_forbidden|extra inputs are not permitted|does not support)\b/i.test(text);
    return mentionsReasoningWord && mentionsRejection;
}
const ALLOWED_ENUM_ANCHOR_RE = /(?<![a-z_-])(?:must be one of|one of|allowed(?:\s+values)?|valid(?:\s+values)?|supported(?:\s+values)?|input should be|expected|enum)\s*[:(]?\s*([^\n.;]+)/gi;
const NEGATION_PREFIX_RE = /\b(?:not|no|never|isn't|aren't|invalid|unsupported|disallowed)\s+$/i;
function parseAllowedEffortsFromError(errorBody) {
    const { text } = extractErrorDetails(errorBody);
    if (!text)
        return [];
    const found = new Set();
    for (const match of text.matchAll(ALLOWED_ENUM_ANCHOR_RE)) {
        const matchIdx = match.index ?? 0;
        const prefix = text.slice(Math.max(0, matchIdx - 24), matchIdx);
        if (NEGATION_PREFIX_RE.test(prefix))
            continue;
        const snippet = match[1] || '';
        for (const tokenMatch of snippet.matchAll(/\b(none|minimal|low|medium|high|xhigh|max)\b/gi)) {
            found.add(tokenMatch[1].toLowerCase());
        }
    }
    return exports.EFFORT_LADDER.filter((lvl) => found.has(lvl));
}
const FIELD_UNSUPPORTED_RE = /\b(?:unrecognized request argument|unknown field|extra_forbidden|extra inputs are not permitted|does not support reasoning|reasoning_effort is not supported|reasoning is not supported|thinking_level is not supported|thinking is not supported|not supported for this model)\b/i;
function computeNextDowngradeAttempt(current, errorBody) {
    const parsed = parseAllowedEffortsFromError(errorBody);
    if (parsed.length > 0) {
        const remaining = parsed.filter((lvl) => lvl !== current);
        const nonNone = remaining.filter((lvl) => lvl !== 'none');
        if (nonNone.length > 0) {
            return {
                nextEffort: clampEffort(current, nonNone),
                strip: false,
                learnedAllowed: parsed,
            };
        }
        if (remaining.includes('none')) {
            return { nextEffort: 'none', strip: false, learnedAllowed: parsed };
        }
        return { strip: true };
    }
    const { text } = extractErrorDetails(errorBody);
    if (FIELD_UNSUPPORTED_RE.test(text)) {
        return { strip: true };
    }
    const stepIdx = STEP_DOWN_LADDER.indexOf(current);
    if (stepIdx > 0) {
        return { nextEffort: STEP_DOWN_LADDER[stepIdx - 1], strip: false };
    }
    return { strip: true };
}
function formatEffortRouteNotice(resolution) {
    if (!resolution || !resolution.redirected)
        return undefined;
    if (resolution.stripped) {
        return '[思考强度路由] 当前接口不支持思考强度参数，已自动剥离并按模型默认模式发送。\n';
    }
    if (resolution.adaptiveOnly) {
        return '[思考强度路由] 当前模型采用自适应思考（adaptive），已自动启用自适应思考模式。\n';
    }
    if (resolution.effective && resolution.effective !== resolution.requested) {
        const effLabel = exports.EFFORT_DISPLAY_LABEL[resolution.effective] || resolution.effective;
        const reqLabel = exports.EFFORT_DISPLAY_LABEL[resolution.requested] || resolution.requested;
        const suffix = resolution.source === 'runtime' ? '（已自动降级适配并缓存）' : '';
        return `[思考强度路由] 当前路由最高/实际映射为 ${effLabel}，已将 ${reqLabel} 自动路由为 ${effLabel}${suffix}。\n`;
    }
    return undefined;
}
//# sourceMappingURL=reasoningPolicy.js.map