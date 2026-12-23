import * as http from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mapGeminiToOpenAIResponses,
  mapOpenAIResponsesChunkToGemini,
  mapOpenAIResponsesToGemini,
  stripOpenAIResponsesReasoningSummary,
} from '../proxy/translators/openaiResponses';
import { getProviderUrl, getTranslator } from '../proxy/registry';
import { applyRequestOptionsWithRouting } from '../proxy/requestOptions';
import { runCustomModelRequest } from '../proxy/customRequest';
import type { CustomModel } from '../proxy';

describe('OpenAI Responses API (/v1/responses) translator', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop()!;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('routes codex_responses apiMode and /responses URLs to /v1/responses', () => {
    const translator = getTranslator('openai-api', 'openai', 'https://api.openai.com/v1', 'codex_responses');
    expect(getProviderUrl('https://api.openai.com/v1', 'gpt-6.2-sol-healthcare', true, translator)).toBe(
      'https://api.openai.com/v1/responses',
    );
    expect(getProviderUrl('https://api.openai.com/v1/chat/completions', 'gpt-6.2-sol-healthcare', true, translator)).toBe(
      'https://api.openai.com/v1/responses',
    );
    const urlDetected = getTranslator('openai-api', 'openai', 'https://api.openai.com/v1/responses');
    expect(getProviderUrl('https://api.openai.com/v1/responses', 'gpt-6.2-sol-healthcare', true, urlDetected)).toBe(
      'https://api.openai.com/v1/responses',
    );
  });

  it('maps Gemini request with system instructions, tools, and multi-turn function calls to Responses format', () => {
    const body = {
      systemInstruction: { parts: [{ text: 'You are a helpful coding assistant.' }] },
      contents: [
        { role: 'user', parts: [{ text: 'Read test.txt' }] },
        {
          role: 'model',
          parts: [
            { text: 'Thinking...', thought: true },
            { functionCall: { id: 'call_abc', name: 'read_file', args: { Path: '/tmp/test.txt', ByteOffset: 0 } } },
          ],
        },
        {
          role: 'user',
          parts: [
            { functionResponse: { id: 'call_abc', name: 'read_file', response: { content: 'hello world' } } },
          ],
        },
      ],
      tools: [
        {
          functionDeclarations: [
            {
              name: 'read_file',
              description: 'Read a file',
              parameters: {
                type: 'OBJECT',
                properties: {
                  Path: { type: 'STRING' },
                  ByteOffset: { type: 3 as unknown as string },
                },
              },
            },
          ],
        },
      ],
      generationConfig: { maxOutputTokens: 8192, temperature: 0.7 },
    };

    const req = mapGeminiToOpenAIResponses(body, 'gpt-6.2-sol-healthcare');
    expect(req.model).toBe('gpt-6.2-sol-healthcare');
    expect(req.instructions).toBe('You are a helpful coding assistant.');
    expect(req.max_output_tokens).toBe(8192);
    expect(req.temperature).toBeUndefined();
    expect(req.store).toBe(false);
    expect(req.tools).toEqual([
      {
        type: 'function',
        name: 'read_file',
        description: 'Read a file',
        parameters: {
          type: 'object',
          properties: {
            Path: { type: 'string' },
            ByteOffset: { type: 'integer' },
          },
        },
        strict: false,
      },
    ]);
    expect(req.input).toEqual([
      { type: 'message', role: 'user', content: 'Read test.txt' },
      {
        type: 'function_call',
        call_id: 'call_abc',
        name: 'read_file',
        arguments: JSON.stringify({ Path: '/tmp/test.txt', ByteOffset: 0 }),
      },
      {
        type: 'function_call_output',
        call_id: 'call_abc',
        output: JSON.stringify({ content: 'hello world' }),
      },
    ]);
  });

  it('applies reasoning.effort + summary and max_output_tokens for codex_responses in applyRequestOptionsWithRouting', () => {
    const model: CustomModel = {
      name: 'models/hermes/openai-api/gpt-6.2-sol-healthcare@high',
      displayName: 'gpt-6.2-sol-healthcare (High)',
      description: '',
      provider: 'openai-api',
      apiFormat: 'openai',
      apiMode: 'codex_responses',
      apiUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      externalModelName: 'gpt-6.2-sol-healthcare',
      maxOutputTokens: 32768,
      reasoningEffort: 'high',
    };

    const { payload } = applyRequestOptionsWithRouting(
      { model: 'gpt-6.2-sol-healthcare', input: [], temperature: 0.7 },
      model,
      'openai',
      true,
    );
    expect(payload.stream).toBe(true);
    expect(payload.max_output_tokens).toBe(32768);
    expect(payload.max_tokens).toBeUndefined();
    expect(payload.max_completion_tokens).toBeUndefined();
    expect(payload.reasoning_effort).toBeUndefined();
    expect(payload.temperature).toBeUndefined();
    expect(payload.reasoning).toEqual({ effort: 'high', summary: 'auto' });

    expect(stripOpenAIResponsesReasoningSummary(payload)).toBe(true);
    expect(payload.reasoning).toEqual({ effort: 'high' });
  });

  it('maps non-streaming Responses object with reasoning, text, function_call, and usage', () => {
    const mapped = mapOpenAIResponsesToGemini(
      {
        id: 'resp_1',
        status: 'completed',
        output: [
          { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Plan step 1' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Calling tool.' }] },
          { type: 'function_call', call_id: 'call_1', name: 'read_file', arguments: '{"Path":"/a.txt"}' },
        ],
        usage: {
          input_tokens: 120,
          output_tokens: 45,
          total_tokens: 165,
          input_tokens_details: { cached_tokens: 60 },
        },
      },
      'state_1',
    );

    expect(mapped.candidates[0].finishReason).toBe('STOP');
    expect(mapped.candidates[0].content.parts).toEqual([
      { text: 'Plan step 1', thought: true },
      { text: 'Calling tool.' },
      { functionCall: { name: 'read_file', args: { Path: '/a.txt' }, id: 'call_1' } },
    ]);
    expect(mapped.usageMetadata).toEqual({
      promptTokenCount: 120,
      candidatesTokenCount: 45,
      totalTokenCount: 165,
      cachedContentTokenCount: 60,
    });
  });

  it('maps streaming Responses SSE events including reasoning summary, text, and function_call deltas', () => {
    const stateKey = 'stream_state_1';
    const c1 = mapOpenAIResponsesChunkToGemini(
      { type: 'response.reasoning_summary_text.delta', delta: 'Thinking...' },
      stateKey,
      stateKey,
    );
    expect(c1).toEqual({
      content: { parts: [{ text: 'Thinking...', thought: true }], role: 'model' },
      finishReason: 'OTHER',
      index: 0,
    });

    const c2 = mapOpenAIResponsesChunkToGemini(
      { type: 'response.output_text.delta', delta: 'Hello ' },
      stateKey,
      stateKey,
    );
    expect(c2).toEqual({
      content: { parts: [{ text: 'Hello ' }], role: 'model' },
      finishReason: 'OTHER',
      index: 0,
    });

    expect(
      mapOpenAIResponsesChunkToGemini(
        {
          type: 'response.output_item.added',
          output_index: 1,
          item: { id: 'fc_1', type: 'function_call', call_id: 'call_99', name: 'read_file', arguments: '' },
        },
        stateKey,
        stateKey,
      ),
    ).toBeNull();

    expect(
      mapOpenAIResponsesChunkToGemini(
        { type: 'response.function_call_arguments.delta', output_index: 1, item_id: 'fc_1', delta: '{"Path":' },
        stateKey,
        stateKey,
      ),
    ).toBeNull();

    expect(
      mapOpenAIResponsesChunkToGemini(
        { type: 'response.function_call_arguments.delta', output_index: 1, item_id: 'fc_1', delta: '"/x.ts"}' },
        stateKey,
        stateKey,
      ),
    ).toBeNull();

    const cDone = mapOpenAIResponsesChunkToGemini(
      { type: 'response.completed', response: { id: 'resp_2', status: 'completed', output: [] } },
      stateKey,
      stateKey,
    );
    expect(cDone).toEqual({
      content: {
        parts: [{ functionCall: { name: 'read_file', args: { Path: '/x.ts' }, id: 'call_99' } }],
        role: 'model',
      },
      finishReason: 'STOP',
      index: 0,
    });
  });

  it('retries once without reasoning.summary when upstream rejects reasoning summaries on /v1/responses', async () => {
    const receivedBodies: Record<string, unknown>[] = [];
    const receivedPaths: string[] = [];

    const upstream = http.createServer((req, res) => {
      receivedPaths.push(req.url || '');
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
        receivedBodies.push(parsed);
        const reasoning = parsed.reasoning as Record<string, unknown> | undefined;
        if (reasoning?.summary) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: {
                type: 'invalid_request_error',
                message: 'Your organization must be verified to generate reasoning summaries.',
                param: 'reasoning.summary',
              },
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'OK from responses' })}\n\n`);
        res.write(
          `event: response.completed\ndata: ${JSON.stringify({
            type: 'response.completed',
            response: {
              id: 'resp_ok',
              status: 'completed',
              output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'OK from responses' }] }],
              usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
            },
          })}\n\n`,
        );
        res.end();
      });
    });
    servers.push(upstream);
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', () => resolve()));
    const addr = upstream.address() as { port: number };

    const model: CustomModel = {
      name: 'models/hermes/openai-api/gpt-6.2-sol-healthcare@high',
      displayName: 'gpt-6.2-sol-healthcare (High)',
      description: '',
      provider: 'openai-api',
      apiFormat: 'openai',
      apiMode: 'codex_responses',
      apiUrl: `http://127.0.0.1:${addr.port}/v1`,
      apiKey: 'sk-test',
      externalModelName: 'gpt-6.2-sol-healthcare',
      reasoningEffort: 'high',
      maxOutputTokens: 4096,
    };

    const proxy = http.createServer((_req, res) => {
      void runCustomModelRequest(
        res,
        model,
        { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] },
        true,
        [model],
        false,
      );
    });
    servers.push(proxy);
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', () => resolve()));
    const proxyAddr = proxy.address() as { port: number };

    const clientResp = await fetch(`http://127.0.0.1:${proxyAddr.port}/`);
    const bodyText = await clientResp.text();

    expect(clientResp.status).toBe(200);
    expect(receivedPaths).toEqual(['/v1/responses', '/v1/responses']);
    expect(receivedBodies[0].reasoning).toEqual({ effort: 'high', summary: 'auto' });
    expect(receivedBodies[1].reasoning).toEqual({ effort: 'high' });
    expect(bodyText).toContain('OK from responses');
    expect(bodyText).toContain('"promptTokenCount":10');
    expect(bodyText).toContain('"candidatesTokenCount":5');
  });
});
