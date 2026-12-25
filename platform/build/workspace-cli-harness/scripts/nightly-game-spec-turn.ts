import { join } from 'node:path';
import { requireRecord } from './checked-json';
import { readWorkspaceModel } from './workspace-model';

const GAME_SPEC_PACKAGE = '@product/game-plugins-harness';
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
  for (const { name, dir, raw } of readWorkspaceModel(root).packages) {
    if (name === GAME_SPEC_PACKAGE) continue;
    const file = join(root, dir, 'package.json');
    for (const script of Object.keys(requireRecord(raw['scripts'] ?? {}, file)))
      shared.add(script);
  }
  return args.filter(
    (arg) => shared.has(arg) || turn.includes(GAME_SPEC_PACKAGE + '#' + arg)
  );
}
