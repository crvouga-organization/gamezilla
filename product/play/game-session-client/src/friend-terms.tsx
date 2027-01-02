import { t } from '@lingui/core/macro';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import { AfterOpening } from '@product/space-ui-client/visit';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { BotSeatChoice } from './bot-seat-choice';
import { ClockChoice } from './clock-choice';
import {
  FrameAgreedSections,
  FramePrimaryOption,
  primaryRuleOption,
  SidesSection,
} from './game-frame-agreed-view';
import { createFrameChoices } from './game-frame-choice';
import type { FrameSetup } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { OwnSideChoice } from './own-side-choice';
import type { useFriendSettings } from './play-setup-entry';
import { SetupTerms } from './session-setup-terms';

type Device = 'space' | 'local';
type LiveSession = FramePlaceProps & { readonly setup: FrameSetup };

function DeviceChoice(props: {
  readonly value: Device;
  readonly disabled?: boolean | undefined;
  readonly change: (device: Device) => void;
}): JSX.Element {
  return (
    <SetupChoice<Device>
      dataSet={{ testid: 'friend-device' }}
      label={t`Play on`}
      value={props.value}
      disabled={props.disabled}
      change={(device) => props.change(device)}
      options={[
        {
          key: 'space',
          label: t`Separate devices`,
          testid: 'friend-device-space',
        },
        {
          key: 'local',
          label: t`One device`,
          testid: 'friend-device-local',
        },
      ]}
    />
  );
}

function TableDevice(props: { readonly session: LiveSession }): JSX.Element {
  const choices = createFrameChoices();
  const seats = () => props.session.setup.seats;
  const value = (): Device =>
    seats().some((seat) => seat.holder.kind === 'local') ? 'local' : 'space';
  const joined = () =>
    seats().some(
      (seat) =>
        seat.holder.kind === 'invitation' ||
        (seat.holder.kind === 'person' && !seat.own)
    );
  const change = (device: Device) => {
    if (device === value()) return;
    const from = device === 'local' ? 'open' : 'local';
    const operation = device === 'local' ? 'local' : 'open';
    const sides = seats()
      .filter((seat) => seat.holder.kind === from)
      .map((seat) => seat.side);
    choices.choose(device, async () => {
      for (const side of sides)
        await props.session.onChoose({ operation, side });
    });
  };
  return (
    <DeviceChoice
      value={value()}
      disabled={joined() || choices.pending() !== null}
      change={change}
    />
  );
}

function FriendRules(props: {
  readonly session: FramePlaceProps;
}): JSX.Element {
  const rules = () => {
    const options = props.session.setup?.options;
    return options && options.groups.length > 0
      ? { ...options, clock: null }
      : null;
  };
  return (
    <Show when={rules()}>
      {(options) => (
        <>
          <FramePrimaryOption
            options={options()}
            onChoose={props.session.onChoose}
          />
          <FrameAgreedSections
            options={options()}
            excludeOptionId={primaryRuleOption(options())?.id}
            onChoose={props.session.onChoose}
          />
        </>
      )}
    </Show>
  );
}

function FriendBots(props: { readonly session: FramePlaceProps }): JSX.Element {
  return (
    <For keyed={false} each={props.session.setup?.seats}>
      {(seat) => (
        <Show
          when={
            seat().choices?.bots &&
            !seat().reserved &&
            (seat().holder.kind === 'open' || seat().holder.kind === 'bot')
          }
        >
          <BotSeatChoice
            seat={seat()}
            friends
            choose={(input) => {
              void props.session.onChoose(input).catch(() => undefined);
            }}
          />
        </Show>
      )}
    </For>
  );
}

/** How the game with a friend is played: on which devices and on what clock. */
export function FriendTerms(props: {
  readonly session: FramePlaceProps;
  readonly choices: ReturnType<typeof useFriendSettings>;
}): JSX.Element {
  const { where, setWhere } = props.choices;
  const sides = createFrameChoices();
  return (
    <Show when={props.session.canCreate}>
      <Show when={props.session.entry?.local}>
        <DeviceChoice value={where()} change={setWhere} />
      </Show>
      <Show when={props.session.entry?.clock}>
        <ClockChoice choices={props.choices.clock} />
        <Show
          when={props.choices.local() ? props.session.setup : null}
          fallback={
            <SidesSection choices={sides} onChoose={props.session.onChoose} />
          }
        >
          {(setup) => (
            <OwnSideChoice
              seats={setup().seats}
              choices={sides}
              onChoose={props.session.onChoose}
            />
          )}
        </Show>
      </Show>
      <AfterOpening>
        <FriendRules session={props.session} />
      </AfterOpening>
      <AfterOpening>
        <FriendBots session={props.session} />
      </AfterOpening>
    </Show>
  );
}

/** The same settings, in the same order, once the table is open. */
export function TableTerms(props: {
  readonly session: LiveSession;
}): JSX.Element {
  const reserved = () =>
    props.session.setup.seats.some((seat) => seat.reserved);
  const clock = () => {
    const options = props.session.setup.options;
    return options?.clock ? { ...options, groups: [] } : null;
  };
  return (
    <Show
      when={props.session.setup.options?.editable && !reserved()}
      fallback={<SetupTerms session={props.session} />}
    >
      <Show when={props.session.entry?.local}>
        <TableDevice session={props.session} />
      </Show>
      <FrameAgreedSections
        options={clock()}
        onChoose={props.session.onChoose}
      />
      <FriendRules session={props.session} />
      <FriendBots session={props.session} />
    </Show>
  );
}
