import { scenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { Place, SearchEffort } from './detection-budget';
import { budgetFor } from './detection-budget';
import type {
  Answer,
  EditedPlayer,
  ProcessSurroundings,
} from './detection-process';
import { playEdited } from './detection-process';
import type { UneditedFailure } from './detection-report';
import type { Detection, Explored } from './detection-request';
import type { Mutant } from './mutant';
import { fileNameOf } from './mutant';
import { doubtAbout } from './replay-unedited';

export type PlacedMutant = {
  readonly mutant: Mutant;
  readonly places: readonly Place[];
};

export type SearchBounds = {
  readonly effort: SearchEffort;
  readonly sha: string;
  readonly folder: string;
};

type Obstacle = {
  readonly outcome: 'refused at start' | 'stalled';
  readonly why: string;
};

export type SearchedMutant = Explored & {
  readonly mutant: Mutant;
  readonly obstacle: Obstacle | null;
  readonly unrelated: string | null;
  readonly uneditedFailures: readonly UneditedFailure[];
};

export type Players = {
  readonly play: typeof playEdited;
  readonly doubtAbout: typeof doubtAbout;
};

type Search = {
  readonly bounds: SearchBounds;
  readonly surroundings: ProcessSurroundings;
  readonly players: Players;
};

const REAL_PLAYERS: Players = { play: playEdited, doubtAbout };
const MOST_UNEDITED_FAILURES = 8;

function together(
  earlier: SearchedMutant,
  { detection, ...explored }: Explored
): SearchedMutant {
  return {
    ...earlier,
    finished: earlier.finished && explored.finished,
    loaded: earlier.loaded || explored.loaded,
    scenarios: earlier.scenarios + explored.scenarios,
    ms: earlier.ms + explored.ms,
    explored: { ...earlier.explored, ...explored.explored },
    doubts: [...earlier.doubts, ...explored.doubts],
    detection:
      detection === null
        ? null
        : {
            ...detection,
            scenarios: earlier.scenarios + detection.scenarios,
            ms: earlier.ms + detection.ms,
          },
  };
}

function playerFor(
  { mutant, uneditedFailures }: SearchedMutant,
  place: Place,
  { effort, sha, folder }: SearchBounds,
  now: number
): EditedPlayer {
  const { id, file, find, replace } = mutant;
  return {
    group: scenarioGroup(place.group),
    folder,
    name: `${fileNameOf(mutant)}.${place.group}.${String(uneditedFailures.length)}`,
    request: {
      targets: [...place.targets],
      edit: { id, file, find, replace },
      known: uneditedFailures.map(({ fingerprint }) => fingerprint),
      budget: budgetFor(place, effort),
      sha,
      at: new Date(now).toISOString(),
    },
  };
}

function withoutItsEdit({ name, request, ...player }: EditedPlayer) {
  const { edit, budget } = request;
  return {
    ...player,
    name: `${name}.unedited`,
    request: {
      ...request,
      edit: { ...edit, replace: edit.find },
      budget: { ...budget, scenarios: 1 },
    },
  };
}

async function obstacleTo(
  player: EditedPlayer,
  { begun, why }: Extract<Answer, { end: 'stalled' }>,
  { surroundings, players }: Search
): Promise<Obstacle | null> {
  if (begun) return { outcome: 'stalled', why };
  const { end } = await players.play(withoutItsEdit(player), surroundings);
  if (end === 'stopped') return null;
  return { outcome: end === 'explored' ? 'refused at start' : 'stalled', why };
}

async function playOnce(
  before: SearchedMutant,
  place: Place,
  search: Search
): Promise<SearchedMutant> {
  const { bounds, surroundings, players } = search;
  const player = playerFor(before, place, bounds, surroundings.clock.now());
  const answer = await players.play(player, surroundings);
  if (answer.end === 'explored') return together(before, answer.explored);
  if (answer.end === 'stopped') return { ...before, finished: false };
  const obstacle = await obstacleTo(player, answer, search);
  return { ...before, obstacle, finished: obstacle !== null };
}

function failureOf({
  target,
  invariant,
  failure,
  fingerprint,
  message,
}: Detection): UneditedFailure {
  return { target, invariant, failure, fingerprint, message };
}

async function searchPlace(
  before: SearchedMutant,
  place: Place,
  search: Search
): Promise<SearchedMutant> {
  const { players, bounds } = search;
  let searched = before;
  let known = before.uneditedFailures;
  for (const _round of Array(MOST_UNEDITED_FAILURES).keys()) {
    searched = await playOnce(
      { ...before, uneditedFailures: known },
      place,
      search
    );
    const { mutant, detection } = searched;
    if (detection === null) return searched;
    const doubt = await players.doubtAbout(mutant, detection, bounds.folder);
    if (doubt === null) return searched;
    searched = { ...searched, unrelated: doubt.why };
    if (!doubt.happensAnyway) return searched;
    known = [...known, failureOf(detection)];
  }
  return searched;
}

export async function searchMutant(
  { mutant, places }: PlacedMutant,
  bounds: SearchBounds,
  surroundings: ProcessSurroundings,
  players: Players = REAL_PLAYERS
): Promise<SearchedMutant> {
  let searched: SearchedMutant = {
    mutant,
    detection: null,
    obstacle: null,
    unrelated: null,
    uneditedFailures: [],
    finished: true,
    loaded: false,
    scenarios: 0,
    ms: 0,
    explored: {},
    doubts: [],
  };
  for (const place of places) {
    searched = await searchPlace(searched, place, {
      bounds,
      surroundings,
      players,
    });
    const { detection, obstacle } = searched;
    if (detection !== null || obstacle !== null) break;
    if (surroundings.stopRequested()) break;
  }
  return searched;
}
