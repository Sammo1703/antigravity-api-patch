<div align="center">

<h1>Antigravity API &amp; Theme Patch</h1>

<p>
  <strong>面向 Antigravity Desktop 的独立纯 TypeScript Hermes 同构模型接入引擎、统一 5 档思考路由与 iOS 27 液态玻璃主题全栈补丁</strong><br>
  <em>Standalone Pure-TypeScript Hermes-Compatible Model Gateway, Unified 5-Level Reasoning Router &amp; Liquid Glass UI/i18n/Metrics Patch for Antigravity Desktop (2.33.0–2.36.0).</em>
</p>

<p>
  <img src="https://img.shields.io/badge/Antigravity-2.33.0--2.36.0-111827?style=flat-square" alt="Antigravity 2.33.0-2.36.0">
  <img src="https://img.shields.io/badge/TypeScript-Pure_TS-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.12.0-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 22.12.0">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4B5563?style=flat-square" alt="Cross-Platform">
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-Apache--2.0-2563EB?style=flat-square" alt="Apache-2.0 License">
  </a>
</p>

<p>
  <a href="#-视觉预览">视觉预览</a> ·
  <a href="#-项目定位与核心亮点">核心亮点</a> ·
  <a href="#-系统架构与核心工作流">系统架构</a> ·
  <a href="#-源码目录结构">目录结构</a> ·
  <a href="#-快速开始-run-from-source">快速开始</a> ·
  <a href="#-配置与进阶文档">配置文档</a> ·
  <a href="#-贡献指南与开源协议">开源协议</a>
</p>

<p>
  <a href="api_model_integration/README.md">English Module Docs</a> ·
  <a href="api_model_integration/README_zh.md">简体中文模块说明</a> ·
  <a href="gemini的Vertex和Studio模型分别接入antigravity与Hermes的说明.md">Gemini Vertex / AI Studio 接入指南</a> ·
  <a href="源码改动盘点.md">源码改动盘点</a>
</p>

</div>

---

## 🚀 本分支定制增强与一键安装（API 模型补丁版）

本仓库基于 [Luofeng-Cloud/antigravity-api-patch](https://github.com/Luofeng-Cloud/antigravity-api-patch)（`5d980c8`）定制修改，已包含预编译的 `api_model_integration/dist/` 产物，实测可用至 Antigravity Desktop `2.39.0`。

### 本分支新增 / 修改内容
1. **OpenAI Responses API (`/v1/responses`) 完整支持**：支持 `api_mode: codex_responses` 或以 `/responses` 结尾的 URL，完整映射系统提示词、多轮工具调用、流式 SSE / 缓存 Token 统计，并在上游拒绝 `reasoning.summary`（HTTP 400/422）时自动降级重试一次。
2. **新模型识别与思考等级策略**：新增 `DeepSeek Flash (V4.1)` 的思考/视觉识别与思考策略映射（`medium → high`，`xhigh → max`），并将 `GPT-5~9` 纳入思考、视觉与 `max_completion_tokens` 识别范围。
3. **工具 Schema 与子代理路由修复**：规范化 Gemini protobuf 数字枚举类型（`1–7`）的工具参数 Schema；允许子代理路由标记出现在无历史模型回复的前置引导消息之后，或同模型分叉对话的后续轮次中。
4. **仅打 API 补丁一键脚本（不装主题与汉化）**：仓库根目录新增 `仅重打API补丁.bat` 与 `repatch-api-only.ps1`，首次运行会自动补装缺失的 `node_modules` 依赖并完成只读预检与补丁注入。

### Windows 一键安装（仅 API 模型补丁，开箱即用）
1. 确保已安装 **Node.js `>= 22.12.0`**。
2. 下载或克隆本仓库到本地后，直接双击根目录的 **`仅重打API补丁.bat`**（如需同时安装液态玻璃主题与汉化，可改用 `Antigravity补丁重打.bat`）。
3. 脚本会自动检测并安装缺失依赖（`npm ci --ignore-scripts`）→ 关闭 Antigravity 进程 → 兼容性预检 → 注入 API 模型补丁 → 自动重启 Antigravity。
4. 重启后在设置页添加你自己的提供方、API Key 与模型即可（配置文件位于 `%USERPROFILE%\.gemini\antigravity\hermes_models.yaml` 与 `.env`）。
5. **可选建议（子代理继承自定义模型）**：如果希望自定义模型调用 `invoke_subagent` 时始终继承当前自定义模型，可在 `hermes_models.yaml` 对应模型下配置：
   ```yaml
   system_prompt: "When calling invoke_subagent, ALWAYS omit the Model parameter or set Model to 'inherit' so subagents use this custom model; NEVER pass 'flash', 'flash_lite', or 'pro'. Avoid invoking the 'browser' subagent unless the user explicitly asks to browse a webpage."
   ```

---

## 🖼️ 视觉预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/preview-home-liquid-glass.png" alt="iOS 27 液态玻璃主题与全界面深度汉化首页" width="100%">
      <br><sub><b>iOS 27 液态玻璃主页</b>：深度中文汉化、透明顶栏自愈与底部同行指标胶囊</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/preview-model-picker-thinking.png" alt="紧凑渠道标签与原生多档思考子菜单" width="100%">
      <br><sub><b>原生模型选择器集成</b>：<code>&lt;模型&gt; (渠道)</code> 紧凑命名与原生 <code>&gt;</code> 多档思考二级菜单</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/preview-metrics-pill.png" alt="实时会话指标胶囊与快捷主题切换面板" width="100%">
      <br><sub><b>SQLite 实时指标胶囊</b>：实时/平均 <code>tok/s</code>、首字延迟、压缩水位、缓存命中与费用统计</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/preview-theme-settings.png" alt="昼夜双模式与 Liquid Glass 透明度调色控制面板" width="100%">
      <br><sub><b>外观设置面板集成</b>：昼夜 4 档预设、Liquid Glass 透明度滑块与自主染色控制</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/preview-hermes-selected-models.png" alt="Hermes 已选模型与 5 档思考路由设置面板" width="100%">
      <br><sub><b>Hermes 控制台 · 已选模型</b>：5 档思考勾选、自动路由降级提示与单模型行内改名</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/preview-hermes-providers.png" alt="30+ 内置提供方与自定义节点密钥管理面板" width="100%">
      <br><sub><b>Hermes 控制台 · 提供方与密钥</b>：内置 30 个提供方预设 + 无限自定义节点与多协议模型发现</sub>
    </td>
  </tr>
</table>

---

## ✨ 项目定位与核心亮点

本项目为独立桌面版 **Antigravity Desktop（已实测适配 `2.33.0`–`2.36.0`）** 提供一套**100% 独立、零 Python 依赖、声明式配置与可逆增量注入**的第三方大模型接入与 UI 增强体系。它原生内嵌 Hermes 同构配置引擎（`hermes_models.yaml` + `.env`）、统一 5 档思考路由与 HTTP `400/422` 自动降级学习代理、官方 Cloud Code 容错透传层，以及纯运行时 CDP 昼夜液态玻璃主题、全界面汉化与实时遥测守护进程。

| 能力维度 | 传统接入 / 手动魔改方案 | 本项目方案（Standalone Hermes-Compatible Patch） | 核心源码入口 |
| :--- | :--- | :--- | :--- |
| **运行依赖与配置解耦** | 需独立部署 Python / 外部代理服务，或把密钥与模型混存在单一 JSON 文件中 | **纯 TypeScript 零外部运行依赖**；拓扑声明存于 `~/.gemini/antigravity/hermes_models.yaml`，密钥隔离存于 `.env`，支持原子读写与占位符过滤 | [`src/hermes/configLoader.ts`](api_model_integration/src/hermes/configLoader.ts)<br>[`src/hermes/configWriter.ts`](api_model_integration/src/hermes/configWriter.ts) |
| **多服务商发现与可视化管理** | 手写冗长 JSON 条目，模型 ID 易拼错，渠道多时下拉菜单杂乱 | 设置页原生内嵌**两栏交互式控制台**（30 个主流预设 + 自定义节点），支持 OpenAI / Anthropic / Gemini / Ollama 多协议自动发现、行内改名与紧凑命名 `<模型> (<短渠道标>)` | [`src/customPreload.ts`](api_model_integration/src/customPreload.ts)<br>[`src/hermes/modelDiscovery.ts`](api_model_integration/src/hermes/modelDiscovery.ts) |
| **5 档思考强度与 400 容错** | 不同厂商思考参数不兼容，选错档位直接 HTTP 400 报错中断 | 完整保留原生 `>` 折叠菜单下的 **`Low / Medium / High / XHigh / Max` 五档**；内置厂商先验映射，遇 HTTP `400/422` 自动 5 步降级重试并按 `(apiUrl, model)` 缓存最优档位 | [`src/hermes/reasoningPolicy.ts`](api_model_integration/src/hermes/reasoningPolicy.ts)<br>[`src/proxy/customRequest.ts`](api_model_integration/src/proxy/customRequest.ts) |
| **官方 Cloud Code 与缓存容错** | 切换模型后历史 `thoughtSignature` 失效报 400、缺省工具 ID 每轮随机变化击穿前缀缓存，或 Anthropic 协议缺少缓存断点 | 完整保留 **`thoughtSignature` 400 自动修复重发**、**确定性 SHA-256 工具调用 ID**（跨模型防前缀失效）、**Anthropic 标准 `cache_control` 断点 + 400 降级兜底**、原生目录磁盘缓存与 **Gemini 4 Long Decode 多跳续传** | [`src/proxy.ts`](api_model_integration/src/proxy.ts)<br>[`src/proxy/translators/anthropic.ts`](api_model_integration/src/proxy/translators/anthropic.ts) |
| **内置浏览器 Chrome 风格网页翻译** | Antigravity 内置浏览器缺乏原生整页翻译，或悬浮窗遮挡网页正文与干扰 AI 浏览器子代理 | 隔离世界无损 DOM 翻译引擎（默认整页替换 + 0ms 还原原文 / 双语对照），地址栏原生嵌入 `G文` 按钮、Google 翻译优先 + Bing 自动回退 + 4000 条 LRU 缓存、右键菜单与 `Alt+T` 快捷键，并联动 AI 子代理接管自动静默 | [`src/browserTranslate.ts`](api_model_integration/src/browserTranslate.ts)<br>[`src/customPreload.ts`](api_model_integration/src/customPreload.ts) |
| **昼夜主题、汉化与实时指标** | 硬改前端 bundle 易随小版本失效，且无法感知自定义模型上下文上限 | **纯运行时 CDP 非侵入守护进程**（`core/` 内核 + `user/` 2.5s 热重载），提供 `ios27` 液态玻璃/暖橙/冰蓝/深色预设、原型安全深度汉化、侧边栏展开态冗余 Tooltip 抑制，以及基于 `node:sqlite` + `hermes_models.yaml` 的同行 `tok/s / TTFT / 压缩水位 / 费用` 胶囊 | [`theme-patch/core/daemon.mjs`](api_model_integration/theme-patch/core/daemon.mjs)<br>[`theme-patch/core/runtime.js`](api_model_integration/theme-patch/core/runtime.js) |
| **部署安全性与可逆回滚** | 覆盖原厂文件难还原，安装目录残留备份易影响客户端自更新 | 增量 AST 修补 `app.asar` 与语言服务器，**原厂备份统一外置至 `~/.gemini/antigravity/patch-backups`**，内置 `deploy.mjs --check / --restore` 与批处理回滚原件防误删护栏 | [`scripts/deploy.mjs`](api_model_integration/scripts/deploy.mjs)<br>[`scripts/runtime-patch.mjs`](api_model_integration/scripts/runtime-patch.mjs) |

---

## 🏗️ 系统架构与核心工作流

```mermaid
flowchart TD
    subgraph Client["Antigravity Desktop (Electron 2.33.0–2.36.0)"]
        UI["渲染层与两栏设置面板<br/>(customPreload.ts)"]
        IPC["主进程安全 IPC 桥<br/>(customIpc.ts · 仅向渲染层返回掩码)"]
        Desktop["运行时入口加固<br/>(desktop.ts · 恢复 CDP 调试端口)"]
    end

    subgraph Config["~/.gemini/antigravity/ (用户数据完全外置)"]
        YAML["hermes_models.yaml<br/>(服务商、模型、5档思考与上下文上限)"]
        ENV[".env<br/>(API Keys 物理隔离存储)"]
        SLOTS["custom_model_identities.json<br/>(无冲突 MODEL_PLACEHOLDER_M* 槽位映射)"]
    end

    subgraph Proxy["本地回环代理与协议引擎 (127.0.0.1)"]
        Router["请求分流器 (proxy.ts)"]
        Policy["5 档思考路由 & 400/422 降级学习缓存<br/>(reasoningPolicy.ts)"]
        CloudGuard["官方 Cloud Code 透传保护<br/>(thoughtSignature 400 重试 / 目录缓存)"]
        Trans["多协议翻译层<br/>(OpenAI · Anthropic · Gemini Native + Long Decode)"]
    end

    subgraph ThemeDaemon["可选 CDP 主题与遥测守护进程 (theme-patch)"]
        Daemon["daemon.mjs<br/>(node:sqlite O(1) 增量遥测 + 2.5s 热重载)"]
        Inject["runtime.js + theme.css + i18n.json<br/>(ios27 液态玻璃 / 深度汉化 / 实时指标胶囊)"]
    end

    UI <-->|"配置读写 / 模型自动发现"| IPC
    IPC <-->|"零依赖 YAML / dotenv 原子读写"| YAML
    IPC <-->|"凭据解析与脱敏掩码"| ENV
    YAML --> SLOTS

    Client -->|"模型请求"| Router
    Router -->|"官方原生模型"| CloudGuard
    Router -->|"自定义第三方模型"| Policy
    Policy --> Trans
    Trans -->|"HTTP 400/422 自动沿梯子降级重试"| Policy
    Trans -->|"OpenAI / Anthropic / Vertex / AI Studio / Ollama"| Upstream["30+ 主流服务商 & 自定义中转节点"]

    Desktop -.->|"--remote-debugging-port=0 / 9222"| Daemon
    YAML -.->|"读取上下文窗口与模型定价"| Daemon
    Daemon -->|"CDP 实时注入"| Inject
    Inject -.->|"无损增强渲染与顶栏自愈"| UI
```

### 关键工程底座与技术深解

1. **零外部依赖的 Hermes 同构配置内核（`src/hermes/`）**
   - 内置纯 TypeScript 编写的 `yamlParser.ts`（支持嵌套映射、列表、行内 `{}`/`[]` 与奇偶反斜杠转义校验）与 `dotenv.ts`（优先读取 `.env` 并过滤占位符密钥），无需安装 Python 或本地 Hermes Agent。
   - `configWriter.ts` 对渲染层只返回 `maskSecret()` 脱敏掩码，写盘采用原子替换；对纯中文或非 ASCII 自定义节点自动生成带 SHA-256 短哈希的 `slugSegment` 与独立 `HERMES_CUSTOM_*_API_KEY`，杜绝模型 ID 冲突与 `.env` 密钥误覆盖。
2. **统一 5 档思考路由与运行时 400/422 自愈降级（`src/hermes/reasoningPolicy.ts` & `src/proxy/customRequest.ts`）**
   - 保留 `Low / Medium / High / XHigh / Max` 五档与原生 `>` 二级折叠菜单（`formatCompactModelDisplayName` 严格将渠道短标签 `(<shortTag>)` 置于档位后缀之前以防破坏原生分组）。
   - 先验映射覆盖 Xiaomi MiMo、Ollama Cloud、DeepSeek V4、GLM-5.x、Kimi K2/K3、Claude 4.6/4.7+、Gemini 3/4（含 Argon/Carbon/Hydrogen/Neon）、OpenRouter 与 MiniMax M3；遇到未知中转站返回 HTTP `400/422` 时，自动按 `MAX_REASONING_DOWNGRADE_RETRIES = 5` 沿梯子降级重试并按 `(apiUrl, model)` 缓存可用上限，同时在响应首条 `thought: true` 思考块顶部插入单行 `[思考强度路由]` 透明提示。
3. **官方 Cloud Code 容错、前缀缓存加固与 Gemini 4 Long Decode（`src/proxy.ts`、`src/proxy/translators/` & `src/hermes/geminiNativeAdapter.ts`）**
   - 切模型或历史消息触发 `thoughtSignature` HTTP 400 时，自动启用 `forceThoughtSignatureSentinel` 清理孤立思考碎片并改写首条 `functionCall` 为 `skip_thought_signature_validator` 重试；原生模型列表请求具备磁盘缓存 `last_native_catalog.json` 与断连新 socket 重试兜底。
   - **Prompt Cache 命中率加固**：OpenAI 与 Anthropic 翻译器对缺失 `id` 的历史 `functionCall` 统一使用基于轮次索引、调用序号与规范化参数的 SHA-256 确定性 ID（`deriveDeterministicToolCallId`），消除每轮随机 ID 击穿前缀缓存；Anthropic 协议自动在 `tools` 末尾、`system` 块与最近 2 条非空消息尾部注入 `cache_control: { type: "ephemeral" }`（严格 ≤ 4 断点），若遇非标准兼容网关 HTTP 400/422 拒收则自动剥离并折叠回纯字符串重发一次。
   - 针对 Gemini 3.6+/4 自动清理废弃的 `temperature / topP / topK`，并在 `finishReason: CONTINUATION` 时通过 `continuationToken` 执行多跳长输出续传并合并 Token 用量；OpenAI 思考模型耗尽 `max_tokens` 时正确透传 `MAX_TOKENS` 防止空输出静默失败。
4. **内置浏览器 Chrome 风格网页翻译与 CDP 液态玻璃主题（`src/browserTranslate.ts`、`src/desktop.ts` & `theme-patch/`）**
   - `browserTranslate.ts` 在独立隔离世界（`TRANSLATE_ISOLATED_WORLD_ID = 9942`）运行无损 DOM 翻译，默认整页替换（`replace`）并支持 0ms 还原原文与双语对照；主进程 `net.fetch` 走系统代理绕过 CSP/CORS，默认 Google 翻译批量 POST 优先并在异常时无缝回退 Bing 翻译；渲染层在地址栏最右侧原生嵌入 `G文` 图标、提供右键菜单与 `Alt+T` / `Alt+Shift+T` 快捷键，且在 AI 浏览器子代理接管标签页时自动静默。
   - 补回 `2.33.0+` 客户端移除的默认 `--remote-debugging-port=0` 供 CDP 连接；修复内置浏览器透明打孔黑边、`2.35.2+` 顶栏一致、Windows `titleBarOverlay` 冷启动纯白块自愈、侧边栏展开态冗余 Tooltip 抑制，并取消最新一轮对话原生 `75cqh` 底部空白撑高。
   - `theme-patch/core/daemon.mjs` 在 Node.js `>= 22.13.0` 自动解锁 `node:sqlite` `O(1)` 增量会话遥测，实时读取 `hermes_models.yaml` 上下文上限展示 `tok/s / TTFT / 压缩水位 / 费用` 胶囊，并支持 `user/` 层 2.5 秒热重载。

---

## 📁 源码目录结构

```text
antigravity-api-patch/
├── .env.example                            # 脱敏 API 密钥环境变量模板（供复制到 ~/.gemini/antigravity/.env）
├── .gitignore                              # 严密忽略 node_modules、release/、运行时密钥、缓存与字体二进制
├── LICENSE                                 # Apache License 2.0 开源协议
├── README.md                               # 项目主文档
├── Antigravity补丁重打.bat                  # Windows 一键重打脚本（含回滚现场防误删护栏、模型补丁 + 主题同步 + 实机验证）
├── gemini的Vertex和Studio模型分别接入antigravity与Hermes的说明.md  # Vertex Express / AI Studio 双渠道深度指南
├── 源码改动盘点.md                          # 全量源码模块与重构改动盘点文档
├── docs/assets/                            # 项目实机效果展示截图
└── api_model_integration/                  # 核心 TypeScript 补丁与主题守护工程
    ├── package.json                        # 工程脚本（build / test / lint / doctor / patch:check / patch:restore）
    ├── repatch.bat / deploy.ps1 / deploy.sh / deploy_linux.sh  # 跨平台补丁执行入口（repatch.bat 支持源码编译与预编译双模式）
    ├── src/
    │   ├── desktop.ts / main.ts / preload.ts          # Electron 主进程与预加载入口挂钩（含 2.33.0+ CDP 端口恢复）
    │   ├── browserTranslate.ts                        # 内置浏览器 Chrome 风格网页翻译（隔离世界 DOM + Google/Bing 双引擎）
    │   ├── customPreload.ts / customIpc.ts            # 设置页两栏交互控制台、地址栏 G文 翻译入口与 revert-button 反死锁保护
    │   ├── proxy.ts                                   # 本地回环代理主路由与 Cloud Code 容错透传层
    │   ├── hermes/                                    # 独立 Hermes 同构核心引擎（9 个零依赖纯 TS 模块）
    │   │   ├── dotenv.ts / yamlParser.ts              # 零依赖 .env 与 YAML 解析器
    │   │   ├── providerRegistry.ts                    # 30 个服务商预设、别名归一化与紧凑渠道标签格式化
    │   │   ├── configLoader.ts / configWriter.ts      # 原子配置读写、密钥掩码、原生 > 子菜单展开与防撞哈希
    │   │   ├── modelDiscovery.ts                      # 多协议模型自动发现与磁盘缓存引擎
    │   │   ├── reasoningPolicy.ts                     # 统一 5 档思考路由与 400/422 降级学习缓存
    │   │   ├── geminiNativeAdapter.ts                 # Vertex Express / AI Studio 规范化与 Gemini 4 Long Decode 续传
    │   │   └── anthropicAdapter.ts                    # Claude 4.6+ / MiniMax M3 自适应思考适配
    │   ├── proxy/                                     # 代理子系统（customRequest、requestOptions、translators/{openai,anthropic,google}）
    │   └── __tests__/                                 # 44 组 Vitest 单元与夹具部署测试（1,189 passed）
    ├── dist/                                          # 与 src/ 严格同步的预编译 JS 产物（CI 自动校验一致性）
    ├── scripts/                                       # deploy.mjs / runtime-patch.mjs / doctor.mjs / update-preflight.mjs
    ├── docs/                                          # compatibility / configuration / providers / feature-parity 专题文档
    └── theme-patch/                                   # 昼夜液态玻璃主题、全界面汉化与 SQLite 实时指标守护进程
        ├── install.mjs                                # 跨平台生命周期 CLI（doctor / install / verify / rollback / uninstall）
        ├── core/                                      # manifest.json / daemon.mjs / runtime.js / theme.css / i18n.json
        └── user/                                      # 升级无损保留的个人改装层（config.json / custom.css / custom.js / i18n.override.json）
```

---

## 🚀 快速开始 (Run from Source)

### 1. 环境要求

- **Node.js `>= 22.12.0`**（推荐 **`>= 22.13.0`**，以自动解锁主题补丁基于 `node:sqlite` 的实时会话指标胶囊）
- 独立桌面版 **Antigravity Desktop**（已验证支持 **`2.33.0`–`2.36.0`**）
- 执行补丁注入或还原前，请先**完全关闭 Antigravity 客户端与 `language_server` 进程**

> [!IMPORTANT]
> 所有个人模型声明与 API 密钥均独立存放在用户目录 `~/.gemini/antigravity/`（Windows 为 `%USERPROFILE%\.gemini\antigravity\`），与本源码仓库完全解耦。切勿将 `.env` 或包含个人端点的 `hermes_models.yaml` 提交至任何代码仓库。

### 2. 克隆源码、构建并运行全量测试

```bash
git clone https://github.com/Luofeng-Cloud/antigravity-api-patch.git
cd antigravity-api-patch/api_model_integration

npm ci --ignore-scripts
npm run build
npm test
npm run lint
```

### 3. 预检、注入模型补丁与安装主题守护

```bash
# 1. 只读预检（不修改任何客户端文件，验证钩子与版本兼容性）
node scripts/deploy.mjs --check --patch-language-server

# 2. 注入第三方自定义模型补丁（原厂备份自动外置至 ~/.gemini/antigravity/patch-backups）
node scripts/deploy.mjs --patch-language-server

# 3. 运行只读健康诊断
npm run doctor

# 4. （可选）安装昼夜液态玻璃主题、深度汉化与实时指标守护进程
cd theme-patch
node install.mjs doctor
node install.mjs install
# 启动 Antigravity 客户端后执行实机验收：
node install.mjs verify --wait
```

> [!TIP]
> **Windows 用户便捷入口**：在克隆完成的仓库根目录可直接运行 [`Antigravity补丁重打.bat`](Antigravity补丁重打.bat)，脚本会自动关闭进程、校验无残留回滚现场、编译并注入模型补丁、同步安装 `theme-patch` 并在重启 Antigravity 后执行实时窗口验证。

### 4. 客户端升级前预检与一键还原

```bash
# Antigravity 官方升级前预检
cd api_model_integration
node scripts/update-preflight.mjs check --resources "/path/to/Antigravity/resources" --json

# 如需完全还原官方原始客户端文件与主题
node scripts/deploy.mjs --restore
node theme-patch/install.mjs uninstall
```

---

## ⚙️ 配置与进阶文档

注入补丁并打开 Antigravity 后，推荐直接进入 **设置 → 模型与用量 → Hermes 模型接入** 完成可视化填 Key、自动发现模型与 5 档思考勾选；也可以直接编辑 `~/.gemini/antigravity/` 下的声明式配置文件。

<details>
<summary><b>展开查看 <code>~/.gemini/antigravity/.env</code> 与 <code>hermes_models.yaml</code> 配置示例</b></summary>

1. **参考根目录 [`.env.example`](.env.example) 创建 `~/.gemini/antigravity/.env`**：

```env
# 按需填写你实际使用的服务商密钥（未使用的留空或删除）
OPENAI_API_KEY=your_openai_api_key
ANTHROPIC_API_KEY=your_anthropic_api_key
GEMINI_API_KEY=your_gemini_or_vertex_express_key
# 使用 Vertex Express (AQ. 开头密钥) 时设置以下 Base URL；使用 AI Studio (AIzaSy 开头) 时注释掉本行
# GEMINI_BASE_URL=https://aiplatform.googleapis.com/v1beta1/publishers/google
XIAOMI_API_KEY=your_xiaomi_mimo_api_key
OPENROUTER_API_KEY=your_openrouter_api_key
NVIDIA_API_KEY=your_nvidia_nim_api_key
```

2. **示例 `~/.gemini/antigravity/hermes_models.yaml`**：

```yaml
providers:
  xiaomi:
    name: Xiaomi MiMo
    provider: xiaomi
    base_url: https://api.xiaomimimo.com/v1
    key_env: XIAOMI_API_KEY
    api_mode: chat_completions
    models:
      mimo-v2.6-pro:
        thinking_levels: [low, medium, high, xhigh]
      mimo-v2.6-flash:
        thinking_levels: [low, medium, high, xhigh]

  vertex_express:
    name: Vertex Express (Gemini)
    provider: gemini
    base_url: ${GEMINI_BASE_URL}
    key_env: GEMINI_API_KEY
    api_mode: gemini_native
    supports_vision: true
    models:
      gemini-4-argon:
        thinking_levels: [low, medium, high, xhigh]
      gemini-4-neon:
        thinking_levels: [low, medium, high, xhigh]
```

</details>

<details>
<summary><b>展开查看全量专题文档索引</b></summary>

| 专题 | 文档路径 |
| :--- | :--- |
| 兼容性、外置备份与还原机制 | [`api_model_integration/docs/compatibility.md`](api_model_integration/docs/compatibility.md) |
| 配置字段、5 档思考路由与上下文压缩 | [`api_model_integration/docs/configuration.md`](api_model_integration/docs/configuration.md) |
| 30+ 服务商预设、端点规范与故障回退 | [`api_model_integration/docs/providers.md`](api_model_integration/docs/providers.md) |
| 功能模块边界与源码实现说明 | [`api_model_integration/docs/feature-parity.md`](api_model_integration/docs/feature-parity.md) |
| Gemini Vertex Express 与 AI Studio 双渠道接入说明 | [`gemini的Vertex和Studio模型分别接入antigravity与Hermes的说明.md`](gemini的Vertex和Studio模型分别接入antigravity与Hermes的说明.md) |
| 昼夜液态玻璃主题、汉化与热重载改装指南 | [`api_model_integration/theme-patch/README.md`](api_model_integration/theme-patch/README.md) |
| 全量源码重构与加固盘点 | [`源码改动盘点.md`](源码改动盘点.md) |

</details>

---

## 🤝 贡献指南与开源协议

- **参与贡献**：欢迎提交 Issue 反馈新版 Antigravity 兼容性或通过 Pull Request 补充新服务商预设与测试用例；提交前请确保在 `api_model_integration/` 下通过 `npm run build`、`npm test`、`npm run lint` 以及 `git diff --exit-code -- dist`。
- **开源协议**：本项目基于 [Apache License 2.0](LICENSE) 协议开源。
