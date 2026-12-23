# Architecture & Implementation Boundaries

This document summarizes what modules and capabilities are implemented in this standalone repository, and clarifies deliberate architectural boundaries after migrating from the legacy custom-model store to the standalone Hermes-compatible architecture.

## Implemented Subsystems

| Area | Implemented Behavior | Source Files |
| --- | --- | --- |
| **Hermes Config & Secrets** | Atomic YAML/dotenv reader & writer (`hermes_models.yaml` + `.env`), placeholder secret filtering, masked secret previews (`maskSecret`), collision-safe non-ASCII custom node IDs, zero plaintext secrets in logs or caches. | [`src/hermes/configLoader.ts`](../src/hermes/configLoader.ts), [`src/hermes/configWriter.ts`](../src/hermes/configWriter.ts), [`src/hermes/dotenv.ts`](../src/hermes/dotenv.ts), [`src/hermes/yamlParser.ts`](../src/hermes/yamlParser.ts) |
| **Provider Presets & Discovery** | 30 built-in provider presets + arbitrary `custom_providers`, compact `<model> [<tag>]` display formatting, OpenAI/Anthropic/Gemini/Ollama `/models` probing with `401/403` auth short-circuiting and disk cache. | [`src/hermes/providerRegistry.ts`](../src/hermes/providerRegistry.ts), [`src/hermes/modelDiscovery.ts`](../src/hermes/modelDiscovery.ts) |
| **5-Level Reasoning Policy** | Independent `Low/Medium/High/XHigh/Max` expansion (`>` submenu), vendor priors + wire routing (`OpenRouter`, `DeepSeek V4`, `Claude`, `Gemini`, `MiniMax M3`), and 5-step HTTP `400/422` auto-downgrade with runtime cap caching. | [`src/hermes/reasoningPolicy.ts`](../src/hermes/reasoningPolicy.ts), [`src/hermes/anthropicAdapter.ts`](../src/hermes/anthropicAdapter.ts), [`src/hermes/geminiNativeAdapter.ts`](../src/hermes/geminiNativeAdapter.ts), [`src/proxy/requestOptions.ts`](../src/proxy/requestOptions.ts) |
| **Proxy & Protocol Translators** | Loopback HTTP proxy, Cloud Code native `thoughtSignature` 400 sentinel recovery, br/gzip/deflate decoding, Gemini ↔ OpenAI Chat Completions / OpenAI Responses (`/v1/responses`) / Anthropic / Google translation (`MAX_TOKENS` / `SAFETY` / DSML / reasoning replay cache), and subagent routing. | [`src/proxy.ts`](../src/proxy.ts), [`src/proxy/customRequest.ts`](../src/proxy/customRequest.ts), [`src/proxy/registry.ts`](../src/proxy/registry.ts), [`src/proxy/translators/openai.ts`](../src/proxy/translators/openai.ts), [`src/proxy/translators/openaiResponses.ts`](../src/proxy/translators/openaiResponses.ts), [`src/proxy/translators/anthropic.ts`](../src/proxy/translators/anthropic.ts), [`src/proxy/translators/google.ts`](../src/proxy/translators/google.ts) |
| **Electron UI & Native Picker** | Additive preload Settings panel (`已选模型与思考等级` + `提供方与密钥`), inline rename/reset, route badges, `revert-button` anti-deadlock guard, persistent `MODEL_PLACEHOLDER_M*` slot allocator (651 capacity), and Antigravity 2.33.0 CDP port restoration. | [`src/customPreload.ts`](../src/customPreload.ts), [`src/customIpc.ts`](../src/customIpc.ts), [`src/desktop.ts`](../src/desktop.ts), [`src/modelIdentity.ts`](../src/modelIdentity.ts), [`src/proxy/modelCatalog.ts`](../src/proxy/modelCatalog.ts) |
| **Installer & Preflight** | Transactional ASAR & language-server endpoint patcher with external `patch-backups`, and read-only `doctor.mjs` & `update-preflight.mjs`. | [`scripts/deploy.mjs`](../scripts/deploy.mjs), [`scripts/doctor.mjs`](../scripts/doctor.mjs), [`scripts/update-preflight.mjs`](../scripts/update-preflight.mjs) |

## Intentional Scope Boundaries

- **Standalone Desktop Only**: Targets the standalone Antigravity Desktop `app.asar` runtime. Separate VS Code workbench IDE installations, standalone HTTP gateway processes, OAuth account pools, and WSL language-server rerouting are outside scope.
- **No External Runtime Dependency**: Requires only Node.js `>= 22.12.0` during patching/builds; runtime execution inside Antigravity runs completely offline from Python or Hermes Agent binaries.
- **Secrets Hygiene**: `.env` holds all credentials; export/status/IPC payloads and disk caches expose only masked tokens or key hashes, and HTTP `400/422` payload dumps remain disabled unless `ANTIGRAVITY_DEBUG_400_DUMP=1` is explicitly set.

## Verification Scope

Automated coverage runs via Vitest (`npm test`), TypeScript compiler checks (`npm run build`), and ESLint (`npm run lint`) using local HTTP/Electron/filesystem fixtures (`src/__tests__/`). Installer tests operate exclusively on isolated temp fixtures and never touch live user installations unless `deploy.mjs` is invoked explicitly.
