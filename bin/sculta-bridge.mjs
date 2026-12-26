#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {detectBinaries, installSculta} from '../lib/setup.js';
import {McpStdioClient, extractAndSaveImages} from '../lib/mcp-client.js';

const PASSTHROUGH_SUBCOMMANDS = new Set(['eval', 'render', 'convert', 'inspect', 'lint', 'draw', 'spec']);

function usage() {
  console.log(`Usage: sculta-bridge <command> [options]

Commands:
  status                                  Show Sculta binary status and paths
  setup [--force]                         Download & SHA-256 verify Sculta v0.5.1
  list-tools [--search <q>] [--root <d>]  List sculta-mcp tools
  describe <tool> [--root <d>]            Show full JSON schema for an MCP tool
  call <tool> [jsonArgs] [options]        Invoke an MCP tool
    --args-file <path>                    Read JSON arguments from a file
    --out-dir <dir>                       Directory for saved PNG images (default: cwd)
    --root <dir>                          Workspace root passed to sculta-mcp --root
  eval|render|convert|inspect|lint|draw|spec [args...]
                                          Direct passthrough to the sculta CLI binary`);
}

function parseFlags(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') {
      flags.force = true;
    } else if (arg === '--search' || arg === '--args-file' || arg === '--out-dir' || arg === '--root') {
      const val = argv[i + 1];
      if (val === undefined) throw new Error(`Missing value for ${arg}`);
      flags[arg.slice(2)] = val;
      i += 1;
    } else if (arg.startsWith('--search=')) {
      flags.search = arg.slice('--search='.length);
    } else if (arg.startsWith('--args-file=')) {
      flags['args-file'] = arg.slice('--args-file='.length);
    } else if (arg.startsWith('--out-dir=')) {
      flags['out-dir'] = arg.slice('--out-dir='.length);
    } else if (arg.startsWith('--root=')) {
      flags.root = arg.slice('--root='.length);
    } else {
      positionals.push(arg);
    }
  }
  return {positionals, flags};
}

async function requireBinary(kind) {
  const status = await detectBinaries();
  const binPath = kind === 'mcp' ? status.scultaMcpPath : status.scultaPath;
  if (!binPath) {
    throw new Error(`Sculta ${kind === 'mcp' ? 'MCP' : 'CLI'} binary not found. Run: node "${process.argv[1]}" setup`);
  }
  return binPath;
}

async function withMcpClient(rootDir, fn) {
  const mcpPath = await requireBinary('mcp');
  const args = rootDir ? ['--root', resolve(rootDir)] : [];
  const client = new McpStdioClient(mcpPath, args);
  try {
    await client.initialize();
    return await fn(client);
  } finally {
    await client.close();
  }
}

async function runPassthrough(subcommand, args) {
  const scultaPath = await requireBinary('cli');
  const child = spawn(scultaPath, [subcommand, ...args], {
    stdio: 'inherit',
    shell: false,
  });
  const code = await new Promise((resolveExit, reject) => {
    child.on('error', reject);
    child.on('exit', (exitCode, signal) => {
      if (signal) resolveExit(1);
      else resolveExit(exitCode ?? 0);
    });
  });
  process.exitCode = code;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    usage();
    return;
  }

  if (PASSTHROUGH_SUBCOMMANDS.has(cmd)) {
    await runPassthrough(cmd, rest);
    return;
  }

  const {positionals, flags} = parseFlags(rest);

  if (cmd === 'status') {
    const status = await detectBinaries();
    console.log(JSON.stringify(status, null, 2));
    return;
  }

  if (cmd === 'setup') {
    const result = await installSculta({force: Boolean(flags.force)});
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (cmd === 'list-tools') {
    const tools = await withMcpClient(flags.root, client => client.listTools());
    const q = (flags.search || '').trim().toLowerCase();
    const filtered = q
      ? tools.filter(t => `${t.name} ${t.description || ''}`.toLowerCase().includes(q))
      : tools;
    console.log(JSON.stringify(filtered.map(t => ({
      name: t.name,
      description: t.description || '',
    })), null, 2));
    return;
  }

  if (cmd === 'describe') {
    const toolName = positionals[0];
    if (!toolName) throw new Error('Usage: sculta-bridge describe <tool>');
    const tools = await withMcpClient(flags.root, client => client.listTools());
    const tool = tools.find(t => t.name === toolName);
    if (!tool) {
      throw new Error(`Tool "${toolName}" not found. Available: ${tools.map(t => t.name).join(', ')}`);
    }
    console.log(JSON.stringify(tool, null, 2));
    return;
  }

  if (cmd === 'call') {
    const toolName = positionals[0];
    if (!toolName) throw new Error('Usage: sculta-bridge call <tool> [jsonArgs] [--args-file <path>] [--out-dir <dir>]');
    let rawArgs = {};
    if (flags['args-file']) {
      rawArgs = JSON.parse(await readFile(flags['args-file'], 'utf8'));
    } else if (positionals[1]) {
      rawArgs = JSON.parse(positionals[1]);
    }
    const outDir = resolve(flags['out-dir'] || process.cwd());
    const response = await withMcpClient(flags.root, client => client.callTool(toolName, rawArgs));
    const {result, savedFiles} = await extractAndSaveImages(response, outDir, toolName);
    console.log(JSON.stringify({result, savedFiles}, null, 2));
    if (result?.isError) process.exitCode = 1;
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch(err => {
  console.error(err?.message || String(err));
  process.exitCode = 1;
});
