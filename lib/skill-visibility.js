import {atomicWriteJson, readOptionalJson} from './config.js';
import {resolvePluginPaths} from './paths.js';

export const SCULTA_SKILL_NAME = 'sculta-3d';

/**
 * One-time auto-hide of `sculta-3d` in Skill Manager's `skills.json`.
 * Tracks completion in `~/.dsh/dsh-sculta/state.json` (`seededSkillHidden: true`)
 * so user changes in Skill Manager are never overwritten on subsequent runs.
 */
export async function seedSkillHiddenOnce(options = {}) {
  const paths = resolvePluginPaths(options);
  const skillName = options.skillName || SCULTA_SKILL_NAME;

  let state;
  try {
    state = await readOptionalJson(paths.stateFile);
  } catch {
    state = undefined;
  }

  if (state?.seededSkillHidden === true) {
    return {seeded: false, alreadySeeded: true, skillName, file: paths.skillManagerFile};
  }

  let existing;
  try {
    existing = await readOptionalJson(paths.skillManagerFile);
  } catch (error) {
    return {
      seeded: false,
      alreadySeeded: false,
      error: `Could not read Skill Manager preferences: ${error.message}`,
      file: paths.skillManagerFile,
    };
  }

  let hiddenList = [];
  if (existing !== undefined) {
    if (existing?.version !== 1 || !Array.isArray(existing.hidden) ||
        !existing.hidden.every(name => typeof name === 'string')) {
      return {
        seeded: false,
        alreadySeeded: false,
        error: 'Existing Skill Manager skills.json has an unexpected schema; skipping auto-hide.',
        file: paths.skillManagerFile,
      };
    }
    hiddenList = existing.hidden;
  }

  const nextHidden = [...new Set([...hiddenList, skillName])].sort();
  await atomicWriteJson(paths.skillManagerFile, {version: 1, hidden: nextHidden});

  const nextState = {
    ...(state && typeof state === 'object' ? state : {}),
    version: 1,
    seededSkillHidden: true,
    seededAt: new Date().toISOString(),
  };
  await atomicWriteJson(paths.stateFile, nextState);

  return {
    seeded: true,
    alreadySeeded: false,
    skillName,
    file: paths.skillManagerFile,
    hidden: nextHidden,
  };
}
