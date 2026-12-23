/**
 * Standalone Hermes-style model configuration loader.
 * Reads `~/.gemini/antigravity/hermes_models.yaml` (or `models.yaml`) and `.env`.
 * Zero runtime dependency on Hermes Agent installation or Python.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import type { CustomModel } from '../proxy';
import { getEnvPreferDotEnv, hasUsableSecret, loadHermesDotEnv } from './dotenv';
import {
  apiModeToFormat,
  canonicalApiMode,
  compactModelName,
  DEFAULT_THINKING_LEVELS,
  detectApiModeForUrl,
  formatCompactModelDisplayName,
  getHermesProvider,
  isThinkingModelCandidate,
  NATIVE_THINKING_LEVEL_VALUE,
  normalizeProviderId,
  THINKING_LEVEL_ORDER,
  THINKING_LEVEL_SUFFIX,
  type ApiFormat,
  type HermesApiMode,
  type ThinkingLevelKey,
} from './providerRegistry';
import { parseYaml } from './yamlParser';
import { getGeminiVersion, normalizeGeminiBaseUrl } from './geminiNativeAdapter';
import { getAnthropicMaxOutput } from './anthropicAdapter';

export interface RedactedHermesModel {
  name: string;
  displayName: string;
  baseDisplayName: string;
  scopeKey: string;
  modelKey: string;
  provider: string;
  apiFormat: ApiFormat;
  apiMode: HermesApiMode;
  apiUrl: string;
  externalModelName: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  reasoningEffort?: string;
  thinkingBudget?: number;
  thinkingLevels?: ThinkingLevelKey[];
  thinkingLevelVariant?: ThinkingLevelKey;
  nativeThinkingLevel?: number;
  supportsThinking?: boolean;
  supportsVision?: boolean;
  hasApiKey: boolean;
  source: 'model' | 'providers' | 'custom_providers';
}

export interface HermesConfigSnapshot {
  dataDirectory: string;
  yamlPath: string;
  envPath: string;
  yamlExists: boolean;
  envExists: boolean;
  models: CustomModel[];
  redactedModels: RedactedHermesModel[];
  warnings: string[];
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

function asPositiveInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

function asBool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function isLoopbackOrPrivateUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
}

function expandEnvPlaceholders(raw: string, dotEnv: Record<string, string>): string {
  return raw.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => {
    return getEnvPreferDotEnv(name, dotEnv);
  });
}

function slugSegment(raw: string): string {
  const cleaned = (raw || '').trim().replace(/^models\//i, '');
  const ascii = cleaned
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  if (/[^\u0020-\u007e]/.test(cleaned) || !ascii) {
    const hash8 = createHash('sha256').update(cleaned).digest('hex').slice(0, 8);
    return ascii ? `${ascii}-${hash8}` : `u-${hash8}`;
  }
  return ascii;
}

function resolveYamlPath(dataDirectory: string): { yamlPath: string; exists: boolean } {
  const primary = path.join(dataDirectory, 'hermes_models.yaml');
  if (fs.existsSync(primary)) return { yamlPath: primary, exists: true };
  const legacyAlt = path.join(dataDirectory, 'models.yaml');
  if (fs.existsSync(legacyAlt)) return { yamlPath: legacyAlt, exists: true };
  return { yamlPath: primary, exists: false };
}

function resolveCredential(
  providerId: string,
  entry: Record<string, unknown>,
  dotEnv: Record<string, string>,
): { apiKey: string; baseUrlOverride?: string } {
  const inlineKey = asString(entry.api_key ?? entry.apiKey);
  if (hasUsableSecret(inlineKey)) {
    return { apiKey: inlineKey };
  }
  const preset = getHermesProvider(providerId);
  const baseUrlOverride = preset?.baseUrlEnvVar ? getEnvPreferDotEnv(preset.baseUrlEnvVar, dotEnv) : '';
  const explicitEnvKey = asString(entry.key_env ?? entry.api_key_env ?? entry.apiKeyEnv);
  if (explicitEnvKey) {
    const val = getEnvPreferDotEnv(explicitEnvKey, dotEnv);
    if (hasUsableSecret(val)) {
      return { apiKey: val, ...(baseUrlOverride ? { baseUrlOverride } : {}) };
    }
  }
  if (preset) {
    for (const envVar of preset.apiKeyEnvVars) {
      const val = getEnvPreferDotEnv(envVar, dotEnv);
      if (hasUsableSecret(val)) {
        return { apiKey: val, ...(baseUrlOverride ? { baseUrlOverride } : {}) };
      }
    }
    return { apiKey: '', ...(baseUrlOverride ? { baseUrlOverride } : {}) };
  }
  return { apiKey: '' };
}

function inferDefaultsForModel(
  externalModelName: string,
  format: ApiFormat,
): {
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsThinking?: boolean;
  supportsVision?: boolean;
} {
  const lower = externalModelName.toLowerCase();
  const [gemMajor] = getGeminiVersion(lower);
  if (format === 'google' || gemMajor >= 2) {
    return {
      contextWindow: 1_048_576,
      maxOutputTokens: 65_536,
      supportsThinking: gemMajor >= 3 || lower.includes('2.5') || lower.includes('thinking'),
      supportsVision: true,
    };
  }
  if (format === 'anthropic' || lower.includes('claude')) {
    return {
      contextWindow: 200_000,
      maxOutputTokens: getAnthropicMaxOutput(externalModelName),
      supportsThinking: /claude-(?:3-7|sonnet-4|opus-4|haiku-4|4|5|fable)/i.test(lower),
      supportsVision: true,
    };
  }
  return {};
}

function normalizeEffort(raw: unknown): CustomModel['reasoningEffort'] | undefined {
  const val = asString(raw).toLowerCase();
  if (
    val === 'none' ||
    val === 'minimal' ||
    val === 'low' ||
    val === 'medium' ||
    val === 'high' ||
    val === 'xhigh' ||
    val === 'max'
  ) {
    return val;
  }
  if (val === 'extra') return 'xhigh';
  if (val === 'ultra') return 'max';
  return undefined;
}

function pickStringRecord(raw: unknown): Record<string, string> | undefined {
  const rec = asRecord(raw);
  if (!rec) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

type ParsedThinkingLevels =
  | { mode: 'inherit' }
  | { mode: 'off' }
  | { mode: 'levels'; levels: ThinkingLevelKey[] };

const TRAILING_THINKING_SUFFIX_RE = /\s*\((low|medium|high|xhigh|max)(?:\s+thinking)?\)\s*$/i;

export function stripTrailingThinkingSuffix(label: string): string {
  return (label || '').replace(TRAILING_THINKING_SUFFIX_RE, '').trim() || label;
}

function normalizeThinkingLevelToken(raw: unknown): ThinkingLevelKey | 'off' | undefined {
  const val = asString(raw).toLowerCase();
  if (!val) return undefined;
  if (val === 'off' || val === 'none' || val === 'false' || val === 'disabled') return 'off';
  if (val === 'extra') return 'xhigh';
  if (val === 'ultra') return 'max';
  if (val === 'low' || val === 'medium' || val === 'high' || val === 'xhigh' || val === 'max') return val;
  return undefined;
}

export function parseThinkingLevels(raw: unknown): ParsedThinkingLevels {
  if (raw === undefined || raw === null) return { mode: 'inherit' };
  if (raw === false) return { mode: 'off' };
  if (typeof raw === 'string') {
    const val = raw.trim().toLowerCase();
    if (!val) return { mode: 'inherit' };
    if (val === 'auto' || val === 'all' || val === 'default' || val === 'multi') {
      return { mode: 'levels', levels: [...DEFAULT_THINKING_LEVELS] };
    }
    const norm = normalizeThinkingLevelToken(val);
    if (norm === 'off') return { mode: 'off' };
    if (norm) return { mode: 'levels', levels: [norm] };
    return { mode: 'inherit' };
  }
  if (Array.isArray(raw)) {
    if (raw.length === 0) return { mode: 'off' };
    const set = new Set<ThinkingLevelKey>();
    for (const item of raw) {
      const norm = normalizeThinkingLevelToken(item);
      if (norm && norm !== 'off') set.add(norm);
    }
    if (set.size === 0) return { mode: 'off' };
    const levels = THINKING_LEVEL_ORDER.filter((lvl) => set.has(lvl));
    return { mode: 'levels', levels };
  }
  return { mode: 'inherit' };
}

interface BuildModelArgs {
  scopeKey: string;
  modelKey: string;
  externalModelName: string;
  providerId: string;
  apiUrl: string;
  apiKey: string;
  explicitApiMode?: HermesApiMode;
  entryOverrides: Record<string, unknown>;
  providerDefaults: Record<string, unknown>;
  preserveNamespace?: boolean;
  source: 'model' | 'providers' | 'custom_providers';
}

function buildCustomModels(args: BuildModelArgs): Array<{ model: CustomModel; redacted: RedactedHermesModel }> {
  const {
    scopeKey,
    modelKey,
    externalModelName,
    providerId,
    apiUrl,
    apiKey,
    explicitApiMode,
    entryOverrides,
    providerDefaults,
    preserveNamespace,
    source,
  } = args;

  const detectedMode = detectApiModeForUrl(apiUrl);
  const preset = getHermesProvider(providerId);
  const apiMode: HermesApiMode = explicitApiMode || detectedMode || preset?.apiMode || 'chat_completions';
  const apiFormat = apiModeToFormat(apiMode);
  const normalizedUrl = apiFormat === 'google' ? normalizeGeminiBaseUrl(apiUrl) : apiUrl.replace(/\/+$/, '');

  const inferred = inferDefaultsForModel(externalModelName, apiFormat);
  const contextWindow =
    asPositiveInt(entryOverrides.context_length ?? entryOverrides.contextLength) ??
    asPositiveInt(providerDefaults.context_length ?? providerDefaults.contextLength) ??
    inferred.contextWindow;
  const explicitMaxOutputTokens =
    asPositiveInt(entryOverrides.max_output_tokens ?? entryOverrides.maxOutputTokens) ??
    asPositiveInt(providerDefaults.max_output_tokens ?? providerDefaults.maxOutputTokens) ??
    inferred.maxOutputTokens;
  const baseReasoningEffort =
    normalizeEffort(entryOverrides.reasoning_effort ?? entryOverrides.reasoningEffort) ??
    normalizeEffort(providerDefaults.reasoning_effort ?? providerDefaults.reasoningEffort);
  const thinkingBudget =
    asPositiveInt(entryOverrides.thinking_budget ?? entryOverrides.thinkingBudget) ??
    asPositiveInt(providerDefaults.thinking_budget ?? providerDefaults.thinkingBudget);
  const explicitSupportsThinking =
    asBool(entryOverrides.supports_thinking ?? entryOverrides.supportsThinking) ??
    asBool(providerDefaults.supports_thinking ?? providerDefaults.supportsThinking);
  const supportsVision =
    asBool(entryOverrides.supports_vision ?? entryOverrides.supportsVision) ??
    asBool(providerDefaults.supports_vision ?? providerDefaults.supportsVision) ??
    inferred.supportsVision;
  const allowUnauthorized =
    asBool(entryOverrides.allow_unauthorized ?? entryOverrides.allowUnauthorized) ??
    asBool(providerDefaults.allow_unauthorized ?? providerDefaults.allowUnauthorized) ??
    false;

  const extraBody = {
    ...(asRecord(providerDefaults.extra_body ?? providerDefaults.extraBody) || {}),
    ...(asRecord(entryOverrides.extra_body ?? entryOverrides.extraBody) || {}),
  };
  const customHeaders = {
    ...(preset?.defaultHeaders || {}),
    ...(pickStringRecord(providerDefaults.extra_headers ?? providerDefaults.extraHeaders) || {}),
    ...(pickStringRecord(entryOverrides.extra_headers ?? entryOverrides.extraHeaders) || {}),
  };

  const displayName =
    asString(entryOverrides.display_name ?? entryOverrides.displayName) ||
    formatCompactModelDisplayName({
      modelKey,
      scopeKey,
      providerId,
      providerName: asString(providerDefaults.name),
      apiUrl: normalizedUrl,
      preserveNamespace,
    });

  const description =
    asString(entryOverrides.description) ||
    asString(providerDefaults.description) ||
    `Hermes (${source}: ${scopeKey})`;

  const timeout =
    asPositiveInt(entryOverrides.timeout ?? entryOverrides.request_timeout_seconds) ??
    asPositiveInt(providerDefaults.timeout ?? providerDefaults.request_timeout_seconds);

  const idleTimeout =
    asPositiveInt(entryOverrides.idle_timeout ?? entryOverrides.idleTimeout) ??
    asPositiveInt(providerDefaults.idle_timeout ?? providerDefaults.idleTimeout);

  const systemPrompt =
    asString(entryOverrides.system_prompt ?? entryOverrides.systemPrompt) ||
    asString(providerDefaults.system_prompt ?? providerDefaults.systemPrompt);

  const uniqueName = `models/hermes/${slugSegment(scopeKey)}/${slugSegment(modelKey)}`;
  const resolvedProvider =
    providerId || (apiFormat === 'google' ? 'gemini' : apiFormat === 'anthropic' ? 'anthropic' : 'custom');

  const rawThinkingLevels =
    entryOverrides.thinking_levels !== undefined
      ? entryOverrides.thinking_levels
      : entryOverrides.thinkingLevels !== undefined
        ? entryOverrides.thinkingLevels
        : providerDefaults.thinking_levels !== undefined
          ? providerDefaults.thinking_levels
          : providerDefaults.thinkingLevels;
  const thinkingSpec = parseThinkingLevels(rawThinkingLevels);
  const inferredThinkingCandidate =
    thinkingSpec.mode === 'off'
      ? false
      : thinkingSpec.mode === 'levels'
        ? true
        : (explicitSupportsThinking ??
          (baseReasoningEffort !== undefined
            ? baseReasoningEffort !== 'none'
            : (inferred.supportsThinking ?? isThinkingModelCandidate(externalModelName, apiFormat))));
  let maxOutputTokens = explicitMaxOutputTokens;
  if (maxOutputTokens === undefined && apiFormat === 'openai' && inferredThinkingCandidate) {
    // Reasoning models can easily consume 4000 tokens in thought alone before emitting answer text.
    const baseDefault =
      providerId === 'nvidia' || normalizedUrl.toLowerCase().includes('integrate.api.nvidia.com') ? 16_384 : 32_768;
    maxOutputTokens =
      contextWindow !== undefined
        ? Math.min(baseDefault, Math.max(4_096, Math.floor(contextWindow / 2)))
        : baseDefault;
  }

  const makeEntry = (opts: {
    name: string;
    label: string;
    baseDisplayName: string;
    reasoningEffort?: CustomModel['reasoningEffort'];
    supportsThinking?: boolean;
    budget?: number;
    thinkingLevels?: ThinkingLevelKey[];
    thinkingLevelVariant?: ThinkingLevelKey;
    nativeThinkingLevel?: number;
  }): { model: CustomModel; redacted: RedactedHermesModel } => {
    const model: CustomModel = {
      name: opts.name,
      displayName: opts.label,
      description,
      provider: resolvedProvider,
      apiFormat,
      apiMode,
      apiUrl: normalizedUrl,
      apiKey,
      externalModelName,
      enabled: true,
      allowUnauthorized,
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
      ...(opts.reasoningEffort !== undefined ? { reasoningEffort: opts.reasoningEffort } : {}),
      ...(opts.budget !== undefined ? { thinkingBudget: opts.budget } : {}),
      ...(opts.supportsThinking !== undefined ? { supportsThinking: opts.supportsThinking } : {}),
      ...(opts.nativeThinkingLevel !== undefined ? { nativeThinkingLevel: opts.nativeThinkingLevel } : {}),
      ...(supportsVision !== undefined ? { supportsVision } : {}),
      ...(timeout !== undefined ? { timeout: timeout < 1000 ? timeout * 1000 : timeout } : {}),
      ...(idleTimeout !== undefined ? { idleTimeout: idleTimeout < 1000 ? idleTimeout * 1000 : idleTimeout } : {}),
      ...(systemPrompt ? { systemPrompt } : {}),
      ...(Object.keys(extraBody).length ? { extraBody } : {}),
      ...(Object.keys(customHeaders).length ? { customHeaders } : {}),
    };
    const redacted: RedactedHermesModel = {
      name: model.name,
      displayName: model.displayName,
      baseDisplayName: opts.baseDisplayName,
      scopeKey,
      modelKey,
      provider: model.provider,
      apiFormat: model.apiFormat || 'openai',
      apiMode,
      apiUrl: model.apiUrl,
      externalModelName: model.externalModelName,
      contextWindow: model.contextWindow,
      maxOutputTokens: model.maxOutputTokens,
      reasoningEffort: model.reasoningEffort,
      thinkingBudget: model.thinkingBudget,
      ...(opts.thinkingLevels !== undefined ? { thinkingLevels: opts.thinkingLevels } : {}),
      ...(opts.thinkingLevelVariant !== undefined ? { thinkingLevelVariant: opts.thinkingLevelVariant } : {}),
      ...(opts.nativeThinkingLevel !== undefined ? { nativeThinkingLevel: opts.nativeThinkingLevel } : {}),
      supportsThinking: model.supportsThinking,
      supportsVision: model.supportsVision,
      hasApiKey: Boolean(apiKey),
      source,
    };
    return { model, redacted };
  };

  if (thinkingSpec.mode === 'off') {
    return [
      makeEntry({
        name: uniqueName,
        label: displayName,
        baseDisplayName: stripTrailingThinkingSuffix(displayName),
        supportsThinking: false,
        thinkingLevels: [],
      }),
    ];
  }

  if (thinkingSpec.mode === 'levels') {
    const levels = thinkingSpec.levels;
    if (levels.length === 1) {
      const lvl = levels[0];
      const effort: CustomModel['reasoningEffort'] = lvl;
      const nativeLevel = NATIVE_THINKING_LEVEL_VALUE[lvl];
      return [
        makeEntry({
          name: uniqueName,
          label: displayName,
          baseDisplayName: stripTrailingThinkingSuffix(displayName),
          reasoningEffort: effort,
          supportsThinking: true,
          budget: thinkingBudget,
          thinkingLevels: [lvl],
          thinkingLevelVariant: lvl,
          nativeThinkingLevel: nativeLevel,
        }),
      ];
    }
    const baseLabel = stripTrailingThinkingSuffix(displayName);
    return levels.map((lvl) => {
      const effort: CustomModel['reasoningEffort'] = lvl;
      const nativeLevel = NATIVE_THINKING_LEVEL_VALUE[lvl];
      return makeEntry({
        name: `${uniqueName}@${lvl}`,
        label: `${baseLabel} (${THINKING_LEVEL_SUFFIX[lvl]})`,
        baseDisplayName: baseLabel,
        reasoningEffort: effort,
        supportsThinking: true,
        budget: thinkingBudget,
        thinkingLevels: [...levels],
        thinkingLevelVariant: lvl,
        nativeThinkingLevel: nativeLevel,
      });
    });
  }

  const supportsThinking =
    explicitSupportsThinking ?? (baseReasoningEffort !== undefined ? baseReasoningEffort !== 'none' : inferred.supportsThinking);
  return [
    makeEntry({
      name: uniqueName,
      label: displayName,
      baseDisplayName: stripTrailingThinkingSuffix(displayName),
      reasoningEffort: baseReasoningEffort,
      supportsThinking,
      budget: thinkingBudget,
    }),
  ];
}

function expandProviderBlock(
  scopeKey: string,
  entry: Record<string, unknown>,
  source: 'providers' | 'custom_providers',
  dotEnv: Record<string, string>,
  warnings: string[],
  models: CustomModel[],
  redactedModels: RedactedHermesModel[],
  seenNames: Set<string>,
): void {
  if (entry.enabled === false) return;

  const rawProvider = asString(entry.provider) || scopeKey;
  const providerId = normalizeProviderId(rawProvider) || 'custom';
  const preset = getHermesProvider(providerId);
  const { apiKey, baseUrlOverride } = resolveCredential(providerId, entry, dotEnv);

  const rawBaseUrl = expandEnvPlaceholders(
    asString(entry.base_url ?? entry.baseUrl ?? entry.url ?? entry.api) || baseUrlOverride || preset?.defaultBaseUrl || '',
    dotEnv,
  );
  if (!rawBaseUrl) {
    warnings.push(`[${scopeKey}] 缺少 base_url，已跳过该服务商配置。`);
    return;
  }
  try {
    const parsed = new URL(rawBaseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      warnings.push(`[${scopeKey}] base_url 协议无效 (${rawBaseUrl})，仅支持 http/https。`);
      return;
    }
  } catch {
    warnings.push(`[${scopeKey}] base_url 格式无效 (${rawBaseUrl})。`);
    return;
  }

  const rawMode = asString(entry.api_mode ?? entry.apiMode ?? entry.transport);
  const explicitApiMode = rawMode ? canonicalApiMode(rawMode) : undefined;
  if (rawMode && !explicitApiMode) {
    warnings.push(`[${scopeKey}] 未识别的 api_mode "${rawMode}"，将按 URL 自动推断。`);
  }

  // Collect model definitions from `models:` map/array and optional default `model:` / `default_model:`
  const collected = new Map<string, { externalModelName: string; overrides: Record<string, unknown> }>();

  const modelsNode = entry.models;
  if (Array.isArray(modelsNode)) {
    for (const item of modelsNode) {
      if (typeof item === 'string' && item.trim()) {
        const key = item.trim();
        collected.set(key, { externalModelName: key, overrides: {} });
      } else {
        const rec = asRecord(item);
        const id = asString(rec?.id ?? rec?.model ?? rec?.name);
        if (id) {
          collected.set(id, { externalModelName: asString(rec?.model ?? rec?.external_model_name) || id, overrides: rec || {} });
        }
      }
    }
  } else {
    const modelsMap = asRecord(modelsNode);
    if (modelsMap) {
      for (const [modelKey, rawMeta] of Object.entries(modelsMap)) {
        if (!modelKey.trim()) continue;
        const meta = asRecord(rawMeta) || {};
        if (meta.enabled === false) continue;
        const externalModelName =
          asString(meta.model ?? meta.external_model_name ?? meta.externalModelName ?? meta.id) || modelKey.trim();
        collected.set(modelKey.trim(), { externalModelName, overrides: meta });
      }
    }
  }

  const defaultModel = asString(entry.model ?? entry.default_model ?? entry.defaultModel);
  if (defaultModel && !collected.has(defaultModel)) {
    collected.set(defaultModel, { externalModelName: defaultModel, overrides: {} });
  }

  // Provider credentials/URL saved with 0 selected models yet: skip quietly without emitting spurious warnings.
  if (collected.size === 0) {
    return;
  }

  const keyRequired = preset ? preset.keyRequired : !isLoopbackOrPrivateUrl(rawBaseUrl);
  if (keyRequired && !apiKey && !isLoopbackOrPrivateUrl(rawBaseUrl)) {
    const hintKey = asString(entry.key_env ?? entry.api_key_env) || preset?.apiKeyEnvVars[0] || 'API_KEY';
    warnings.push(`[${scopeKey}] 未在 .env 或配置中找到可用密钥 (${hintKey})，请求可能会返回 401/403。`);
  }

  const shortSlugCounts = new Map<string, number>();
  for (const modelKey of collected.keys()) {
    const shortSlug = compactModelName(modelKey);
    shortSlugCounts.set(shortSlug, (shortSlugCounts.get(shortSlug) || 0) + 1);
  }

  for (const [modelKey, spec] of collected.entries()) {
    const preserveNamespace = (shortSlugCounts.get(compactModelName(modelKey)) || 0) > 1;
    const variants = buildCustomModels({
      scopeKey,
      modelKey,
      externalModelName: spec.externalModelName,
      providerId,
      apiUrl: rawBaseUrl,
      apiKey,
      explicitApiMode,
      entryOverrides: spec.overrides,
      providerDefaults: entry,
      preserveNamespace,
      source,
    });
    for (const { model, redacted } of variants) {
      if (seenNames.has(model.name)) {
        warnings.push(`模型标识 ${model.name} 重复，已跳过后续定义。`);
        continue;
      }
      seenNames.add(model.name);
      models.push(model);
      redactedModels.push(redacted);
    }
  }
}

export function loadHermesModels(dataDirectory: string): HermesConfigSnapshot {
  const { yamlPath, exists: yamlExists } = resolveYamlPath(dataDirectory);
  const envPath = path.join(dataDirectory, '.env');
  const envExists = fs.existsSync(envPath);
  const warnings: string[] = [];
  const models: CustomModel[] = [];
  const redactedModels: RedactedHermesModel[] = [];

  let dotEnv: Record<string, string> = {};
  try {
    dotEnv = loadHermesDotEnv(dataDirectory);
  } catch (error) {
    warnings.push(`读取 .env 失败: ${(error as Error).message}`);
  }

  if (!yamlExists) {
    return { dataDirectory, yamlPath, envPath, yamlExists, envExists, models, redactedModels, warnings };
  }

  let doc: Record<string, unknown>;
  try {
    const rawYaml = fs.readFileSync(yamlPath, 'utf8');
    doc = parseYaml(rawYaml);
  } catch (error) {
    warnings.push(`解析 ${path.basename(yamlPath)} 失败: ${(error as Error).message}`);
    return { dataDirectory, yamlPath, envPath, yamlExists, envExists, models, redactedModels, warnings };
  }

  const seenNames = new Set<string>();

  // 1. Optional primary `model:` section (matching Hermes `model: default / provider / base_url / api_mode`)
  const modelSection = asRecord(doc.model);
  if (modelSection) {
    const defaultModel = asString(modelSection.default ?? modelSection.name ?? modelSection.model);
    const rawProvider = asString(modelSection.provider) || 'custom';
    if (defaultModel) {
      const beforeCount = redactedModels.length;
      expandProviderBlock(
        'primary',
        { ...modelSection, provider: rawProvider, model: defaultModel, name: asString(modelSection.display_name) || 'Default' },
        'providers',
        dotEnv,
        warnings,
        models,
        redactedModels,
        seenNames,
      );
      for (let i = beforeCount; i < redactedModels.length; i++) {
        redactedModels[i].source = 'model';
      }
    }
  }

  // 2. Named `providers:` dictionary
  const providersSection = asRecord(doc.providers);
  if (providersSection) {
    for (const [providerKey, rawEntry] of Object.entries(providersSection)) {
      const entry = asRecord(rawEntry);
      if (!entry) continue;
      expandProviderBlock(providerKey, entry, 'providers', dotEnv, warnings, models, redactedModels, seenNames);
    }
  }

  // 3. `custom_providers:` list
  if (Array.isArray(doc.custom_providers)) {
    doc.custom_providers.forEach((rawEntry, index) => {
      const entry = asRecord(rawEntry);
      if (!entry) return;
      const scopeKey = asString(entry.name) || `custom-${index + 1}`;
      expandProviderBlock(scopeKey, entry, 'custom_providers', dotEnv, warnings, models, redactedModels, seenNames);
    });
  }

  return { dataDirectory, yamlPath, envPath, yamlExists, envExists, models, redactedModels, warnings };
}
