import Schema from '@deepseek-ai/schemastery';
import {SettingsStore} from './lib/config.js';
import {McpStdioClient} from './lib/mcp-client.js';
import {resolvePluginPaths} from './lib/paths.js';
import {detectBinaries, installSculta} from './lib/setup.js';
import {SKILL_DESCRIPTION, SKILL_NAME, buildSkillContent} from './lib/skill.js';
import {seedSkillHiddenOnce} from './lib/skill-visibility.js';

export const inject = ['skills'];

export const Config = Schema.object({
  dataDir: Schema.string().default(''),
  exposureMode: Schema.union(['skill-bridge', 'mcp-on-demand']).default('skill-bridge'),
  defaultUnits: Schema.union(['mm', 'm']).default('mm'),
  rootDir: Schema.string().default(''),
});

export async function apply(ctx, config = {}) {
  const pathOptions = config.dataDir ? {dataDir: config.dataDir} : {};
  const paths = resolvePluginPaths(pathOptions);
  const store = new SettingsStore(paths.settingsFile, {
    exposureMode: config.exposureMode || 'skill-bridge',
    defaultUnits: config.defaultUnits || 'mm',
    rootDir: config.rootDir || '',
  });
  await store.init();

  // One-time auto-hide of `sculta-3d` in Skill Manager so it stays zero-bloat
  // until discovered via `skill_search` (never overwrites user changes).
  try {
    await seedSkillHiddenOnce(pathOptions);
  } catch {
    // Non-fatal: Skill Manager may not be installed or writable in all environments.
  }

  // Register the single `sculta-3d` runtime skill (0 eager tools on ctx.tools).
  let disposeSkill = null;
  const mountSkill = () => {
    if (typeof disposeSkill === 'function') {
      disposeSkill();
      disposeSkill = null;
    }
    const {defaultUnits} = store.get();
    disposeSkill = ctx.skills.register({
      name: SKILL_NAME,
      description: SKILL_DESCRIPTION,
      provider: 'runtime',
      source: 'runtime',
      content: buildSkillContent({
        bridgePath: paths.bridgePath,
        defaultUnits,
      }),
    });
  };

  ctx.effect(() => {
    mountSkill();
    return () => {
      if (typeof disposeSkill === 'function') {
        disposeSkill();
        disposeSkill = null;
      }
    };
  });

  // Optional native on-demand MCP registration when `exposureMode === 'mcp-on-demand'`.
  // In default `skill-bridge` mode, spawns 0 background MCP processes.
  let syncMcp = async () => {};
  let mcpAvailable = false;

  ctx.inject(['mcpManager'], host => {
    mcpAvailable = true;
    let disposeMcp = null;

    let disposed = false;
    let syncGen = 0;
    const unmountMcp = () => {
      if (typeof disposeMcp === 'function') {
        disposeMcp();
        disposeMcp = null;
      }
    };

    syncMcp = async () => {
      const gen = ++syncGen;
      unmountMcp();
      if (disposed) return;
      const current = store.get();
      if (current.exposureMode !== 'mcp-on-demand') return;
      const status = await detectBinaries(pathOptions);
      if (disposed || gen !== syncGen) return;
      if (!status.scultaMcpPath) return;
      const args = current.rootDir ? ['--root', current.rootDir] : [];
      disposeMcp = host.mcpManager.register('sculta', {
        transport: 'stdio',
        command: status.scultaMcpPath,
        args,
        toolLoading: 'on-demand',
      });
    };

    host.effect(() => {
      void syncMcp();
      return () => {
        disposed = true;
        syncGen++;
        unmountMcp();
        mcpAvailable = false;
        syncMcp = async () => {};
      };
    });
  });

  async function buildStatusPayload(extra = {}) {
    const status = await detectBinaries(pathOptions);
    return {
      settings: store.get(),
      status,
      bridgePath: paths.bridgePath,
      skillName: SKILL_NAME,
      mcpAvailable,
      ...extra,
    };
  }

  // Owner-only Settings API (authenticated by DSH connection carrier).
  ctx.inject(['connection'], host => {
    host.effect(() => host.connection.fetch.register({
      path: '/api/dsh-sculta/settings',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      async fetch(request) {
        const reply = (body, status = 200) =>
          Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

        if (request.method === 'GET') {
          return reply(await buildStatusPayload());
        }

        let body;
        try {
          if (!request.headers.get('content-type')?.startsWith('application/json')) {
            return reply({error: 'Expected JSON.'}, 415);
          }
          body = await request.json();
        } catch {
          return reply({error: 'Invalid JSON.'}, 400);
        }

        const action = body?.action;
        if (action === 'save') {
          if (body.exposureMode !== undefined && !['skill-bridge', 'mcp-on-demand'].includes(body.exposureMode)) {
            return reply({error: 'Invalid exposureMode. Expected "skill-bridge" or "mcp-on-demand".'}, 400);
          }
          if (body.defaultUnits !== undefined && !['mm', 'm'].includes(body.defaultUnits)) {
            return reply({error: 'Invalid defaultUnits. Expected "mm" or "m".'}, 400);
          }
          if (body.rootDir !== undefined && (typeof body.rootDir !== 'string' || body.rootDir.includes('\0'))) {
            return reply({error: 'Invalid rootDir.'}, 400);
          }
          await store.update({
            exposureMode: body.exposureMode,
            defaultUnits: body.defaultUnits,
            rootDir: body.rootDir,
          });
          mountSkill();
          await syncMcp();
          return reply(await buildStatusPayload({saved: true}));
        }

        if (action === 'setup') {
          try {
            const setupResult = await installSculta({
              ...pathOptions,
              force: Boolean(body.force),
            });
            await syncMcp();
            return reply(await buildStatusPayload({setupResult}));
          } catch (error) {
            return reply({error: error?.message || 'Sculta installation failed.'}, 500);
          }
        }

        if (action === 'probe') {
          const status = await detectBinaries(pathOptions);
          if (!status.scultaMcpPath) {
            return reply({error: 'sculta-mcp binary is not installed yet. Run Auto-Install first.'}, 409);
          }
          const current = store.get();
          const args = current.rootDir ? ['--root', current.rootDir] : [];
          const client = new McpStdioClient(status.scultaMcpPath, args, {timeoutMs: 20000});
          try {
            await client.initialize();
            const tools = await client.listTools();
            return reply(await buildStatusPayload({
              probe: {
                ok: true,
                tools: tools.map(t => ({name: t.name, description: t.description || ''})),
              },
            }));
          } catch (error) {
            return reply({error: error?.message || 'Failed to probe sculta-mcp.'}, 502);
          } finally {
            await client.close();
          }
        }

        return reply({error: 'Unknown action. Expected "save", "setup", or "probe".'}, 400);
      },
    }));
  });
}
