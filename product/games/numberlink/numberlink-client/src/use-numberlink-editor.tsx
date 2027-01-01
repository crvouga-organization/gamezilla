import { assert } from '@platform/assert-shared/singleton';
import { createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useFeedback } from '@platform/ui-semantic-client/semantic-status';
import type { PuzzleEditorProps } from '@product/game-puzzle-client/puzzle-packs-client';
import { decodeNumberlinkDraft } from '@product/numberlink-shared/numberlink-definition';
import {
  canGenerate,
  generateNumberlink,
} from '@product/numberlink-shared/numberlink-generate';
import { reserved } from '@product/numberlink-shared/numberlink-terrain';
import type {
  Cell,
  EndpointPair,
  NumberlinkDefinition,
} from '@product/numberlink-shared/numberlink-types';
import { type Accessor, createMemo, createSignal, onSettled } from 'solid-js';
import {
  movedNumberlinkEndpoint,
  replaceNumberlinkPair,
  resizedNumberlinkBoard,
  withNewNumberlinkPair,
} from './numberlink-editor-actions';
import { createTerrainTools } from './numberlink-terrain-tools';

function createEndpointSelection(board: Accessor<NumberlinkDefinition | null>) {
  const [selected, setSelected] = createSteadySignal(
    () => board()?.pairs ?? [],
    (pairs, before: string | undefined): string =>
      pairs.some((current) => current.id === before)
        ? (before ?? '')
        : (pairs[0]?.id ?? '')
  );
  const [endpoint, setEndpoint] = createSignal<0 | 1>(0);
  const pair = createMemo(() =>
    board()?.pairs.find((current) => current.id === selected())
  );
  return { selected, setSelected, endpoint, setEndpoint, pair };
}

type EndpointSelection = ReturnType<typeof createEndpointSelection>;

type DraftChange = (
  next: NumberlinkDefinition | null,
  refusal: string
) => boolean;

function createEndpointRemoval(
  board: Accessor<NumberlinkDefinition | null>,
  change: DraftChange,
  props: NumberlinkEditorInputs
) {
  const [removing, setRemoving] = createSteadySignal(
    () => [props.definition, props.disabled],
    (): EndpointPair | 'all' | null => null
  );
  return {
    removing,
    setRemoving,
    remove(id: string): void {
      const current = board();
      if (current !== null)
        change(
          {
            ...current,
            pairs: current.pairs.filter((entry) => entry.id !== id),
            locks: current.locks?.filter((lock) => lock.pairId !== id),
          },
          ''
        );
    },
    clear(): void {
      const current = board();
      if (current !== null)
        change({ ...current, pairs: [], locks: undefined }, '');
    },
  };
}

function createBoardSizing(
  board: Accessor<NumberlinkDefinition | null>,
  change: DraftChange
) {
  const { t } = useLingui();
  const [resizing, setResizing] = createSignal(false);
  return {
    resizing,
    resize(axis: 'width' | 'height', size: number): void {
      const current = board();
      if (current === null) return;
      setResizing(true);
      onSettled(() => {
        setResizing(false);
      });
      change(
        resizedNumberlinkBoard(current, {
          width: axis === 'width' ? size : current.width,
          height: axis === 'height' ? size : current.height,
        }),
        t`Move endpoints or features inside first.`
      );
    },
  };
}

function endpointAt(board: NumberlinkDefinition | null, index: number) {
  if (!board) return;
  for (const pair of board.pairs) {
    const end = pair.endpoints.findIndex(
      (c) => c.y * board.width + c.x === index
    );
    if (end === 0 || end === 1) return { pair, end } as const;
  }
  return undefined;
}

function createEndpointPlacement(
  board: Accessor<NumberlinkDefinition | null>,
  change: DraftChange,
  selection: EndpointSelection
) {
  const { t } = useLingui();
  const cue = useFeedback();
  const refusal = (current: NumberlinkDefinition, cell: Cell) =>
    reserved(current, cell)
      ? t`Choose an empty cell without features.`
      : t`Occupied. Choose an empty cell.`;
  return {
    place(index: number, source?: number): void {
      const current = board();
      const hit = endpointAt(current, source ?? index);
      if (hit) {
        selection.setSelected(hit.pair.id);
        selection.setEndpoint(hit.end);
        if (source === undefined) return;
      }
      const chosen = hit?.pair ?? selection.pair();
      const end = hit?.end ?? selection.endpoint();
      if (current === null || chosen === undefined) return;
      assert.positiveInteger(
        current.width,
        'numberlink board width must be a positive integer'
      );
      const cell = {
        x: index % current.width,
        y: Math.floor(index / current.width),
      };
      const moved = change(
        movedNumberlinkEndpoint(current, chosen, end, cell),
        refusal(current, cell)
      );
      if (moved) {
        cue('placement-accepted');
        selection.setEndpoint(end === 0 ? 1 : 0);
      } else cue('placement-refused');
    },
  };
}

export type NumberlinkEditorInputs = PuzzleEditorProps & {
  readonly createId: () => string;
};

function createAddition(
  board: Accessor<NumberlinkDefinition | null>,
  props: NumberlinkEditorInputs,
  selection: EndpointSelection,
  change: DraftChange
) {
  return (first: Cell, second: Cell) => {
    const current = board();
    if (!current || props.disabled) return;
    const id = props.createId();
    change(withNewNumberlinkPair(current, id, [first, second]), '');
    selection.setSelected(id);
    selection.setEndpoint(0);
  };
}
export function useNumberlinkEditor(props: NumberlinkEditorInputs) {
  const board = createMemo(() => {
    const parsed = decodeNumberlinkDraft(props.definition);
    return parsed.valid ? parsed.value : null;
  });
  const selection = createEndpointSelection(board);
  const change = (
    next: NumberlinkDefinition | null,
    refusal: string
  ): boolean => {
    if (props.disabled) return false;

    setError(next === null ? refusal : null);
    if (next !== null) props.onChange(JSON.stringify(next));
    return next !== null;
  };
  const editPair = (next: EndpointPair): void => {
    const current = board();
    if (current !== null) change(replaceNumberlinkPair(current, next), '');
  };
  const placement = createEndpointPlacement(board, change, selection);
  const removal = createEndpointRemoval(board, change, props);
  const tools = createTerrainTools({
    board,
    selectedPair: selection.pair,
    change,
    placePair: placement.place,
    add: createAddition(board, props, selection, change),
  });
  const [error, setError] = createSteadySignal(
    () => [board(), tools.tool()],
    (): string | null => null
  );
  return {
    board,
    pair: selection.pair,
    endpoint: selection.endpoint,
    error,
    editPair,
    generate(random: () => number) {
      const current = board();
      if (!current || props.disabled || !canGenerate(current)) return;
      change(generateNumberlink(current, random).definition, '');
      tools.select('pair');
    },
    ...createBoardSizing(board, change),
    ...removal,
    move: placement.place,
    tools,
    place(index: number) {
      if (props.disabled) return;
      setError(null);
      const hit = endpointAt(board(), index);
      if (hit && tools.tool() === 'erase') {
        tools.closePanel();
        removal.setRemoving(hit.pair);
      } else tools.place(index);
    },
  };
}
