import type { Relay } from '@libs/word-tiles-shared-ts/word-tiles-relay';
import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative, Phrase } from '@pkgs/ui-root-client-ts/semantic-content';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import { Show } from 'solid-js';
import { NO_BREAK_SPACE, WordTilesPreviewPanel } from './word-tiles-panels';
import type { WordTilesPreview } from './word-tiles-preview';

function HeldLine() {
  return <Narrative purpose="annotation">{NO_BREAK_SPACE}</Narrative>;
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
        <StackVertical gap="none">
          <WordTilesPreviewPanel
            preview={props.preview}
            testId="word-tiles-puzzle"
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
        </StackVertical>
      }
    >
      <StackVertical gap="none">
        <Narrative
          purpose="objective"
          update="urgent"
          dataSet={{ testid: 'word-tiles-puzzle-status' }}
        >
          <Phrase purpose="instruction" meaning="failure">
            {sentence(props.preview.message)}
          </Phrase>{' '}
          <VisuallyHidden>{t`Recall tiles to try another word. Your rack is kept.`}</VisuallyHidden>
        </Narrative>
        <HeldLine />
      </StackVertical>
    </Show>
  );
}

/** Returning to the library leaves the existing attempt intact. */
export function UnreadablePuzzle(props: { onReturnToLibrary: () => void }) {
  return (
    <StackVertical gap="sm" padding="lg" width="full" maxWidth="prose">
      <Alert severity="error">
        <Narrative purpose="instruction">{t`This puzzle cannot be opened.`}</Narrative>
        <Narrative purpose="body">{t`Choose another puzzle from the library. This attempt is kept.`}</Narrative>
        <Action label={t`Puzzle library`} run={props.onReturnToLibrary} />
      </Alert>
    </StackVertical>
  );
}

function relayPreview(run: Relay, points: number, target: number) {
  const score = run.total + points;
  if (run.moves.length === 2)
    return score >= target
      ? t`Play to finish with ${score} points.`
      : t`You'll finish ${target - score} points short. Try another play.`;
  return score >= target
    ? t`Target met. Play all three racks to finish.`
    : t`After play: ${score} points · ${target - score} to go`;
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
            {t`You need ${props.target - props.total} more points to reach ${props.target}.`}{' '}
            <VisuallyHidden>{t`Try adding tiles or using a bonus square.`}</VisuallyHidden>
          </Show>
        }
      >
        {(run) => <>{relayPreview(run(), props.total, props.target)}</>}
      </Show>
    </Narrative>
  );
}
