window.__ModuleLoader__.load({
  id: 'dsh-sculta',
  factory(require) {
    const React = require('react');
    const {createElement: h, useEffect, useRef, useState, useSyncExternalStore} = React;
    const namespace = 'dsh-sculta';
    const dictionaries = {
      en: {
        title: 'Sculta 3D',
        intro: 'Zero-bloat 3D CAD, polyhedral mesh, studio quad-view PNG previews, and 20-format 3D converter powered by Sculta.',
        statusTitle: 'Binary Status',
        installed: 'Installed',
        missing: 'Not installed',
        version: 'Version',
        cliPath: 'sculta CLI',
        mcpPath: 'sculta-mcp',
        exposureMode: 'Exposure Mode',
        modeSkillBridge: 'Skill Bridge (default — 0 eager tools, 0 background MCP)',
        modeMcpOnDemand: 'Native On-Demand MCP (registers sculta-mcp with toolLoading: on-demand)',
        defaultUnits: 'Default Units',
        unitsMm: 'Millimeters (mm)',
        unitsM: 'Meters (m)',
        rootDir: 'Workspace Root (optional, for sculta-mcp --root)',
        rootDirPlaceholder: 'Leave empty for current working directory',
        save: 'Save',
        setup: 'Auto-Install / Setup',
        probe: 'Probe MCP Tools',
        refresh: 'Refresh',
        loading: 'Loading…',
        saving: 'Saving…',
        installing: 'Downloading & verifying Sculta v0.5.1…',
        probing: 'Probing sculta-mcp tools…',
        savedOk: 'Settings saved.',
        setupOk: 'Sculta installed ({version}).',
        setupAlready: 'Sculta is already installed ({version}).',
        probeOk: 'Discovered {count} MCP tools.',
        loadError: 'Could not load Sculta settings.',
        actionError: 'Action failed: {message}',
        toolsTitle: 'Discovered MCP Tools',
      },
      zh: {
        title: 'Sculta 3D',
        intro: '基于 Sculta 的零冗余 3D CAD、多面体网格、四视图 PNG 渲染与 20 格式 3D 转换插件。',
        statusTitle: '二进制状态',
        installed: '已安装',
        missing: '未安装',
        version: '版本',
        cliPath: 'sculta CLI',
        mcpPath: 'sculta-mcp',
        exposureMode: '暴露模式',
        modeSkillBridge: 'Skill Bridge（默认 — 0 预加载工具，0 常驻 MCP 进程）',
        modeMcpOnDemand: '原生按需 MCP（以 toolLoading: on-demand 注册 sculta-mcp）',
        defaultUnits: '默认单位',
        unitsMm: '毫米 (mm)',
        unitsM: '米 (m)',
        rootDir: '工作区根目录（可选，用于 sculta-mcp --root）',
        rootDirPlaceholder: '留空则使用当前工作目录',
        save: '保存',
        setup: '自动安装 / 初始化',
        probe: '探测 MCP 工具',
        refresh: '刷新',
        loading: '正在加载…',
        saving: '正在保存…',
        installing: '正在下载并校验 Sculta v0.5.1…',
        probing: '正在探测 sculta-mcp 工具…',
        savedOk: '设置已保存。',
        setupOk: 'Sculta 安装成功（{version}）。',
        setupAlready: 'Sculta 已安装（{version}）。',
        probeOk: '已发现 {count} 个 MCP 工具。',
        loadError: '未能加载 Sculta 设置。',
        actionError: '操作失败：{message}',
        toolsTitle: '探测到的 MCP 工具',
      },
    };

    const css = `
.dsc {width:100%; min-width:0; color:var(--dsw-alias-label-primary); font:inherit; font-size:14px}
.dsc * {box-sizing:border-box}
.dsc h2 {font-size:18px; line-height:1.3; margin:0 0 6px}
.dsc h3 {font-size:14px; font-weight:600; margin:16px 0 8px}
.dsc p {margin:0; line-height:1.45}
.dsc-muted {color:var(--dsw-alias-label-secondary); font-size:12px}
.dsc-card {border:1px solid var(--dsw-alias-border-l1); border-radius:8px; padding:12px; margin:12px 0; background:var(--dsw-alias-bg-base)}
.dsc-kv {display:grid; grid-template-columns:110px minmax(0,1fr); gap:6px 12px; font-size:13px}
.dsc-kv dt {color:var(--dsw-alias-label-secondary)}
.dsc-kv dd {margin:0; overflow-wrap:anywhere; font-family:monospace; font-size:12px}
.dsc-field {display:flex; flex-direction:column; gap:5px; margin:12px 0}
.dsc-field label {font-weight:500; font-size:13px}
.dsc button,.dsc input,.dsc select {font:inherit; color:inherit; background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l1); border-radius:6px; padding:6px 10px; min-height:32px}
.dsc button {cursor:pointer}
.dsc :disabled {opacity:.65; cursor:default}
.dsc :is(button,input,select):focus-visible {outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px}
.dsc-actions {display:flex; flex-wrap:wrap; gap:8px; margin:14px 0 8px}
.dsc-status {color:var(--dsw-alias-label-secondary); font-size:12px; margin:8px 0!important}
.dsc-error {color:var(--dsw-alias-state-error-primary); font-size:12px; margin:8px 0!important}
.dsc-badge {display:inline-block; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:600; border:1px solid var(--dsw-alias-border-l1)}
.dsc-tools {list-style:none; padding:0; margin:8px 0 0}
.dsc-tools li {padding:6px 0; border-top:1px solid var(--dsw-alias-border-l1); font-size:13px}
.dsc-tools li:first-child {border-top:none}
.dsc-tools code {font-weight:600}
`;

    const endpoint = 'api/dsh-sculta/settings';

    async function apiRequest(signal, payload) {
      const options = {credentials: 'same-origin', signal};
      if (payload) {
        Object.assign(options, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
        });
      }
      const response = await fetch(endpoint, options);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || String(response.status));
      }
      return data;
    }

    function Page({locale, t}) {
      useSyncExternalStore(listener => locale.subscribe(listener), () => locale.getSnapshot());
      const [data, setData] = useState(null);
      const [exposureMode, setExposureMode] = useState('skill-bridge');
      const [defaultUnits, setDefaultUnits] = useState('mm');
      const [rootDir, setRootDir] = useState('');
      const [busy, setBusy] = useState('');
      const [message, setMessage] = useState('');
      const [error, setError] = useState('');
      const [probeTools, setProbeTools] = useState(null);
      const pending = useRef(null);

      function syncForm(payload) {
        if (!payload?.settings) return;
        setExposureMode(payload.settings.exposureMode || 'skill-bridge');
        setDefaultUnits(payload.settings.defaultUnits || 'mm');
        setRootDir(payload.settings.rootDir || '');
      }

      async function runAction(kind, payload, timeoutMs = 30000) {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setBusy(kind);
        setError('');
        setMessage('');
        try {
          const result = await apiRequest(
            AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]),
            payload,
          );
          if (controller.signal.aborted) return;
          setData(result);
          syncForm(result);
          if (kind === 'saving') {
            setMessage(t('savedOk'));
          } else if (kind === 'installing') {
            const ver = result.setupResult?.version || result.status?.version || 'v0.5.1';
            setMessage(t(result.setupResult?.alreadyInstalled ? 'setupAlready' : 'setupOk', {version: ver}));
          } else if (kind === 'probing') {
            const tools = result.probe?.tools || [];
            setProbeTools(tools);
            setMessage(t('probeOk', {count: tools.length}));
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            setError(kind === 'loading' ? t('loadError') : t('actionError', {message: err?.message || 'Error'}));
          }
        } finally {
          if (pending.current === controller) {
            pending.current = null;
            setBusy('');
          }
        }
      }

      useEffect(() => {
        runAction('loading');
        return () => { pending.current?.abort(); pending.current = null; };
      }, []);

      const status = data?.status;
      const disabled = Boolean(busy);

      return h('section', {className: 'dsc'},
        h('style', null, css),
        h('h2', null, t('title')),
        h('p', {className: 'dsc-muted'}, t('intro')),

        h('div', {className: 'dsc-card'},
          h('h3', {style: {marginTop: 0}},
            t('statusTitle'), ' ',
            status && h('span', {className: 'dsc-badge'}, status.installed ? t('installed') : t('missing')),
          ),
          h('dl', {className: 'dsc-kv'},
            h('dt', null, t('version')),
            h('dd', null, status?.version || (status ? `${t('missing')} (target ${status.targetVersion})` : '…')),
            h('dt', null, t('cliPath')),
            h('dd', null, status?.scultaPath || t('missing')),
            h('dt', null, t('mcpPath')),
            h('dd', null, status?.scultaMcpPath || t('missing')),
          ),
        ),

        h('div', {className: 'dsc-field'},
          h('label', {htmlFor: 'dsc-exposure-mode'}, t('exposureMode')),
          h('select', {
            id: 'dsc-exposure-mode',
            disabled,
            value: exposureMode,
            onChange: e => setExposureMode(e.target.value),
          },
            h('option', {value: 'skill-bridge'}, t('modeSkillBridge')),
            h('option', {value: 'mcp-on-demand'}, t('modeMcpOnDemand')),
          ),
        ),

        h('div', {className: 'dsc-field'},
          h('label', {htmlFor: 'dsc-default-units'}, t('defaultUnits')),
          h('select', {
            id: 'dsc-default-units',
            disabled,
            value: defaultUnits,
            onChange: e => setDefaultUnits(e.target.value),
          },
            h('option', {value: 'mm'}, t('unitsMm')),
            h('option', {value: 'm'}, t('unitsM')),
          ),
        ),

        h('div', {className: 'dsc-field'},
          h('label', {htmlFor: 'dsc-root-dir'}, t('rootDir')),
          h('input', {
            id: 'dsc-root-dir',
            type: 'text',
            disabled,
            value: rootDir,
            placeholder: t('rootDirPlaceholder'),
            onChange: e => setRootDir(e.target.value),
          }),
        ),

        h('div', {className: 'dsc-actions'},
          h('button', {
            type: 'button',
            disabled,
            onClick: () => runAction('saving', {action: 'save', exposureMode, defaultUnits, rootDir}),
          }, t('save')),
          h('button', {
            type: 'button',
            disabled,
            onClick: () => runAction('installing', {action: 'setup'}, 120000),
          }, t('setup')),
          h('button', {
            type: 'button',
            disabled: disabled || !status?.scultaMcpPath,
            onClick: () => runAction('probing', {action: 'probe'}, 30000),
          }, t('probe')),
          h('button', {
            type: 'button',
            disabled,
            onClick: () => runAction('loading'),
          }, t('refresh')),
        ),

        busy && h('p', {className: 'dsc-status', role: 'status'}, t(busy)),
        !busy && message && h('p', {className: 'dsc-status', role: 'status'}, message),
        error && h('p', {className: 'dsc-error', role: 'alert'}, error),

        Array.isArray(probeTools) && h('div', {className: 'dsc-card'},
          h('h3', {style: {marginTop: 0}}, t('toolsTitle')),
          h('ul', {className: 'dsc-tools'},
            ...probeTools.map(tool => h('li', {key: tool.name},
              h('code', null, tool.name),
              tool.description ? ` — ${tool.description}` : '',
            )),
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(namespace, dictionaries));
        const t = ctx.locale.bind(namespace);
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'dsh-sculta',
          order: 71,
          label: () => t('title'),
        }, () => h(Page, {locale: ctx.locale, t})));
      },
    };
  },
});
