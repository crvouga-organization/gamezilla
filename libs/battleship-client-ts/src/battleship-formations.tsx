import {
  type BoardSpec,
  CLASSIC,
  cellCoordinates,
  setupBoard,
} from '@libs/battleship-shared-ts/battleship-board';
import {
  acceptFleet,
  type PlacedShip,
  randomFleet,
} from '@libs/battleship-shared-ts/battleship-fleet';
import { t } from '@lingui/core/macro';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { jsonKvCodec, kvKeyword } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { GameSetupBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { createMemo, createSignal } from 'solid-js';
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

function useFormation(props: FormationProps) {
  const [favorite, save] = createKvState<string>({
    key: kvKeyword('ui.prefs/battleship-formation'),
    default: '',
    codec: jsonKvCodec(
      kvKeyword('ui.prefs/value'),
      (v): v is string => typeof v === 'string' && v.length <= 200
    ),
  });
  const current = createMemo(() => acceptFleet(props.setup, props.position));
  const saved = createMemo(() => acceptFleet(favorite(), props.position));
  const [previous, setPrevious] = createSignal<string | null>(null);
  function change(next: string | null) {
    if (props.locked || next === null || next === props.setup) return;
    setPrevious(props.setup);
    props.onChange(next);
  }
  return {
    current,
    saved,
    previous,
    change,
    save: () => {
      const fleet = current();
      if (fleet && !props.locked) save(fleet);
    },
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
    setIndex((index() + 1) % formations.length);
  }
  return {
    preset,
    label: () =>
      setupBoard(props.position) === CLASSIC
        ? t`Preset · ${names()[index()]}`
        : t`Formation ${index() + 1}`,
  };
}
export function FormationTools(props: FormationProps) {
  const tools = useFormation(props);
  const { label, preset } = usePreset(props, tools.change);
  const empty = () => !props.setup;
  return (
    <>
      <Action purpose="alternative" label={label()} run={preset} />
      <Action
        purpose="alternative"
        label={t`Mirror`}
        disabled={empty()}
        run={() =>
          tools.change(reflectFleet(props.setup, 'horizontal', props.position))
        }
      />
      <Action
        purpose="alternative"
        label={t`Flip`}
        disabled={empty()}
        run={() =>
          tools.change(reflectFleet(props.setup, 'vertical', props.position))
        }
      />
      <Action
        purpose="alternative"
        label={
          tools.current() && tools.current() === tools.saved()
            ? t`Saved`
            : t`Save fleet`
        }
        disabled={!tools.current() || tools.current() === tools.saved()}
        run={tools.save}
      />
      <Action
        purpose="alternative"
        label={t`Load fleet`}
        disabled={!tools.saved() || tools.current() === tools.saved()}
        run={() => tools.change(tools.saved())}
      />
      <Action
        purpose="alternative"
        label={t`Clear fleet`}
        disabled={empty()}
        run={() => tools.change('')}
      />
      <Action
        purpose="alternative"
        label={t`Undo layout`}
        disabled={tools.previous() === null}
        run={() => tools.change(tools.previous())}
      />
    </>
  );
}
