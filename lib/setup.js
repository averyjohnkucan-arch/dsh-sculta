import {createHash, timingSafeEqual} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {access, chmod, constants, copyFile, mkdir, mkdtemp, readdir, rename, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';
import {execFile as execFileCb} from 'node:child_process';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {promisify} from 'node:util';
import {resolvePluginPaths} from './paths.js';

const execFile = promisify(execFileCb);

export const SCULTA_VERSION = 'v0.5.1';
export const RELEASE_BASE_URL = `https://github.com/wrong-nebula/sculta/releases/download/${SCULTA_VERSION}`;

const ASSET_TABLE = {
  'linux:x64': {
    archive: 'sculta-linux-x86_64-musl.tar.gz',
    checksum: 'sculta-linux-x86_64-musl.sha256',
    format: 'tar.gz',
  },
  'linux:arm64': {
    archive: 'sculta-linux-aarch64-musl.tar.gz',
    checksum: 'sculta-linux-aarch64-musl.sha256',
    format: 'tar.gz',
  },
  'darwin:arm64': {
    archive: 'sculta-macos-aarch64.tar.gz',
    checksum: 'sculta-macos-aarch64.sha256',
    format: 'tar.gz',
  },
  'darwin:x64': {
    archive: 'sculta-macos-x86_64.tar.gz',
    checksum: 'sculta-macos-x86_64.sha256',
    format: 'tar.gz',
  },
  'win32:x64': {
    archive: 'sculta-windows-x86_64.zip',
    checksum: 'sculta-windows-x86_64.sha256',
    format: 'zip',
  },
};

export function getPlatformAsset(platform = process.platform, arch = process.arch) {
  const key = `${platform}:${arch}`;
  const asset = ASSET_TABLE[key];
  if (!asset) {
    throw new Error(`Unsupported platform/arch for Sculta ${SCULTA_VERSION}: ${key}`);
  }
  return {
    ...asset,
    platform,
    arch,
    version: SCULTA_VERSION,
    archiveUrl: `${RELEASE_BASE_URL}/${asset.archive}`,
    checksumUrl: `${RELEASE_BASE_URL}/${asset.checksum}`,
  };
}

export function parseSha256Text(text) {
  if (typeof text !== 'string') {
    throw new Error('Checksum payload is not text.');
  }
  const match = text.trim().match(/^([a-fA-F0-9]{64})(?:\s+.*)?$/m);
  if (!match) {
    throw new Error('Could not parse a valid 64-character SHA-256 digest.');
  }
  return match[1].toLowerCase();
}

export async function computeFileSha256(filePath) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex').toLowerCase();
}

export async function verifyFileSha256(filePath, expectedChecksumText) {
  const expected = parseSha256Text(expectedChecksumText);
  const actual = await computeFileSha256(filePath);
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error(`SHA-256 checksum mismatch for ${filePath}: expected ${expected}, got ${actual}`);
  }
  return {verified: true, sha256: actual};
}

async function isExecutable(filePath, platform = process.platform) {
  try {
    await access(filePath, platform === 'win32' ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findBinary(name, options = {}) {
  const platform = options.platform || process.platform;
  const exe = platform === 'win32' ? `${name}.exe` : name;
  const paths = resolvePluginPaths(options);

  const managedCandidate = join(paths.binDir, exe);
  if (await isExecutable(managedCandidate, platform)) {
    return {path: managedCandidate, source: 'managed'};
  }

  const pathEnv = options.pathEnv ?? process.env.PATH ?? '';
  for (const dir of pathEnv.split(delimiter).filter(Boolean)) {
    const candidate = join(dir, exe);
    if (await isExecutable(candidate, platform)) {
      return {path: candidate, source: 'path'};
    }
  }

  return null;
}

async function readBinaryVersion(binaryPath) {
  try {
    const {stdout, stderr} = await execFile(binaryPath, ['--version'], {
      shell: false,
      timeout: 5000,
    });
    const text = (stdout || stderr || '').trim();
    return text.split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

export async function detectBinaries(options = {}) {
  const paths = resolvePluginPaths(options);
  const [sculta, scultaMcp] = await Promise.all([
    findBinary('sculta', options),
    findBinary('sculta-mcp', options),
  ]);

  const version = sculta ? await readBinaryVersion(sculta.path) : null;

  let asset = null;
  let platformError = null;
  try {
    asset = getPlatformAsset(options.platform, options.arch);
  } catch (error) {
    platformError = error.message;
  }

  return {
    installed: Boolean(sculta && scultaMcp),
    scultaPath: sculta?.path || null,
    scultaSource: sculta?.source || null,
    scultaMcpPath: scultaMcp?.path || null,
    scultaMcpSource: scultaMcp?.source || null,
    version,
    targetVersion: SCULTA_VERSION,
    binDir: paths.binDir,
    dataDir: paths.dataDir,
    asset,
    platformError,
  };
}

async function downloadToFile(url, destPath, fetchImpl) {
  const response = await fetchImpl(url, {redirect: 'follow', signal: AbortSignal.timeout(60000)});
  if (!response.ok) {
    throw new Error(`Download failed (${response.status} ${response.statusText}) for ${url}`);
  }
  if (!response.body) {
    throw new Error(`Empty response body for ${url}`);
  }
  const readable = Readable.fromWeb(response.body);
  await pipeline(readable, createWriteStream(destPath));
}

async function downloadText(url, fetchImpl) {
  const response = await fetchImpl(url, {redirect: 'follow', signal: AbortSignal.timeout(60000)});
  if (!response.ok) {
    throw new Error(`Checksum download failed (${response.status} ${response.statusText}) for ${url}`);
  }
  return response.text();
}

async function findExtractedFile(rootDir, fileName, maxDepth = 3) {
  const queue = [{dir: rootDir, depth: 0}];
  while (queue.length > 0) {
    const {dir, depth} = queue.shift();
    const entries = await readdir(dir, {withFileTypes: true});
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isFile() && entry.name === fileName) {
        return fullPath;
      }
      if (entry.isDirectory() && depth < maxDepth) {
        queue.push({dir: fullPath, depth: depth + 1});
      }
    }
  }
  return null;
}

async function verifyArchiveEntries(archivePath, format) {
  const listFlag = format === 'tar.gz' ? '-tzf' : '-tf';
  const {stdout} = await execFile('tar', [listFlag, archivePath], {
    shell: false,
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
  });
  for (const raw of stdout.split(/\r?\n/)) {
    const entry = raw.trim();
    if (!entry) continue;
    if (entry.startsWith('/') || entry.startsWith('\\') || /^[a-zA-Z]:/.test(entry)) {
      throw new Error(`Refusing archive with absolute path entry: ${entry}`);
    }
    const parts = entry.split(/[/\\]+/);
    if (parts.includes('..')) {
      throw new Error(`Refusing archive with path traversal entry: ${entry}`);
    }
  }
}

async function extractArchive(archivePath, destDir, format) {
  if (format !== 'tar.gz' && format !== 'zip') {
    throw new Error(`Unsupported archive format: ${format}`);
  }
  await verifyArchiveEntries(archivePath, format);
  const flag = format === 'tar.gz' ? '-xzf' : '-xf';
  await execFile('tar', [flag, archivePath, '-C', destDir], {
    shell: false,
    timeout: 60000,
  });
}

export async function installSculta(options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const force = Boolean(options.force);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const paths = resolvePluginPaths(options);
  const asset = getPlatformAsset(platform, arch);

  if (!force) {
    const current = await detectBinaries(options);
    if (current.installed && current.scultaSource === 'managed' && current.scultaMcpSource === 'managed') {
      return {
        installed: true,
        alreadyInstalled: true,
        version: current.version || SCULTA_VERSION,
        scultaPath: current.scultaPath,
        scultaMcpPath: current.scultaMcpPath,
        binDir: paths.binDir,
      };
    }
  }

  await mkdir(paths.binDir, {recursive: true, mode: 0o755});
  const workDir = await mkdtemp(join(tmpdir(), 'dsh-sculta-install-'));

  try {
    const archivePath = join(workDir, asset.archive);
    const extractDir = join(workDir, 'extract');
    await mkdir(extractDir, {recursive: true});

    const [checksumText] = await Promise.all([
      downloadText(asset.checksumUrl, fetchImpl),
      downloadToFile(asset.archiveUrl, archivePath, fetchImpl),
    ]);

    // Verify SHA-256 checksum strictly BEFORE extracting any archive contents.
    const {sha256} = await verifyFileSha256(archivePath, checksumText);

    await extractArchive(archivePath, extractDir, asset.format);

    const exeSuffix = platform === 'win32' ? '.exe' : '';
    const scultaName = `sculta${exeSuffix}`;
    const scultaMcpName = `sculta-mcp${exeSuffix}`;

    const [srcSculta, srcScultaMcp] = await Promise.all([
      findExtractedFile(extractDir, scultaName),
      findExtractedFile(extractDir, scultaMcpName),
    ]);

    if (!srcSculta || !srcScultaMcp) {
      throw new Error(`Archive did not contain expected binaries (${scultaName}, ${scultaMcpName}).`);
    }

    const dstSculta = join(paths.binDir, scultaName);
    const dstScultaMcp = join(paths.binDir, scultaMcpName);

    for (const [src, dst] of [[srcSculta, dstSculta], [srcScultaMcp, dstScultaMcp]]) {
      const tmpDst = `${dst}.tmp-${process.pid}`;
      await copyFile(src, tmpDst);
      if (platform !== 'win32') {
        await chmod(tmpDst, 0o755);
      }
      await rename(tmpDst, dst);
    }

    const version = await readBinaryVersion(dstSculta);
    return {
      installed: true,
      alreadyInstalled: false,
      version: version || SCULTA_VERSION,
      sha256,
      scultaPath: dstSculta,
      scultaMcpPath: dstScultaMcp,
      binDir: paths.binDir,
      asset: asset.archive,
    };
  } finally {
    await rm(workDir, {recursive: true, force: true});
  }
}
