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
import { ResponseField } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';
import { StudyCopy } from './study-annotation';
import { START } from './study-lines';
import { canonicalPosition, FEN_LIMIT } from './study-pgn';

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
  return [...'KQkq']
    .filter(
      (castling) =>
        !fenConsistencyError({ ...position, castling, enPassant: '-' })
    )
    .join('');
}

export function availableEnPassant(setup: Setup): readonly string[] {
  const position = fields(setup);
  const rank = setup.turn === 'w' ? '6' : '3';
  return [...'abcdefgh']
    .map((file) => file + rank)
    .filter(
      (enPassant) =>
        !fenConsistencyError({ ...position, castling: '-', enPassant })
    );
}

function retainedRights(setup: Setup) {
  return (
    [...availableRights(setup)]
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
  const e = props.edit;
  const chosen = () => {
    const code = e.tool();
    return code ? name(code, e.white()) : t`Eraser`;
  };
  return (
    <>
      <Section purpose="commands">
        <Action
          scope="command"
          purpose="alternative"
          label={t`White pieces`}
          selected={e.white() && !!e.tool()}
          run={() => e.color(true)}
        />
        <Action
          scope="command"
          purpose="alternative"
          label={t`Black pieces`}
          selected={!e.white() && !!e.tool()}
          run={() => e.color(false)}
        />
        <Action
          scope="command"
          purpose="alternative"
          label={t`Eraser`}
          selected={!e.tool()}
          run={() => e.setTool(null)}
        />
      </Section>
      <Section purpose="commands">
        <For each={PIECES}>
          {(code, i) => (
            <Action
              scope="command"
              purpose="alternative"
              label={(e.white() ? '♔♕♖♗♘♙' : '♚♛♜♝♞♟')[i()]}
              name={name(code, e.white())}
              selected={e.tool() === code}
              run={() => e.setTool(code)}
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
  const e = props.edit;
  return (
    <Section purpose="commands">
      <Action
        scope="command"
        purpose="alternative"
        label={t`Undo`}
        disabled={!e.canUndo()}
        run={e.undo}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Redo`}
        disabled={!e.canRedo()}
        run={e.redo}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Flip board`}
        selected={e.flipped()}
        run={e.flip}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Clear board`}
        run={() => {
          e.change(setupFromFen(EMPTY));
          e.color(true);
          e.setTool('k');
        }}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Starting position`}
        run={() => e.change(setupFromFen(START))}
      />
      <Action
        scope="command"
        purpose="alternative"
        label={t`Restore position`}
        run={e.restore}
      />
    </Section>
  );
}

function Castling(props: { edit: Editor }): JSX.Element {
  const { draft, change } = props.edit;
  const options = createMemo(() => availableRights(draft()));
  const set = (key: string) => {
    const current = draft().castling;
    const next = [...options()].filter(
      (right) => current.includes(right) !== (right === key)
    );
    change({ ...draft(), castling: next.join('') || '-' });
  };
  return (
    <Show when={options()}>
      <Narrative purpose="label">{t`Castling rights`}</Narrative>
      <Section purpose="commands">
        <For each={[...'KQkq']}>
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
                selected={draft().castling.includes(key)}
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
  const e = props.edit;
  const targets = createMemo(() => availableEnPassant(e.draft()));
  return (
    <>
      <Section purpose="commands">
        <Action
          scope="command"
          purpose="alternative"
          label={t`White to move`}
          selected={e.draft().turn === 'w'}
          run={() => e.turn('w')}
        />
        <Action
          scope="command"
          purpose="alternative"
          label={t`Black to move`}
          selected={e.draft().turn === 'b'}
          run={() => e.turn('b')}
        />
      </Section>
      <Castling edit={e} />
      <Show when={targets().length > 0}>
        <Narrative purpose="label">{t`En passant target`}</Narrative>
        <Section purpose="commands">
          <For each={['-', ...targets()]}>
            {(ep) => (
              <Action
                scope="command"
                purpose="alternative"
                label={ep === '-' ? t`None` : ep}
                selected={e.draft().ep === ep}
                run={() => e.change({ ...e.draft(), ep, halfmove: 0 })}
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

function FenCopy(props: {
  readonly fen: string;
  readonly edited: boolean;
  readonly restore: () => void;
}) {
  return (
    <Show
      when={!props.edited}
      fallback={
        <Action
          purpose="alternative"
          label={t`Restore current FEN`}
          run={props.restore}
        />
      }
    >
      <StudyCopy format="FEN" text={props.fen} />
    </Show>
  );
}

type FenProps = {
  readonly fen: string;
  readonly analyze: (fen: string) => void;
};

export function StudyFen(props: FenProps): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const [draft, setDraft] = createSignal<string>();
  const [invalid, setInvalid] = createSignal(false);
  const current = createMemo(() =>
    expanded() ? canonicalPosition(props.fen) : null
  );
  const value = () => draft() ?? current() ?? '';
  const edit = (text: string) => {
    setDraft(text === current() ? undefined : text);
    setInvalid(false);
  };
  const analyze = () => {
    const position = canonicalPosition(value());
    if (position) props.analyze(position);
    else setInvalid(true);
  };
  return (
    <Section purpose="form">
      <Action
        purpose="support"
        label={expanded() ? t`Hide FEN` : t`Share or import FEN`}
        run={() => setExpanded((v) => !v)}
      />
      <Show when={expanded()}>
        <ResponseField
          meaning="description"
          accessibleName={t`Position FEN`}
          placeholder={t`Paste FEN`}
          value={value()}
          limit={FEN_LIMIT + 1}
          onEdit={edit}
          help={t`Copy the current position or paste a FEN to start a new analysis. Your saved lines stay in the library.`}
          invalid={invalid()}
          error={
            invalid()
              ? t`Invalid FEN. Check the pieces, side to move, castling rights, en passant square and move counters.`
              : undefined
          }
        />
        <Show when={current()} keyed>
          {(fen) => (
            <FenCopy
              fen={fen}
              edited={value() !== fen}
              restore={() => edit(fen)}
            />
          )}
        </Show>
        <Action
          label={t`Analyze FEN`}
          disabled={!value().trim()}
          run={analyze}
        />
      </Show>
    </Section>
  );
}
