import type { CustomModel } from '../proxy';
import { type ApiFormat } from '../hermes/providerRegistry';
import { type EffectiveEffortResolution, type ReasoningEffortLevel } from '../hermes/reasoningPolicy';
export interface GeminiBody {
    contents?: {
        role?: string;
        parts?: {
            functionResponse?: unknown;
            [key: string]: unknown;
        }[];
    }[];
    generationConfig?: Record<string, unknown>;
    [key: string]: unknown;
}
/**
 * Append a model's configured system prompt after Antigravity's own system
 * instruction. The IDE's instruction carries tool and agent rules, so it is kept
 * first and never replaced. Returns the same body when there is nothing to add.
 */
export declare function appendModelSystemPrompt(body: GeminiBody, systemPrompt: string | undefined): GeminiBody;
/**
 * Fingerprints from the verified Antigravity IDE 2.5.5 language-server binary
 * and its observed live checkpoint request.
 * Only the final plain user turn can trigger it; quoted prompts, history, tool
 * output, and ordinary requests to summarize must retain the normal effort.
 */
export declare function isAntigravityCompactionRequest(body: GeminiBody): boolean;
type CompactionEffort = NonNullable<CustomModel['compactionReasoningEffort']>;
/** Returns true for Gemini 3+ and argon/carbon/hydrogen/neon families that configure thinkingLevel instead of thinkingBudget. */
export declare function isGeminiLevelFamily(modelName: string): boolean;
/** Approximate input budget. Drop whole oldest turns, never half a tool exchange. */
export declare function trimContext(body: GeminiBody, contextWindow?: number, maxOutputTokens?: number): GeminiBody;
export interface RequestOptionsRoutingResult {
    payload: Record<string, unknown>;
    effortResolution?: EffectiveEffortResolution;
}
export declare function applyRequestOptionsWithRouting(payload: Record<string, unknown>, model: CustomModel, format: ApiFormat, stream: boolean, compactionEffort?: CompactionEffort, overrideEffort?: ReasoningEffortLevel | null): RequestOptionsRoutingResult;
export declare function applyRequestOptions(payload: Record<string, unknown>, model: CustomModel, format: ApiFormat, stream: boolean, compactionEffort?: CompactionEffort): Record<string, unknown>;
export declare function parseRetryAfter(value: string | string[] | undefined, now?: number): number;
export {};
//# sourceMappingURL=requestOptions.d.ts.map