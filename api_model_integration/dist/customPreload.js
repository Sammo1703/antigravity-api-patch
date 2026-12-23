"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Hermes-style model configuration & discovery panel, thinking-level submenu expansion,
 * revert anti-deadlock guard, and model catalog injection. Sandboxed preloads require Electron only.
 */
const electron_1 = require("electron");
const EFFORT_LABELS = {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    max: 'Max',
};
const ALL_THINKING_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const hermesAPI = {
    getCustomModels: () => electron_1.ipcRenderer.invoke('storage:get-custom-models'),
    getStatus: () => electron_1.ipcRenderer.invoke('hermes:get-status'),
    reloadModels: () => electron_1.ipcRenderer.invoke('hermes:reload-models'),
    openConfigFile: (target) => electron_1.ipcRenderer.invoke('hermes:open-config-file', target),
    getProviders: () => electron_1.ipcRenderer.invoke('hermes:get-providers'),
    saveProviderCredentials: (payload) => electron_1.ipcRenderer.invoke('hermes:save-provider-credentials', payload),
    saveCustomProvider: (payload) => electron_1.ipcRenderer.invoke('hermes:save-custom-provider', payload),
    deleteCustomProvider: (scopeKey) => electron_1.ipcRenderer.invoke('hermes:delete-custom-provider', scopeKey),
    discoverModels: (payload) => electron_1.ipcRenderer.invoke('hermes:discover-models', payload),
    toggleModel: (payload) => electron_1.ipcRenderer.invoke('hermes:toggle-model', payload),
    updateModelThinking: (payload) => electron_1.ipcRenderer.invoke('hermes:update-model-thinking', payload),
};
window.addEventListener('DOMContentLoaded', () => {
    let renderVersion = 0;
    let activeTab = 'models';
    let providersSupported = true;
    let lastStatus;
    let providerList = [];
    let providerSearchQuery = '';
    let modelSearchQuery = '';
    let showCustomForm = false;
    let renamingRowKey = null;
    const expandedProviders = new Set();
    const discoveryByScope = new Map();
    const providerModelFilter = new Map();
    const providerChatOnlyFilter = new Map();
    const customModelsCache = { models: [], ts: 0 };
    function element(tag, className = '', text = '') {
        const node = document.createElement(tag);
        node.className = className;
        if (text)
            node.textContent = text;
        return node;
    }
    function setStatus(target, text, error = false) {
        if (!target)
            return;
        target.textContent = text;
        target.className = `agy-status${error ? ' agy-error' : ''}`;
    }
    function button(label, action, status, primary = false) {
        const node = element('button', `agy-btn${primary ? ' agy-primary' : ''}`, label);
        node.type = 'button';
        node.addEventListener('click', async () => {
            if (node.disabled)
                return;
            node.disabled = true;
            try {
                await action();
            }
            catch (error) {
                const target = status || document.getElementById('agy-main-status');
                setStatus(target, error instanceof Error ? error.message : String(error), true);
            }
            finally {
                node.disabled = false;
            }
        });
        return node;
    }
    function triggerNativeModelRefresh() {
        customModelsCache.ts = 0;
        const scope = document.getElementById('agy-custom-models-section')?.parentElement || document;
        const refresh = findRefreshButton(scope);
        refresh?.click();
    }
    function installStyles() {
        if (document.getElementById('agy-manager-style'))
            return;
        const style = element('style');
        style.id = 'agy-manager-style';
        style.textContent = `
      #agy-custom-models-section{font:13px/1.5 var(--font-sans,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);color:var(--foreground,#e4e4e7);box-sizing:border-box;margin:24px 0;padding:20px;border:1px solid var(--card-border,#303036);border-radius:12px;background:var(--card,#18181b);min-width:0}
      #agy-custom-models-section *{box-sizing:border-box}
      #agy-custom-models-section h2{font-size:18px;margin:0;color:var(--foreground,#fafafa);font-weight:600}
      .agy-toolbar,.agy-actions,.agy-row,.agy-tabs,.agy-inline{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .agy-toolbar{justify-content:space-between;margin-bottom:10px}.agy-actions{margin:10px 0}
      .agy-tabs{margin:12px 0 10px;border-bottom:1px solid var(--card-border,#303036);padding-bottom:8px}
      .agy-tab{appearance:none;font:inherit;font-weight:500;padding:6px 12px;border-radius:6px;border:1px solid transparent;background:transparent;color:color-mix(in srgb,var(--foreground,#a1a1aa) 75%,transparent);cursor:pointer}
      .agy-tab.active{background:color-mix(in srgb,var(--foreground,#27272c) 12%,var(--card,#18181b));color:var(--foreground,#fafafa);border-color:var(--card-border,#414149)}
      .agy-muted{color:color-mix(in srgb,var(--foreground,#a1a1aa) 68%,transparent);font-size:12px;overflow-wrap:anywhere}
      .agy-paths{margin:8px 0;padding:10px 12px;border-radius:8px;background:color-mix(in srgb,var(--foreground,#202024) 4%,var(--card,#18181b));border:1px solid var(--card-border,#303036);font-size:12px}
      .agy-row{justify-content:space-between;border:1px solid var(--card-border,#303036);border-radius:8px;padding:10px 12px;margin-top:8px;background:color-mix(in srgb,var(--foreground,#202024) 5%,var(--card,#18181b))}
      .agy-row-info{flex:1;min-width:180px;overflow-wrap:anywhere}
      .agy-badge{display:inline-block;padding:2px 6px;border-radius:5px;font-size:11px;background:color-mix(in srgb,var(--foreground,#27272c) 10%,transparent);color:var(--foreground,#d4d4d8);margin-left:6px}
      .agy-badge-blue{background:rgba(37,99,235,.16);color:#60a5fa}
      .agy-provider-card{border:1px solid var(--card-border,#303036);border-radius:10px;margin-top:8px;background:color-mix(in srgb,var(--foreground,#202024) 3%,var(--card,#18181b));overflow:hidden}
      .agy-provider-card.expanded{border-color:#3b82f6;background:color-mix(in srgb,#2563eb 6%,var(--card,#18181b))}
      .agy-provider-head{width:100%;appearance:none;border:0;background:transparent;color:inherit;font:inherit;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px 14px;cursor:pointer;text-align:left}
      .agy-provider-head:hover{background:color-mix(in srgb,var(--foreground,#27272c) 6%,transparent)}
      .agy-provider-body{padding:0 14px 14px;border-top:1px solid color-mix(in srgb,var(--card-border,#303036) 70%,transparent)}
      .agy-dot{display:inline-block;width:8px;height:8px;border-radius:999px;background:color-mix(in srgb,var(--foreground,#a1a1aa) 35%,transparent);flex-shrink:0}
      .agy-dot.active{background:#2563eb;box-shadow:0 0 0 2px rgba(37,99,235,.2)}
      .agy-field{display:flex;flex-direction:column;gap:4px;margin-top:10px}
      .agy-input,.agy-select{font:inherit;color:var(--foreground,#fafafa);background:color-mix(in srgb,var(--foreground,#111) 6%,var(--card,#18181b));border:1px solid var(--card-border,#414149);border-radius:6px;padding:6px 10px;min-width:0}
      .agy-input{flex:1}
      .agy-checklist{max-height:240px;overflow-y:auto;border:1px solid var(--card-border,#303036);border-radius:8px;padding:6px 8px;margin-top:8px;background:color-mix(in srgb,var(--foreground,#111) 4%,var(--card,#18181b))}
      .agy-check-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 4px;border-bottom:1px solid color-mix(in srgb,var(--card-border,#303036) 45%,transparent);font-size:12px}
      .agy-check-item:last-child{border-bottom:0}
      .agy-check-label{display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;min-width:0;overflow-wrap:anywhere}
      .agy-levels-box{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px;font-size:12px}
      .agy-level-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border:1px solid var(--card-border,#414149);border-radius:5px;cursor:pointer;font-size:12px}
      .agy-route-tag{font-size:11px;padding:0 4px;border-radius:4px;background:rgba(245,158,11,.15);color:#fbbf24}
      .agy-route-tag-runtime{background:rgba(16,185,129,.16);color:#34d399}
      .agy-rename-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px}
      #agy-custom-models-section .agy-btn{appearance:none;font:inherit;color:var(--foreground,#e4e4e7);background:color-mix(in srgb,var(--foreground,#27272c) 7%,var(--card,#18181b));border:1px solid var(--card-border,#414149);border-radius:6px;padding:5px 10px;cursor:pointer;white-space:nowrap}
      #agy-custom-models-section .agy-primary{background:var(--foreground,#e4e4e7);color:var(--card,#18181b);border-color:var(--foreground,#e4e4e7);font-weight:600}
      #agy-custom-models-section .agy-btn:hover{background:color-mix(in srgb,var(--foreground,#27272c) 12%,var(--card,#18181b))}
      #agy-custom-models-section .agy-primary:hover{background:color-mix(in srgb,var(--foreground,#e4e4e7) 85%,var(--card,#18181b))}
      #agy-custom-models-section .agy-btn:disabled{opacity:.5;cursor:wait}
      .agy-status{color:#86efac;font-size:12px;margin-top:8px;white-space:pre-wrap;overflow-wrap:anywhere}.agy-status:empty{display:none}.agy-error{color:#fca5a5}
    `;
        document.head.append(style);
    }
    const nonSettingsContent = '#agy-custom-models-section,button,nav,aside,[role="tablist"],[role="tab"],[role="menuitem"],[role="navigation"],article,[role="article"],pre,code,' +
        '[data-testid="conversation-view"],[data-testid="autoscroll-viewport"],[role="log"]';
    function isVisibleNode(node) {
        for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
            if (ancestor.hidden || ancestor.getAttribute('aria-hidden') === 'true')
                return false;
            const style = window.getComputedStyle(ancestor);
            if (style.display === 'none' || style.visibility === 'hidden')
                return false;
        }
        return true;
    }
    function isSettingsContent(node) {
        if (node.closest(nonSettingsContent))
            return false;
        return isVisibleNode(node);
    }
    function findRefreshButton(root) {
        return (Array.from(root.querySelectorAll('button')).find((node) => !node.closest('#agy-custom-models-section') &&
            isSettingsContent(node.parentElement || node) &&
            (node.textContent?.trim() === 'Refresh' ||
                node.textContent?.trim() === '刷新' ||
                /refresh quota|刷新/i.test(`${node.getAttribute('aria-label') || ''} ${node.title || ''}`))) || null);
    }
    function findSettingsRootBySearchInput() {
        const searchInput = Array.from(document.querySelectorAll('input')).find((inp) => {
            if (inp.closest('#agy-custom-models-section,article,[role="article"],[data-testid="conversation-view"],[data-testid="autoscroll-viewport"],[role="log"]')) {
                return false;
            }
            const label = `${inp.placeholder || ''} ${inp.getAttribute('aria-label') || ''}`.trim();
            return /^(Search settings|搜索设置)$/i.test(label) && isVisibleNode(inp);
        });
        if (!searchInput)
            return null;
        const dialog = searchInput.closest('[role="dialog"],.settings-modal-container,[data-testid="settings-view"],[data-testid="settings-panel"]');
        if (dialog && isVisibleNode(dialog))
            return dialog;
        let cur = searchInput.parentElement;
        while (cur && cur !== document.body) {
            const pos = window.getComputedStyle(cur).position;
            if (pos === 'fixed' || pos === 'absolute' || cur.classList.contains('fixed')) {
                return cur;
            }
            cur = cur.parentElement;
        }
        return searchInput.parentElement?.parentElement || null;
    }
    function findSettingsMount() {
        const settingsRoot = Array.from(document.querySelectorAll('[role="dialog"][aria-label="Settings"],[role="dialog"][aria-label="系统设置"],[role="dialog"][aria-label="设置"],.settings-modal-container,[data-testid="settings-view"],[data-testid="settings-panel"]')).find(isSettingsContent) || findSettingsRootBySearchInput();
        const settingsRoute = /^\/settings(?:\/|$)/i.test(window.location.pathname) || /^#\/?settings(?:\/|\?|$)/i.test(window.location.hash);
        const root = settingsRoot || (settingsRoute ? document.body : null);
        if (!root)
            return null;
        const headings = Array.from(root.querySelectorAll('h1,h2,h3,h4,[role="heading"],div,span'));
        const heading = headings.find((node) => node.children.length === 0 &&
            /^(Models\s*(?:&|and)\s*Usage|Model Settings|MCP Servers|MCP|模型与用量|模型设置|MCP 服务器)$/i.test(node.textContent?.trim() || '') &&
            isSettingsContent(node)) ||
            headings.find((node) => {
                if (node.children.length !== 0 || !isSettingsContent(node))
                    return false;
                const text = node.textContent?.trim() || '';
                if (!/^(Models|模型)$/i.test(text))
                    return false;
                const isSemanticHeading = /^H[1-4]$/.test(node.tagName) || node.getAttribute('role') === 'heading';
                if (isSemanticHeading)
                    return true;
                const containerText = (node.parentElement?.parentElement?.textContent ||
                    node.parentElement?.textContent ||
                    '').slice(0, 600);
                return /Configure model selection|orchestrator routing|API Keys|Gemini API Key|Google AI Studio|模型选择|API 密钥/i.test(containerText);
            }) ||
            headings.find((node) => {
                if (node.children.length !== 0 || !isSettingsContent(node))
                    return false;
                const text = node.textContent?.trim() || '';
                if (!/^(API Keys|API 密钥)$/i.test(text))
                    return false;
                const containerText = (node.parentElement?.parentElement?.textContent ||
                    node.parentElement?.textContent ||
                    '').slice(0, 600);
                return /Gemini API Key|Google AI Studio/i.test(containerText);
            });
        if (heading) {
            const section = heading.closest('section');
            if (section && root.contains(section))
                return section;
            const panel = heading.closest('[role="tabpanel"]');
            if (panel && root.contains(panel))
                return panel;
            let content = heading;
            while (content.parentElement && content.parentElement !== root) {
                const parent = content.parentElement;
                if (parent.classList.contains('overflow-y-auto'))
                    return content;
                const oy = window.getComputedStyle(parent).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && parent !== root)
                    return content;
                content = parent;
            }
            const fallback = heading.parentElement?.parentElement || heading.parentElement;
            return fallback && root.contains(fallback) ? fallback : root;
        }
        const refresh = findRefreshButton(root);
        const legacy = refresh?.parentElement?.parentElement?.parentElement;
        if (legacy &&
            root.contains(legacy) &&
            isSettingsContent(legacy) &&
            /MCP|Model Context Protocol/i.test(legacy.textContent || ''))
            return legacy;
        return null;
    }
    function groupLogicalModels(models) {
        const groups = new Map();
        for (const m of models) {
            const groupId = m.scopeKey && m.modelKey ? `${m.scopeKey}::${m.modelKey}` : m.name;
            const existing = groups.get(groupId);
            if (!existing) {
                groups.set(groupId, {
                    groupId,
                    scopeKey: m.scopeKey,
                    modelKey: m.modelKey,
                    displayName: m.baseDisplayName || m.displayName || m.externalModelName || m.name,
                    provider: m.provider,
                    apiMode: m.apiMode || m.apiFormat || 'openai',
                    externalModelName: m.externalModelName,
                    contextWindow: m.contextWindow,
                    maxOutputTokens: m.maxOutputTokens,
                    hasApiKey: Boolean(m.hasApiKey),
                    supportsThinking: Boolean(m.supportsThinking),
                    supportsVision: Boolean(m.supportsVision),
                    reasoningEffort: m.reasoningEffort,
                    thinkingLevels: m.thinkingLevels ? [...m.thinkingLevels] : undefined,
                    variantCount: 1,
                });
            }
            else {
                existing.variantCount += 1;
            }
        }
        return [...groups.values()];
    }
    function renderModelsTab(container, statusEl) {
        container.replaceChildren();
        const res = lastStatus;
        const models = res?.models || [];
        if (res?.warnings?.length) {
            for (const w of res.warnings) {
                container.append(element('div', 'agy-status agy-error', `⚠ ${w}`));
            }
        }
        const logicalGroups = groupLogicalModels(models);
        if (!logicalGroups.length) {
            container.append(element('p', 'agy-muted', '当前未启用任何自定义模型。请切换到「提供方与密钥」自动识别并勾选模型，或编辑 hermes_models.yaml 与 .env 后点击「重新加载配置」。'));
            return;
        }
        if (providersSupported) {
            const searchBar = element('div', 'agy-inline');
            const searchInput = element('input', 'agy-input');
            searchInput.type = 'search';
            searchInput.placeholder = '搜索已启用模型名称或 ID...';
            searchInput.value = modelSearchQuery;
            searchInput.setAttribute('data-testid', 'hermes-model-search');
            searchInput.addEventListener('input', () => {
                modelSearchQuery = searchInput.value;
                renderModelsListBody(listWrap, logicalGroups, statusEl);
            });
            searchBar.append(searchInput);
            container.append(searchBar);
            container.append(element('div', 'agy-muted', '提示：设为「自由切换（二级菜单）」并保留 ≥2 个档位时，对话窗口模型选择框会自动合并成原生「模型 > Low / Medium / High / Extra / Max」二级菜单；若接口上限较低或 400 自动降级，档位旁会显示实际路由目标。'));
        }
        const listWrap = element('div');
        container.append(listWrap);
        renderModelsListBody(listWrap, logicalGroups, statusEl);
    }
    function renderModelsListBody(listWrap, logicalGroups, statusEl) {
        listWrap.replaceChildren();
        const q = modelSearchQuery.trim().toLowerCase();
        const filtered = q
            ? logicalGroups.filter((g) => g.displayName.toLowerCase().includes(q) ||
                g.externalModelName.toLowerCase().includes(q) ||
                g.provider.toLowerCase().includes(q))
            : logicalGroups;
        if (!filtered.length) {
            listWrap.append(element('p', 'agy-muted', '没有匹配搜索条件的模型。'));
            return;
        }
        const providerMap = new Map(providerList.map((p) => [p.scopeKey, p]));
        for (const g of filtered) {
            const row = element('div', 'agy-row');
            row.setAttribute('data-model-row', g.groupId);
            const info = element('div', 'agy-row-info');
            const title = element('strong', '', g.displayName);
            const badge = element('span', 'agy-badge', `${g.provider} · ${g.apiMode}`);
            const providerState = g.scopeKey ? providerMap.get(g.scopeKey) : undefined;
            const selectedMeta = g.modelKey && providerState ? providerState.selectedModels.find((s) => s.modelKey === g.modelKey) : undefined;
            const effectiveMode = selectedMeta
                ? selectedMeta.thinkingMode
                : g.thinkingLevels && g.thinkingLevels.length >= 2
                    ? 'multi'
                    : (g.reasoningEffort && g.reasoningEffort !== 'none') || (g.thinkingLevels && g.thinkingLevels.length === 1)
                        ? 'fixed'
                        : 'off';
            const fixedKey = selectedMeta?.fixedEffort || g.reasoningEffort || 'high';
            const fixedRouteBadge = effectiveMode === 'fixed' ? selectedMeta?.effortRoutes?.[fixedKey]?.badgeText : undefined;
            const thinkingBadgeText = effectiveMode === 'multi'
                ? `${g.variantCount} 档自由切换`
                : effectiveMode === 'fixed'
                    ? `固定: ${EFFORT_LABELS[fixedKey] || fixedKey}${fixedRouteBadge ? ` ${fixedRouteBadge}` : ''}`
                    : g.supportsThinking
                        ? '默认思考'
                        : '普通对话';
            const thinkingBadge = element('span', `agy-badge${effectiveMode === 'multi' ? ' agy-badge-blue' : ''}`, thinkingBadgeText);
            const effortText = effectiveMode === 'fixed' && (selectedMeta?.fixedEffort || g.reasoningEffort)
                ? ` · effort=${selectedMeta?.fixedEffort || g.reasoningEffort}`
                : effectiveMode === 'multi'
                    ? ` · levels=${(g.thinkingLevels || ['low', 'medium', 'high', 'xhigh']).join('/')}`
                    : '';
            const detail = element('div', 'agy-muted', `${g.externalModelName} · ctx ${g.contextWindow ?? '-'} / out ${g.maxOutputTokens ?? '-'}` +
                effortText +
                ` · ${g.hasApiKey ? 'Key 已加载' : '无 Key'}`);
            info.append(title, badge, thinkingBadge, detail);
            if (providersSupported && g.scopeKey && g.modelKey && providerState) {
                const rowKey = `${g.scopeKey}::${g.modelKey}`;
                if (renamingRowKey === rowKey) {
                    const renameBox = element('div', 'agy-rename-row');
                    const renameInput = element('input', 'agy-input');
                    renameInput.value = g.displayName;
                    renameInput.placeholder = `留空恢复默认：${selectedMeta?.defaultDisplayName || g.displayName}`;
                    renameInput.setAttribute('data-testid', 'rename-model-input');
                    const submitRename = async (nextName) => {
                        const res = await hermesAPI.updateModelThinking({
                            scopeKey: g.scopeKey,
                            modelKey: g.modelKey,
                            isCustom: providerState.isCustom,
                            displayName: nextName,
                        });
                        if (!res.success) {
                            setStatus(statusEl, res.error || '重命名失败', true);
                            return;
                        }
                        if (res.providers)
                            providerList = res.providers;
                        if (res.status)
                            lastStatus = res.status;
                        renamingRowKey = null;
                        triggerNativeModelRefresh();
                        updatePanelVisuals();
                        setStatus(statusEl, nextName ? `已重命名为「${nextName}」。` : `已恢复「${g.modelKey}」默认名称。`);
                    };
                    const saveNameBtn = button('保存名称', () => submitRename(renameInput.value.trim()), statusEl, true);
                    saveNameBtn.setAttribute('data-testid', 'rename-model-save');
                    const resetNameBtn = button('恢复默认', () => submitRename(''), statusEl);
                    resetNameBtn.setAttribute('data-testid', 'rename-model-reset');
                    const cancelNameBtn = button('取消', () => {
                        renamingRowKey = null;
                        renderModelsListBody(listWrap, logicalGroups, statusEl);
                    }, statusEl);
                    cancelNameBtn.setAttribute('data-testid', 'rename-model-cancel');
                    renameInput.addEventListener('keydown', (ev) => {
                        if (ev.key === 'Enter') {
                            ev.preventDefault();
                            saveNameBtn.click();
                        }
                        else if (ev.key === 'Escape') {
                            ev.preventDefault();
                            cancelNameBtn.click();
                        }
                    });
                    renameBox.append(renameInput, saveNameBtn, resetNameBtn, cancelNameBtn);
                    info.append(renameBox);
                }
                const controls = element('div', 'agy-inline');
                controls.style.marginTop = '8px';
                const modeSelect = element('select', 'agy-select');
                modeSelect.setAttribute('data-testid', 'thinking-mode-select');
                const options = [
                    ['multi', '自由切换（二级菜单）'],
                    ['fixed', '固定单档'],
                    ['off', '关闭思考'],
                ];
                for (const [val, label] of options) {
                    const opt = element('option', '', label);
                    opt.value = val;
                    opt.selected = effectiveMode === val;
                    modeSelect.append(opt);
                }
                const applyThinkingUpdate = async (nextMode, levels, fixedEffort) => {
                    const res = await hermesAPI.updateModelThinking({
                        scopeKey: g.scopeKey,
                        modelKey: g.modelKey,
                        isCustom: providerState.isCustom,
                        thinkingMode: nextMode,
                        ...(levels ? { thinkingLevels: levels } : {}),
                        ...(fixedEffort ? { fixedEffort } : {}),
                    });
                    if (!res.success) {
                        setStatus(statusEl, res.error || '更新思考配置失败', true);
                        return;
                    }
                    if (res.providers)
                        providerList = res.providers;
                    if (res.status)
                        lastStatus = res.status;
                    triggerNativeModelRefresh();
                    updatePanelVisuals();
                    setStatus(statusEl, `已更新「${g.displayName}」思考设置。`);
                };
                modeSelect.addEventListener('change', () => {
                    const next = modeSelect.value;
                    if (next === 'multi') {
                        const seed = selectedMeta?.thinkingLevels && selectedMeta.thinkingLevels.length >= 2
                            ? selectedMeta.thinkingLevels
                            : ['low', 'medium', 'high', 'xhigh'];
                        void applyThinkingUpdate('multi', seed);
                    }
                    else if (next === 'fixed') {
                        const effort = selectedMeta?.fixedEffort || g.reasoningEffort || 'high';
                        void applyThinkingUpdate('fixed', undefined, effort);
                    }
                    else {
                        void applyThinkingUpdate('off');
                    }
                });
                controls.append(modeSelect);
                if (effectiveMode === 'multi') {
                    const levels = new Set(selectedMeta?.thinkingLevels?.length ? selectedMeta.thinkingLevels : g.thinkingLevels || ['low', 'medium', 'high', 'xhigh']);
                    const effortRoutes = selectedMeta?.effortRoutes;
                    const levelsBox = element('div', 'agy-levels-box');
                    for (const lvl of ALL_THINKING_LEVELS) {
                        const route = effortRoutes?.[lvl];
                        const chip = element('label', 'agy-level-chip');
                        if (route?.reason)
                            chip.title = route.reason;
                        const cb = element('input');
                        cb.type = 'checkbox';
                        cb.checked = levels.has(lvl);
                        cb.setAttribute('data-effort-choice', lvl);
                        cb.addEventListener('change', async () => {
                            const nextSet = new Set(levels);
                            if (cb.checked)
                                nextSet.add(lvl);
                            else
                                nextSet.delete(lvl);
                            if (nextSet.size < 2) {
                                cb.checked = true;
                                setStatus(statusEl, '二级菜单至少需勾选 2 个思考档位；若只需单档请切换为「固定单档」。', true);
                                return;
                            }
                            const ordered = ALL_THINKING_LEVELS.filter((item) => nextSet.has(item));
                            const allBoxes = Array.from(levelsBox.querySelectorAll('input[type="checkbox"]'));
                            allBoxes.forEach((box) => {
                                box.disabled = true;
                            });
                            try {
                                await applyThinkingUpdate('multi', [...ordered]);
                            }
                            finally {
                                allBoxes.forEach((box) => {
                                    box.disabled = false;
                                });
                            }
                        });
                        chip.append(cb, document.createTextNode(EFFORT_LABELS[lvl] || lvl));
                        if (route?.badgeText) {
                            const tag = element('span', `agy-route-tag${route.source === 'runtime' ? ' agy-route-tag-runtime' : ''}`, route.badgeText);
                            tag.setAttribute('data-effort-route', lvl);
                            chip.append(tag);
                        }
                        levelsBox.append(chip);
                    }
                    info.append(controls, levelsBox);
                }
                else if (effectiveMode === 'fixed') {
                    const fixedSelect = element('select', 'agy-select');
                    fixedSelect.setAttribute('data-testid', 'thinking-fixed-select');
                    const curFixed = selectedMeta?.fixedEffort || g.reasoningEffort || 'high';
                    const effortRoutes = selectedMeta?.effortRoutes;
                    for (const lvl of ALL_THINKING_LEVELS) {
                        const route = effortRoutes?.[lvl];
                        const optLabel = `${EFFORT_LABELS[lvl] || lvl}${route?.badgeText ? ` (${route.badgeText})` : ''}`;
                        const opt = element('option', '', optLabel);
                        opt.value = lvl;
                        opt.selected = curFixed === lvl;
                        if (route?.reason)
                            opt.title = route.reason;
                        fixedSelect.append(opt);
                    }
                    fixedSelect.addEventListener('change', () => {
                        void applyThinkingUpdate('fixed', undefined, fixedSelect.value);
                    });
                    controls.append(fixedSelect);
                    info.append(controls);
                }
                else {
                    info.append(controls);
                }
                const renameBtn = button(renamingRowKey === rowKey ? '收起改名' : '改名', () => {
                    renamingRowKey = renamingRowKey === rowKey ? null : rowKey;
                    renderModelsListBody(listWrap, logicalGroups, statusEl);
                }, statusEl);
                renameBtn.setAttribute('data-testid', 'rename-model-btn');
                const removeBtn = button('移除', async () => {
                    const res = await hermesAPI.toggleModel({
                        scopeKey: g.scopeKey,
                        modelId: g.modelKey,
                        isCustom: providerState.isCustom,
                        enabled: false,
                    });
                    if (!res.success) {
                        setStatus(statusEl, res.error || '移除失败', true);
                        return;
                    }
                    if (res.providers)
                        providerList = res.providers;
                    if (res.status)
                        lastStatus = res.status;
                    if (renamingRowKey === rowKey)
                        renamingRowKey = null;
                    triggerNativeModelRefresh();
                    updatePanelVisuals();
                    setStatus(statusEl, `已从对话窗口移除「${g.displayName}」。`);
                }, statusEl);
                const rowActions = element('div', 'agy-inline');
                rowActions.append(renameBtn, removeBtn);
                row.append(info, rowActions);
            }
            else {
                row.append(info);
            }
            listWrap.append(row);
        }
    }
    function renderProvidersTab(container, statusEl) {
        container.replaceChildren();
        if (!providersSupported) {
            container.append(element('p', 'agy-muted', '当前运行环境仅启用只读状态视图。'));
            return;
        }
        const topBar = element('div', 'agy-inline');
        const searchInput = element('input', 'agy-input');
        searchInput.type = 'search';
        searchInput.placeholder = '搜索提供方（如 nvidia、xiaomi、gemini、openrouter...）';
        searchInput.value = providerSearchQuery;
        searchInput.setAttribute('data-testid', 'hermes-provider-search');
        const addCustomBtn = button(showCustomForm ? '收起自定义节点' : '+ 添加自定义节点', () => {
            showCustomForm = !showCustomForm;
            renderProvidersTab(container, statusEl);
        }, statusEl);
        addCustomBtn.setAttribute('data-testid', 'add-custom-provider-btn');
        topBar.append(searchInput, addCustomBtn);
        container.append(topBar);
        if (showCustomForm) {
            const form = element('div', 'agy-paths');
            form.setAttribute('data-testid', 'custom-provider-form');
            const nameInput = element('input', 'agy-input');
            nameInput.placeholder = '节点名称（例如：我的中转站）';
            nameInput.setAttribute('data-field', 'name');
            const modeSelect = element('select', 'agy-select');
            modeSelect.setAttribute('data-field', 'apiMode');
            for (const [val, label] of [
                ['chat_completions', 'OpenAI 兼容 (/v1/chat/completions)'],
                ['anthropic_messages', 'Anthropic Messages (/v1/messages)'],
                ['gemini_native', 'Google Gemini 原生协议'],
            ]) {
                const opt = element('option', '', label);
                opt.value = val;
                modeSelect.append(opt);
            }
            const urlInput = element('input', 'agy-input');
            urlInput.type = 'url';
            urlInput.placeholder = '接口 Base URL（例如：https://api.example.com/v1）';
            urlInput.setAttribute('data-field', 'baseUrl');
            const keyInput = element('input', 'agy-input');
            keyInput.type = 'password';
            keyInput.placeholder = 'API Key（可留空，如本地代理）';
            keyInput.setAttribute('data-field', 'apiKey');
            const row1 = element('div', 'agy-inline');
            row1.append(nameInput, modeSelect);
            const row2 = element('div', 'agy-inline');
            row2.style.marginTop = '8px';
            row2.append(urlInput, keyInput);
            const row3 = element('div', 'agy-inline');
            row3.style.marginTop = '8px';
            row3.append(button('保存自定义节点', async () => {
                const res = await hermesAPI.saveCustomProvider({
                    name: nameInput.value,
                    baseUrl: urlInput.value,
                    apiKey: keyInput.value,
                    apiMode: modeSelect.value,
                });
                if (!res.success) {
                    setStatus(statusEl, res.error || '添加自定义节点失败', true);
                    return;
                }
                showCustomForm = false;
                if (res.providers)
                    providerList = res.providers;
                if (res.status)
                    lastStatus = res.status;
                if (res.provider?.scopeKey)
                    expandedProviders.add(res.provider.scopeKey);
                updatePanelVisuals();
                setStatus(statusEl, `已保存自定义节点「${nameInput.value.trim()}」。`);
            }, statusEl, true), button('取消', () => {
                showCustomForm = false;
                renderProvidersTab(container, statusEl);
            }));
            form.append(row1, row2, row3);
            container.append(form);
        }
        const listBox = element('div');
        container.append(listBox);
        searchInput.addEventListener('input', () => {
            providerSearchQuery = searchInput.value;
            renderProviderCards(listBox, statusEl);
        });
        renderProviderCards(listBox, statusEl);
    }
    function renderProviderCards(listBox, statusEl) {
        listBox.replaceChildren();
        const q = providerSearchQuery.trim().toLowerCase();
        const visible = q
            ? providerList.filter((p) => p.name.toLowerCase().includes(q) ||
                p.scopeKey.toLowerCase().includes(q) ||
                p.providerId.toLowerCase().includes(q) ||
                p.baseUrl.toLowerCase().includes(q))
            : providerList;
        if (!visible.length) {
            listBox.append(element('p', 'agy-muted', '未找到匹配的提供方。'));
            return;
        }
        for (const p of visible) {
            const isExpanded = expandedProviders.has(p.scopeKey);
            const card = element('div', `agy-provider-card${isExpanded ? ' expanded' : ''}`);
            card.setAttribute('data-provider-card', p.scopeKey);
            const head = element('button', 'agy-provider-head');
            head.type = 'button';
            head.setAttribute('data-testid', `provider-toggle-${p.scopeKey}`);
            const left = element('span', 'agy-inline');
            const dot = element('span', `agy-dot${p.configured ? ' active' : ''}`);
            const title = element('strong', '', p.name);
            left.append(dot, title);
            if (p.selectedModels.length > 0) {
                left.append(element('span', 'agy-badge agy-badge-blue', `已选 ${p.selectedModels.length}`));
            }
            if (p.isCustom) {
                left.append(element('span', 'agy-badge', '自定义'));
            }
            else if (!p.keyRequired) {
                left.append(element('span', 'agy-badge', '本地'));
            }
            const right = element('span', 'agy-muted', `${p.maskedKey || (p.keyRequired ? `粘贴 ${p.name} 密钥` : '免密钥 / 本地')} ${isExpanded ? '▲' : '▼'}`);
            head.append(left, right);
            head.addEventListener('click', () => {
                if (expandedProviders.has(p.scopeKey))
                    expandedProviders.delete(p.scopeKey);
                else
                    expandedProviders.add(p.scopeKey);
                renderProviderCards(listBox, statusEl);
            });
            card.append(head);
            if (isExpanded) {
                const body = element('div', 'agy-provider-body');
                body.setAttribute('data-provider-body', p.scopeKey);
                if (p.description)
                    body.append(element('p', 'agy-muted', p.description));
                const keyField = element('div', 'agy-field');
                keyField.append(element('span', 'agy-muted', `API 密钥（存储于 .env → ${p.keyEnv}）`));
                const keyRow = element('div', 'agy-inline');
                const keyInput = element('input', 'agy-input');
                keyInput.type = 'password';
                keyInput.setAttribute('data-role', 'api-key');
                keyInput.placeholder = p.maskedKey ? `已保存 (${p.maskedKey})，留空则保持不变` : `粘贴 ${p.name} 密钥`;
                const urlField = element('div', 'agy-field');
                urlField.append(element('span', 'agy-muted', `Base URL 覆盖${p.defaultBaseUrl ? `（默认：${p.defaultBaseUrl}）` : ''}`));
                const urlInput = element('input', 'agy-input');
                urlInput.type = 'url';
                urlInput.setAttribute('data-role', 'base-url');
                urlInput.value = p.baseUrl;
                urlInput.placeholder = p.defaultBaseUrl || 'https://api.example.com/v1';
                const saveCreds = async (silentSuccess = false) => {
                    const typedKey = keyInput.value.trim();
                    const typedUrl = urlInput.value.trim();
                    const res = await hermesAPI.saveProviderCredentials({
                        scopeKey: p.scopeKey,
                        providerId: p.providerId,
                        isCustom: p.isCustom,
                        ...(typedKey ? { apiKey: typedKey } : {}),
                        baseUrl: typedUrl,
                    });
                    if (!res.success) {
                        setStatus(statusEl, res.error || '保存凭据失败', true);
                        return false;
                    }
                    if (res.providers)
                        providerList = res.providers;
                    if (res.status)
                        lastStatus = res.status;
                    keyInput.value = '';
                    triggerNativeModelRefresh();
                    if (!silentSuccess) {
                        updatePanelVisuals();
                        setStatus(statusEl, `已保存「${p.name}」的密钥与接口地址。`);
                    }
                    return true;
                };
                const saveBtn = button('保存密钥', async () => {
                    await saveCreds(false);
                }, statusEl);
                const discoverBtn = button('识别所有模型', async () => {
                    const typedKey = keyInput.value.trim();
                    const typedUrl = urlInput.value.trim();
                    if (typedKey || typedUrl !== p.baseUrl) {
                        const ok = await saveCreds(true);
                        if (!ok)
                            return;
                    }
                    const latest = providerList.find((item) => item.scopeKey === p.scopeKey);
                    const discovery = await hermesAPI.discoverModels({
                        scopeKey: p.scopeKey,
                        isCustom: p.isCustom,
                        apiKey: typedKey || undefined,
                        baseUrl: typedUrl || latest?.baseUrl || p.baseUrl,
                        forceRefresh: true,
                    });
                    discoveryByScope.set(p.scopeKey, discovery);
                    if (discovery.providers)
                        providerList = discovery.providers;
                    updatePanelVisuals();
                    if (discovery.success) {
                        setStatus(statusEl, `「${p.name}」识别到 ${discovery.models?.length || 0} 个模型` +
                            (discovery.usedFallback ? '（官方未开放枚举，已加载内置推荐清单）' : '，勾选即可加入对话窗口。'));
                    }
                    else {
                        setStatus(statusEl, discovery.error || '识别模型失败', true);
                    }
                }, statusEl, true);
                keyRow.append(keyInput, saveBtn, discoverBtn);
                if (p.hasApiKey) {
                    keyRow.append(button('清除密钥', async () => {
                        const res = await hermesAPI.saveProviderCredentials({
                            scopeKey: p.scopeKey,
                            isCustom: p.isCustom,
                            clearApiKey: true,
                        });
                        if (!res.success) {
                            setStatus(statusEl, res.error || '清除密钥失败', true);
                            return;
                        }
                        if (res.providers)
                            providerList = res.providers;
                        if (res.status)
                            lastStatus = res.status;
                        triggerNativeModelRefresh();
                        updatePanelVisuals();
                        setStatus(statusEl, `已清除「${p.name}」的密钥。`);
                    }, statusEl));
                }
                if (p.isCustom) {
                    keyRow.append(button('删除节点', async () => {
                        const res = await hermesAPI.deleteCustomProvider(p.scopeKey);
                        if (!res.success) {
                            setStatus(statusEl, res.error || '删除节点失败', true);
                            return;
                        }
                        expandedProviders.delete(p.scopeKey);
                        if (res.providers)
                            providerList = res.providers;
                        if (res.status)
                            lastStatus = res.status;
                        triggerNativeModelRefresh();
                        updatePanelVisuals();
                        setStatus(statusEl, `已删除自定义节点「${p.name}」。`);
                    }, statusEl));
                }
                keyField.append(keyRow);
                urlField.append(urlInput);
                body.append(keyField, urlField);
                // Manual model addition (helpful for endpoints without /models listing)
                const manualRow = element('div', 'agy-inline');
                manualRow.style.marginTop = '10px';
                const manualInput = element('input', 'agy-input');
                manualInput.setAttribute('data-role', 'manual-model-id');
                manualInput.placeholder = '手动添加模型 ID（如 gemini-4-argon 或 custom/model）';
                const addManual = async () => {
                    const modelId = manualInput.value.trim();
                    if (!modelId)
                        return;
                    const res = await hermesAPI.toggleModel({
                        scopeKey: p.scopeKey,
                        modelId,
                        isCustom: p.isCustom,
                        enabled: true,
                    });
                    if (!res.success) {
                        setStatus(statusEl, res.error || '添加模型失败', true);
                        return;
                    }
                    manualInput.value = '';
                    if (res.providers)
                        providerList = res.providers;
                    if (res.status)
                        lastStatus = res.status;
                    triggerNativeModelRefresh();
                    updatePanelVisuals();
                    setStatus(statusEl, `已添加并启用模型「${modelId}」（可在「已选模型与思考等级」中调整思考等级）。`);
                };
                manualInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        void addManual();
                    }
                });
                manualRow.append(manualInput, button('添加模型', addManual, statusEl));
                body.append(manualRow);
                // Discovered + selected model checklist
                const liveResult = discoveryByScope.get(p.scopeKey);
                const discoveredModels = liveResult?.models || p.cachedModels || [];
                const selectedMap = new Map(p.selectedModels.map((m) => [m.modelKey, m]));
                const combinedList = [...discoveredModels];
                const seenIds = new Set(discoveredModels.map((m) => m.id));
                for (const sel of p.selectedModels) {
                    if (!seenIds.has(sel.modelKey)) {
                        seenIds.add(sel.modelKey);
                        combinedList.push({
                            id: sel.modelKey,
                            displayName: sel.displayName,
                            contextWindow: sel.contextWindow,
                            maxOutputTokens: sel.maxOutputTokens,
                            supportsThinking: sel.supportsThinking,
                            supportsVision: sel.supportsVision,
                            isChatModel: true,
                            source: 'live',
                        });
                    }
                }
                if (liveResult?.error && !liveResult.success) {
                    body.append(element('div', 'agy-status agy-error', `识别失败：${liveResult.error}`));
                }
                else if (liveResult?.usedFallback && liveResult.error) {
                    body.append(element('div', 'agy-muted', liveResult.error));
                }
                if (combinedList.length > 0) {
                    const filterBar = element('div', 'agy-inline');
                    filterBar.style.marginTop = '10px';
                    const filterInput = element('input', 'agy-input');
                    filterInput.type = 'search';
                    filterInput.setAttribute('data-role', 'model-filter');
                    filterInput.placeholder = `筛选 ${combinedList.length} 个模型 ID...`;
                    filterInput.value = providerSearchOrDefault(providerModelFilter.get(p.scopeKey));
                    const chatOnlyLabel = element('label', 'agy-level-chip');
                    const chatOnlyCb = element('input');
                    chatOnlyCb.type = 'checkbox';
                    const chatOnly = providerChatOnlyFilter.get(p.scopeKey) ?? true;
                    chatOnlyCb.checked = chatOnly;
                    chatOnlyLabel.append(chatOnlyCb, document.createTextNode('仅显示对话模型'));
                    filterBar.append(filterInput, chatOnlyLabel);
                    body.append(filterBar);
                    const checklist = element('div', 'agy-checklist');
                    const renderChecklist = () => {
                        checklist.replaceChildren();
                        const fq = (providerModelFilter.get(p.scopeKey) || '').trim().toLowerCase();
                        const onlyChat = providerChatOnlyFilter.get(p.scopeKey) ?? true;
                        const visibleItems = combinedList.filter((m) => {
                            if (onlyChat && !m.isChatModel && !selectedMap.has(m.id))
                                return false;
                            if (fq && !m.id.toLowerCase().includes(fq) && !(m.displayName || '').toLowerCase().includes(fq))
                                return false;
                            return true;
                        });
                        if (!visibleItems.length) {
                            checklist.append(element('div', 'agy-muted', '当前筛选条件下无匹配模型（可取消勾选“仅显示对话模型”查看全部）。'));
                            return;
                        }
                        for (const m of visibleItems) {
                            const item = element('div', 'agy-check-item');
                            item.setAttribute('data-model-check', m.id);
                            const label = element('label', 'agy-check-label');
                            const cb = element('input');
                            cb.type = 'checkbox';
                            const selected = selectedMap.get(m.id);
                            cb.checked = Boolean(selected);
                            cb.addEventListener('change', async () => {
                                cb.disabled = true;
                                try {
                                    const res = await hermesAPI.toggleModel({
                                        scopeKey: p.scopeKey,
                                        modelId: m.id,
                                        enabled: cb.checked,
                                        isCustom: p.isCustom,
                                        contextWindow: m.contextWindow,
                                        maxOutputTokens: m.maxOutputTokens,
                                        supportsThinking: m.supportsThinking,
                                        supportsVision: m.supportsVision,
                                    });
                                    if (!res.success) {
                                        cb.checked = !cb.checked;
                                        setStatus(statusEl, res.error || '切换模型失败', true);
                                        return;
                                    }
                                    if (res.providers)
                                        providerList = res.providers;
                                    if (res.status)
                                        lastStatus = res.status;
                                    triggerNativeModelRefresh();
                                    updatePanelVisuals();
                                    setStatus(statusEl, cb.checked
                                        ? `已启用「${m.id}」并加入对话窗口${m.supportsThinking ? '（已自动开启 4 档思考菜单）' : ''}。`
                                        : `已取消勾选「${m.id}」。`);
                                }
                                finally {
                                    cb.disabled = false;
                                }
                            });
                            const idSpan = element('strong', '', m.id);
                            label.append(cb, idSpan);
                            const metaWrap = element('span', 'agy-inline');
                            if (m.supportsThinking)
                                metaWrap.append(element('span', 'agy-badge', '思考'));
                            if (m.supportsVision)
                                metaWrap.append(element('span', 'agy-badge', '视觉'));
                            if (m.contextWindow)
                                metaWrap.append(element('span', 'agy-badge', `${Math.round(m.contextWindow / 1024)}K`));
                            if (selected?.thinkingMode === 'multi') {
                                metaWrap.append(element('span', 'agy-badge agy-badge-blue', `${selected.variantCount}档菜单`));
                            }
                            item.append(label, metaWrap);
                            checklist.append(item);
                        }
                    };
                    filterInput.addEventListener('input', () => {
                        providerModelFilter.set(p.scopeKey, filterInput.value);
                        renderChecklist();
                    });
                    chatOnlyCb.addEventListener('change', () => {
                        providerChatOnlyFilter.set(p.scopeKey, chatOnlyCb.checked);
                        renderChecklist();
                    });
                    renderChecklist();
                    body.append(checklist);
                }
                else {
                    body.append(element('p', 'agy-muted', '点击上方「识别所有模型」即可自动探测可用模型并在此勾选；若使用未提供 /models 接口的中转站，也可直接手动添加模型 ID。'));
                }
                card.append(body);
            }
            listBox.append(card);
        }
    }
    function providerSearchOrDefault(value) {
        return value || '';
    }
    function updatePanelVisuals() {
        const content = document.getElementById('agy-custom-models-content');
        const pathsBox = document.getElementById('agy-hermes-paths');
        const slotBadge = document.getElementById('agy-slot-badge');
        const statusEl = document.getElementById('agy-main-status');
        const modelsTabBtn = document.querySelector('[data-agy-tab="models"]');
        const providersTabBtn = document.querySelector('[data-agy-tab="providers"]');
        if (!content || !pathsBox)
            return;
        const res = lastStatus;
        pathsBox.replaceChildren();
        if (res) {
            const yamlLine = element('div', '', `YAML 配置：${res.yamlPath || ''} (${res.yamlExists ? '已就绪' : '未创建'})`);
            const envLine = element('div', '', `密钥文件：${res.envPath || ''} (${res.envExists ? '已就绪' : '未创建'})`);
            pathsBox.append(yamlLine, envLine);
            if (slotBadge && res.slotUsage) {
                slotBadge.textContent = `原生槽位 ${res.slotUsage.used}/${res.slotUsage.capacity}`;
            }
        }
        const logicalCount = groupLogicalModels(res?.models || []).length;
        const configuredCount = providerList.filter((p) => p.configured).length;
        if (modelsTabBtn) {
            modelsTabBtn.textContent = `已选模型与思考等级 (${logicalCount})`;
            modelsTabBtn.className = `agy-tab${activeTab === 'models' ? ' active' : ''}`;
        }
        if (providersTabBtn) {
            providersTabBtn.textContent = providersSupported
                ? `提供方与密钥 (${configuredCount}/${providerList.length})`
                : '提供方与密钥';
            providersTabBtn.className = `agy-tab${activeTab === 'providers' ? ' active' : ''}`;
        }
        if (activeTab === 'models') {
            renderModelsTab(content, statusEl);
        }
        else {
            renderProvidersTab(content, statusEl);
        }
    }
    async function renderHermesPanel(reload = false) {
        const version = ++renderVersion;
        const statusEl = document.getElementById('agy-main-status');
        try {
            if (!reload) {
                try {
                    const provRes = await hermesAPI.getProviders();
                    if (version !== renderVersion)
                        return;
                    if (provRes?.success && provRes.providers) {
                        providersSupported = true;
                        providerList = provRes.providers;
                        if (provRes.status)
                            lastStatus = provRes.status;
                    }
                    else if (provRes?.error) {
                        providersSupported = false;
                    }
                }
                catch {
                    providersSupported = false;
                }
            }
            if (reload || !lastStatus) {
                const res = reload ? await hermesAPI.reloadModels() : await hermesAPI.getStatus();
                if (version !== renderVersion)
                    return;
                lastStatus = res;
                if (providersSupported) {
                    try {
                        const provRes = await hermesAPI.getProviders();
                        if (version !== renderVersion)
                            return;
                        if (provRes?.success && provRes.providers) {
                            providerList = provRes.providers;
                        }
                    }
                    catch {
                        /* ignore if read-only */
                    }
                }
            }
            updatePanelVisuals();
            if (reload && statusEl) {
                triggerNativeModelRefresh();
                const variantCount = lastStatus?.models?.length || 0;
                const logicalCount = groupLogicalModels(lastStatus?.models || []).length;
                setStatus(statusEl, logicalCount !== variantCount
                    ? `已重新加载 Hermes 配置（共 ${logicalCount} 个模型，${variantCount} 个档位变体）。`
                    : `已重新加载 Hermes 配置（共 ${variantCount} 个模型）。`);
            }
        }
        catch (error) {
            setStatus(statusEl, error instanceof Error ? error.message : String(error), true);
        }
    }
    function injectCustomModelsSection() {
        const mount = findSettingsMount();
        const existing = document.getElementById('agy-custom-models-section');
        if (existing && mount && existing.parentElement === mount)
            return;
        existing?.remove();
        if (!mount)
            return;
        installStyles();
        const section = element('section');
        section.id = 'agy-custom-models-section';
        section.setAttribute('aria-label', 'Hermes Models');
        const status = element('div', 'agy-status');
        status.id = 'agy-main-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        const header = element('div', 'agy-toolbar');
        const titleWrap = element('div', 'agy-inline');
        const slotBadge = element('span', 'agy-badge');
        slotBadge.id = 'agy-slot-badge';
        titleWrap.append(element('h2', '', 'Hermes 模型接入（本地独立配置）'), slotBadge);
        const reloadBtn = button('重新加载配置', () => renderHermesPanel(true), status, true);
        reloadBtn.id = 'agy-reload-hermes';
        header.append(titleWrap, reloadBtn);
        const tabs = element('div', 'agy-tabs');
        const modelsTabBtn = element('button', 'agy-tab active', '已选模型与思考等级');
        modelsTabBtn.type = 'button';
        modelsTabBtn.setAttribute('data-agy-tab', 'models');
        modelsTabBtn.addEventListener('click', () => {
            activeTab = 'models';
            updatePanelVisuals();
        });
        const providersTabBtn = element('button', 'agy-tab', '提供方与密钥');
        providersTabBtn.type = 'button';
        providersTabBtn.setAttribute('data-agy-tab', 'providers');
        providersTabBtn.addEventListener('click', () => {
            activeTab = 'providers';
            updatePanelVisuals();
        });
        tabs.append(modelsTabBtn, providersTabBtn);
        const pathsBox = element('div', 'agy-paths');
        pathsBox.id = 'agy-hermes-paths';
        const actions = element('div', 'agy-actions');
        actions.append(button('打开 hermes_models.yaml', async () => {
            const res = await hermesAPI.openConfigFile('yaml');
            if (!res.success)
                setStatus(status, res.error || '打开失败', true);
        }), button('打开 .env 密钥文件', async () => {
            const res = await hermesAPI.openConfigFile('env');
            if (!res.success)
                setStatus(status, res.error || '打开失败', true);
        }));
        const content = element('div');
        content.id = 'agy-custom-models-content';
        section.append(header, element('p', 'agy-muted', '采用 Hermes 同构声明式配置，完全独立运行于本地 Antigravity 目录（支持填 Key 自动识别模型与原生多档思考切换）。'), tabs, status, content, pathsBox, actions);
        mount.append(section);
        void renderHermesPanel(false);
    }
    function setupInjectionObserver() {
        injectCustomModelsSection();
        if (!document.body)
            return;
        let pending;
        const observer = new MutationObserver(() => {
            if (pending)
                return;
            pending = setTimeout(() => {
                pending = undefined;
                injectCustomModelsSection();
            }, 150);
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['hidden', 'aria-hidden', 'class', 'style', 'data-state'],
        });
        // Preserve runtime revert-button anti-deadlock protection:
        // stop active generation before opening revert modal so PENDING/GENERATING steps settle cleanly.
        let autoStoppingForRevert = false;
        const handleRevertClickDuringRun = (event) => {
            if (autoStoppingForRevert)
                return;
            const target = event.target instanceof Element ? event.target : null;
            if (!target)
                return;
            const revertBtn = target.closest('[data-testid="revert-button"]');
            if (!revertBtn || revertBtn.getAttribute('aria-disabled') === 'true')
                return;
            const scope = revertBtn.closest('[data-side-panel-focus-scope="true"]') || document;
            const cancelBtn = scope.querySelector('[data-testid="input-cancel-button"]');
            if (!cancelBtn || cancelBtn.disabled)
                return;
            event.stopImmediatePropagation();
            event.preventDefault();
            autoStoppingForRevert = true;
            try {
                cancelBtn.click();
            }
            catch {
                autoStoppingForRevert = false;
                return;
            }
            const startedAt = Date.now();
            const poll = () => {
                const stillRunning = scope.querySelector('[data-testid="input-cancel-button"]');
                if (!stillRunning || Date.now() - startedAt >= 600) {
                    setTimeout(() => {
                        try {
                            if (revertBtn.isConnected)
                                revertBtn.click();
                        }
                        finally {
                            autoStoppingForRevert = false;
                        }
                    }, 120);
                    return;
                }
                setTimeout(poll, 50);
            };
            setTimeout(poll, 60);
        };
        document.addEventListener('click', handleRevertClickDuringRun, true);
        window.addEventListener('pagehide', () => {
            observer.disconnect();
            document.removeEventListener('click', handleRevertClickDuringRun, true);
            if (pending)
                clearTimeout(pending);
        }, { once: true });
    }
    // --- Network Interceptor for Model Injection --------------------------
    function isSafeToIntercept(url) {
        if (url.includes('exa.language_server_pb.'))
            return false;
        if (url.includes('/LanguageServerService/'))
            return false;
        return true;
    }
    function isJsonResponse(contentType) {
        return contentType?.split(';', 1)[0].trim().toLowerCase() === 'application/json';
    }
    function injectMissingCustomModels(parsed, customModels) {
        const key = ['models', 'availableModels', 'available_models'].find((name) => parsed[name] !== undefined) || 'models';
        const collection = parsed[key];
        if (collection !== undefined && (!collection || typeof collection !== 'object' || Array.isArray(collection)))
            return false;
        const modelsObj = (collection || {});
        const legacySlug = (model) => 'custom-' +
            String(model.externalModelName || model.name || '')
                .replace(/^models\//, '')
                .replace(/[^a-zA-Z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .toLowerCase();
        const usedLabels = new Set(Object.values(modelsObj)
            .map((entry) => entry?.displayName)
            .filter((label) => typeof label === 'string'));
        let changed = false;
        const groupedCandidates = [];
        for (const model of customModels) {
            if (model.nativePickerAvailable === false)
                continue;
            const authoritative = typeof model.nativeCatalogId === 'string' && typeof model.nativeModelId === 'string';
            const slug = authoritative ? model.nativeCatalogId : legacySlug(model);
            if (!authoritative && customModels.filter((other) => legacySlug(other) === slug).length !== 1)
                continue;
            const placeholder = authoritative
                ? model.nativeModelId
                : 'MODEL_PLACEHOLDER_M' +
                    (400 + (hashCodeStr(String(model.displayName || model.name || 'custom-model').toLowerCase()) % 200));
            const baseLabel = model.displayName || model.name;
            const existingAliasEntry = !Object.prototype.hasOwnProperty.call(modelsObj, slug)
                ? Object.entries(modelsObj).find(([id, entry]) => id.startsWith('custom-') && entry?.model === placeholder && entry.displayName === baseLabel)
                : undefined;
            if (Object.prototype.hasOwnProperty.call(modelsObj, slug) || existingAliasEntry) {
                const matchedSlug = Object.prototype.hasOwnProperty.call(modelsObj, slug) ? slug : existingAliasEntry[0];
                const matchedEntry = modelsObj[matchedSlug];
                const matchedLabel = typeof matchedEntry?.displayName === 'string' ? matchedEntry.displayName : baseLabel;
                groupedCandidates.push({ name: model.name, slug: matchedSlug, displayName: matchedLabel });
                continue;
            }
            let displayName = baseLabel;
            if (usedLabels.has(displayName) ||
                customModels.filter((entry) => (entry.displayName || entry.name) === baseLabel).length > 1)
                displayName = `${baseLabel} (${String(model.name).replace(/^models\//, '')})`;
            let suffix = 2;
            while (usedLabels.has(displayName))
                displayName = `${baseLabel} (${String(model.name).replace(/^models\//, '')} #${suffix++})`;
            usedLabels.add(displayName);
            modelsObj[slug] = {
                displayName,
                recommended: true,
                maxTokens: model.nativeContextWindow || model.contextWindow || 1048576,
                maxOutputTokens: model.nativeMaxOutputTokens || model.maxOutputTokens || 65536,
                tokenizerType: 'LLAMA_WITH_SPECIAL',
                model: placeholder,
                apiProvider: 'API_PROVIDER_GOOGLE_GEMINI',
                modelProvider: 'MODEL_PROVIDER_GOOGLE',
                ...(model.supportsThinking !== undefined ? { supportsThinking: model.supportsThinking } : {}),
                ...(typeof model.thinkingLevel === 'number' ? { thinkingLevel: model.thinkingLevel } : {}),
                ...(authoritative && model.nativeModelExperiments ? { modelExperiments: model.nativeModelExperiments } : {}),
            };
            groupedCandidates.push({ name: model.name, slug, displayName });
            changed = true;
        }
        const levelOrder = ['low', 'medium', 'high', 'xhigh', 'max'];
        const levelLabels = {
            low: 'Low',
            medium: 'Medium',
            high: 'High',
            xhigh: 'Extra High',
            max: 'Max',
        };
        const groups = new Map();
        for (const item of groupedCandidates) {
            const m = /^(.+)@(low|medium|high|xhigh|max)$/i.exec(item.name);
            if (!m)
                continue;
            const lvl = m[2].toLowerCase();
            const suffix = `-${lvl}`;
            if (!item.slug.endsWith(suffix))
                continue;
            const groupKey = item.slug.slice(0, -suffix.length);
            if (!groupKey)
                continue;
            const cleanName = item.displayName.replace(/\s*\((?:low|medium|high|xhigh|extra(?:\s+high)?|max)(?:\s+thinking)?\)\s*$/i, '').trim() ||
                item.displayName;
            let grp = groups.get(groupKey);
            if (!grp) {
                grp = { displayName: cleanName, levels: new Set() };
                groups.set(groupKey, grp);
            }
            grp.levels.add(lvl);
        }
        const existingGrouped = parsed.groupedModels && typeof parsed.groupedModels === 'object' && !Array.isArray(parsed.groupedModels)
            ? parsed.groupedModels
            : undefined;
        const nextGrouped = existingGrouped ? { ...existingGrouped } : {};
        let groupedChanged = false;
        for (const [groupKey, grp] of groups) {
            if (grp.levels.size < 2)
                continue;
            if (Object.prototype.hasOwnProperty.call(nextGrouped, groupKey))
                continue;
            nextGrouped[groupKey] = {
                displayName: grp.displayName,
                supportedThinkingLevels: levelOrder
                    .filter((lvl) => grp.levels.has(lvl))
                    .map((lvl) => ({ thinkingSuffix: lvl, thinkingDisplayName: levelLabels[lvl] })),
            };
            groupedChanged = true;
        }
        if (groupedChanged) {
            parsed.groupedModels = nextGrouped;
            changed = true;
        }
        if (changed)
            parsed[key] = modelsObj;
        return changed;
    }
    async function getCustomModelsForInjection() {
        if (Date.now() - customModelsCache.ts < 30000)
            return customModelsCache.models;
        try {
            customModelsCache.models = (await hermesAPI.getCustomModels()).filter((model) => model.enabled !== false);
            customModelsCache.ts = Date.now();
        }
        catch {
            /* ignore */
        }
        return customModelsCache.models;
    }
    const origXHROpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, async, username, password) {
        this._agy_url = typeof url === 'string' ? url : url.toString();
        this._agy_method = method;
        this._agy_async = async !== false;
        return origXHROpen.call(this, method, url, async !== false, username, password);
    };
    const origXHRSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
        const url = this._agy_url || '';
        if ((url.includes('GetAvailableModels') || url.includes('fetchAvailableModels')) && isSafeToIntercept(url)) {
            if (this._agy_async)
                void getCustomModelsForInjection();
            const origOnReady = this.onreadystatechange;
            this.onreadystatechange = (ev) => {
                if (this.readyState === 4 &&
                    this.status === 200 &&
                    (this.responseType === '' || this.responseType === 'text') &&
                    isJsonResponse(this.getResponseHeader('content-type'))) {
                    const customModels = customModelsCache.models;
                    if (customModels && customModels.length > 0) {
                        try {
                            const responseText = this.responseText;
                            if (responseText && responseText.length > 10) {
                                const parsed = JSON.parse(responseText);
                                if (injectMissingCustomModels(parsed, customModels)) {
                                    Object.defineProperty(this, 'responseText', { value: JSON.stringify(parsed), writable: true });
                                    Object.defineProperty(this, 'response', { value: JSON.stringify(parsed), writable: true });
                                }
                            }
                        }
                        catch {
                            /* ignore parse errors */
                        }
                    }
                }
                if (origOnReady)
                    origOnReady.call(this, ev);
            };
        }
        return origXHRSend.call(this, body);
    };
    const origFetch = window.fetch;
    window.fetch = async function (input, init) {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const response = await origFetch.call(window, input, init);
        if ((url.includes('GetAvailableModels') || url.includes('fetchAvailableModels')) &&
            isSafeToIntercept(url) &&
            response.ok) {
            if (!isJsonResponse(response.headers.get('content-type'))) {
                return response;
            }
            const customModels = await getCustomModelsForInjection();
            if (customModels && customModels.length > 0) {
                try {
                    const cloned = response.clone();
                    const text = await cloned.text();
                    if (text && text.length > 10) {
                        const parsed = JSON.parse(text);
                        if (!injectMissingCustomModels(parsed, customModels))
                            return response;
                        return new Response(JSON.stringify(parsed), {
                            status: response.status,
                            statusText: response.statusText,
                            headers: response.headers,
                        });
                    }
                }
                catch {
                    /* ignore parse errors */
                }
            }
        }
        return response;
    };
    function hashCodeStr(s) {
        let h = 5381;
        for (let i = 0; i < s.length; i++) {
            h = (h << 5) + h + s.charCodeAt(i);
            h = h & h;
        }
        return Math.abs(h);
    }
    setupInjectionObserver();
});
//# sourceMappingURL=customPreload.js.map