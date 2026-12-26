import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const PACKAGE_ROOT = resolve(__dirname, '..');
export const BRIDGE_SCRIPT_PATH = resolve(PACKAGE_ROOT, 'bin', 'sculta-bridge.mjs');

export function getDshHome(env = process.env) {
  return env.DSH_HOME || join(homedir(), '.dsh');
}

export function getDshProfile(env = process.env) {
  return env.DSH_PROFILE || 'web';
}

export function resolvePluginPaths(options = {}) {
  const env = options.env || process.env;
  const dshHome = options.dshHome || getDshHome(env);
  const profile = options.profile || getDshProfile(env);
  const dataDir = options.dataDir || join(dshHome, 'dsh-sculta');
  const binDir = options.binDir || join(dataDir, 'bin');
  const settingsFile = options.settingsFile || join(dataDir, 'settings.json');
  const stateFile = options.stateFile || join(dataDir, 'state.json');
  const skillManagerDir = options.skillManagerDir || join(dshHome, 'dsh-skill-manager', profile);
  const skillManagerFile = options.skillManagerFile || join(skillManagerDir, 'skills.json');

  return {
    dshHome,
    profile,
    dataDir,
    binDir,
    settingsFile,
    stateFile,
    skillManagerDir,
    skillManagerFile,
    bridgePath: BRIDGE_SCRIPT_PATH,
  };
}
