// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { present } from '@platform/assert-shared/present';
import { readReplay } from '@platform/deterministic-scenario-shared/replay';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import { committedGroupOf } from '@product/scenario-catalog-harness/catalog-files';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import { EXAMPLES, exampleGroupOf } from './example-group';
import { whyNoStack } from './plain-environment';
import { type PlayerStart, startPlayer } from './player-process';
import type { Replayed, RequestedReplay } from './replay-request';
import { readReplayed } from './replay-request';

const ENTRY = join(import.meta.dir, '../scripts/replay-player.ts');

type Place = { readonly group: ScenarioGroup; readonly fidelity: Fidelity };
type Placed = { readonly place: Place; readonly request: RequestedReplay };
type Located = Placed | { readonly place: null; readonly lost: Replayed };
type GroupOf = (target: string) => ScenarioGroup | null;

function located(request: RequestedReplay, groupOf: GroupOf): Located {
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
    const group = groupOf(target);
    if (group === null)
      return lost(
        'incompatible',
        `this checkout has no target named ${target}`
      );
    const fidelity = wanted ?? recorded;
    if (
      group.targets === EXAMPLES &&
      (recorded !== 'in-process' || fidelity !== 'in-process')
    )
      return lost('unsupported', 'application examples only replay in process');
    const obstacle = fidelity === 'localhost' ? whyNoStack() : null;
    return obstacle === null
      ? { place: { group, fidelity }, request }
      : lost('unsupported', obstacle);
  } catch {
    return lost('incompatible', 'this checkout cannot read the recording');
  }
}

async function playTogether(
  placed: readonly Placed[],
  folder: string
): Promise<readonly Replayed[]> {
  const { group, fidelity } = present(placed[0], 'a replay to play').place;
  const replays = placed.map(({ request }) => request);
  const name = `replay-${group.name}-${fidelity}`;
  const out = join(folder, `${name}.result.json`);
  const player = startPlayer({
    group,
    entry: ENTRY,
    folder,
    name,
    fidelity,
    request: { group, out, replays },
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
  folder: string,
  groupOf: GroupOf = (id) => exampleGroupOf(id) ?? committedGroupOf(id)
): Promise<readonly Replayed[]> {
  const all = requests.map((request) => located(request, groupOf));
  const results = all.flatMap((entry) =>
    entry.place === null ? [entry.lost] : []
  );
  const placed = Map.groupBy(
    all.flatMap((entry) => (entry.place === null ? [] : [entry])),
    ({ place: { group, fidelity } }) => `${fidelity} ${group.name}`
  );
  for (const together of placed.values())
    results.push(...(await playTogether(together, folder)));
  return results;
}

export function startSweep(options: Omit<PlayerStart, 'entry' | 'fidelity'>) {
  return startPlayer({
    ...options,
    entry: fileURLToPath(import.meta.resolve('../scripts/sweep-player.ts')),
  });
}
