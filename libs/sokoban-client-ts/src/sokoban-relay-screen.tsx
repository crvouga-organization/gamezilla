import {
  ChangeRelay,
  relayRows,
  roomRelay,
} from '@libs/sokoban-shared-ts/relay-room';
import { shifts } from '@libs/sokoban-shared-ts/relay-rules';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from '@libs/spaces-client-ts/use-space-room-selector';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Details,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Activity,
  useSpaceSessionStatus,
} from '@pkgs/ui-semantic-client-ts/semantic-session';

import { createSignal, For, Show } from 'solid-js';
import { holdToRepeat, tapToStep } from './sokoban-preferences';
import { RelayBoard, type RelayProps } from './sokoban-relay-board';
import { RelayEditor } from './sokoban-relay-editor';

function useShifts() {
  const { t } = useLingui();
  return () => [
    [
      t`Twin lanes`,
      t`Push each crate onto its ring. Choose a free robot to switch control.`,
    ],
    [
      t`Hold the line`,
      t`Stand on the arrow switch. Keep it down until the gate is clear.`,
    ],
    [
      t`Key exchange`,
      t`Pick up a key. Either robot can spend it by walking into a lock.`,
    ],
    [
      t`Special delivery`,
      t`Push a crate into a portal. Your partner can finish the delivery at the other end.`,
    ],
    [
      t`Cold storage`,
      t`Ice slides until it hits an obstacle, a portal or a goal.`,
    ],
    [
      t`Heavy lifting`,
      t`Line up behind the weight. The front robot pushes both of you forward.`,
    ],
    [
      t`Night shift`,
      t`Share a key and hold the gate before sending the second crate through the portal.`,
    ],
    [
      t`Cross traffic`,
      t`Keep the switch down until your partner crosses. Leave room to turn.`,
    ],
    [
      t`Back entrance`,
      t`Open a route to the far side before sending the crate through.`,
    ],
    [t`Closing time`, t`Clear the lock before lining up to move the weight.`],
  ];
}
function Seats(props: { readonly game: RelayProps }) {
  const { t } = useLingui();
  const seat = () => props.game.run.players.indexOf(props.game.identity);
  return (
    <Section purpose="session">
      <Narrative purpose="annotation">
        {seat() === -1
          ? t`Tap a free robot to join`
          : t`You · Robot ${seat() + 1}`}
      </Narrative>
      <Show when={seat() >= 0}>
        <Narrative purpose="annotation">
          {props.game.run.players[1 - seat()]
            ? t`Partner · Robot ${2 - seat()}`
            : t`Tap robot ${2 - seat()} to switch`}
        </Narrative>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Leave seat`}
          disabled={props.game.disabled}
          run={() => props.game.send({ type: 'leave' })}
        />
      </Show>
    </Section>
  );
}
function ShiftPicker(props: RelayProps & { edit: () => void }) {
  const { t } = useLingui();
  const titles = useShifts();
  const label = (i: number) =>
    i === -1 ? t`Custom` : String(i + 1) + ' · ' + (titles()[i]?.[0] ?? '');
  const levels = () => [...shifts.keys(), ...(props.run.custom ? [-1] : [])];
  return (
    <Details
      purpose="alternatives"
      title={t`Choose a shift · ${props.run.solved.length} solved`}
    >
      <Section purpose="progress">
        <Narrative purpose="annotation">
          <Trans>Changing shifts restarts the board for everyone.</Trans>
        </Narrative>
        <Section purpose="tools">
          <For each={levels()}>
            {(i) => (
              <Action
                scope="item"
                purpose="alternative"
                label={(props.run.solved.includes(i) ? '✓ ' : '') + label(i)}
                disabled={props.run.level === i}
                run={() => props.send({ type: 'select', level: i })}
              />
            )}
          </For>
          <Action
            scope="item"
            label={t`Build from this shift`}
            run={props.edit}
          />
        </Section>
      </Section>
    </Details>
  );
}
function Play(props: RelayProps & { edit: () => void }) {
  const { t } = useLingui();

  const next = () => props.run.level + 1;
  return (
    <Section purpose="play">
      <Seats game={props} />
      <RelayBoard
        repeat={props.repeat}
        tap={props.tap}
        run={props.run}
        identity={props.identity}
        disabled={props.disabled}
        send={props.send}
      />
      <Section purpose="responses">
        <Action
          purpose="alternative"
          label={t`Undo`}
          disabled={!props.run.history.length}
          run={() => props.send({ type: 'undo' })}
        />
        <Action
          purpose="alternative"
          label={t`Restart`}
          disabled={!props.run.frame.moves}
          run={() => props.send({ type: 'reset' })}
        />
        <Show
          when={
            next() > 0 &&
            next() < shifts.length &&
            props.run.solved.includes(props.run.level)
          }
        >
          <Action
            label={t`Next shift`}
            run={() => props.send({ type: 'select', level: next() })}
          />
        </Show>
      </Section>
      <ShiftPicker
        repeat={props.repeat}
        tap={props.tap}
        run={props.run}
        identity={props.identity}
        disabled={props.disabled}
        send={props.send}
        edit={props.edit}
      />
    </Section>
  );
}

function RelayPlay(props: RelayProps) {
  const { t } = useLingui();
  const names = useShifts();
  const [draft, setDraft] = createSignal<string[] | null>(null);
  const current = () => names()[props.run.level];
  const title = () =>
    current() ? t`${props.run.level + 1} · ${current()?.[0]}` : t`Custom shift`;
  return (
    <Activity
      purpose="task"
      route="sokoban-relay"
      title={draft() ? t`Build a shift` : title()}
      description={
        draft()
          ? t`Choose a tool, then paint a square.`
          : (current()?.[1] ?? t`Deliver all the crates together.`)
      }
    >
      <Show
        when={draft()}
        keyed
        fallback={
          <Play
            repeat={props.repeat}
            tap={props.tap}
            run={props.run}
            identity={props.identity}
            disabled={props.disabled}
            send={props.send}
            edit={() => setDraft(relayRows(props.run))}
          />
        }
      >
        {(initial) => (
          <RelayEditor
            initial={initial}
            disabled={
              props.disabled || !props.run.players.includes(props.identity)
            }
            cancel={() => setDraft(null)}
            save={(rows) => {
              props.send({ type: 'publish', rows });
              setDraft(null);
            }}
          />
        )}
      </Show>
    </Activity>
  );
}
function RelaySetup(props: RelayProps) {
  const { t } = useLingui();
  const watching = () => props.disabled || props.run.players.every(Boolean);
  return (
    <Activity
      purpose="task"
      route="sokoban-relay-setup"
      title={watching() ? t`Watching the shift` : t`Choose a robot`}
      description={
        watching()
          ? t`Follow the shared warehouse.`
          : t`Tap a free robot to start. Invite a partner to this space or switch robots between moves.`
      }
    >
      <RelayBoard
        repeat={props.repeat}
        tap={props.tap}
        run={props.run}
        identity={props.identity}
        disabled={props.disabled}
        send={props.send}
      />
    </Activity>
  );
}

function usePlaying(props: RelayProps) {
  return () => !props.disabled && props.run.players.includes(props.identity);
}

/** Coordinate two robots in a shared warehouse, move cargo onto docks and build custom shifts together. */
export function RelayView(props: RelayProps) {
  const playing = usePlaying(props);
  return (
    <Show
      when={playing()}
      fallback={
        <RelaySetup
          repeat={props.repeat}
          tap={props.tap}
          run={props.run}
          identity={props.identity}
          disabled={props.disabled}
          send={props.send}
        />
      }
    >
      <RelayPlay
        repeat={props.repeat}
        tap={props.tap}
        run={props.run}
        identity={props.identity}
        disabled={props.disabled}
        send={props.send}
      />
    </Show>
  );
}

export function RelayScreen(props: { identity: string }) {
  const { t } = useLingui();
  const hold = holdToRepeat.use();
  const tap = tapToStep.use();
  const run = useSpaceRoomSelector(roomRelay);
  const dispatch = useSpaceRoomDispatch();
  const device = useSpaceSessionStatus();
  const controls: RelayProps = {
    get identity() {
      return props.identity;
    },
    get run() {
      return run();
    },
    get repeat() {
      return hold();
    },
    get tap() {
      return tap();
    },
    get disabled() {
      return !!device?.readOnly;
    },
    send(action) {
      if (!device?.readOnly)
        dispatch(ChangeRelay({ revision: run().revision, action }));
    },
  };
  const playing = usePlaying(controls);
  return (
    <ModeScreens
      playing={playing()}
      leavePlay={() => controls.send({ type: 'leave' })}
      playBackLabel={t`Choose a robot`}
      setup={() => (
        <RelaySetup
          repeat={controls.repeat}
          tap={controls.tap}
          run={controls.run}
          identity={controls.identity}
          disabled={controls.disabled}
          send={controls.send}
        />
      )}
      play={() => (
        <RelayPlay
          repeat={controls.repeat}
          tap={controls.tap}
          run={controls.run}
          identity={controls.identity}
          disabled={controls.disabled}
          send={controls.send}
        />
      )}
    />
  );
}
