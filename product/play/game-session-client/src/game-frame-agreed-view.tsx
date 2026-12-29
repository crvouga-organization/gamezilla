import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import { CLOCK_PRESETS, clockLabel } from './clock-choice';
import { ClockTimeFields, validClock } from './clock-time-fields';
import {
  createFrameChoices,
  FrameChoiceRow,
  type FrameChoices,
} from './game-frame-choice';
import { GameFrameOptions } from './game-frame-options';
import type { FrameOptions, FrameSetupSeat } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { OwnSideChoice } from './own-side-choice';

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
  readonly last?: boolean | undefined;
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
          last={props.last}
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
  readonly last: boolean | undefined;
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
        last={props.last}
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

function presetOf(mode: ClockMode) {
  return CLOCK_PRESETS.find(({ key }) => key === mode);
}

function isClockMode(choice: string): boolean {
  return (
    choice === 'untimed' || choice === 'timed' || presetOf(choice) !== undefined
  );
}

function clockChoice(mode: ClockMode): GameSessionInput {
  if (mode === 'untimed') return { operation: 'untimed' };
  const preset = presetOf(mode);
  return {
    operation: 'clock',
    minutes: preset?.minutes ?? 5,
    increment: preset?.increment ?? 0,
  };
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

export function SidesSection(props: {
  readonly choices: FrameChoices;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <Collection scope="directory" title={<Trans>Sides</Trans>}>
      <FrameChoiceRow
        choices={props.choices}
        id="game-session-swap"
        title={<Trans>Swap sides</Trans>}
        caption={<Trans>Everyone moves to the next side</Trans>}
        operation={() => props.onChoose({ operation: 'swap' })}
      />
    </Collection>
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
    const preset = presetOf(next);
    setCustom(next === 'timed');
    if (preset) show(preset);
    else if (next === 'timed' || !validClock(minutes(), increment()))
      show(props.clock);
    if (next === 'timed' && props.clock.minutes > 0) return;
    await props.onChoose(clockChoice(next));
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
  readonly unlistedSeats: readonly FrameSetupSeat[] | undefined;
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
      <Show when={!props.clock.fixedSeats}>
        <Show
          when={props.unlistedSeats}
          fallback={
            <SidesSection choices={edit.choices} onChoose={props.onChoose} />
          }
        >
          {(seats) => (
            <OwnSideChoice
              seats={seats()}
              choices={edit.choices}
              onChoose={props.onChoose}
            />
          )}
        </Show>
      </Show>
    </Section>
  );
}

/** The clock and the game's options, inline on Setup. */
export function FrameAgreedSections(props: {
  readonly options: FrameOptions | null;
  readonly excludeOptionId?: string | undefined;
  /** The seats, where the screen shows no list of them. */
  readonly unlistedSeats?: readonly FrameSetupSeat[] | undefined;
  /** Nothing already drawn stands below the options. */
  readonly last?: boolean | undefined;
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
            unlistedSeats={props.unlistedSeats}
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
            last={props.last}
            onChoose={props.onChoose}
          />
        )}
      </Show>
    </>
  );
}
