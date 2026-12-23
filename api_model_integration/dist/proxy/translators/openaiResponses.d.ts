import { ToolSchemas } from './utils';
interface GeminiTool {
    functionDeclarations?: GeminiFunctionDeclaration[];
}
interface GeminiFunctionDeclaration {
    name: string;
    description?: string;
    parameters?: {
        type: string;
        properties?: Record<string, unknown>;
    };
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
    fileData?: {
        mimeType?: string;
        fileUri: string;
    };
    inlineData?: {
        mimeType: string;
        data: string;
    };
}
interface GeminiRequestBody {
    systemInstruction?: {
        parts: GeminiPart[];
    };
    contents?: GeminiContent[];
    tools?: GeminiTool[];
    generationConfig?: {
        temperature?: number;
        maxOutputTokens?: number;
    };
}
type ResponsesUserContentPart = {
    type: 'input_text';
    text: string;
} | {
    type: 'input_image';
    image_url: string;
};
type ResponsesInputItem = {
    type: 'message';
    role: 'user';
    content: string | ResponsesUserContentPart[];
} | {
    type: 'message';
    role: 'assistant';
    content: {
        type: 'output_text';
        text: string;
    }[];
} | {
    type: 'function_call';
    call_id: string;
    name: string;
    arguments: string;
} | {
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
    summary?: {
        type?: string;
        text?: string;
    }[];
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
    incomplete_details?: {
        reason?: string;
    } | null;
    output?: ResponsesOutputItem[];
    output_text?: string;
    usage?: ResponsesUsage;
    error?: {
        message?: string;
        code?: string;
    } | null;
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
export declare function mapGeminiToolsToOpenAIResponses(geminiTools: GeminiTool[]): OpenAIResponsesTool[];
export declare function mapGeminiToOpenAIResponses(geminiBody: GeminiRequestBody, modelName: string, stateKey?: string): OpenAIResponsesRequestBody;
export declare function mapOpenAIResponsesToGemini(response: OpenAIResponsesObject, modelName: string, toolSchemas?: ToolSchemas): GeminiGenerateContentResponse;
export declare function mapOpenAIResponsesChunkToGemini(event: OpenAIResponsesStreamEvent, modelName: string, streamKey?: string, toolSchemas?: ToolSchemas): GeminiCandidate | null;
/** Strip `reasoning.summary` when an unverified OpenAI org rejects reasoning summaries. */
export declare function stripOpenAIResponsesReasoningSummary(payload: Record<string, unknown>): boolean;
export {};
//# sourceMappingURL=openaiResponses.d.ts.map