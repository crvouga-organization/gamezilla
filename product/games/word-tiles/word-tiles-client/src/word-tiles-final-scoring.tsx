import { t } from '@lingui/core/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { finalScoring } from '@product/word-tiles-shared/word-tiles-play';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import { seatOf } from '@product/word-tiles-shared/word-tiles-ruleset';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { pointsText } from './word-tiles-counts';
import type { WordTilesDraft } from './word-tiles-draft';
import { playerName } from './word-tiles-panels';
import { ScoringReview } from './word-tiles-scoring-review';

export function completedReplay(draft: WordTilesDraft): boolean {
  return draft.props.completedReplay === true && !draft.props.interactive;
}

type Game = { position: WordTilesPosition; draft: WordTilesDraft };
type Settled = ReturnType<typeof finalScoring>[number] & { seat: number };

function viewerSeat(game: Game): number | null {
  return game.draft.props.hand === null
    ? null
    : seatOf(game.draft.props.orientation, game.position.seats);
}

function viewerFirst(
  scores: ReturnType<typeof finalScoring>,
  viewer: number | null
): readonly Settled[] {
  const rows = scores.map((score, seat) => ({ ...score, seat }));
  return [
    ...rows.filter((row) => row.seat === viewer),
    ...rows.filter((row) => row.seat !== viewer),
  ];
}

function settlement(score: Settled): string {
  const { before, total } = score;
  const points = Math.abs(score.adjustment);
  if (score.adjustment > 0)
    return t`${before} + ${points} from the other racks = ${pointsText(total)}`;
  if (score.adjustment < 0)
    return t`${before} − ${points} left on the rack = ${pointsText(total)}`;
  return pointsText(total);
}

function rule(position: WordTilesPosition): string {
  return position.ended === 'out'
    ? t`The player who emptied their rack takes the points left on every other rack.`
    : t`After six scoreless turns, each player loses the points left on their rack.`;
}

/**
 * How a finished game settled, the viewer's own line first: what each player
 * had scored, what their unplayed tiles added or cost, and the total.
 */
export function FinalScoring(props: { readonly game: Game }): JSX.Element {
  const rows = createMemo(() =>
    viewerFirst(
      finalScoring(props.game.position, props.game.draft.props.lastAction),
      viewerSeat(props.game)
    )
  );
  return (
    <Show
      when={
        props.game.position.ended !== null || completedReplay(props.game.draft)
      }
    >
      <Section purpose="playDetails">
        <Section purpose="scoreDetails">
          <Show when={rows().length}>
            <Narrative purpose="instruction">{t`Final scoring`}</Narrative>
            <Narrative purpose="metadata">
              {rule(props.game.position)}
            </Narrative>
            <For each={rows()}>
              {(row) => (
                <Narrative purpose="body">
                  {row.seat === viewerSeat(props.game)
                    ? t`You`
                    : playerName(props.game.draft.props.seats, row.seat)}
                  {' · '}
                  {settlement(row)}
                </Narrative>
              )}
            </For>
          </Show>
          <ScoringReview
            final={props.game.position}
            completedReplay={completedReplay(props.game.draft)}
            seats={props.game.draft.props.seats}
            playedMoves={props.game.draft.props.playedMoves}
            lexicon={props.game.draft.lexicon}
            testId={props.game.draft.props.testId}
          />
        </Section>
      </Section>
    </Show>
  );
}
