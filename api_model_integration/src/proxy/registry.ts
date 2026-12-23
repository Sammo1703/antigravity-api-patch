/** Wire-format dispatch, independent from provider branding and authentication. */
import * as openai from './translators/openai';
import * as openaiResponses from './translators/openaiResponses';
import * as anthropic from './translators/anthropic';
import * as google from './translators/google';
import {
  ApiFormat,
  HermesApiMode,
  getHermesProvider,
  isOpenAIResponsesMode,
  resolveApiFormat,
} from '../hermes/providerRegistry';
import type { ToolSchemas } from './translators/utils';
import { normalizeArtifactCandidate, normalizeArtifactResponse, type ArtifactContext } from './artifactMetadata';

export interface TranslatorModule {
  [key: string]: unknown;
}
export interface ProviderHeaders {
  'Content-Type': string;
  [key: string]: string | undefined;
}

export function getTranslator(
  provider: string,
  apiFormat?: ApiFormat,
  apiUrl = '',
  apiMode?: HermesApiMode,
): TranslatorModule {
  const format = resolveApiFormat(provider, apiFormat, apiUrl);
  if (format === 'google') return google;
  if (format === 'anthropic') return anthropic;
  return isOpenAIResponsesMode(apiMode, apiUrl) ? openaiResponses : openai;
}

export function translateRequest(
  provider: string,
  body: unknown,
  modelName: string,
  apiFormat?: ApiFormat,
  stateKey?: string,
  apiUrl = '',
  apiMode?: HermesApiMode,
): unknown {
  const format = resolveApiFormat(provider, apiFormat, apiUrl);
  if (format === 'google') return google.mapGeminiToGoogle(body as never, modelName);
  if (format === 'anthropic') return anthropic.mapGeminiToAnthropic(body as never, modelName, stateKey);
  if (isOpenAIResponsesMode(apiMode, apiUrl)) {
    return openaiResponses.mapGeminiToOpenAIResponses(body as never, modelName, stateKey);
  }
  return openai.mapGeminiToOpenAI(body as never, modelName, stateKey);
}

export function translateResponse(
  provider: string,
  response: unknown,
  stateKey: string,
  apiFormat?: ApiFormat,
  toolSchemas?: ToolSchemas,
  artifactContext?: ArtifactContext,
  apiUrl = '',
  apiMode?: HermesApiMode,
): unknown {
  const format = resolveApiFormat(provider, apiFormat, apiUrl);
  const mapped =
    format === 'google'
      ? google.mapGoogleToGemini(response, stateKey)
      : format === 'anthropic'
        ? anthropic.mapAnthropicToGemini(response as never, stateKey, toolSchemas)
        : isOpenAIResponsesMode(apiMode, apiUrl)
          ? openaiResponses.mapOpenAIResponsesToGemini(response as never, stateKey, toolSchemas)
          : openai.mapOpenAIToGemini(response as never, stateKey, toolSchemas);
  return normalizeArtifactResponse(mapped, artifactContext);
}

export function translateStreamChunk(
  provider: string,
  chunk: unknown,
  stateKey: string,
  apiFormat?: ApiFormat,
  streamKey?: string,
  toolSchemas?: ToolSchemas,
  artifactContext?: ArtifactContext,
  apiUrl = '',
  apiMode?: HermesApiMode,
): unknown {
  const format = resolveApiFormat(provider, apiFormat, apiUrl);
  const mapped =
    format === 'google'
      ? google.mapGoogleChunkToGemini(chunk, stateKey)
      : format === 'anthropic'
        ? anthropic.mapAnthropicChunkToGemini(chunk as never, stateKey, streamKey, toolSchemas)
        : isOpenAIResponsesMode(apiMode, apiUrl)
          ? openaiResponses.mapOpenAIResponsesChunkToGemini(chunk as never, stateKey, streamKey, toolSchemas)
          : openai.mapOpenAIChunkToGemini(chunk as never, stateKey, streamKey, toolSchemas);
  // Normalize before customRequest records reasoning against the emitted arguments.
  return normalizeArtifactCandidate(mapped, artifactContext);
}

export function getProviderHeaders(provider: string, apiKey = '', apiFormat?: ApiFormat, apiUrl = ''): ProviderHeaders {
  const headers: ProviderHeaders = { 'Content-Type': 'application/json' };
  const format = resolveApiFormat(provider, apiFormat, apiUrl);
  if (format === 'anthropic') headers['anthropic-version'] = '2023-06-01';
  if (apiKey && apiKey !== 'none') {
    if (format === 'google') headers['x-goog-api-key'] = apiKey;
    else if (format === 'anthropic') headers['x-api-key'] = apiKey;
    else headers.Authorization = `Bearer ${apiKey}`;
  }
  const preset = getHermesProvider(provider);
  if (preset?.defaultHeaders) {
    Object.assign(headers, preset.defaultHeaders);
  }
  return headers;
}

export function getProviderUrl(
  baseUrl: string,
  modelName: string,
  isStream: boolean,
  translator: TranslatorModule | null,
): string {
  if (typeof translator?.getGoogleApiUrl === 'function')
    return translator.getGoogleApiUrl(baseUrl, modelName, isStream);
  const url = new URL(baseUrl);
  let pathname = url.pathname.replace(/\/+$/, '');
  const anthropicFormat = translator === anthropic;
  const responsesFormat = translator === openaiResponses;
  pathname = pathname.replace(/\/(?:chat\/completions|completions|messages|responses)$/, '');
  if (!pathname) pathname = '/v1';
  else if (anthropicFormat && !/\/v\d+(?:alpha|beta)?\d*$/i.test(pathname)) pathname += '/v1';
  pathname += anthropicFormat ? '/messages' : responsesFormat ? '/responses' : '/chat/completions';
  url.pathname = pathname;
  return url.toString();
}
