import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';

import type { JSX } from '@solidjs/web';
import { createSignal, merge, Show } from 'solid-js';
import {
  FrameAgreedSections,
  FramePrimaryOption,
  primaryRuleOption,
} from './game-frame-agreed-view';
import type { FramePlaceProps } from './game-session-screen-view';
import { BotTable } from './play-bots-setup-view';

function EntryCommands(props: {
  readonly level: BotDifficulty | undefined;
  readonly session: FramePlaceProps;
}): JSX.Element {
  return (
    <>
      <GameCommand
        intent="start"
        label={<Trans>Start game</Trans>}
        disabled={
          !props.session.quickStart &&
          (!props.session.previewComplete ||
            props.session.connection === 'needed')
        }
        run={() => props.session.onStartBots(props.level)}
        dataSet={{ testid: 'game-session-start' }}
      />
      <Show when={!props.session.quickStart}>
        <GameCommand
          intent="randomize"
          label={<Trans>Random setup</Trans>}
          run={props.session.onRandomSetup}
          dataSet={{ testid: 'game-session-setup-random' }}
        />
      </Show>
    </>
  );
}

export function entryConnection(session: FramePlaceProps) {
  return session.connection === 'needed' &&
    session.quickStart &&
    session.canCreate
    ? 'offline-local'
    : session.connection;
}

function BotEntryOptions(props: {
  readonly session: FramePlaceProps;
  readonly setup: NonNullable<FramePlaceProps['setup']>;
}): JSX.Element {
  const promoted = () =>
    props.session.quickStart ? primaryRuleOption(props.setup.options) : null;
  return (
    <>
      <Show when={props.session.quickStart}>
        <FramePrimaryOption
          options={props.setup.options}
          onChoose={props.session.onChoose}
        />
      </Show>
      <BotTable
        session={merge(props.session, {
          get setup() {
            return props.setup;
          },
        })}
      />
      <FrameAgreedSections
        options={props.setup.options}
        excludeOptionId={promoted()?.id}
        onChoose={props.session.onChoose}
      />
    </>
  );
}

export function useBotSettings(props: { readonly session: FramePlaceProps }) {
  const [level, setLevel] = createSignal<BotDifficulty>('medium');
  const levels = () => props.session.entry?.levels ?? [];
  const selected = () => (levels().includes(level()) ? level() : levels()[0]);
  const fallback = () => (
    <Show when={selected()}>
      {(value) => (
        <Choice
          purpose="preference"
          label={<Trans>Difficulty</Trans>}
          value={value()}
          change={setLevel}
          options={levels().map((key) => ({
            key,
            label:
              key === 'easy' ? t`Easy` : key === 'medium' ? t`Medium` : t`Hard`,
          }))}
        />
      )}
    </Show>
  );
  const difficulty = () => (
    <Show when={props.session.setup} fallback={fallback()}>
      {(setup) => <BotEntryOptions session={props.session} setup={setup()} />}
    </Show>
  );
  const commands = () => (
    <EntryCommands
      session={props.session}
      level={props.session.setup ? undefined : selected()}
    />
  );
  return {
    difficulty,
    commands: () => (
      <PreparationStep task="practice">{commands()}</PreparationStep>
    ),
  };
}
