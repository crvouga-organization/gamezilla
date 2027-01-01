import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { WordProspect } from '@product/game-board-ui-client/letters';
import type { Relay } from '@product/word-tiles-shared/word-tiles-relay';

import { Show } from 'solid-js';
import { pointsText } from './word-tiles-counts';
import { WordTilesPreviewPanel } from './word-tiles-panels';
import type { WordTilesPreview } from './word-tiles-preview';

function HeldLine() {
  return <WordProspect state="waiting" />;
}

function sentence(message: string): string {
  return /[.!?…]$/.test(message) ? message : `${message}.`;
}

/**
 * Keep a refused placement and its correction together, distinct from its
 * score, on the status line under the board: it comes and goes with the
 * draft without moving the board.
 */
export function PuzzlePlacementFeedback(props: {
  preview: WordTilesPreview;
  hasPlacement: boolean;
  target: number;
  relay?: Relay | null;
}) {
  return (
    <Show
      when={props.hasPlacement && !props.preview.playable}
      fallback={
        <Section purpose="unit">
          <WordTilesPreviewPanel
            preview={props.preview}
            testId="word-tiles-puzzle"
            showPrompt
          />
          <Show
            when={
              props.hasPlacement &&
              props.preview.kind === 'score' &&
              props.preview
            }
            fallback={<HeldLine />}
          >
            {(score) => (
              <Projection
                relay={props.relay}
                target={props.target}
                total={score().total}
              />
            )}
          </Show>
        </Section>
      }
    >
      <Section purpose="unit">
        <Narrative
          purpose="objective"
          update="urgent"
          dataSet={{ testid: 'word-tiles-puzzle-status' }}
        >
          <Phrase purpose="instruction" meaning="failure">
            {sentence(props.preview.message)}
          </Phrase>{' '}
          <Supplement purpose="instruction">{t`Recall tiles to try another word. Your rack is kept.`}</Supplement>
        </Narrative>
        <HeldLine />
      </Section>
    </Show>
  );
}

/** Returning to the library leaves the existing attempt intact. */
export function UnreadablePuzzle(props: { onReturnToLibrary: () => void }) {
  return (
    <Section purpose="playNotice">
      <Alert severity="error">
        <Narrative purpose="instruction">{t`This puzzle cannot be opened.`}</Narrative>
        <Narrative purpose="body">{t`Choose another puzzle from the library. This attempt is kept.`}</Narrative>
        <Action
          purpose="primary"
          label={t`Puzzle library`}
          run={props.onReturnToLibrary}
        />
      </Alert>
    </Section>
  );
}

function relayPreview(run: Relay, points: number, target: number) {
  const score = run.total + points;
  if (run.moves.length === 2)
    return score >= target
      ? t`Play to finish with ${pointsText(score)}.`
      : t`You'll finish ${pointsText(target - score)} short. Try another play.`;
  return score >= target
    ? t`Target met. Play all three racks to finish.`
    : t`After play: ${pointsText(score)} · ${target - score} to go`;
}

function Projection(props: {
  relay: Relay | null | undefined;
  target: number;
  total: number;
}) {
  return (
    <Narrative
      purpose="guidance"
      update="event"
      dataSet={{ testid: 'word-tiles-puzzle-shortfall' }}
    >
      <Show
        when={props.relay}
        fallback={
          <Show
            when={props.total < props.target}
            fallback={t`This word reaches the ${props.target}-point target. Play it to finish.`}
          >
            {props.target - props.total === 1
              ? t`You need 1 more point to reach ${props.target}.`
              : t`You need ${props.target - props.total} more points to reach ${props.target}.`}{' '}
            <Supplement purpose="instruction">{t`Try adding tiles or using a bonus square.`}</Supplement>
          </Show>
        }
      >
        {(run) => <>{relayPreview(run(), props.total, props.target)}</>}
      </Show>
    </Narrative>
  );
}
