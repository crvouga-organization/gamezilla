import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { GameCommand } from '@product/game-ui-client/game-command';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';

import type { JSX } from '@solidjs/web';
import { createSignal, merge, Show } from 'solid-js';
import { clockLabel } from './clock-choice';
import {
  FrameAgreedSections,
  FramePrimaryOption,
  primaryRuleOption,
} from './game-frame-agreed-view';
import { ruleChange } from './game-frame-options';
import type { FrameSetup } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { ownSeat } from './own-side-choice';
import { BotTable } from './play-bots-setup-view';

function EntryCommands(props: {
  readonly level: BotDifficulty | undefined;
  readonly session: FramePlaceProps;
}): JSX.Element {
  return (
    <GameCommand
      intent="start"
      label={<Trans>Start game</Trans>}
      disabled={
        !props.session.quickStart && props.session.connection === 'needed'
      }
      run={() => props.session.onStartBots(props.level)}
      dataSet={{ testid: 'game-session-start' }}
    />
  );
}

export function entryConnection(session: FramePlaceProps) {
  return session.connection === 'needed' &&
    session.quickStart &&
    session.canCreate
    ? 'offline-local'
    : session.connection;
}

function settingsSummary({ options, seats }: FrameSetup) {
  if (!options?.clock) return undefined;
  const { minutes, increment, fixedSeats } = options.clock;
  const side = fixedSeats ? undefined : ownSeat(seats)?.sideLabel;
  const labels = options.groups.flatMap((group) => {
    if (group.id === 'arena') return [];
    if (group.custom) {
      const change = ruleChange(group, options.position);
      return change ? [change] : [];
    }
    const value = group.read(options.position);
    if (group.kind === 'count') return [t`${group.label()} ${value}`];
    const selected = group.options.find((choice) => choice.value === value);
    return selected ? [selected.label(options.position)] : [];
  });
  return [
    ...(side ? [side] : []),
    clockLabel(minutes, increment),
    ...labels,
  ].join(' · ');
}

function BotEntryOptions(props: {
  readonly session: FramePlaceProps;
  readonly setup: NonNullable<FramePlaceProps['setup']>;
}): JSX.Element {
  const arena = () => primaryRuleOption(props.setup.options)?.id === 'arena';
  const settings = () => (
    <FrameAgreedSections
      options={props.setup.options}
      excludeOptionId={arena() ? 'arena' : undefined}
      unlistedSeats={props.setup.seats}
      onChoose={props.session.onChoose}
    />
  );
  return (
    <>
      <BotTable
        session={merge(props.session, {
          get setup() {
            return props.setup;
          },
        })}
      />
      <Show when={arena()}>
        <FramePrimaryOption
          options={props.setup.options}
          onChoose={props.session.onChoose}
        />
      </Show>
      <Show when={props.setup.options?.clock} fallback={settings()}>
        <Details
          purpose="alternatives"
          title={t`Game settings`}
          toggleTestId="play-bots-settings"
          summary={settingsSummary(props.setup)}
        >
          {settings()}
        </Details>
      </Show>
    </>
  );
}

export function useBotSettings(props: { readonly session: FramePlaceProps }) {
  const [level, setLevel] = createSignal<BotDifficulty>('easy');
  const levels = () => props.session.entry?.levels ?? [];
  const selected = () => (levels().includes(level()) ? level() : levels()[0]);
  const fallback = () => (
    <Show when={levels().length > 1 && selected()}>
      {(value) => (
        <Choice
          purpose="preference"
          dataSet={{ testid: 'play-bots-difficulty' }}
          accessibleName={t`Difficulty`}
          value={value()}
          change={setLevel}
          options={levels().map((key) => ({
            key,
            testid: `play-bots-difficulty-${key}`,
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
