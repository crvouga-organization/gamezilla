import type {
  PuzzleGameLogEntry,
  PuzzleStats,
} from '@libs/game-puzzle-shared-ts/stats';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import type { PracticeQueue } from './puzzle-practice-schedule';
import {
  PuzzleStatsLogView,
  PuzzleStatsSummaryView,
  PuzzleStatsTrendView,
} from './puzzle-stats-place-views';
import type { PuzzleStatsPlace, PuzzleStatsStage } from './puzzle-stats-places';

export type PuzzleStatsScreenViewProps = {
  /** Whether the player's history is known (`puzzleStatsStageOf`). */
  readonly stage: PuzzleStatsStage;
  /** The small screen shown, one the stage allows. */
  readonly place: PuzzleStatsPlace;
  readonly onOpen: (place: PuzzleStatsPlace) => void;
  /** Totals, rating and its series; read only once `ready`. */
  readonly stats: PuzzleStats;
  /** Latest miss practiced per puzzle on this device, when practice is available. */
  readonly queue?: PracticeQueue | undefined;
  readonly practiced?: ReadonlyMap<string, string> | undefined;
  readonly saved?: ReadonlyMap<string, PuzzleGameLogEntry> | undefined;
  /** Every played puzzle, newest first. */
  readonly gameLog: readonly PuzzleGameLogEntry[];
  readonly onSelectEntry: (entry: PuzzleGameLogEntry) => void;
  /** The host's bar already names each screen, so the bodies do not repeat their titles. */
  readonly titled?: boolean | undefined;
  /** The host already scrolls and pads the page. */
  readonly nested?: boolean | undefined;
};

/**
 * Puzzle stats, presentational: one small screen at a time, chosen by the
 * place machine (`puzzle-stats-places`). `summary` has the rating, played,
 * solved and accuracy together, with rows on to `trend` (the rating over
 * time) and `log` (every puzzle played, each opening its review, the
 * space's own screen) and `revisit` (latest unsuccessful attempts). While the history is unknown the summary shows one
 * activity indicator.
 */
export function PuzzleStatsScreenView(
  props: PuzzleStatsScreenViewProps
): JSX.Element {
  return (
    <Switch>
      <Match when={props.place.screen === 'summary'}>
        <PuzzleStatsSummaryView
          stage={props.stage}
          place={props.place}
          onOpen={props.onOpen}
          stats={props.stats}
          saved={props.saved}
          queue={props.queue}
          practiced={props.practiced}
          gameLog={props.gameLog}
          onSelectEntry={props.onSelectEntry}
          titled={props.titled}
          nested={props.nested}
        />
      </Match>
      <Match when={props.place.screen === 'trend'}>
        <PuzzleStatsTrendView
          stage={props.stage}
          place={props.place}
          onOpen={props.onOpen}
          stats={props.stats}
          saved={props.saved}
          queue={props.queue}
          practiced={props.practiced}
          gameLog={props.gameLog}
          onSelectEntry={props.onSelectEntry}
          titled={props.titled}
          nested={props.nested}
        />
      </Match>
      <Match
        when={
          props.place.screen === 'log' ||
          props.place.screen === 'revisit' ||
          props.place.screen === 'saved'
        }
      >
        <PuzzleStatsLogView
          stage={props.stage}
          place={props.place}
          onOpen={props.onOpen}
          stats={props.stats}
          saved={props.saved}
          queue={props.queue}
          practiced={props.practiced}
          gameLog={props.gameLog}
          onSelectEntry={props.onSelectEntry}
          titled={props.titled}
          nested={props.nested}
        />
      </Match>
    </Switch>
  );
}
