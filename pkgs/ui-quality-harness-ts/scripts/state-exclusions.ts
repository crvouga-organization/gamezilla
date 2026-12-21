import type { StateExclusions } from '@pkgs/experience-coverage-harness-ts/state-coverage';

/**
 * Files that draw UI no story can or should show, each with its reason. An
 * entry whose file is fully cataloged is reported, so this list only shrinks.
 */
export const STATE_EXCLUSIONS: StateExclusions = {};
