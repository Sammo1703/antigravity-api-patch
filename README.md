<div align="center">

<h1>Antigravity API Patch (API-Only Edition)</h1>

<p>
  <strong>面向 Antigravity Desktop 的纯净第三方 API 模型接入补丁</strong><br>
  <em>Standalone Pure-TypeScript API Model Gateway &amp; Unified 5-Level Reasoning Router for Antigravity Desktop (API integration only — no theme, no UI localization, no browser translator).</em>
</p>

<p>
  <img src="https://img.shields.io/badge/Antigravity-2.33.0--2.39.0-111827?style=flat-square" alt="Antigravity 2.33.0-2.39.0">
  <img src="https://img.shields.io/badge/TypeScript-Pure_TS-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.12.0-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 22.12.0">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-4B5563?style=flat-square" alt="Cross-Platform">
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-Apache--2.0-2563EB?style=flat-square" alt="Apache-2.0 License">
  </a>
</p>

<p>
  <a href="api_model_integration/README.md">English Module Docs</a> ·
  <a href="api_model_integration/README_zh.md">简体中文模块说明</a> ·
  <a href="gemini的Vertex和Studio模型分别接入antigravity与Hermes的说明.md">Gemini Vertex / AI Studio 接入指南</a>
</p>

</div>

---

## ✨ 项目简介

本仓库基于 [Luofeng-Cloud/antigravity-api-patch](https://github.com/Luofeng-Cloud/antigravity-api-patch) 精简并增强，**仅保留第三方 API 模型接入核心功能**，已彻底移除主题美化、全界面汉化、指标胶囊及内置浏览器网页翻译等非 API 模块，保持 Antigravity 原生界面体验。

### 核心功能与本分支增强
- **多协议第三方 API 接入**：支持 OpenAI Chat Completions (`/v1/chat/completions`)、**OpenAI Responses API (`/v1/responses`)**、Anthropic Messages (`/v1/messages`)、Google Gemini Native / Vertex Express，内置 30+ 提供方预设与任意自定义中转节点。
- **OpenAI Responses API (`/v1/responses`) 完整支持**：支持 `api_mode: codex_responses` 或以 `/responses` 结尾的端点，涵盖系统提示词、多轮工具调用、流式 SSE / 缓存 Token 统计，以及上游拒绝 `reasoning.summary`（HTTP 400/422）时自动降级重试一次。
- **统一 5 档思考等级路由与 400 自动降级**：原生支持 `Low / Medium / High / XHigh / Max` 五档及 `>` 二级折叠菜单，内置 `DeepSeek Flash (V4.1)`、`DeepSeek V4`、`GPT-5~9`、`Claude`、`Gemini`、`Kimi`、`GLM`、`MiniMax` 等模型思考策略，未知模型遇 `400/422` 自动降级重试并缓存。
- **工具 Schema 与子代理路由增强**：自动规范化 Gemini protobuf 数字枚举类型（`1–7`）的工具参数 Schema；修复子代理在前置引导消息后或同模型分叉对话中的路由标记校验。
- **自动兼容系统代理（无需强制开 TUN 模式）**：本地转发代理自动识别 Windows 系统代理（注册表 `ProxyEnable` / `ProxyServer` / `ProxyOverride`）、macOS 系统代理（`scutil --proxy`）及 `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` 环境变量，通过 HTTP CONNECT 隧道转发上游 Google 与海外 API 请求，同时自动放行 `localhost` / `127.0.0.1` 本地地址。
- **声明式配置与密钥隔离**：模型配置写入 `~/.gemini/antigravity/hermes_models.yaml`，API Key 隔离存放在 `~/.gemini/antigravity/.env`，零 Python 依赖，补丁可随时一键还原。

---

## 🖼️ 界面预览（API 设置与模型选择）

<table>
  <tr>
    <td width="33%" align="center">
      <img src="docs/assets/preview-model-picker-thinking.png" alt="原生模型选择器集成" width="100%">
      <br><sub><b>原生模型选择器</b>：紧凑命名与 <code>&gt;</code> 多档思考二级菜单</sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/assets/preview-hermes-selected-models.png" alt="已选模型与 5 档思考路由设置面板" width="100%">
      <br><sub><b>已选模型与思考等级</b>：5 档思考勾选与行内改名</sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/assets/preview-hermes-providers.png" alt="提供方与密钥管理面板" width="100%">
      <br><sub><b>提供方与密钥</b>：内置预设、自定义节点与自动发现模型</sub>
    </td>
  </tr>
</table>

---

## 🚀 快速安装（开箱即用）

### 环境要求
- **Node.js `>= 22.12.0`**
- **Antigravity Desktop**（已实测适配 `2.33.0`–`2.42.x`）

### 方式一：全程交给 AI 自动安装 / 更新（推荐，无需手动双击）
直接把下面这句话发给 **Antigravity 里的 AI**（或 Claude Code / Codex 等任意带终端的 AI）：

> 请帮我执行下面这条 PowerShell 命令，自动安装/更新 Antigravity API 模型补丁，全自动完成不要让我手动操作：
> `irm https://raw.githubusercontent.com/Sammo1703/antigravity-api-patch/main/install.ps1 | iex`

或自己在 PowerShell 里执行上面这一行命令即可。脚本会自动：
1. 下载或更新本仓库到 `%USERPROFILE%\antigravity-api-patch`（有无 Git 均可）；
2. 自动补齐 `npm` 依赖并先做**只读兼容性预检**（预检不通过不会关闭 Antigravity）；
3. 若由 Antigravity 内置 AI 执行，自动拉起独立后台进程在 3 秒后关闭 Antigravity → 注入 API 模型补丁 → 自动重新打开 Antigravity（全程日志写入 `%USERPROFILE%\.gemini\antigravity\patch-install.log`）。

### 方式二：Windows 手动一键安装
1. 下载或克隆本仓库到本地。
2. 直接双击根目录的 **`仅重打API补丁.bat`**（或命令行运行 `powershell -ExecutionPolicy Bypass -File repatch-api-only.ps1 -Auto`）。
3. 重启后打开 **Settings → Models**，在 `Gemini API Key` 下方即可看到自定义 API 模型管理面板，填入你的 API 地址与密钥并勾选模型即可使用。

### macOS / Linux 或命令行手动安装
请先完全退出 Antigravity，然后在 `api_model_integration` 目录执行：

```bash
cd api_model_integration
npm ci --ignore-scripts

# 1. 只读预检（不改动任何文件）
node scripts/deploy.mjs --check --patch-language-server

# 2. 注入 API 模型补丁
node scripts/deploy.mjs --patch-language-server
```

### 还原官方原始程序
关闭 Antigravity 后执行：

```bash
cd api_model_integration
node scripts/deploy.mjs --restore
```

原始备份外置保存在 `~/.gemini/antigravity/patch-backups`，不污染安装目录。

---

## ⚙️ 配置说明与子代理小贴士

- **模型配置**：`~/.gemini/antigravity/hermes_models.yaml`（Windows 为 `%USERPROFILE%\.gemini\antigravity\hermes_models.yaml`）
- **密钥文件**：`~/.gemini/antigravity/.env`（模板参考 [`.env.example`](.env.example)）
- **使用 OpenAI Responses API**：将提供方的 `api_mode` 设为 `codex_responses`，或将 `base_url` 指向 `/v1/responses` 即可自动切换。
- **可选建议（子代理继承自定义模型）**：如果希望调用 `invoke_subagent` 时子代理始终继承当前自定义模型而不回退到官方模型，可在 `hermes_models.yaml` 对应模型下添加：
  ```yaml
  system_prompt: "When calling invoke_subagent, ALWAYS omit the Model parameter or set Model to 'inherit' so subagents use this custom model; NEVER pass 'flash', 'flash_lite', or 'pro'. Avoid invoking the 'browser' subagent unless the user explicitly asks to browse a webpage."
  ```

### 更多文档
- [兼容性、备份与恢复 (`api_model_integration/docs/compatibility.md`)](api_model_integration/docs/compatibility.md)
- [配置字段与思考路由 (`api_model_integration/docs/configuration.md`)](api_model_integration/docs/configuration.md)
- [提供方预设与故障回退 (`api_model_integration/docs/providers.md`)](api_model_integration/docs/providers.md)
- [模块边界与架构 (`api_model_integration/docs/feature-parity.md`)](api_model_integration/docs/feature-parity.md)
- [Gemini Vertex / AI Studio 接入指南](gemini的Vertex和Studio模型分别接入antigravity与Hermes的说明.md)

---

## 🛠️ 开发与验证

```bash
cd api_model_integration
npm ci --ignore-scripts
npm run build
npm test
npm run lint
```

## 📄 开源协议与致谢

本项目基于 [Luofeng-Cloud/antigravity-api-patch](https://github.com/Luofeng-Cloud/antigravity-api-patch) 修改精简，遵循 [Apache License 2.0](LICENSE) 开源协议。
