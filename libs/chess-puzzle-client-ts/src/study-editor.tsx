import { START } from '@libs/chess-study-client-ts/study-lines';
import { canonicalPosition } from '@libs/chess-study-client-ts/study-pgn';
import { t } from '@lingui/core/macro';
import { ChessSetupBoard } from '@pkgs/chess-board-root-client-ts/position';
import {
  type FenFields,
  fenConsistencyError,
  serializeFen,
} from '@pkgs/chess-rules-shared-ts/fen';
import { isSquare } from '@pkgs/chess-rules-shared-ts/squares';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';

export type Setup = {
  readonly placement: string;
  readonly turn: 'w' | 'b';
  readonly castling: string;
  readonly ep: string;
  readonly halfmove: number;
  readonly fullmove: number;
};

export function setupFromFen(fen: string): Setup {
  const [placement = '', turn, castling = '-', ep = '-', halfmove, fullmove] =
    fen.trim().split(/\s+/);
  return {
    placement,
    turn: turn === 'b' ? 'b' : 'w',
    castling,
    ep,
    halfmove: Number(halfmove),
    fullmove: Number(fullmove),
  };
}

function fields(setup: Setup): FenFields {
  return {
    placement: setup.placement,
    sideToMove: setup.turn,
    castling: setup.castling,
    enPassant: setup.ep,
    halfmoveClock: setup.halfmove,
    fullmoveNumber: setup.fullmove,
  };
}

export function setupFen(setup: Setup): string {
  return serializeFen(fields(setup));
}

export function availableRights(setup: Setup): string {
  const position = fields(setup);
  return Array.from('KQkq')
    .filter(
      (castling) =>
        !fenConsistencyError({ ...position, castling, enPassant: '-' })
    )
    .join('');
}

export function availableEnPassant(setup: Setup): readonly string[] {
  const position = fields(setup);
  const rank = setup.turn === 'w' ? '6' : '3';
  return Array.from('abcdefgh')
    .map((file) => file + rank)
    .filter(
      (enPassant) =>
        !fenConsistencyError({ ...position, castling: '-', enPassant })
    );
}

function retainedRights(setup: Setup) {
  return (
    Array.from(availableRights(setup))
      .filter((right) => setup.castling.includes(right))
      .join('') || '-'
  );
}

export function placePiece(setup: Setup, square: string, piece: string): Setup {
  if (!isSquare(square) || !/^[KQRBNPkqrbnp]?$/.test(piece)) return setup;
  const board = setup.placement.replace(/[1-8]/g, (n) => '.'.repeat(Number(n)));
  const ranks = (
    piece === 'K' || piece === 'k' ? board.replaceAll(piece, '.') : board
  ).split('/');
  const row = 8 - Number(square[1]);
  const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = ranks[row];
  if (!rank) return setup;
  ranks[row] = rank.slice(0, file) + (piece || '.') + rank.slice(file + 1);
  const placement = ranks
    .join('/')
    .replace(/\.+/g, (gap) => String(gap.length));
  if (placement === setup.placement) return setup;
  const next = { ...setup, placement, ep: '-', halfmove: 0 };
  return { ...next, castling: retainedRights(next) };
}

export function setupProblem(
  setup: Setup
): 'kings' | 'pawn' | 'rights' | 'en-passant' | 'position' | null {
  const { placement, castling, ep, halfmove } = setup;
  if (placement.split('K').length !== 2 || placement.split('k').length !== 2)
    return 'kings';
  if (/^[^/]*[pP]|[pP][^/]*$/.test(placement)) return 'pawn';
  if (castling !== retainedRights(setup)) return 'rights';
  if (ep !== '-' && (halfmove !== 0 || !availableEnPassant(setup).includes(ep)))
    return 'en-passant';
  return canonicalPosition(setupFen(setup)) ? null : 'position';
}

const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';
const PIECES = ['k', 'q', 'r', 'b', 'n', 'p'] as const;
type Piece = (typeof PIECES)[number];
type Color = Setup['turn'];

function name(code: Piece, white: boolean) {
  return {
    k: white ? t`White king` : t`Black king`,
    q: white ? t`White queen` : t`Black queen`,
    r: white ? t`White rook` : t`Black rook`,
    b: white ? t`White bishop` : t`Black bishop`,
    n: white ? t`White knight` : t`Black knight`,
    p: white ? t`White pawn` : t`Black pawn`,
  }[code];
}

function useEditor(fen: string) {
  const original = setupFromFen(fen);
  const [stack, setStack] = createSignal<readonly Setup[]>([original]);
  const [index, setIndex] = createSignal(0);
  const [white, setWhite] = createSignal(true);
  const [tool, setTool] = createSignal<Piece | null>('p');
  const [flipped, setFlipped] = createSignal(false);
  const draft = createMemo(() => stack()[index()] ?? original);
  const problem = createMemo(() => setupProblem(draft()));
  const change = (next: Setup) => {
    if (setupFen(next) === setupFen(draft())) return;
    const past = stack().slice(Math.max(0, index() - 127), index() + 1);
    setStack([...past, next]);
    setIndex(past.length);
  };
  const place = (square: string) => {
    const piece = tool() ?? '';
    change(placePiece(draft(), square, white() ? piece.toUpperCase() : piece));
  };
  const color = (light: boolean) => {
    setWhite(light);
    if (!tool()) setTool('p');
  };
  const turn = (side: Color) => {
    if (draft().turn !== side)
      change({ ...draft(), turn: side, ep: '-', halfmove: 0 });
  };
  return {
    draft,
    change,
    problem,
    place,
    turn,
    white,
    color,
    tool,
    setTool,
    flipped,
    flip: () => setFlipped((value) => !value),
    undo: () => setIndex((value) => Math.max(0, value - 1)),
    redo: () => setIndex((value) => Math.min(stack().length - 1, value + 1)),
    canUndo: () => index() > 0,
    canRedo: () => index() < stack().length - 1,
    restore: () => change(original),
  };
}

type Editor = ReturnType<typeof useEditor>;

function Palette(props: { edit: Editor }): JSX.Element {
  const chosen = () => {
    const code = props.edit.tool();
    return code ? name(code, props.edit.white()) : t`Eraser`;
  };
  return (
    <>
      <Section purpose="commands">
        <Action
          scope="command"
          purpose="alternative"
          label={t`White pieces`}
          selected={props.edit.white() && !!props.edit.tool()}
          run={() => props.edit.color(true)}
        />
        <Action
          scope="command"
          purpose="alternative"
          label={t`Black pieces`}
          selected={!props.edit.white() && !!props.edit.tool()}
          run={() => props.edit.color(false)}
        />
        <Action
          scope="command"
          purpose="alternative"
          label={t`Eraser`}
          selected={!props.edit.tool()}
          run={() => props.edit.setTool(null)}
        />
      </Section>
      <Section purpose="commands">
        <For each={PIECES}>
          {(code, i) => (
            <Action
              scope="command"
              purpose="alternative"
              label={(props.edit.white() ? '♔♕♖♗♘♙' : '♚♛♜♝♞♟')[i()]}
              name={name(code, props.edit.white())}
              selected={props.edit.tool() === code}
              run={() => props.edit.setTool(code)}
            />
          )}
        </For>
      </Section>
      <Narrative purpose="instruction" update="event">
        {t`${chosen()} selected. Choose a square to edit it.`}
      </Narrative>
    </>
  );
}

function BoardTools(props: { edit: Editor }): JSX.Element {
  return (
    <Section purpose="commands">
      <Action
        scope="command"
        purpose="alternative"
        label={t`Undo`}
        disabled={!props.edit.canUndo()}
        run={props.edit.undo}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Redo`}
        disabled={!props.edit.canRedo()}
        run={props.edit.redo}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Flip board`}
        selected={props.edit.flipped()}
        run={props.edit.flip}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Clear board`}
        run={() => {
          props.edit.change(setupFromFen(EMPTY));
          props.edit.color(true);
          props.edit.setTool('k');
        }}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Starting position`}
        run={() => props.edit.change(setupFromFen(START))}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Restore position`}
        run={props.edit.restore}
      />
    </Section>
  );
}

function Castling(props: { edit: Editor }): JSX.Element {
  const options = createMemo(() => availableRights(props.edit.draft()));
  const set = (key: string) => {
    const current = props.edit.draft().castling;
    const next = Array.from(options()).filter(
      (right) => current.includes(right) !== (right === key)
    );
    props.edit.change({
      ...props.edit.draft(),
      castling: next.join('') || '-',
    });
  };
  return (
    <Show when={options()}>
      <Narrative purpose="label">{t`Castling rights`}</Narrative>
      <Section purpose="commands">
        <For each={Array.from('KQkq')}>
          {(key) => (
            <Show when={options().includes(key)}>
              <Action
                scope="command"
                purpose="alternative"
                label={
                  key === 'K'
                    ? t`White O-O`
                    : key === 'Q'
                      ? t`White O-O-O`
                      : key === 'k'
                        ? t`Black O-O`
                        : t`Black O-O-O`
                }
                selected={props.edit.draft().castling.includes(key)}
                run={() => set(key)}
              />
            </Show>
          )}
        </For>
      </Section>
    </Show>
  );
}

function SpecialMoves(props: { edit: Editor }): JSX.Element {
  const targets = createMemo(() => availableEnPassant(props.edit.draft()));
  return (
    <>
      <Section purpose="commands">
        <Action
          scope="command"
          purpose="alternative"
          label={t`White to move`}
          selected={props.edit.draft().turn === 'w'}
          run={() => props.edit.turn('w')}
        />
        <Action
          scope="command"
          purpose="alternative"
          label={t`Black to move`}
          selected={props.edit.draft().turn === 'b'}
          run={() => props.edit.turn('b')}
        />
      </Section>
      <Castling edit={props.edit} />
      <Show when={targets().length > 0}>
        <Narrative purpose="label">{t`En passant target`}</Narrative>
        <Section purpose="commands">
          <For each={['-', ...targets()]}>
            {(ep) => (
              <Action
                scope="command"
                purpose="alternative"
                label={ep === '-' ? t`None` : ep}
                selected={props.edit.draft().ep === ep}
                run={() =>
                  props.edit.change({ ...props.edit.draft(), ep, halfmove: 0 })
                }
              />
            )}
          </For>
        </Section>
      </Show>
    </>
  );
}

function help(problem: ReturnType<typeof setupProblem>) {
  switch (problem) {
    case 'kings':
      return t`Place one king of each color.`;
    case 'pawn':
      return t`Move pawns off the first and last ranks.`;
    case 'rights':
      return t`Check the kings and rooks for castling.`;
    case 'en-passant':
      return t`Choose a valid en passant target or select None.`;
    case 'position':
      return t`Check the piece count and move order. The side that just moved cannot be in check.`;
    case null:
      return t`Ready to analyze. Your saved lines will stay in the library.`;
  }
}

function EditorBody(props: {
  initial: string;
  analyze: (fen: string) => void;
}): JSX.Element {
  const e = useEditor(props.initial);
  const preferences = useChessBoardLook();
  return (
    <Section purpose="workflow">
      <Palette edit={e} />
      <ChessSetupBoard
        pieces={e.draft().placement}
        preferences={preferences}
        orientation={e.flipped() ? 'black' : 'white'}
        onSquare={e.place}
        testId="chess-setup-board"
      />
      <BoardTools edit={e} />
      <SpecialMoves edit={e} />
      <Narrative purpose="instruction" update="event">
        {help(e.problem())}
      </Narrative>
      <Action
        label={t`Analyze position`}
        disabled={!!e.problem()}
        run={() => {
          if (!e.problem()) props.analyze(setupFen(e.draft()));
        }}
      />
    </Section>
  );
}

export function StudyEditor(props: {
  fen: string;
  analyze: (fen: string) => void;
}): JSX.Element {
  const [editor, setEditor] = createSignal<string>();
  return (
    <>
      <Action
        purpose="alternative"
        label={t`Edit position`}
        opens="dialog"
        run={() => setEditor(props.fen)}
      />
      <Show when={editor()} keyed>
        {(initial) => (
          <Surface
            purpose="setup"
            title={t`Edit position`}
            visible
            closeDataSet={{ testid: 'chess-setup-close' }}
            onClose={() => setEditor(undefined)}
          >
            <EditorBody
              initial={initial}
              analyze={(fen) => {
                setEditor(undefined);
                props.analyze(fen);
              }}
            />
          </Surface>
        )}
      </Show>
    </>
  );
}
