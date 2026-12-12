import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Alert, Alerts } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';

import { useThemeLayout } from '@pkgs/ui-root-client-ts/theme-context';

import { Show } from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';

/**
 * The target and completion above the board; a word list still loading or
 * that would not load is explained alongside its retry action.
 */
export function WordTilesPuzzleStatus(props: {
  readonly target: number;
  readonly score: number | null;
  readonly complete: boolean;
  readonly disabled: boolean;
  readonly lexicon: LexiconState;
  readonly onRetryLexicon: () => void;
  readonly onReturnToLibrary: () => void;
}) {
  return (
    <>
      <Narrative
        purpose="conclusion"
        dataSet={{ testid: 'word-tiles-puzzle-target' }}
      >
        {t`Score at least ${props.target} points in one move.`}
      </Narrative>
      <Show when={props.score !== null}>
        <Narrative
          purpose="objective"
          update="event"
          dataSet={{ testid: 'word-tiles-puzzle-score' }}
        >
          {t`Your last move scored ${props.score ?? 0} of ${props.target}.`}
        </Narrative>
      </Show>
      <Show when={props.complete}>
        <Narrative
          purpose="conclusion"
          update="event"
          dataSet={{ testid: 'word-tiles-puzzle-complete' }}
        >
          {t`Target reached. Puzzle solved!`}
        </Narrative>
        <Action
          scope="step"
          label={t`Puzzle library`}
          run={props.onReturnToLibrary}
        />
      </Show>
      <Show when={props.disabled && !props.complete}>
        <Narrative
          purpose="objective"
          update="event"
        >{t`This attempt is read-only. Placement is unavailable.`}</Narrative>
      </Show>
      <PuzzleLexiconNotice
        hidden={props.complete || props.lexicon.status === 'ready'}
        lexicon={props.lexicon}
        onRetryLexicon={props.onRetryLexicon}
      />
    </>
  );
}

export function PuzzleLexiconNotice(props: {
  readonly hidden: boolean;
  readonly lexicon: LexiconState;
  readonly onRetryLexicon: () => void;
}) {
  const layout = useThemeLayout();
  const notice = () => (
    <Show when={!props.hidden}>
      <Alert
        severity={props.lexicon.status === 'unavailable' ? 'warning' : 'info'}
      >
        <Narrative purpose="body" update="event">
          {props.lexicon.status === 'loading'
            ? t`Loading the word list. Your tiles are kept.`
            : t`The word list could not load. Your tiles are kept. Retry to check and play your word.`}
        </Narrative>
        <Show when={props.lexicon.status === 'unavailable'}>
          <StackHorizontal gap="sm">
            <Action
              label={t`Retry word list`}
              run={() => props.onRetryLexicon()}
            />
          </StackHorizontal>
        </Show>
      </Alert>
    </Show>
  );
  return (
    <Show
      when={layout.breakpoint() === 'mobile'}
      fallback={
        <Alerts scope="page" lifetime="condition">
          {notice()}
        </Alerts>
      }
    >
      {notice()}
    </Show>
  );
}
