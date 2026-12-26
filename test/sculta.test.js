import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile as execFileCb} from 'node:child_process';
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';

import {DEFAULT_SETTINGS, SettingsStore, normalizeSettings} from '../lib/config.js';
import {McpStdioClient, extractAndSaveImages} from '../lib/mcp-client.js';
import {BRIDGE_SCRIPT_PATH, resolvePluginPaths} from '../lib/paths.js';
import {
  SCULTA_VERSION,
  computeFileSha256,
  detectBinaries,
  getPlatformAsset,
  installSculta,
  parseSha256Text,
  verifyFileSha256,
} from '../lib/setup.js';
import {SKILL_DESCRIPTION, SKILL_NAME, buildSkillContent} from '../lib/skill.js';
import {seedSkillHiddenOnce} from '../lib/skill-visibility.js';

const execFile = promisify(execFileCb);

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sculta-test-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

test('config: normalizeSettings and SettingsStore atomic persistence', async () => {
  assert.deepEqual(normalizeSettings({}), DEFAULT_SETTINGS);
  assert.deepEqual(
    normalizeSettings({exposureMode: 'invalid', defaultUnits: 'km', rootDir: '  /work  '}),
    {exposureMode: 'skill-bridge', defaultUnits: 'mm', rootDir: '/work'},
  );

  await withTempDir(async dir => {
    const file = join(dir, 'nested', 'settings.json');
    const store = new SettingsStore(file);
    assert.deepEqual(await store.init(), DEFAULT_SETTINGS);

    const updated = await store.update({
      exposureMode: 'mcp-on-demand',
      defaultUnits: 'm',
      rootDir: '/tmp/models',
    });
    assert.deepEqual(updated, {
      exposureMode: 'mcp-on-demand',
      defaultUnits: 'm',
      rootDir: '/tmp/models',
    });

    const raw = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(raw.version, 1);
    assert.equal(raw.exposureMode, 'mcp-on-demand');
    assert.equal(raw.defaultUnits, 'm');
    assert.equal(raw.rootDir, '/tmp/models');

    const info = await stat(file);
    assert.equal(info.mode & 0o777, 0o600);

    const reloaded = new SettingsStore(file);
    assert.deepEqual(await reloaded.init(), updated);
  });
});

test('skill-visibility: one-time atomic seeding without clobbering user preferences', async () => {
  await withTempDir(async dir => {
    const dshHome = join(dir, '.dsh');
    const opts = {dshHome, profile: 'web'};
    const paths = resolvePluginPaths(opts);

    // First run: creates skills.json and marks state.json seededSkillHidden=true.
    const first = await seedSkillHiddenOnce(opts);
    assert.equal(first.seeded, true);
    assert.equal(first.alreadySeeded, false);

    const skillsDoc = JSON.parse(await readFile(paths.skillManagerFile, 'utf8'));
    assert.deepEqual(skillsDoc, {version: 1, hidden: ['sculta-3d']});

    const skillsStat = await stat(paths.skillManagerFile);
    assert.equal(skillsStat.mode & 0o777, 0o600);

    const stateDoc = JSON.parse(await readFile(paths.stateFile, 'utf8'));
    assert.equal(stateDoc.seededSkillHidden, true);

    // Simulate user un-hiding sculta-3d and hiding another skill.
    await writeFile(
      paths.skillManagerFile,
      JSON.stringify({version: 1, hidden: ['other-skill']}, null, 2) + '\n',
      {mode: 0o600},
    );

    // Second run: MUST NOT re-hide sculta-3d!
    const second = await seedSkillHiddenOnce(opts);
    assert.equal(second.seeded, false);
    assert.equal(second.alreadySeeded, true);

    const afterSecond = JSON.parse(await readFile(paths.skillManagerFile, 'utf8'));
    assert.deepEqual(afterSecond, {version: 1, hidden: ['other-skill']});
  });

  // Merging with pre-existing hidden skills on first run.
  await withTempDir(async dir => {
    const dshHome = join(dir, '.dsh');
    const opts = {dshHome, profile: 'custom'};
    const paths = resolvePluginPaths(opts);

    const {mkdir} = await import('node:fs/promises');
    await mkdir(paths.skillManagerDir, {recursive: true, mode: 0o700});
    await writeFile(
      paths.skillManagerFile,
      JSON.stringify({version: 1, hidden: ['zebra-skill', 'alpha-skill']}, null, 2) + '\n',
      {mode: 0o600},
    );

    const res = await seedSkillHiddenOnce(opts);
    assert.equal(res.seeded, true);
    const merged = JSON.parse(await readFile(paths.skillManagerFile, 'utf8'));
    assert.deepEqual(merged, {version: 1, hidden: ['alpha-skill', 'sculta-3d', 'zebra-skill']});
  });
});

test('setup: platform asset table and SHA-256 verification before extraction', async () => {
  assert.equal(getPlatformAsset('linux', 'x64').archive, 'sculta-linux-x86_64-musl.tar.gz');
  assert.equal(getPlatformAsset('linux', 'x64').checksum, 'sculta-linux-x86_64-musl.sha256');
  assert.equal(getPlatformAsset('linux', 'arm64').archive, 'sculta-linux-aarch64-musl.tar.gz');
  assert.equal(getPlatformAsset('darwin', 'arm64').archive, 'sculta-macos-aarch64.tar.gz');
  assert.equal(getPlatformAsset('darwin', 'x64').archive, 'sculta-macos-x86_64.tar.gz');
  assert.equal(getPlatformAsset('win32', 'x64').archive, 'sculta-windows-x86_64.zip');
  assert.throws(() => getPlatformAsset('freebsd', 'x64'), /Unsupported platform/);

  const validHash = 'a'.repeat(64);
  assert.equal(parseSha256Text(`${validHash}  sculta-linux-x86_64-musl.tar.gz\n`), validHash);
  assert.equal(parseSha256Text(validHash.toUpperCase()), validHash);
  assert.throws(() => parseSha256Text('not-a-hash'), /Could not parse/);

  await withTempDir(async dir => {
    const samplePath = join(dir, 'sample.bin');
    const payload = Buffer.from('sculta-release-test-payload');
    await writeFile(samplePath, payload);
    const expected = createHash('sha256').update(payload).digest('hex');

    assert.equal(await computeFileSha256(samplePath), expected);
    const verified = await verifyFileSha256(samplePath, `${expected}  sample.bin\n`);
    assert.equal(verified.verified, true);
    assert.equal(verified.sha256, expected);

    const wrongHash = '0'.repeat(64);
    await assert.rejects(
      () => verifyFileSha256(samplePath, `${wrongHash}  sample.bin\n`),
      /SHA-256 checksum mismatch/,
    );

    // Tampered download must fail BEFORE extraction.
    const dshHome = join(dir, '.dsh');
    const mockFetch = async url => {
      if (url.endsWith('.sha256')) {
        return new Response(`${'f'.repeat(64)}  sculta-linux-x86_64-musl.tar.gz\n`, {status: 200});
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), {status: 200});
    };
    await assert.rejects(
      () => installSculta({dshHome, force: true, platform: 'linux', arch: 'x64', fetchImpl: mockFetch}),
      /SHA-256 checksum mismatch/,
    );
  });
});

test('skill: rich BM25 keywords and exact absolute bridge path', () => {
  assert.equal(SKILL_NAME, 'sculta-3d');
  for (const kw of ['3D modeling', 'CAD', 'Sculta-Pipe', 'GLB', 'STEP', 'STL', '3MF', 'OBJ', 'PNG', 'SVG']) {
    assert.ok(SKILL_DESCRIPTION.includes(kw), `Missing keyword: ${kw}`);
  }
  const content = buildSkillContent({bridgePath: BRIDGE_SCRIPT_PATH, defaultUnits: 'mm'});
  assert.ok(content.includes(BRIDGE_SCRIPT_PATH));
  assert.ok(content.includes('units("mm")'));
  assert.ok(content.includes('--strict --critique --scene'));
  assert.ok(content.includes('read_image'));
  assert.ok(content.includes('present'));
});

test('mcp-client: JSON-RPC 2.0 protocol and base64 image extraction against mock server', async () => {
  await withTempDir(async dir => {
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    const mockServerPath = join(dir, 'mock-mcp.mjs');
    await writeFile(mockServerPath, `
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  if (req.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: {} } }) + '\\n');
  } else if (req.method === 'tools/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { tools: [{ name: 'eval', description: 'Mock eval' }] } }) + '\\n');
  } else if (req.method === 'tools/call') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: req.id,
      result: {
        content: [
          { type: 'text', text: 'OK mock' },
          { type: 'image', mimeType: 'image/png', data: '${pngBytes.toString('base64')}' }
        ],
        isError: false
      }
    }) + '\\n');
  }
});
`);

    const client = new McpStdioClient(process.execPath, [mockServerPath]);
    try {
      const init = await client.initialize();
      assert.equal(init.protocolVersion, '2024-11-05');
      const tools = await client.listTools();
      assert.equal(tools.length, 1);
      assert.equal(tools[0].name, 'eval');

      const callRes = await client.callTool('eval', {code: 'box(1,1,1)'});
      const outDir = join(dir, 'images');
      const {result, savedFiles} = await extractAndSaveImages(callRes, outDir, 'eval');
      assert.equal(savedFiles.length, 1);
      assert.ok(savedFiles[0].endsWith('.png'));
      assert.equal(result.content[1].type, 'image_file');
      assert.equal(result.content[1].path, savedFiles[0]);

      const diskBytes = await readFile(savedFiles[0]);
      assert.deepEqual(diskBytes, pngBytes);
    } finally {
      await client.close();
    }
  });
});

test('end-to-end: real sculta-mcp listTools & real sculta CLI eval/render', async () => {
  const status = await detectBinaries();
  assert.equal(status.installed, true, `Expected Sculta ${SCULTA_VERSION} to be installed`);
  assert.ok(status.scultaPath);
  assert.ok(status.scultaMcpPath);

  // 1. Real MCP listTools confirms 4 tools: eval, inspect, tx, export.
  const client = new McpStdioClient(status.scultaMcpPath, []);
  try {
    await client.initialize();
    const tools = await client.listTools();
    const names = tools.map(t => t.name).sort();
    assert.deepEqual(names, ['eval', 'export', 'inspect', 'tx']);
  } finally {
    await client.close();
  }

  // 2. Real CLI eval + quad-view PNG render via sculta-bridge.mjs.
  await withTempDir(async dir => {
    const scriptPath = join(dir, 'bracket.sculta');
    const glbPath = join(dir, 'bracket.glb');
    const pngPath = join(dir, 'bracket-quad.png');
    await writeFile(scriptPath, [
      'units("mm")',
      'plate = box(60, 40, 6) | bevel(all, 1.0) | cut(cyl(3, 10), at=[(-20, -10, 0), (20, -10, 0), (-20, 10, 0), (20, 10, 0)]) | mat("steel", color=(0.72, 0.74, 0.78), metallic=0.85, roughness=0.28)',
    ].join('\n'));

    await execFile(process.execPath, [
      BRIDGE_SCRIPT_PATH,
      'eval',
      '--strict',
      '--critique',
      '--scene',
      '--out', glbPath,
      '--render', pngPath,
      '--view', 'quad',
      '--size', '256',
      scriptPath,
    ], {shell: false, timeout: 30000});

    const glb = await readFile(glbPath);
    assert.equal(glb.subarray(0, 4).toString('ascii'), 'glTF');
    assert.ok(glb.length > 1000);

    const png = await readFile(pngPath);
    assert.deepEqual(png.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    assert.ok(png.length > 1000);
  });
});
