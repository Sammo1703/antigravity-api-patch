/**
 * OpenAI Responses API (/v1/responses) provider translator.
 * Handles Gemini ↔ OpenAI Responses API request/response mapping and SSE streaming events.
 */
import { readFileSync } from 'fs';

import log from 'electron-log';
import { assertUserImageParts, getImageSource, localFilePath, nestedFunctionResponseParts } from './images';
import {
  deriveDeterministicToolCallId,
  normalizeToolSchema,
  translateToolCallToNative,
  formatTranslatedResponse,
  normalizeToolArgs,
  ToolCallArgs,
  ToolSchemas,
} from './utils';
import {
  modelToolCallIds,
  activeStreamContexts,
  translatedToolCalls,
  stateTimestamps,
  touchStateTimestamp,
} from '../shared';
import { REASONING_TRUNCATED_FALLBACK_TEXT } from './openai';

// ─── Types ────────────────────────────────────────────────────────────────

interface GeminiTool {
  functionDeclarations?: GeminiFunctionDeclaration[];
}

interface GeminiFunctionDeclaration {
  name: string;
  description?: string;
  parameters?: { type: string; properties?: Record<string, unknown> };
  parametersJsonSchema?: Record<string, unknown>;
}

interface GeminiContent {
  role?: string;
  parts?: GeminiPart[];
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: {
    name: string;
    args: Record<string, unknown>;
    id?: string;
  };
  functionResponse?: {
    name: string;
    response: unknown;
    id?: string;
    parts?: GeminiPart[];
  };
  fileData?: { mimeType?: string; fileUri: string };
  inlineData?: { mimeType: string; data: string };
}

interface GeminiRequestBody {
  systemInstruction?: { parts: GeminiPart[] };
  contents?: GeminiContent[];
  tools?: GeminiTool[];
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
  };
}

type ResponsesUserContentPart =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string };

type ResponsesInputItem =
  | {
      type: 'message';
      role: 'user';
      content: string | ResponsesUserContentPart[];
    }
  | {
      type: 'message';
      role: 'assistant';
      content: { type: 'output_text'; text: string }[];
    }
  | {
      type: 'function_call';
      call_id: string;
      name: string;
      arguments: string;
    }
  | {
      type: 'function_call_output';
      call_id: string;
      output: string;
    };

export interface OpenAIResponsesTool {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict: boolean;
}

export interface OpenAIResponsesRequestBody {
  model: string;
  instructions?: string;
  input: ResponsesInputItem[];
  tools?: OpenAIResponsesTool[];
  max_output_tokens?: number;
  temperature?: number;
  reasoning?: {
    effort?: string;
    summary?: string;
  };
  store?: boolean;
  stream?: boolean;
}

interface ResponsesOutputContentPart {
  type?: string;
  text?: string;
  refusal?: string;
}

interface ResponsesOutputItem {
  id?: string;
  type?: string;
  role?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: ResponsesOutputContentPart[];
  summary?: { type?: string; text?: string }[];
}

interface ResponsesUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  input_tokens_details?: {
    cached_tokens?: number;
  };
}

export interface OpenAIResponsesObject {
  id?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: ResponsesOutputItem[];
  output_text?: string;
  usage?: ResponsesUsage;
  error?: { message?: string; code?: string } | null;
}

export interface OpenAIResponsesStreamEvent {
  type?: string;
  delta?: string;
  text?: string;
  output_index?: number;
  item_id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  item?: ResponsesOutputItem;
  part?: ResponsesOutputContentPart;
  response?: OpenAIResponsesObject;
}

interface GeminiCandidate {
  content: {
    parts: GeminiPart[];
    role: string;
  };
  finishReason: string;
  index: number;
}

interface GeminiGenerateContentResponse {
  candidates: GeminiCandidate[];
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
    cachedContentTokenCount?: number;
  };
}

// Track item_id -> output_index per stream so function_call argument deltas without output_index still match.
const streamItemIndices = new WeakMap<object, Map<string, number>>();
const streamNextAutoIndex = new WeakMap<object, number>();

function getItemIndexMap(ctx: object): Map<string, number> {
  let map = streamItemIndices.get(ctx);
  if (!map) {
    map = new Map<string, number>();
    streamItemIndices.set(ctx, map);
  }
  return map;
}

function resolveToolCallIndex(ctx: object, outputIndex?: number, itemId?: string): number {
  const map = getItemIndexMap(ctx);
  if (typeof outputIndex === 'number' && Number.isFinite(outputIndex)) {
    if (itemId) map.set(itemId, outputIndex);
    return outputIndex;
  }
  if (itemId && map.has(itemId)) return map.get(itemId)!;
  const next = streamNextAutoIndex.get(ctx) ?? 1000;
  streamNextAutoIndex.set(ctx, next + 1);
  if (itemId) map.set(itemId, next);
  return next;
}

// ─── REQUEST: Gemini → OpenAI Responses API ────────────────────────────────

function mapUserContentParts(parts: GeminiPart[]): ResponsesUserContentPart[] {
  const content: ResponsesUserContentPart[] = [];
  for (const part of parts) {
    const image = getImageSource(part);
    if (image) {
      content.push({
        type: 'input_image',
        image_url: image.type === 'url' ? image.url : `data:${image.media_type};base64,${image.data}`,
      });
    } else if (part.text) {
      content.push({ type: 'input_text', text: part.text });
    } else if (part.fileData) {
      const file = part.fileData;
      let text = `[File reference: ${file.fileUri} (${file.mimeType})]`;
      let url: URL | undefined;
      try {
        url = new URL(file.fileUri);
      } catch {
        // Preserve fallback for non-URL file references.
      }
      if (url?.protocol === 'file:') {
        const localPath = localFilePath(url);
        try {
          text = `[File content from ${file.fileUri}]:\n${readFileSync(localPath, 'utf-8')}`;
        } catch {
          // Preserve fallback for unreadable local files.
        }
      }
      content.push({ type: 'input_text', text });
    } else if (part.inlineData) {
      content.push({
        type: 'input_text',
        text: `[Inline data: ${part.inlineData.mimeType}, length: ${(part.inlineData.data || '').length} chars]`,
      });
    }
  }
  return content;
}

function compactUserContent(parts: ResponsesUserContentPart[]): string | ResponsesUserContentPart[] {
  return parts.some((part) => part.type === 'input_image')
    ? parts
    : parts.map((part) => (part.type === 'input_text' ? part.text : '')).join('\n');
}

export function mapGeminiToolsToOpenAIResponses(geminiTools: GeminiTool[]): OpenAIResponsesTool[] {
  if (!geminiTools || !Array.isArray(geminiTools)) return [];
  const tools: OpenAIResponsesTool[] = [];
  for (const toolGroup of geminiTools) {
    if (toolGroup.functionDeclarations && Array.isArray(toolGroup.functionDeclarations)) {
      for (const func of toolGroup.functionDeclarations) {
        const declaration = func.parametersJsonSchema ?? func.parameters;
        const params = normalizeToolSchema(declaration ?? { type: 'object', properties: {} });
        tools.push({
          type: 'function',
          name: func.name,
          description: func.description || '',
          parameters: params,
          strict: false,
        });
      }
    }
  }
  return tools;
}

export function mapGeminiToOpenAIResponses(
  geminiBody: GeminiRequestBody,
  modelName: string,
  stateKey = modelName,
): OpenAIResponsesRequestBody {
  const input: ResponsesInputItem[] = [];
  const historyCallIds = new Map<string, string[]>();
  const pendingToolResponseContent: ResponsesUserContentPart[] = [];
  const flushToolResponseContent = () => {
    if (!pendingToolResponseContent.length) return;
    input.push({
      type: 'message',
      role: 'user',
      content: compactUserContent([...pendingToolResponseContent]),
    });
    pendingToolResponseContent.length = 0;
  };

  let instructions: string | undefined;
  if (geminiBody.systemInstruction && geminiBody.systemInstruction.parts) {
    assertUserImageParts(geminiBody.systemInstruction.parts, 'system');
    const systemText = geminiBody.systemInstruction.parts.map((p) => p.text || '').join('');
    if (systemText) instructions = systemText;
  }

  if (geminiBody.contents) {
    for (let turnIndex = 0; turnIndex < geminiBody.contents.length; turnIndex++) {
      const item = geminiBody.contents[turnIndex];
      if (!item.parts) continue;
      assertUserImageParts(item.parts, item.role || 'user');
      const hasFunctionCall = item.parts.some((p) => p.functionCall);
      const hasFunctionResponse = item.parts.some((p) => p.functionResponse);
      if (!hasFunctionResponse) flushToolResponseContent();

      if (hasFunctionCall && item.role === 'model') {
        const assistantText = item.parts
          .filter((p) => !p.thought && typeof p.text === 'string' && p.text)
          .map((p) => p.text!)
          .join('');
        if (assistantText) {
          input.push({
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: assistantText }],
          });
        }
        let callIndex = 0;
        for (const p of item.parts) {
          if (!p.functionCall) continue;
          const callId =
            p.functionCall.id ||
            deriveDeterministicToolCallId(turnIndex, callIndex, p.functionCall.name, p.functionCall.args);
          callIndex += 1;
          const ids = historyCallIds.get(p.functionCall.name) || [];
          ids.push(callId);
          historyCallIds.set(p.functionCall.name, ids);
          let originalName = p.functionCall.name;
          let originalArgs = p.functionCall.args;
          const translatedInfo = translatedToolCalls.get(callId);
          if (translatedInfo) {
            originalName = translatedInfo.originalName;
            originalArgs = { CommandLine: translatedInfo.cmd, Cwd: translatedInfo.cwd };
          }
          input.push({
            type: 'function_call',
            call_id: callId,
            name: originalName,
            arguments: typeof originalArgs === 'string' ? originalArgs : JSON.stringify(originalArgs || {}),
          });
        }
      } else if (hasFunctionResponse) {
        for (const p of item.parts) {
          if (!p.thought) pendingToolResponseContent.push(...mapUserContentParts([p]));
          if (!p.functionResponse) continue;
          const nested = nestedFunctionResponseParts(p);
          if (nested.length) {
            const nestedContent = mapUserContentParts(nested);
            if (nestedContent.length) pendingToolResponseContent.push(...nestedContent);
          }
          const funcName = p.functionResponse.name || '';
          const modelTCIds = modelToolCallIds.get(stateKey) || {};
          const ids = historyCallIds.get(funcName) || [];
          const toolCallId = p.functionResponse.id || ids.shift() || modelTCIds[funcName] || `call_${funcName}`;
          if (p.functionResponse.id) {
            const matched = ids.indexOf(p.functionResponse.id);
            if (matched >= 0) ids.splice(matched, 1);
          }
          const responseData = p.functionResponse.response;
          let contentStr = '';
          const translatedInfo = translatedToolCalls.get(toolCallId);
          if (translatedInfo) {
            contentStr = formatTranslatedResponse(translatedInfo, responseData);
          } else {
            contentStr = typeof responseData === 'string' ? responseData : JSON.stringify(responseData || {});
          }
          input.push({
            type: 'function_call_output',
            call_id: toolCallId,
            output: contentStr,
          });
        }
      } else if (item.role === 'model') {
        const assistantText = item.parts
          .filter((p) => !p.thought && typeof p.text === 'string' && p.text)
          .map((p) => p.text!)
          .join('');
        if (assistantText) {
          input.push({
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: assistantText }],
          });
        }
      } else {
        const userParts = mapUserContentParts(item.parts);
        if (userParts.length > 0) {
          input.push({
            type: 'message',
            role: 'user',
            content: compactUserContent(userParts),
          });
        }
      }
    }
  }
  flushToolResponseContent();

  const lowerName = modelName.toLowerCase();
  const isReasoningFamily =
    /thinking|reasoning/i.test(lowerName) ||
    /(^|\/|^openai\/)(o1|o3|o4)(-|$|mini|pro)/i.test(lowerName) ||
    /(^|\/|^openai\/)gpt-[5-9](?:\.\d+)?(?:[-_]|$)/i.test(lowerName);

  const maxOutputTokens = geminiBody.generationConfig?.maxOutputTokens ?? 4000;
  const payload: OpenAIResponsesRequestBody = {
    model: modelName,
    ...(instructions ? { instructions } : {}),
    input,
    max_output_tokens: maxOutputTokens,
    ...(isReasoningFamily || geminiBody.generationConfig?.temperature === undefined
      ? {}
      : { temperature: geminiBody.generationConfig.temperature }),
    store: false,
  };

  if (geminiBody.tools && Array.isArray(geminiBody.tools)) {
    const tools = mapGeminiToolsToOpenAIResponses(geminiBody.tools);
    if (tools.length > 0) payload.tools = tools;
  }

  return payload;
}

// ─── RESPONSE HELPERS ──────────────────────────────────────────────────────

function buildFunctionCallPart(
  callId: string,
  name: string,
  rawArgs: string,
  modelName: string,
  toolSchemas?: ToolSchemas,
): GeminiPart {
  let args: ToolCallArgs = {};
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch (e) {
    log.debug('[OpenAI Responses] Tool args parse fallback:', (e as Error).message);
    args = {};
  }
  args = normalizeToolArgs(name, args, toolSchemas) as ToolCallArgs;
  const modelTCIds = modelToolCallIds.get(modelName) || {};
  modelTCIds[name] = callId;
  modelToolCallIds.set(modelName, modelTCIds);
  touchStateTimestamp(stateTimestamps.toolCallIds, modelName);

  const translated = translateToolCallToNative(name, args, toolSchemas);
  if (translated.name !== name) {
    translated.args = normalizeToolArgs(translated.name, translated.args, toolSchemas) as Record<string, unknown>;
    translatedToolCalls.set(callId, {
      originalName: name,
      translatedName: translated.name,
      cmd: args.CommandLine || '',
      cwd: args.Cwd || '',
    });
    touchStateTimestamp(stateTimestamps.translatedCalls, callId);
  }
  return {
    functionCall: {
      name: translated.name,
      args: translated.args as Record<string, unknown>,
      id: callId,
    },
  };
}

function mapFinishReason(resp?: OpenAIResponsesObject): string {
  if (!resp) return 'STOP';
  if (resp.status === 'incomplete') {
    const reason = resp.incomplete_details?.reason;
    if (reason === 'max_output_tokens') return 'MAX_TOKENS';
    if (reason === 'content_filter') return 'SAFETY';
  }
  return 'STOP';
}

// ─── NON-STREAMING RESPONSE: OpenAI Responses API → Gemini ────────────────

export function mapOpenAIResponsesToGemini(
  response: OpenAIResponsesObject,
  modelName: string,
  toolSchemas?: ToolSchemas,
): GeminiGenerateContentResponse {
  const parts: GeminiPart[] = [];
  const outputItems = Array.isArray(response.output) ? response.output : [];
  let hasTextOrTools = false;

  for (const item of outputItems) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'reasoning') {
      if (Array.isArray(item.summary)) {
        for (const s of item.summary) {
          if (typeof s?.text === 'string' && s.text) {
            parts.push({ text: s.text, thought: true });
          }
        }
      }
      if (Array.isArray(item.content)) {
        for (const c of item.content) {
          if (typeof c?.text === 'string' && c.text) {
            parts.push({ text: c.text, thought: true });
          }
        }
      }
    } else if (item.type === 'message' && Array.isArray(item.content)) {
      for (const c of item.content) {
        if (c?.type === 'output_text' && typeof c.text === 'string' && c.text) {
          parts.push({ text: c.text });
          hasTextOrTools = true;
        } else if (c?.type === 'refusal' && typeof c.refusal === 'string' && c.refusal) {
          parts.push({ text: c.refusal });
          hasTextOrTools = true;
        }
      }
    } else if (item.type === 'function_call' && item.name) {
      const callId = item.call_id || item.id || `call_${item.name}`;
      parts.push(buildFunctionCallPart(callId, item.name, item.arguments || '{}', modelName, toolSchemas));
      hasTextOrTools = true;
    }
  }

  if (!hasTextOrTools && typeof response.output_text === 'string' && response.output_text) {
    parts.push({ text: response.output_text });
    hasTextOrTools = true;
  }

  const finishReason = mapFinishReason(response);
  if (!hasTextOrTools && finishReason === 'MAX_TOKENS') {
    parts.push({ text: REASONING_TRUNCATED_FALLBACK_TEXT });
  }

  const usage = response.usage;
  const promptTokenCount = usage?.input_tokens ?? 0;
  const candidatesTokenCount = usage?.output_tokens ?? 0;
  const totalTokenCount = usage?.total_tokens ?? promptTokenCount + candidatesTokenCount;
  const cachedTokens = usage?.input_tokens_details?.cached_tokens;

  return {
    candidates: [
      {
        content: { parts, role: 'model' },
        finishReason,
        index: 0,
      },
    ],
    ...(usage
      ? {
          usageMetadata: {
            promptTokenCount,
            candidatesTokenCount,
            totalTokenCount,
            ...(typeof cachedTokens === 'number' ? { cachedContentTokenCount: cachedTokens } : {}),
          },
        }
      : {}),
  };
}

// ─── STREAMING RESPONSE: OpenAI Responses SSE Event → Gemini ──────────────

export function mapOpenAIResponsesChunkToGemini(
  event: OpenAIResponsesStreamEvent,
  modelName: string,
  streamKey?: string,
  toolSchemas?: ToolSchemas,
): GeminiCandidate | null {
  if (!event || typeof event !== 'object' || !event.type) return null;
  const streamId = streamKey || event.response?.id || 'default_stream';

  if (!activeStreamContexts.has(streamId)) {
    activeStreamContexts.set(streamId, { accumulatedText: '', accumulatedReasoning: '', toolCalls: {} });
    touchStateTimestamp(stateTimestamps.streamCtx, streamId);
  }
  const context = activeStreamContexts.get(streamId)!;

  switch (event.type) {
    case 'response.reasoning_summary_text.delta':
    case 'response.reasoning_text.delta': {
      const delta = typeof event.delta === 'string' ? event.delta : '';
      if (!delta) return null;
      context.accumulatedReasoning += delta;
      return {
        content: { parts: [{ text: delta, thought: true }], role: 'model' },
        finishReason: 'OTHER',
        index: 0,
      };
    }

    case 'response.output_text.delta': {
      const delta = typeof event.delta === 'string' ? event.delta : '';
      if (!delta) return null;
      context.accumulatedText += delta;
      return {
        content: { parts: [{ text: delta }], role: 'model' },
        finishReason: 'OTHER',
        index: 0,
      };
    }

    case 'response.refusal.delta': {
      const delta = typeof event.delta === 'string' ? event.delta : '';
      if (!delta) return null;
      context.accumulatedText += delta;
      return {
        content: { parts: [{ text: delta }], role: 'model' },
        finishReason: 'OTHER',
        index: 0,
      };
    }

    case 'response.output_item.added': {
      const item = event.item;
      if (item?.type === 'function_call') {
        const idx = resolveToolCallIndex(context, event.output_index, item.id);
        context.toolCalls[idx] = {
          id: item.call_id || item.id || `call_${idx}`,
          name: item.name || '',
          arguments: item.arguments || '',
        };
      }
      return null;
    }

    case 'response.function_call_arguments.delta': {
      const delta = typeof event.delta === 'string' ? event.delta : '';
      if (!delta) return null;
      const idx = resolveToolCallIndex(context, event.output_index, event.item_id);
      if (!context.toolCalls[idx]) {
        context.toolCalls[idx] = { id: event.call_id || event.item_id || `call_${idx}`, name: event.name || '', arguments: '' };
      }
      context.toolCalls[idx].arguments += delta;
      return null;
    }

    case 'response.function_call_arguments.done': {
      const idx = resolveToolCallIndex(context, event.output_index, event.item_id);
      if (!context.toolCalls[idx]) {
        context.toolCalls[idx] = { id: event.call_id || event.item_id || `call_${idx}`, name: event.name || '', arguments: '' };
      }
      if (event.name) context.toolCalls[idx].name = event.name;
      if (typeof event.arguments === 'string') context.toolCalls[idx].arguments = event.arguments;
      return null;
    }

    case 'response.output_item.done': {
      const item = event.item;
      if (item?.type === 'function_call') {
        const idx = resolveToolCallIndex(context, event.output_index, item.id);
        context.toolCalls[idx] = {
          id: item.call_id || item.id || context.toolCalls[idx]?.id || `call_${idx}`,
          name: item.name || context.toolCalls[idx]?.name || '',
          arguments: typeof item.arguments === 'string' ? item.arguments : context.toolCalls[idx]?.arguments || '{}',
        };
      }
      return null;
    }

    case 'response.completed':
    case 'response.incomplete': {
      const resp = event.response;
      const parts: GeminiPart[] = [];

      // Fallback: if tool calls or text arrived only in the final response.output without prior deltas.
      if (Array.isArray(resp?.output)) {
        if (!context.accumulatedReasoning) {
          for (const item of resp.output) {
            if (item?.type === 'reasoning' && Array.isArray(item.summary)) {
              for (const s of item.summary) {
                if (typeof s?.text === 'string' && s.text) {
                  context.accumulatedReasoning += s.text;
                  parts.push({ text: s.text, thought: true });
                }
              }
            }
          }
        }
        if (!context.accumulatedText) {
          for (const item of resp.output) {
            if (item?.type === 'message' && Array.isArray(item.content)) {
              for (const c of item.content) {
                if (c?.type === 'output_text' && typeof c.text === 'string' && c.text) {
                  context.accumulatedText += c.text;
                  parts.push({ text: c.text });
                } else if (c?.type === 'refusal' && typeof c.refusal === 'string' && c.refusal) {
                  context.accumulatedText += c.refusal;
                  parts.push({ text: c.refusal });
                }
              }
            }
          }
        }
        if (Object.keys(context.toolCalls).length === 0) {
          let fallbackIdx = 0;
          for (const item of resp.output) {
            if (item?.type === 'function_call' && item.name) {
              context.toolCalls[fallbackIdx++] = {
                id: item.call_id || item.id || `call_${fallbackIdx}`,
                name: item.name,
                arguments: item.arguments || '{}',
              };
            }
          }
        }
      }

      const pendingToolCalls = Object.keys(context.toolCalls)
        .map(Number)
        .sort((a, b) => a - b)
        .map((idx) => context.toolCalls[idx])
        .filter((tc) => Boolean(tc?.name));

      for (const tc of pendingToolCalls) {
        parts.push(buildFunctionCallPart(tc.id, tc.name, tc.arguments, modelName, toolSchemas));
      }

      const finishReason = pendingToolCalls.length > 0 ? 'STOP' : mapFinishReason(resp);
      if (finishReason === 'MAX_TOKENS' && !context.accumulatedText.trim() && pendingToolCalls.length === 0) {
        parts.push({ text: REASONING_TRUNCATED_FALLBACK_TEXT });
      }

      activeStreamContexts.delete(streamId);
      return {
        content: { parts, role: 'model' },
        finishReason,
        index: 0,
      };
    }

    default:
      return null;
  }
}

/** Strip `reasoning.summary` when an unverified OpenAI org rejects reasoning summaries. */
export function stripOpenAIResponsesReasoningSummary(payload: Record<string, unknown>): boolean {
  const reasoning = payload.reasoning;
  if (!reasoning || typeof reasoning !== 'object' || Array.isArray(reasoning)) return false;
  const copy = { ...(reasoning as Record<string, unknown>) };
  if (copy.summary === undefined) return false;
  delete copy.summary;
  if (Object.keys(copy).length > 0) payload.reasoning = copy;
  else delete payload.reasoning;
  return true;
}
