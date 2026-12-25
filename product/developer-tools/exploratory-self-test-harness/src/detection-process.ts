// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock, Timers } from '@platform/clock-shared/types';
import {
  readJsonFile,
  readJsonIfPresent,
} from '@product/exploratory-testing-harness/json-files';
import type { ScenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';
import type { Player } from '@product/scenario-player-harness/player-process';
import { startPlayer } from '@product/scenario-player-harness/player-process';
import * as z from 'zod';
import type { DetectionRequest, Explored } from './detection-request';
import { readExplored } from './detection-request';

export type EditedPlayer = {
  readonly group: ScenarioGroup;
  readonly request: Omit<DetectionRequest, 'group' | 'out' | 'beat'>;
  readonly folder: string;
  readonly name: string;
};

export type ProcessSurroundings = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly stopRequested: () => boolean;
};

export type Answer =
  | { readonly end: 'explored'; readonly explored: Explored }
  | { readonly end: 'stalled'; readonly why: string; readonly begun: boolean }
  | { readonly end: 'stopped' };

const ENTRY = join(import.meta.dir, 'detection-player.ts');
const INSTALL_EDIT =
  'product/developer-tools/exploratory-self-test-harness/src/install-edit.ts';
const WATCH_EVERY_MS = 500;
const LOADING_LIMIT_MS = 180_000;
const SILENT_LIMIT_MS = 45_000;
const REASON_SHOWN = 1_500;
const ERROR_LINE = /^\s*(?:error|\w*(?:Error|Exception)): /gm;

const BEAT = z.object({ at: z.number(), target: z.string() });
type Beat = z.infer<typeof BEAT>;

function lastBeat(path: string): Beat | null {
  const beat = readJsonIfPresent(path);
  return beat === null ? null : BEAT.parse(beat);
}

function whatIsSilent(
  beat: Beat | null,
  startedAt: number,
  now: number
): string | null {
  if (beat === null)
    return now - startedAt < LOADING_LIMIT_MS
      ? null
      : 'the targets did not finish loading';
  return now - beat.at < SILENT_LIMIT_MS
    ? null
    : `a scenario of ${beat.target} never came to an end`;
}

type End = { readonly code: number; readonly silent: string | null };

async function endOf(
  player: Player,
  beatFile: string,
  { clock, timers, stopRequested }: ProcessSurroundings
): Promise<End> {
  const startedAt = clock.now();
  const watch: { silent: string | null } = { silent: null };
  const guard = timers.setInterval(() => {
    watch.silent ??= whatIsSilent(lastBeat(beatFile), startedAt, clock.now());
    if (watch.silent !== null || stopRequested()) player.signal('SIGKILL');
  }, WATCH_EVERY_MS);
  try {
    const code = await player.exited;
    return { code, silent: watch.silent };
  } finally {
    timers.clearInterval(guard);
  }
}

function reasonIn(log: string): string {
  const text = Bun.stripANSI(log);
  const at = [...text.matchAll(ERROR_LINE)].at(-1)?.index ?? -REASON_SHOWN;
  return text.slice(at).trimStart().slice(0, REASON_SHOWN);
}

export async function playEdited(
  { group, request, folder, name }: EditedPlayer,
  surroundings: ProcessSurroundings
): Promise<Answer> {
  const out = join(folder, `${name}.result.json`);
  const beat = join(folder, `${name}.beat.json`);
  const player = startPlayer({
    group: { ...group, preloads: [INSTALL_EDIT, ...group.preloads] },
    entry: ENTRY,
    request: { ...request, group, out, beat },
    folder,
    name,
  });
  const { code, silent } = await endOf(player, beat, surroundings);
  if (code === 0 && existsSync(out))
    return { end: 'explored', explored: readExplored(readJsonFile(out)) };
  if (surroundings.stopRequested()) return { end: 'stopped' };
  const log = readFileSync(join(folder, `${name}.log`), 'utf8');
  return {
    end: 'stalled',
    begun: existsSync(beat),
    why:
      silent ?? `the player ended with code ${String(code)}: ${reasonIn(log)}`,
  };
}
