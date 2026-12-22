// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { committedGroupOf } from '@libs/scenario-catalog-harness-ts/catalog-files';
import type { ScenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { SCENARIO_GROUPS } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import { readReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { FIDELITIES } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { whyNoStack } from './plain-environment';
import { startPlayer } from './player-process';
import type { Replayed, RequestedReplay } from './replay-request';
import { readReplayed } from './replay-request';

const ENTRY = join(import.meta.dir, 'replay-player.ts');

type Place = { readonly group: ScenarioGroup; readonly fidelity: Fidelity };
type Located =
  | { readonly place: Place; readonly request: RequestedReplay }
  | { readonly place: null; readonly lost: Replayed };

function located(request: RequestedReplay): Located {
  const { key, replay, fidelity: wanted } = request;
  const lost = (
    verdict: 'incompatible' | 'unsupported',
    detail: string
  ): Located => ({
    place: null,
    lost: {
      key,
      verdict,
      detail,
      text: `${verdict}: ${detail}`,
      outcome: null,
    },
  });
  try {
    const { target, fidelity: recorded } = readReplay(replay).scenario;
    const group = committedGroupOf(target);
    if (group === null)
      return lost(
        'incompatible',
        `this checkout has no target named ${target}`
      );
    const fidelity = wanted ?? recorded;
    const obstacle = fidelity === 'localhost' ? whyNoStack() : null;
    return obstacle === null
      ? { place: { group, fidelity }, request }
      : lost('unsupported', obstacle);
  } catch {
    return lost('incompatible', 'this checkout cannot read the recording');
  }
}

async function playAt(
  { group, fidelity }: Place,
  replays: readonly RequestedReplay[],
  folder: string
): Promise<readonly Replayed[]> {
  if (replays.length === 0) return [];
  const name = `replay-${group.name}-${fidelity}`;
  const out = join(folder, `${name}.result.json`);
  const player = startPlayer({
    group,
    entry: ENTRY,
    folder,
    name,
    fidelity,
    request: { group: group.name, out, replays },
  });
  const code = await player.exited;
  if (code !== 0 || !existsSync(out))
    throw new Error(
      `the ${group.name} player ended with code ${String(code)}:\n${readFileSync(join(folder, `${name}.log`), 'utf8').slice(-4_000)}`
    );
  return readReplayed(JSON.parse(readFileSync(out, 'utf8')));
}

export async function playReplays(
  requests: readonly RequestedReplay[],
  folder: string
): Promise<readonly Replayed[]> {
  const all = requests.map(located);
  const results = all.flatMap((entry) =>
    entry.place === null ? [entry.lost] : []
  );
  for (const fidelity of FIDELITIES)
    for (const group of SCENARIO_GROUPS) {
      const own = all.flatMap((entry) =>
        entry.place !== null &&
        entry.place.group === group &&
        entry.place.fidelity === fidelity
          ? [entry.request]
          : []
      );
      results.push(...(await playAt({ group, fidelity }, own, folder)));
    }
  return results;
}
