import {spawn} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export class McpStdioClient {
  constructor(command, args = [], options = {}) {
    this.command = command;
    this.args = args;
    this.cwd = options.cwd;
    this.env = options.env;
    this.defaultTimeoutMs = options.timeoutMs ?? 30000;
    this.proc = null;
    this.nextId = 1;
    this.buffer = '';
    this.stderrChunks = [];
    this.pending = new Map();
    this.closed = false;
  }

  start() {
    if (this.proc) return;
    this.proc = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', chunk => this._onStdout(chunk));

    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', chunk => {
      if (this.stderrChunks.length < 50) this.stderrChunks.push(chunk);
    });

    this.proc.on('error', err => {
      this._rejectAll(new Error(`Failed to spawn MCP server (${this.command}): ${err.message}`));
    });

    this.proc.on('exit', (code, signal) => {
      this.closed = true;
      if (this.pending.size > 0) {
        const stderr = this.stderrChunks.join('').trim();
        const detail = stderr ? ` stderr: ${stderr.slice(0, 500)}` : '';
        this._rejectAll(new Error(`MCP server exited unexpectedly (code=${code}, signal=${signal}).${detail}`));
      }
    });
  }

  _onStdout(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          const err = new Error(msg.error.message || 'MCP JSON-RPC error');
          err.code = msg.error.code;
          err.data = msg.error.data;
          entry.reject(err);
        } else {
          entry.resolve(msg.result);
        }
      }
    }
  }

  _rejectAll(error) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }

  _writeLine(payload) {
    if (!this.proc || this.closed || !this.proc.stdin.writable) {
      throw new Error('MCP server stdin is not writable.');
    }
    this.proc.stdin.write(JSON.stringify(payload) + '\n');
  }

  request(method, params = undefined, timeoutMs = this.defaultTimeoutMs) {
    this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pending.set(id, {resolve, reject, timer});
      try {
        const payload = {jsonrpc: '2.0', id, method};
        if (params !== undefined) payload.params = params;
        this._writeLine(payload);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params = undefined) {
    this.start();
    const payload = {jsonrpc: '2.0', method};
    if (params !== undefined) payload.params = params;
    this._writeLine(payload);
  }

  async initialize(timeoutMs = this.defaultTimeoutMs) {
    const result = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: {name: 'dsh-sculta', version: '0.1.0'},
    }, timeoutMs);
    this.notify('notifications/initialized', {});
    return result;
  }

  async listTools(timeoutMs = this.defaultTimeoutMs) {
    const result = await this.request('tools/list', {}, timeoutMs);
    return Array.isArray(result?.tools) ? result.tools : [];
  }

  async callTool(name, args = {}, timeoutMs = 120000) {
    return this.request('tools/call', {name, arguments: args}, timeoutMs);
  }

  async close() {
    if (!this.proc || this.closed) return;
    const proc = this.proc;
    this.closed = true;
    this._rejectAll(new Error('MCP client closed.'));
    try {
      proc.stdin.end();
    } catch {
      // ignore
    }

    await new Promise(resolve => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          clearTimeout(termTimer);
          clearTimeout(killTimer);
          resolve();
        }
      };
      proc.once('exit', done);
      const termTimer = setTimeout(() => {
        try { proc.kill('SIGTERM'); } catch {}
      }, 150);
      const killTimer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch {}
        done();
      }, 1500);
    });
  }
}

function extensionForMime(mimeType) {
  if (!mimeType) return 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('svg')) return 'svg';
  return 'png';
}

function sanitizeToolName(name) {
  return String(name || 'tool').replace(/[^a-zA-Z0-9_-]/g, '-');
}

export async function extractAndSaveImages(result, outDir, toolName) {
  const savedFiles = [];
  if (!result || !Array.isArray(result.content)) {
    return {result, savedFiles};
  }

  const ts = Date.now();
  const safeTool = sanitizeToolName(toolName);
  const nextContent = [];
  let imageIndex = 0;

  for (const item of result.content) {
    if (item && item.type === 'image' && typeof item.data === 'string') {
      await mkdir(outDir, {recursive: true});
      const ext = extensionForMime(item.mimeType);
      const suffix = imageIndex === 0 ? '' : `-${imageIndex}`;
      const filename = `sculta-${safeTool}-${ts}${suffix}.${ext}`;
      const filePath = join(outDir, filename);
      await writeFile(filePath, Buffer.from(item.data, 'base64'));
      savedFiles.push(filePath);
      imageIndex += 1;
      nextContent.push({
        type: 'image_file',
        mimeType: item.mimeType || 'image/png',
        path: filePath,
      });
    } else {
      nextContent.push(item);
    }
  }

  return {
    result: {...result, content: nextContent},
    savedFiles,
  };
}
