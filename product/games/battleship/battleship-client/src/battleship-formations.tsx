import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { createConfirmedKvState } from '@platform/kv-client/confirmed-state';
import { jsonKvCodec, kvKeyword } from '@platform/kv-shared/kv-state-codec';
import type { GameSetupBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  type BoardSpec,
  CLASSIC,
} from '@product/battleship-shared/battleship-board';
import {
  acceptFleet,
  type PlacedShip,
  randomFleet,
} from '@product/battleship-shared/battleship-fleet';
import { cellCoordinates } from '@product/battleship-shared/battleship-grid';
import { setupBoard } from '@product/battleship-shared/battleship-spacing';
import { createMemo, createSignal, createUniqueId, Show } from 'solid-js';
import { encodeDraft, parseDraft, placeInDraft } from './battleship-draft';

type FormationProps = Pick<
  GameSetupBoardProps,
  'setup' | 'position' | 'locked' | 'onChange'
>;

const formations = [
  'fleet:carrier@a1h;battleship@j1v;cruiser@h10h;submarine@a8v;destroyer@a4v',
  'fleet:carrier@e3v;battleship@a1h;cruiser@h5h;submarine@b7v;destroyer@g9h',
  'fleet:carrier@c2h;battleship@c4h;cruiser@c6h;submarine@c8h;destroyer@h5v',
  'fleet:carrier@a5h;battleship@j6v;cruiser@g1v;submarine@b9h;destroyer@g7v',
];

function reflectedBow(
  ship: PlacedShip,
  axis: 'horizontal' | 'vertical',
  board: BoardSpec
) {
  const at = cellCoordinates(ship.bow);
  if (!at) return null;
  const width = ship.orientation === 'h' ? ship.length : 1;
  const height = ship.orientation === 'v' ? ship.length : 1;
  const column =
    axis === 'horizontal' ? board.size - at.column - width : at.column;
  const row = axis === 'vertical' ? board.size - at.row - height : at.row;
  return board.cells[row * board.size + column] ?? null;
}

export function reflectFleet(
  setup: string,
  axis: 'horizontal' | 'vertical',
  position?: string
) {
  let result = parseDraft('', position);
  for (const ship of parseDraft(setup, position).values()) {
    const bow = reflectedBow(ship, axis, setupBoard(position));
    if (!bow) return setup;
    const move = placeInDraft(result, ship.ship, {
      bow,
      orientation: ship.orientation,
    });
    if (!move.ok) return setup;
    result = move.draft;
  }
  return encodeDraft(result);
}

const UNDO_DEPTH = 50;

function useUndo(props: FormationProps) {
  const [earlier, setEarlier] = createSignal<readonly string[]>([]);
  let restoring: string | null = null;
  createSteadyEffect(
    () => props.setup,
    (now, before) => {
      if (before === undefined || before === now) return;
      const restored = now === restoring;
      restoring = null;
      if (!restored) setEarlier((past) => [...past, before].slice(-UNDO_DEPTH));
    }
  );
  return {
    available: () => !props.locked && earlier().length > 0,
    undo: () => {
      const last = earlier().at(-1);
      if (props.locked || last === undefined) return;
      restoring = last;
      setEarlier((past) => past.slice(0, -1));
      props.onChange(last);
    },
  };
}

function useFormation(props: FormationProps) {
  const favorite = createConfirmedKvState<string>({
    key: kvKeyword('ui.prefs/battleship-formation'),
    default: '',
    codec: jsonKvCodec(
      kvKeyword('ui.prefs/value'),
      (v): v is string => typeof v === 'string' && v.length <= 200
    ),
  });
  const current = createMemo(() => acceptFleet(props.setup, props.position));
  const saved = createMemo(() => acceptFleet(favorite.value(), props.position));
  const unchanged = () => current() !== null && current() === saved();
  const [failed, setFailed] = createSteadySignal(current, () => false);
  const blocked = () =>
    !favorite.available || props.locked || favorite.pending() || unchanged();
  async function save() {
    const fleet = current();
    if (!fleet || blocked()) return;
    setFailed(false);
    const confirmed = await favorite.update(fleet);
    if (!confirmed && !props.locked && current() === fleet) setFailed(true);
  }
  function change(next: string | null) {
    if (props.locked || next === null || next === props.setup) return;
    props.onChange(next);
  }
  return {
    available: favorite.available,
    pending: favorite.pending,
    unchanged,
    failed: () => failed() && !unchanged(),
    canSave: () => !blocked() && current() !== null,
    canLoad: () => !blocked() && saved() !== null,
    change,
    save,
    load: () => change(blocked() ? null : saved()),
  };
}

function usePreset(
  props: FormationProps,
  change: (layout: string | null) => void
) {
  const [index, setIndex] = createSignal(0);
  const names = () => [t`Perimeter`, t`Scattered`, t`Fortress`, t`Ambush`];
  function preset() {
    const seed = [0.04, 0.39, 0.57, 0.85][index()] ?? 0;
    const classic = setupBoard(props.position) === CLASSIC;
    const layout = classic
      ? (formations[index()] ?? '')
      : randomFleet(() => seed, props.position);
    change(acceptFleet(layout, props.position));
    assert.positiveInteger(
      formations.length,
      'battleship preset formations must be non-empty'
    );
    setIndex((index() + 1) % formations.length);
  }
  return {
    preset,
    label: () =>
      setupBoard(props.position) === CLASSIC
        ? t`${names()[index()]} fleet`
        : t`Layout ${index() + 1}`,
  };
}

function SavedFleetTools(props: { tools: ReturnType<typeof useFormation> }) {
  const retry = useContinuation();
  const reason = createUniqueId();
  createSteadyEffect(
    () => props.tools.failed(),
    (failed) => {
      if (failed) retry.resume();
    },
    { defer: true }
  );
  const label = () => {
    if (props.tools.unchanged()) return t`Saved`;
    return props.tools.failed() ? t`Retry save` : t`Save fleet`;
  };
  return (
    <>
      <Action
        purpose="alternative"
        label={label()}
        disabled={!props.tools.canSave()}
        pending={props.tools.pending()}
        pendingLabel={t`Saving fleet…`}
        continuation={retry}
        describedBy={props.tools.failed() ? reason : undefined}
        run={() => void props.tools.save()}
      />
      <Action
        purpose="alternative"
        label={t`Load fleet`}
        disabled={!props.tools.canLoad()}
        run={props.tools.load}
      />
      <Show when={props.tools.failed()}>
        <Narrative
          purpose="guidance"
          meaning="failure"
          update="urgent"
          id={reason}
        >
          {t`Couldn’t save this fleet on this device. You can still use it in this game.`}
        </Narrative>
      </Show>
    </>
  );
}

/**
 * The tools for a whole fleet. The ones a mistake needs come first: take
 * back the last change, or clear the board. Ready-made layouts, turning a
 * layout over and keeping a favourite are a press away under More tools.
 */
export function FormationTools(props: FormationProps) {
  const tools = useFormation(props);
  const history = useUndo(props);
  const { label, preset } = usePreset(props, tools.change);
  const [more, setMore] = createSignal(false);
  const empty = () => !props.setup;
  return (
    <>
      <Action
        purpose="alternative"
        task="undo"
        label={t`Undo`}
        disabled={!history.available()}
        run={history.undo}
      />
      <Action
        purpose="alternative"
        task="clear"
        label={t`Clear fleet`}
        disabled={empty()}
        run={() => tools.change('')}
      />
      <Action
        purpose="support"
        task="more"
        label={more() ? t`Fewer tools` : t`More tools`}
        expanded={more()}
        run={() => setMore(!more())}
      />
      <Show when={more()}>
        <Action purpose="alternative" label={label()} run={preset} />
        <Action
          purpose="alternative"
          label={t`Mirror sideways`}
          disabled={empty()}
          run={() =>
            tools.change(
              reflectFleet(props.setup, 'horizontal', props.position)
            )
          }
        />
        <Action
          purpose="alternative"
          label={t`Flip upside down`}
          disabled={empty()}
          run={() =>
            tools.change(reflectFleet(props.setup, 'vertical', props.position))
          }
        />
        <Show when={tools.available}>
          <SavedFleetTools tools={tools} />
        </Show>
      </Show>
    </>
  );
}
