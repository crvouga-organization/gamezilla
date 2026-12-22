// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { committedGroupOf } from '@libs/scenario-catalog-harness-ts/catalog-files';
import type { ScenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { readReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { startPlayer } from './player-process';
import type { Replayed, RequestedReplay } from './replay-request';
import { readReplayed } from './replay-request';

const ENTRY = join(import.meta.dir, 'replay-player.ts');

function notPlayed(
  { key }: RequestedReplay,
  verdict: 'incompatible',
  detail: string
): Replayed {
  return { key, verdict, detail, text: `${verdict}: ${detail}`, outcome: null };
}

function targetOf({ replay }: RequestedReplay): string | null {
  try {
    return readReplay(replay).scenario.target;
  } catch {
    return null;
  }
}

async function playGroup(
  group: ScenarioGroup,
  replays: readonly RequestedReplay[],
  folder: string
): Promise<readonly Replayed[]> {
  const out = join(folder, `${group.name}.replayed.json`);
  const player = startPlayer({
    group,
    entry: ENTRY,
    folder,
    name: `replay-${group.name}`,
    request: { group: group.name, out, replays },
  });
  const code = await player.exited;
  if (code !== 0 || !existsSync(out))
    throw new Error(
      `the ${group.name} player ended with code ${String(code)}:\n${readFileSync(join(folder, `replay-${group.name}.log`), 'utf8').slice(-4_000)}`
    );
  return readReplayed(JSON.parse(readFileSync(out, 'utf8')));
}

export async function playReplays(
  requests: readonly RequestedReplay[],
  folder: string
): Promise<readonly Replayed[]> {
  const located = requests.map((request) => {
    const target = targetOf(request);
    return {
      request,
      target,
      group: target === null ? null : committedGroupOf(target),
    };
  });
  const lost = located.flatMap(({ request, target, group }) =>
    group === null
      ? [
          notPlayed(
            request,
            'incompatible',
            target === null
              ? 'this checkout cannot read the recording'
              : `this checkout has no target named ${target}`
          ),
        ]
      : []
  );
  const results = [...lost];
  for (const group of SCENARIO_GROUPS) {
    const own = located.flatMap((entry) =>
      entry.group === group ? [entry.request] : []
    );
    if (own.length > 0) results.push(...(await playGroup(group, own, folder)));
  }
  return results;
}
