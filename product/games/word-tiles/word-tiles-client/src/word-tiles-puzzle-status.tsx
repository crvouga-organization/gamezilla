import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';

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
  readonly shellOffersWayOn?: boolean | undefined;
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
        <Show when={props.shellOffersWayOn !== true}>
          <Action
            purpose="primary"
            scope="step"
            label={t`Puzzle library`}
            run={props.onReturnToLibrary}
          />
        </Show>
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
  const alert = () => (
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
          <Section purpose="navigation">
            <Action
              purpose="alternative"
              label={t`Retry word list`}
              run={() => props.onRetryLexicon()}
            />
          </Section>
        </Show>
      </Alert>
    </Show>
  );
  return (
    <Show
      when={props.lexicon.status === 'loading'}
      fallback={
        <Alerts scope="prerequisite" lifetime="condition">
          {alert()}
        </Alerts>
      }
    >
      <Alerts scope="play" lifetime="condition">
        {alert()}
      </Alerts>
    </Show>
  );
}
