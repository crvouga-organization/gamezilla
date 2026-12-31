import { present } from '@platform/assert-shared/present';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { matchChoiceOf } from '@product/game-matchmaking-shared/match-choice';
import {
  ADJUSTABLE_CLOCKS,
  type ClockSpeed,
  MULTIPLAYER_SPEEDS,
  TIME_CONTROLS,
} from '@product/game-matchmaking-shared/time-control';

export type MatchControlEntry = {
  readonly id: string;
  readonly namespace: string;
  readonly clockChoices?: boolean;
  readonly customIncrement?: boolean;
  readonly presetIds?: readonly string[];
};

export type OfferedMatchControl = {
  readonly control: string;
  readonly gameId: string;
  readonly speed: ClockSpeed | undefined;
};

export type MatchControlCatalog = {
  readonly gameIdForControl: (control: string | null) => string | null;
  readonly offeredGameIdForControl: (control: string | null) => string | null;
  readonly speedForControl: (control: string | null) => ClockSpeed | undefined;
  readonly offeredControls: readonly OfferedMatchControl[];
};

export type LazyMatchRulesSource = {
  readonly catalog: MatchControlCatalog;
  readonly loadRules: () => Promise<TurnGames>;
};

function choiceIdsForEntry(entry: MatchControlEntry): readonly string[] {
  if (entry.clockChoices !== true) {
    return [`${entry.namespace}play`];
  }
  const clocks =
    entry.customIncrement === true ? ADJUSTABLE_CLOCKS : TIME_CONTROLS;
  return [
    ...clocks.map((clock) => entry.namespace + clock.id),
    ...(entry.presetIds ?? []).map((preset) => entry.namespace + preset),
  ];
}

function namespaceOf(control: string): string {
  return control.includes('/') ? `${control.split('/')[0]}/` : '';
}

export function createMatchControlCatalog(
  entries: readonly MatchControlEntry[]
): MatchControlCatalog {
  const byNamespace = new Map<string, string>();
  const offeredGameByControl = new Map<string, string>();
  const speedByControl = new Map<string, ClockSpeed>();
  const offeredControls: OfferedMatchControl[] = [];

  for (const entry of entries) {
    byNamespace.set(entry.namespace, entry.id);
    for (const id of choiceIdsForEntry(entry)) {
      const choice = present(matchChoiceOf(id), 'matchChoiceOf(id)');
      offeredGameByControl.set(choice.id, entry.id);
      const suffix = choice.ratingPool.split(':').at(-1);
      const speed = MULTIPLAYER_SPEEDS.find((value) => value === suffix);
      if (speed !== undefined) speedByControl.set(choice.id, speed);
      offeredControls.push({ control: choice.id, gameId: entry.id, speed });
    }
  }

  return {
    gameIdForControl: (control) => {
      if (control === null || control.length === 0) return null;
      return byNamespace.get(namespaceOf(control)) ?? null;
    },
    offeredGameIdForControl: (control) => {
      if (control === null || control.length === 0) return null;
      return offeredGameByControl.get(control) ?? null;
    },
    speedForControl: (control) => {
      if (control === null || control.length === 0) return undefined;
      return speedByControl.get(control);
    },
    offeredControls,
  };
}
