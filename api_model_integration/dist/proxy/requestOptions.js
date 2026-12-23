"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.appendModelSystemPrompt = appendModelSystemPrompt;
exports.isAntigravityCompactionRequest = isAntigravityCompactionRequest;
exports.isGeminiLevelFamily = isGeminiLevelFamily;
exports.trimContext = trimContext;
exports.applyRequestOptionsWithRouting = applyRequestOptionsWithRouting;
exports.applyRequestOptions = applyRequestOptions;
exports.parseRetryAfter = parseRetryAfter;
const providerRegistry_1 = require("../hermes/providerRegistry");
const geminiNativeAdapter_1 = require("../hermes/geminiNativeAdapter");
const anthropicAdapter_1 = require("../hermes/anthropicAdapter");
const reasoningPolicy_1 = require("../hermes/reasoningPolicy");
/**
 * Append a model's configured system prompt after Antigravity's own system
 * instruction. The IDE's instruction carries tool and agent rules, so it is kept
 * first and never replaced. Returns the same body when there is nothing to add.
 */
function appendModelSystemPrompt(body, systemPrompt) {
    const text = systemPrompt?.trim();
    if (!text)
        return body;
    const instruction = (body.systemInstruction ?? {});
    const parts = Array.isArray(instruction.parts) ? instruction.parts : [];
    return { ...body, systemInstruction: { ...instruction, parts: [...parts, { text }] } };
}
/**
 * Fingerprints from the verified Antigravity IDE 2.5.5 language-server binary
 * and its observed live checkpoint request.
 * Only the final plain user turn can trigger it; quoted prompts, history, tool
 * output, and ordinary requests to summarize must retain the normal effort.
 */
function isAntigravityCompactionRequest(body) {
    const last = body.contents?.[body.contents.length - 1];
    if (last?.role !== 'user' || !last.parts?.length)
        return false;
    if (last.parts.some((part) => typeof part.text !== 'string' || Object.keys(part).some((key) => key !== 'text')))
        return false;
    const text = last.parts
        .map((part) => part.text)
        .join('\n')
        .replace(/\s+/g, ' ')
        .trim();
    const legacyTemplate = text.startsWith('You have been working on the task described above but have not yet completed it. Write a continuation summary that will allow you (or another instance of yourself) to resume work efficiently in a future context window where the full conversation history will NOT be available') &&
        text.includes('Do not call any tools, simply just provide the summary based on the information available in the current context window.') &&
        [
            '1. **Task Overview**',
            '2. **Progress**',
            '3. **Key Findings**',
            '4. **Active Context**',
            '5. **Next Steps**',
            '6. **Commitments & Constraints**',
        ].every((section) => text.includes(section)) &&
        text.endsWith('Wrap your response in <summary></summary> tags.');
    const sessionTemplate = text.startsWith('Your main task now is to generate a continuation summary of this session.') &&
        text.includes('Another agent will read ONLY this summary to continue the work.') &&
        [
            '1. Outstanding User Requests',
            '2. User Knowledge',
            '3. Work Accomplished',
            '4. Model Knowledge',
            '5. Files and Code',
            '6. Current Work and Next Steps',
        ].every((section) => text.includes(section)) &&
        text.endsWith('Do not call any tools. You must respond directly with the summary without calling any tools or attempting further investigation.');
    return legacyTemplate || sessionTemplate;
}
/** Returns true for Gemini 3+ and argon/carbon/hydrogen/neon families that configure thinkingLevel instead of thinkingBudget. */
function isGeminiLevelFamily(modelName) {
    const bareName = modelName.replace(/^models\//, '').split('/').pop()?.toLowerCase() ?? '';
    const version = bareName.match(/^gemini-(\d+)(?:[.-]|$)/);
    return (version !== null && Number(version[1]) >= 3) || /(?:argon|carbon|hydrogen|neon)/.test(bareName);
}
function applyCompactionEffort(result, model, format, effort) {
    // Remove competing provider knobs, including ones supplied via extraBody.
    const reasoning = result.reasoning && typeof result.reasoning === 'object' && !Array.isArray(result.reasoning)
        ? { ...result.reasoning }
        : {};
    delete reasoning.effort;
    delete reasoning.max_tokens;
    delete reasoning.enabled;
    delete result.reasoning_effort;
    delete result.reasoning;
    delete result.thinking;
    delete result.thinking_budget;
    if (result.output_config && typeof result.output_config === 'object' && !Array.isArray(result.output_config)) {
        const output = { ...result.output_config };
        delete output.effort;
        if (Object.keys(output).length)
            result.output_config = output;
        else
            delete result.output_config;
    }
    const budget = { none: 0, minimal: 1024, low: 1024, medium: 4096, high: 8192, xhigh: 16384, max: 24576 }[effort];
    if (format === 'openai') {
        const isResponses = (0, providerRegistry_1.isOpenAIResponsesMode)(model.apiMode, model.apiUrl);
        if (isResponses) {
            delete reasoning.summary;
            result.reasoning = effort === 'none' ? { ...reasoning, effort: 'none' } : { ...reasoning, effort };
            if (effort !== 'none')
                delete result.temperature;
        }
        else {
            // OpenRouter's unified reasoning object also covers non-OpenAI models.
            const openRouter = model.provider === 'openrouter' || /^https:\/\/openrouter\.ai(?:\/|$)/i.test(model.apiUrl);
            if (openRouter)
                result.reasoning =
                    effort === 'none' ? { ...reasoning, effort: 'none', enabled: false } : { ...reasoning, effort, enabled: true };
            else
                result.reasoning_effort = effort;
        }
    }
    else if (format === 'anthropic') {
        if (effort === 'none')
            result.thinking = { type: 'disabled' };
        else {
            const available = Number(result.max_tokens) - 1;
            if (available < 1024 || !Number.isFinite(available))
                throw new Error('Compaction thinking requires maxOutputTokens greater than 1024 for Anthropic; use none to disable it.');
            result.thinking = { type: 'enabled', budget_tokens: Math.min(budget, available) };
            delete result.temperature;
            delete result.top_p;
            delete result.top_k;
        }
    }
    else {
        const generation = { ...(result.generationConfig || {}) };
        if (model.gateway) {
            // Gateway aliases do not reveal the eventual provider. Preserve the
            // explicit compaction choice for its provider-specific mapping instead.
            delete generation.thinkingConfig;
            generation.compactionReasoningEffort = effort;
            result.generationConfig = generation;
            return;
        }
        const name = (model.externalModelName || model.name).replace(/^models\//, '').toLowerCase();
        const preservedThinking = generation.thinkingConfig &&
            typeof generation.thinkingConfig === 'object' &&
            !Array.isArray(generation.thinkingConfig)
            ? { ...generation.thinkingConfig }
            : {};
        delete preservedThinking.thinkingBudget;
        delete preservedThinking.thinkingLevel;
        if (isGeminiLevelFamily(name)) {
            // Gemini 3+ uses levels. Pro and newer Flash families cannot all use
            // minimal, so only request it from known supporting Flash families.
            const minimal = /(?:^|\/)gemini-(?:3-flash|3\.1-flash-lite|3\.5-flash-lite|3\.6-flash)(?:-|$)/.test(name);
            const level = effort === 'high' || effort === 'xhigh' || effort === 'max'
                ? 'HIGH'
                : effort === 'medium'
                    ? 'MEDIUM'
                    : minimal && (effort === 'none' || effort === 'minimal')
                        ? 'MINIMAL'
                        : 'LOW';
            generation.thinkingConfig = {
                ...preservedThinking,
                thinkingLevel: /(?:^|\/)gemini-3-pro(?:-|$)/.test(name) && level === 'MEDIUM' ? 'HIGH' : level,
            };
        }
        else {
            // Gemini 2.5 Pro has an always-on minimum of 128 tokens.
            generation.thinkingConfig = {
                ...preservedThinking,
                thinkingBudget: effort === 'none' && /(?:^|\/)gemini-2\.5-pro(?:-|$)/.test(name) ? 128 : budget,
            };
        }
        result.generationConfig = generation;
    }
}
// A budgeting estimate, not a provider tokenizer. Image token costs depend on
// the model and dimensions; base64 byte counts are not text token counts.
const ESTIMATED_IMAGE_TOKENS = 1024;
function isImageAttachment(field, attachment) {
    return ((typeof attachment.mimeType === 'string' && /^image\//i.test(attachment.mimeType.trim())) ||
        (field === 'fileData' && typeof attachment.fileUri === 'string' && /^data:image\//i.test(attachment.fileUri)));
}
/**
 * Blank every image payload on a copy of the part and report how many were found.
 * Tool media is nested in `functionResponse.parts`, so this must recurse; otherwise
 * a base64 screenshot inside a tool result would be billed as raw text.
 */
function estimatePart(part) {
    let images = 0;
    let estimatedPart = part;
    for (const field of ['inlineData', 'fileData']) {
        const attachment = part[field];
        if (!attachment || typeof attachment !== 'object')
            continue;
        if (!isImageAttachment(field, attachment))
            continue;
        images += 1;
        estimatedPart = {
            ...estimatedPart,
            [field]: { ...attachment, [field === 'inlineData' ? 'data' : 'fileUri']: '' },
        };
    }
    const response = estimatedPart.functionResponse;
    if (response && typeof response === 'object' && Array.isArray(response.parts)) {
        const nested = response.parts.map((nestedPart) => {
            const estimate = estimatePart((nestedPart || {}));
            images += estimate.images;
            return estimate.part;
        });
        estimatedPart = { ...estimatedPart, functionResponse: { ...response, parts: nested } };
    }
    return { part: estimatedPart, images };
}
function estimateContextTokens(body) {
    let imageTokens = 0;
    const estimatedBody = {
        ...body,
        contents: body.contents?.map((content) => ({
            ...content,
            parts: content.parts?.map((part) => {
                const estimate = estimatePart(part);
                imageTokens += estimate.images * ESTIMATED_IMAGE_TOKENS;
                return estimate.part;
            }),
        })),
    };
    return Math.ceil(Buffer.byteLength(JSON.stringify(estimatedBody), 'utf8') / 3) + imageTokens;
}
/** Approximate input budget. Drop whole oldest turns, never half a tool exchange. */
function trimContext(body, contextWindow, maxOutputTokens = 0) {
    if (!contextWindow)
        return body;
    const budget = contextWindow - maxOutputTokens;
    const groups = [];
    for (const content of body.contents || []) {
        const startsTurn = content.role !== 'model' && !content.parts?.some((part) => part.functionResponse);
        if (!groups.length || startsTurn)
            groups.push([]);
        groups[groups.length - 1].push(content);
    }
    const result = { ...body, contents: groups.flat() };
    while (estimateContextTokens(result) > budget && groups.length > 1) {
        groups.shift();
        result.contents = groups.flat();
    }
    if (estimateContextTokens(result) > budget)
        throw new Error('The latest turn, system instructions and tools exceed the configured contextWindow.');
    return result;
}
function stripReasoningFields(result, format) {
    if (format === 'google') {
        const generation = result.generationConfig && typeof result.generationConfig === 'object' && !Array.isArray(result.generationConfig)
            ? { ...result.generationConfig }
            : undefined;
        if (generation?.thinkingConfig && typeof generation.thinkingConfig === 'object' && !Array.isArray(generation.thinkingConfig)) {
            const thinking = { ...generation.thinkingConfig };
            delete thinking.thinkingBudget;
            delete thinking.thinkingLevel;
            if (Object.keys(thinking).length)
                generation.thinkingConfig = thinking;
            else
                delete generation.thinkingConfig;
            result.generationConfig = generation;
        }
        return;
    }
    if (format === 'anthropic') {
        delete result.thinking;
        if (result.output_config && typeof result.output_config === 'object' && !Array.isArray(result.output_config)) {
            const output = { ...result.output_config };
            delete output.effort;
            if (Object.keys(output).length)
                result.output_config = output;
            else
                delete result.output_config;
        }
        return;
    }
    delete result.reasoning_effort;
    delete result.reasoning_split;
    delete result.thinking;
    if (result.reasoning && typeof result.reasoning === 'object' && !Array.isArray(result.reasoning)) {
        const reasoning = { ...result.reasoning };
        delete reasoning.effort;
        delete reasoning.enabled;
        delete reasoning.max_tokens;
        delete reasoning.summary;
        if (Object.keys(reasoning).length)
            result.reasoning = reasoning;
        else
            delete result.reasoning;
    }
}
function applyRequestOptionsWithRouting(payload, model, format, stream, compactionEffort, overrideEffort) {
    const effectiveCompaction = compactionEffort || undefined;
    const result = { ...payload };
    const reserved = new Set(['model', 'messages', 'contents', 'system', 'systemInstruction', 'tools', 'stream']);
    for (const [key, value] of Object.entries(model.extraBody || {})) {
        if (reserved.has(key))
            throw new Error(`extraBody cannot override ${key}`);
        result[key] = value;
    }
    const targetEffort = overrideEffort === null ? undefined : (overrideEffort ?? model.reasoningEffort);
    let effortResolution;
    if (format === 'google') {
        delete result.stream;
        const generation = { ...(result.generationConfig || {}) };
        if (model.maxOutputTokens !== undefined)
            generation.maxOutputTokens = model.maxOutputTokens;
        const externalName = (model.externalModelName || model.name || '').replace(/^models\//, '');
        const bareName = externalName.split('/').pop() ?? '';
        if (effectiveCompaction === undefined && overrideEffort === null) {
            result.generationConfig = generation;
            stripReasoningFields(result, 'google');
            if (model.reasoningEffort) {
                effortResolution = {
                    requested: model.reasoningEffort,
                    stripped: true,
                    redirected: true,
                    source: 'runtime',
                    wireMode: 'reasoning_effort',
                    reason: '接口不支持思考强度参数，已自动剥离',
                };
            }
            return { payload: result, ...(effortResolution ? { effortResolution } : {}) };
        }
        if (effectiveCompaction === undefined && (model.thinkingBudget !== undefined || targetEffort !== undefined)) {
            const existingThinking = generation.thinkingConfig && typeof generation.thinkingConfig === 'object' && !Array.isArray(generation.thinkingConfig)
                ? { ...generation.thinkingConfig }
                : {};
            if (isGeminiLevelFamily(bareName)) {
                delete existingThinking.thinkingBudget;
                if (targetEffort !== undefined) {
                    effortResolution = (0, reasoningPolicy_1.resolveEffectiveEffort)(model.provider, externalName, model.apiUrl, targetEffort, 'google', overrideEffort !== undefined);
                    if (effortResolution.stripped) {
                        delete existingThinking.thinkingLevel;
                    }
                    else {
                        existingThinking.thinkingLevel = effortResolution.effective ?? targetEffort;
                    }
                }
                else if (model.thinkingBudget !== undefined) {
                    existingThinking.thinkingLevel =
                        model.thinkingBudget <= 0 ? 'low' : model.thinkingBudget >= 8192 ? 'high' : 'medium';
                }
            }
            else if (overrideEffort === undefined && model.thinkingBudget !== undefined) {
                delete existingThinking.thinkingLevel;
                existingThinking.thinkingBudget = model.thinkingBudget;
            }
            else if (targetEffort !== undefined) {
                delete existingThinking.thinkingLevel;
                effortResolution = (0, reasoningPolicy_1.resolveEffectiveEffort)(model.provider, externalName, model.apiUrl, targetEffort, 'google', overrideEffort !== undefined);
                if (effortResolution.stripped) {
                    delete existingThinking.thinkingBudget;
                }
                else {
                    const resolved = effortResolution.effective ?? targetEffort;
                    const effortBudgetMap = {
                        none: 0,
                        minimal: 1024,
                        low: 1024,
                        medium: 4096,
                        high: 8192,
                        xhigh: 16384,
                        max: 24576,
                    };
                    const mappedBudget = resolved === 'none' && /(?:^|\/)gemini-2\.5-pro(?:-|$)/i.test(bareName) ? 128 : effortBudgetMap[resolved];
                    existingThinking.thinkingBudget = mappedBudget;
                }
            }
            if (Object.keys(existingThinking).length > 0)
                generation.thinkingConfig = existingThinking;
            else
                delete generation.thinkingConfig;
            if ((0, geminiNativeAdapter_1.geminiSamplingDeprecated)(bareName)) {
                delete generation.temperature;
                delete generation.topP;
                delete generation.topK;
            }
        }
        result.generationConfig = generation;
    }
    else {
        const isResponses = format === 'openai' && (0, providerRegistry_1.isOpenAIResponsesMode)(model.apiMode, model.apiUrl);
        result.stream = stream;
        if (model.maxOutputTokens !== undefined) {
            if (isResponses) {
                result.max_output_tokens = model.maxOutputTokens;
                delete result.max_tokens;
                delete result.max_completion_tokens;
            }
            else if (format === 'openai' && result.max_completion_tokens !== undefined)
                result.max_completion_tokens = model.maxOutputTokens;
            else
                result.max_tokens = model.maxOutputTokens;
        }
        const externalName = (model.externalModelName || model.name || '').replace(/^models\//, '');
        if (effectiveCompaction === undefined && overrideEffort === null) {
            stripReasoningFields(result, format);
            if (model.reasoningEffort) {
                effortResolution = {
                    requested: model.reasoningEffort,
                    stripped: true,
                    redirected: true,
                    source: 'runtime',
                    wireMode: 'reasoning_effort',
                    reason: '接口不支持思考强度参数，已自动剥离',
                };
            }
            return { payload: result, ...(effortResolution ? { effortResolution } : {}) };
        }
        if (effectiveCompaction === undefined && format === 'openai' && targetEffort !== undefined) {
            effortResolution = (0, reasoningPolicy_1.resolveEffectiveEffort)(model.provider, externalName, model.apiUrl, targetEffort, 'openai', overrideEffort !== undefined);
            const wireEff = effortResolution.effective ?? targetEffort;
            if (effortResolution.stripped) {
                stripReasoningFields(result, 'openai');
            }
            else if (isResponses) {
                const existingReasoning = result.reasoning && typeof result.reasoning === 'object' && !Array.isArray(result.reasoning)
                    ? { ...result.reasoning }
                    : {};
                delete result.reasoning_effort;
                delete result.thinking;
                delete result.reasoning_split;
                if (wireEff === 'none') {
                    delete existingReasoning.summary;
                    result.reasoning = { ...existingReasoning, effort: 'none' };
                }
                else {
                    delete result.temperature;
                    result.reasoning = {
                        ...existingReasoning,
                        effort: wireEff,
                        ...(existingReasoning.summary !== undefined ? {} : { summary: 'auto' }),
                    };
                }
            }
            else if (effortResolution.wireMode === 'openrouter_reasoning') {
                const existingReasoning = result.reasoning && typeof result.reasoning === 'object' && !Array.isArray(result.reasoning)
                    ? { ...result.reasoning }
                    : {};
                delete result.reasoning_effort;
                result.reasoning =
                    wireEff === 'none'
                        ? { ...existingReasoning, effort: 'none', enabled: false }
                        : { ...existingReasoning, effort: wireEff, enabled: true };
            }
            else if (effortResolution.wireMode === 'deepseek_v4') {
                if (wireEff === 'none') {
                    result.thinking = { type: 'disabled' };
                    delete result.reasoning_effort;
                }
                else {
                    result.thinking = { type: 'enabled' };
                    result.reasoning_effort = wireEff;
                }
            }
            else if (effortResolution.wireMode === 'minimax_adaptive') {
                delete result.reasoning_effort;
                if (targetEffort === 'none') {
                    result.thinking = { type: 'disabled' };
                    delete result.reasoning_split;
                }
                else {
                    result.thinking = { type: 'adaptive' };
                    result.reasoning_split = true;
                }
            }
            else {
                result.reasoning_effort = wireEff;
            }
        }
        if (effectiveCompaction === undefined &&
            format === 'anthropic' &&
            (model.thinkingBudget !== undefined || targetEffort !== undefined)) {
            if (targetEffort !== undefined) {
                effortResolution = (0, reasoningPolicy_1.resolveEffectiveEffort)(model.provider, externalName, model.apiUrl, targetEffort, 'anthropic', overrideEffort !== undefined);
                if (effortResolution.stripped) {
                    stripReasoningFields(result, 'anthropic');
                }
                else {
                    const budgetArg = overrideEffort !== undefined ? undefined : model.thinkingBudget;
                    (0, anthropicAdapter_1.applyAnthropicThinkingPolicy)(result, externalName, effortResolution.effective ?? targetEffort, budgetArg);
                }
            }
            else {
                (0, anthropicAdapter_1.applyAnthropicThinkingPolicy)(result, externalName, undefined, model.thinkingBudget);
            }
        }
    }
    if (effectiveCompaction !== undefined)
        applyCompactionEffort(result, model, format, effectiveCompaction);
    return { payload: result, ...(effortResolution ? { effortResolution } : {}) };
}
function applyRequestOptions(payload, model, format, stream, compactionEffort) {
    return applyRequestOptionsWithRouting(payload, model, format, stream, compactionEffort).payload;
}
function parseRetryAfter(value, now = Date.now()) {
    const raw = (Array.isArray(value) ? value[0] : value)?.trim();
    if (!raw)
        return 0;
    const delay = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - now;
    return Number.isFinite(delay) ? Math.max(0, Math.min(delay, 30000)) : 0;
}
//# sourceMappingURL=requestOptions.js.map