import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { PUZZLE_MODES } from '@platform/turn-game-shared/puzzle-modes';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import { puzzleFeedHasNarrowingFilters } from '@product/game-puzzle-shared/puzzle-feed-config';
import {
  Preparation,
  PreparationStep,
} from '@product/game-ui-client/game-menu-screen';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Match, Show, Switch } from 'solid-js';
import type { PuzzleFeedSetupViewProps } from './puzzle-feed-play-screen-model';
import { PuzzleFeedSettingsView } from './puzzle-feed-settings-view';

function isEmptyForNoFailedAttempts(config: PuzzleFeedConfig): boolean {
  return config.historyFilter === 'failed' && config.themes.length === 0;
}

function ExhaustedBody(props: { config: PuzzleFeedConfig }): JSX.Element {
  return (
    <Switch
      fallback={
        <Trans>
          Nothing synced near this rating yet. Change the target rating to keep
          playing.
        </Trans>
      }
    >
      <Match when={isEmptyForNoFailedAttempts(props.config)}>
        <Phrase purpose="citation" testId="puzzle-feed-empty-pool-no-failed">
          <Trans>
            You have no failed puzzles yet. Puzzles you fail show here to try
            again.
          </Trans>
        </Phrase>
      </Match>
      <Match when={puzzleFeedHasNarrowingFilters(props.config)}>
        <Trans>
          You have played every puzzle that matches your history and theme
          filters. Include played puzzles or change the puzzle settings.
        </Trans>
      </Match>
    </Switch>
  );
}

function ExhaustedState(props: {
  readonly setup: Pick<
    PuzzleFeedSetupViewProps,
    'feed' | 'onIncludeAllPuzzles'
  >;
}): JSX.Element {
  return (
    <Empty
      scope="page"
      subject="search"
      title={<Trans>No puzzles match your feed</Trans>}
      body={<ExhaustedBody config={props.setup.feed.config} />}
      action={
        puzzleFeedHasNarrowingFilters(props.setup.feed.config)
          ? {
              label: <Trans>Include played puzzles</Trans>,
              onClick: props.setup.onIncludeAllPuzzles,
            }
          : undefined
      }
      dataSet={{ testid: 'puzzle-feed-empty-pool' }}
    />
  );
}

function StatusState(props: {
  readonly setup: PuzzleFeedSetupViewProps;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.setup.stage === 'offline'}>
        <Empty
          scope="page"
          subject="offline"
          title={<Trans>No saved puzzles in this feed</Trans>}
          body={
            <Trans>
              Puzzles download the first time you open the feed. Reconnect and
              they will appear here.
            </Trans>
          }
          dataSet={{ testid: 'puzzle-feed-offline' }}
        />
      </Match>
      <Match when={props.setup.stage === 'empty'}>
        <ExhaustedState setup={props.setup} />
      </Match>
    </Switch>
  );
}

function usePuzzleStart(setup: PuzzleFeedSetupViewProps) {
  const [requested, setRequested] = createSignal(false);
  createEffect(
    () => (requested() ? setup.stage : null),
    (stage) => {
      if (
        stage === null ||
        stage === 'waiting' ||
        stage === 'offline' ||
        stage === 'loading'
      )
        return;
      setRequested(false);
      if (stage === 'ready') setup.onStart();
    }
  );
  return {
    requested,
    cancel: () => setRequested(false),
    start: () => {
      if (setup.stage === 'offline') setRequested(true);
      else setup.onStart();
    },
  };
}

function StartButton(props: {
  readonly setup: Pick<PuzzleFeedSetupViewProps, 'stage' | 'allowanceLabel'>;
  readonly intent: ReturnType<typeof usePuzzleStart>;
}): JSX.Element {
  const label = usePuzzleModeLabel();
  return (
    <Section purpose="actions">
      <Show
        when={!props.intent.requested()}
        fallback={
          <>
            <Narrative purpose="guidance">
              <Trans>Waiting for connection</Trans>
            </Narrative>
            <Action
              purpose="alternative"
              task="cancel"
              label={<Trans>Cancel</Trans>}
              run={props.intent.cancel}
              dataSet={{ testid: 'puzzle-feed-cancel-start' }}
            />
          </>
        }
      >
        <Action
          purpose={props.setup.stage === 'empty' ? 'alternative' : 'primary'}
          scope="step"
          label={
            props.setup.stage === 'offline' ? (
              <Trans>Solve when online</Trans>
            ) : (
              label('puzzle-feed')
            )
          }
          task="play"
          pending={props.setup.stage === 'loading'}
          disabled={
            props.setup.stage !== 'ready' &&
            props.setup.stage !== 'offline' &&
            props.setup.stage !== 'limited'
          }
          run={props.intent.start}
          dataSet={{ testid: Handles.puzzleFeedStart }}
        />
      </Show>
      <Show when={props.setup.allowanceLabel.length > 0}>
        <Narrative
          purpose="guidance"
          meaning="inactive"
          testId="puzzle-feed-remaining-today"
        >
          {props.setup.allowanceLabel}
        </Narrative>
      </Show>
    </Section>
  );
}

function PuzzleChallengeChoices(
  props: Pick<PuzzleFeedSetupViewProps, 'onPuzzleChallenge'>
): JSX.Element {
  const label = usePuzzleModeLabel();
  return (
    <Show when={props.onPuzzleChallenge} keyed>
      {(open) =>
        PUZZLE_MODES.challenges.map((mode) => (
          <Action
            scope="item"
            purpose="alternative"
            label={label(mode)}
            run={() => open(mode)}
          />
        ))
      }
    </Show>
  );
}

function PuzzleFeedHelp(): JSX.Element {
  const { t } = useLingui();
  return (
    <Details
      purpose="help"
      title={t`Puzzle difficulty`}
      toggleTestId="puzzle-setup-help"
    >
      <Narrative purpose="body">
        <Trans>
          Automatic matches puzzles to your rating. Choose Custom to set a
          target rating.
        </Trans>
      </Narrative>
    </Details>
  );
}

/**
 * The puzzle feed's Setup screen: what the feed serves, why there may be
 * no puzzle to start (offline, the rated limit, an exhausted feed), and
 * the available ways to start solving. A watcher waits for the host.
 */
export function PuzzleFeedSetupView(
  props: PuzzleFeedSetupViewProps
): JSX.Element {
  const intent = usePuzzleStart(props);
  const label = usePuzzleModeLabel();
  return (
    <Section
      purpose="stage"
      dataSet={{ stage: props.stage }}
      testId={Handles.puzzleFeedSetup}
    >
      {props.probe}
      {props.notices}
      <Preparation
        activity="puzzle-feed"
        title={label('puzzle-feed')}
        help={<PuzzleFeedHelp />}
        next={
          <Show when={props.stage !== 'waiting'}>
            <PreparationStep task="practice">
              <StartButton setup={props} intent={intent} />
            </PreparationStep>
          </Show>
        }
      >
        <Show
          when={props.stage !== 'waiting'}
          fallback={
            <Empty
              scope="page"
              subject="time-control"
              title={<Trans>Waiting for the host</Trans>}
              body={<Trans>The host hasn't started a puzzle yet.</Trans>}
              dataSet={{ testid: 'puzzle-feed-waiting-for-host' }}
            />
          }
        >
          <Section purpose="directory">
            <Show when={!intent.requested()}>
              <PuzzleChallengeChoices
                onPuzzleChallenge={props.onPuzzleChallenge}
              />
            </Show>
            <StatusState setup={props} />

            <PuzzleFeedSettingsView feed={props.feed} />
            <Show when={!intent.requested()}>{props.daily}</Show>
          </Section>
        </Show>
      </Preparation>
    </Section>
  );
}
