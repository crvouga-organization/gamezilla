import { scenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';
import type { Place, SearchEffort } from './detection-budget';
import { budgetFor } from './detection-budget';
import type {
  Answer,
  EditedPlayer,
  ProcessSurroundings,
} from './detection-process';
import { playEdited } from './detection-process';
import type { Explored } from './detection-request';
import type { Mutant } from './mutant';

export type PlacedMutant = {
  readonly mutant: Mutant;
  readonly places: readonly Place[];
};

export type SearchBounds = {
  readonly effort: SearchEffort;
  readonly sha: string;
  readonly folder: string;
};

export type Obstacle = {
  readonly outcome: 'refused at start' | 'stalled';
  readonly why: string;
};

export type SearchedMutant = Explored & {
  readonly mutant: Mutant;
  readonly obstacle: Obstacle | null;
};

function together(
  earlier: SearchedMutant,
  { detection, ...explored }: Explored
): SearchedMutant {
  return {
    mutant: earlier.mutant,
    obstacle: null,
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

export function fileNameOf({ id }: Mutant): string {
  return id.replaceAll('/', '.');
}

function playerFor(
  mutant: Mutant,
  place: Place,
  { effort, sha, folder }: SearchBounds,
  now: number
): EditedPlayer {
  const { id, file, find, replace } = mutant;
  return {
    group: scenarioGroup(place.group),
    folder,
    name: `${fileNameOf(mutant)}.${place.group}`,
    request: {
      targets: [...place.targets],
      edit: { id, file, find, replace },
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
  surroundings: ProcessSurroundings
): Promise<Obstacle | null> {
  if (begun) return { outcome: 'stalled', why };
  const { end } = await playEdited(withoutItsEdit(player), surroundings);
  if (end === 'stopped') return null;
  return { outcome: end === 'explored' ? 'refused at start' : 'stalled', why };
}

export async function searchMutant(
  { mutant, places }: PlacedMutant,
  bounds: SearchBounds,
  surroundings: ProcessSurroundings
): Promise<SearchedMutant> {
  let searched: SearchedMutant = {
    mutant,
    detection: null,
    obstacle: null,
    finished: true,
    loaded: false,
    scenarios: 0,
    ms: 0,
    explored: {},
    doubts: [],
  };
  for (const place of places) {
    const player = playerFor(mutant, place, bounds, surroundings.clock.now());
    const answer = await playEdited(player, surroundings);
    if (answer.end === 'stopped') return { ...searched, finished: false };
    if (answer.end === 'stalled') {
      const obstacle = await obstacleTo(player, answer, surroundings);
      return { ...searched, obstacle, finished: obstacle !== null };
    }
    searched = together(searched, answer.explored);
    if (searched.detection !== null) break;
  }
  return searched;
}
