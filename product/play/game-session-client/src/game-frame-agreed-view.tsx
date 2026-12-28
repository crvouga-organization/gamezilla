import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import { GameCommand } from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import { CLOCK_PRESETS, clockLabel } from './clock-choice';
import { ClockTimeFields, validClock } from './clock-time-fields';
import { createFrameChoices, type FrameChoices } from './game-frame-choice';
import { GameFrameOptions } from './game-frame-options';
import type { FrameOptions, FrameSetupSeat } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps;

export function primaryRuleOption(
  options: FrameOptions | null
): GameOptionGroup<JSX.Element> | null {
  if (options === null) return null;
  return (
    options.groups.find(
      (group) => group.kind === 'choice' && group.id === 'arena'
    ) ??
    options.groups.find((group) => group.kind === 'choice') ??
    null
  );
}

/** The game's primary pre-setup choice (such as map/arena or variant), inline before setup. */
export function FramePrimaryOption(props: {
  readonly options: FrameOptions | null;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  const promoted = () => {
    const primary = primaryRuleOption(props.options);
    return props.options && primary
      ? { options: props.options, primary }
      : null;
  };
  return (
    <Show when={promoted()}>
      {(entry) => (
        <GameFrameOptions
          options={[entry().primary]}
          position={entry().options.position}
          editable={entry().options.editable}
          apply={(choice) => props.onChoose({ operation: 'rules', choice })}
        />
      )}
    </Show>
  );
}

function FrameOptionsSection(props: {
  readonly groups: readonly GameOptionGroup<JSX.Element>[];
  readonly position: string;
  readonly editable: boolean;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <Section purpose="form" testId="game-session-setup-options">
      <Show when={!props.editable}>
        <Narrative purpose="metadata">
          <Trans>The host chooses these.</Trans>
        </Narrative>
      </Show>
      <GameFrameOptions
        options={props.groups}
        position={props.position}
        editable={props.editable}
        apply={(choice) => props.onChoose({ operation: 'rules', choice })}
      />
    </Section>
  );
}

type FrameClock = NonNullable<FrameOptions['clock']>;

type ClockMode = 'untimed' | 'timed' | (string & {});

function clockMode(clock: FrameClock, custom: boolean): ClockMode {
  if (clock.minutes === 0) return 'untimed';
  if (custom) return 'timed';
  return (
    CLOCK_PRESETS.find(
      (preset) =>
        preset.minutes === clock.minutes && preset.increment === clock.increment
    )?.key ?? 'timed'
  );
}

function isClockMode(choice: string): boolean {
  return (
    choice === 'untimed' ||
    choice === 'timed' ||
    CLOCK_PRESETS.some(({ key }) => key === choice)
  );
}

function ClockModeSection(props: {
  readonly mode: ClockMode;
  readonly change: (mode: ClockMode) => void;
}): JSX.Element {
  return (
    <SetupChoice<ClockMode>
      label={t`Time control`}
      dataSet={{ testid: 'game-session-time' }}
      value={props.mode}
      options={[
        { key: 'untimed', label: t`Untimed`, testid: 'game-session-untimed' },
        ...CLOCK_PRESETS.filter((preset) => preset.minutes > 0).map(
          ({ key, minutes, increment }) => ({
            key,
            label: clockLabel(minutes, increment),
            testid: `game-session-time-${key}`,
          })
        ),
        { key: 'timed', label: t`Custom`, testid: 'game-session-timed' },
      ]}
      change={(mode) => {
        if (mode !== props.mode) props.change(mode);
      }}
    />
  );
}

type SidesProps = {
  readonly seats: readonly FrameSetupSeat[];
  readonly choices: FrameChoices;
  readonly onChoose: Props['onChoose'];
};

function PlayAs(props: SidesProps & { readonly side: GameSide }): JSX.Element {
  const shown = () =>
    props.seats.find(({ side }) => side === props.choices.pending())?.side ??
    props.side;
  return (
    <SetupChoice<GameSide>
      label={t`Play as`}
      dataSet={{ testid: 'game-session-play-as' }}
      value={shown()}
      options={props.seats.map(({ side, sideLabel }) => ({
        key: side,
        label: sideLabel,
        testid: `game-session-play-as-${side}`,
      }))}
      change={(side) =>
        props.choices.choose(side, () =>
          props.onChoose({ operation: 'take', side })
        )
      }
    />
  );
}

function SwapSides(props: SidesProps): JSX.Element {
  const holders = () =>
    new Set(props.seats.map(({ holder }) => JSON.stringify(holder)));
  return (
    <Show when={holders().size > 1}>
      <Section purpose="quickActions">
        <GameCommand
          intent="swap-sides"
          label={<Trans>Swap sides</Trans>}
          acknowledgement={t`Sides swapped`}
          disabled={props.choices.pending() !== null}
          run={() => props.onChoose({ operation: 'swap' })}
          dataSet={{ testid: 'game-session-swap' }}
        />
      </Section>
    </Show>
  );
}

/** The side the host plays; a host without a seat can only swap the others. */
export function SidesSection(props: SidesProps): JSX.Element {
  const own = () => props.seats.find((seat) => seat.own)?.side;
  return (
    <Show when={!props.seats.some((seat) => seat.reserved)}>
      <Show when={own()} fallback={<SwapSides {...props} />}>
        {(side) => <PlayAs {...props} side={side()} />}
      </Show>
    </Show>
  );
}

function useClockEditing(props: {
  readonly clock: FrameClock;
  readonly onChoose: Props['onChoose'];
}) {
  const [minutes, setMinutes] = createSignal(
    untrack(() => String(props.clock.minutes || 5))
  );
  const [increment, setIncrement] = createSignal(
    untrack(() => String(props.clock.increment))
  );
  const choices = createFrameChoices();
  const edited = (): boolean =>
    props.clock.minutes > 0 &&
    validClock(minutes(), increment()) &&
    (Number(minutes()) !== props.clock.minutes ||
      Number(increment()) !== props.clock.increment);
  const [custom, setCustom] = createSignal(false);
  const mode = (): ClockMode => {
    const sent = choices.pending();
    return sent !== null && isClockMode(sent)
      ? sent
      : clockMode(props.clock, custom());
  };
  const show = (clock: { minutes: number; increment: number }) => {
    setMinutes(String(clock.minutes || 5));
    setIncrement(String(clock.increment));
  };
  const send = async (next: ClockMode): Promise<void> => {
    const preset = CLOCK_PRESETS.find((each) => each.key === next);
    setCustom(next === 'timed');
    if (preset) show(preset);
    else if (next === 'timed' || !validClock(minutes(), increment()))
      show(props.clock);
    if (next === 'timed' && props.clock.minutes > 0) return;
    await props.onChoose(
      next === 'untimed'
        ? { operation: 'untimed' }
        : {
            operation: 'clock',
            minutes: preset?.minutes ?? 5,
            increment: preset?.increment ?? 0,
          }
    );
  };
  const save = (): void => {
    if (!edited()) return;
    const clock = {
      minutes: Number(minutes()),
      increment: Number(increment()),
    };
    choices.choose(`save ${clock.minutes}+${clock.increment}`, () =>
      props.onChoose({ operation: 'clock', ...clock })
    );
  };
  return {
    minutes,
    setMinutes,
    increment,
    setIncrement,
    choices,
    mode,
    change: (next: ClockMode) => choices.choose(next, () => send(next)),
    save,
  };
}

function FrameClockSection(props: {
  readonly clock: FrameClock;
  readonly seats: readonly FrameSetupSeat[];
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  const edit = useClockEditing(props);
  return (
    <Section purpose="form" testId="game-session-setup-clock">
      <ClockModeSection mode={edit.mode()} change={edit.change} />
      <Show when={edit.mode() === 'timed'}>
        <ClockTimeFields
          minutes={edit.minutes()}
          increment={edit.increment()}
          onMinutes={edit.setMinutes}
          onIncrement={edit.setIncrement}
          onSave={edit.save}
        />
      </Show>
      <SidesSection
        seats={props.seats}
        choices={edit.choices}
        onChoose={props.onChoose}
      />
    </Section>
  );
}

/** The clock, the viewer's side and the game's options, inline on Setup. */
export function FrameAgreedSections(props: {
  readonly options: FrameOptions | null;
  readonly seats: readonly FrameSetupSeat[];
  readonly excludeOptionId?: string | undefined;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  const groups = (): readonly GameOptionGroup<JSX.Element>[] => {
    const all = props.options?.groups ?? [];
    return props.excludeOptionId === undefined
      ? all
      : all.filter((group) => group.id !== props.excludeOptionId);
  };
  return (
    <>
      <Show when={props.options?.clock}>
        {(clock) => (
          <FrameClockSection
            clock={clock()}
            seats={props.seats}
            onChoose={props.onChoose}
          />
        )}
      </Show>
      <Show when={groups().length > 0 ? props.options : null}>
        {(options) => (
          <FrameOptionsSection
            groups={groups()}
            position={options().position}
            editable={options().editable}
            onChoose={props.onChoose}
          />
        )}
      </Show>
    </>
  );
}
