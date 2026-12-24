// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requireRecord } from './checked-json';
import { workspaceDirectories } from './ci-workspace-path';

const GAME_SPEC_PACKAGE = '@libs/games-harness-ts';
export const GAME_SPEC_NIGHTS = 4;

export function nightlyGameSpecTurn(createdAt: string) {
  const day = Math.floor(Date.parse(createdAt) / 86_400_000);
  if (!Number.isSafeInteger(day) || day < 0)
    throw new Error('Missing or invalid Nightly creation timestamp');
  const turn = day % GAME_SPEC_NIGHTS;
  return {
    turn,
    includes(taskId: string): boolean {
      if (!taskId.startsWith(GAME_SPEC_PACKAGE + '#')) return true;
      const part = /#test:spec:(\d+)$/.exec(taskId);
      return !part || Number(part[1]) % GAME_SPEC_NIGHTS === turn;
    },
  };
}

export function gameSpecPlanArgs(
  args: readonly string[],
  root: string,
  createdAt: string | undefined
): readonly string[] {
  if (!createdAt) return args;
  const turn = nightlyGameSpecTurn(createdAt);
  const shared = new Set<string>();
  for (const dir of workspaceDirectories(root)) {
    const file = join(root, dir, 'package.json');
    const manifest = requireRecord(
      JSON.parse(readFileSync(file, 'utf8')),
      file
    );
    if (manifest['name'] === GAME_SPEC_PACKAGE) continue;
    for (const script of Object.keys(
      requireRecord(manifest['scripts'] ?? {}, file)
    ))
      shared.add(script);
  }
  return args.filter(
    (arg) => shared.has(arg) || turn.includes(GAME_SPEC_PACKAGE + '#' + arg)
  );
}
