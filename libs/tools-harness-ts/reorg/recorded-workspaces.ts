// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import {
  isString,
  parseChecked,
  recordOf,
} from '../scripts/checked-shape';
import type { Plan } from './plan';
import { type Registry, workspaceMoves } from './registry';

const RECORDED_BY = '@pkgs/deterministic-scenario-shared-ts';

export function recordWorkspaceMoves(
  plan: Plan,
  registry: Registry,
  texts: Map<string, string>
): void {
  const workspaces = workspaceMoves(registry);
  const owner = workspaces.find(({ oldName }) => oldName === RECORDED_BY);
  if (owner === undefined) return;
  const file = [owner.from, owner.to]
    .map((directory) => `${directory}/src/stack-workspaces.json`)
    .find((path) => plan.tracked.has(path));
  if (file === undefined) return;
  const recorded = parseChecked(
    recordOf(isString),
    readFileSync(file, 'utf8'),
    file
  );
  const moved = workspaces.flatMap(({ from }) => {
    const current = plan.paths.get(from);
    return current === undefined ? [] : [[current, from]];
  });
  const aliases = { ...recorded, ...Object.fromEntries(moved) };
  texts.set(
    plan.moves.files.get(file) ?? file,
    `${JSON.stringify(aliases, null, 2)}\n`
  );
}
