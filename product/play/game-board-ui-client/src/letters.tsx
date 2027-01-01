import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createUniqueId, For, Show } from 'solid-js';
import { TileRack, type TileRackTile } from './tile-rack';
import {
  WordTileBoard,
  type WordTileBoardCell,
  type WordTileCursor,
  type WordTileSquare,
} from './word-tile-board';
import {
  type TileBagLetter,
  type TileBagWord,
  WordTileBagContent,
  WordTileBlankContext,
  WordTileLetterChoices,
  WordTileWorkbench,
  WordTileWorkspace,
} from './word-tile-workbench';

export {
  type MoveChoice,
  MoveChoices,
} from './word-tile-workbench/word-tile-moves';
export type { TileBagLetter, TileBagWord };

export type LetterCell = WordTileBoardCell;
type LetterCursor = WordTileCursor;
export type HeldLetter = TileRackTile;
export type Bonus = WordTileSquare;
const files = 'abcdefghijklmnopqrstu'.split('');
const ranks = files.map((_, i) => String(i + 1));
export function bonusMark(square: WordTileSquare): string {
  return { DL: t`2L`, TL: t`3L`, DW: t`2W`, TW: t`3W`, start: '★' }[square];
}

function startOnly(square: Bonus) {
  return square === 'start' ? bonusMark(square) : '';
}

type Base = { cells: readonly LetterCell[]; testId: string };

/** Show the word position and allow changes only for an editing task. */
export function WordPosition(
  props: Base &
    ({ task: 'edit'; change: (id: string) => void } | { task: 'review' })
) {
  return (
    <WordTileBoard
      readOnly={props.task === 'review'}
      measure={props.task === 'review' ? 'compact' : 'full'}
      label={
        props.task === 'review'
          ? t`Puzzle board, fifteen columns and fifteen rows`
          : t`Puzzle board to edit, fifteen columns and fifteen rows`
      }
      testId={props.testId}
      columnLabels={files.slice(0, Math.sqrt(props.cells.length))}
      rowLabels={ranks.slice(0, Math.sqrt(props.cells.length))}
      cells={props.cells}
      squareText={bonusMark}
      onActivate={props.task === 'edit' ? props.change : undefined}
    />
  );
}

export type LetterRules =
  | { mode: 'observe' }
  | { mode: 'exchange'; select: (id: string) => void }
  | {
      mode: 'place';
      select: (id: string) => void;
      swap: (id: string, other: string) => void;
      place: (id: string, square: string) => void;
      move: (source: string, to: string | null) => void;
      eligible: (id: string) => boolean;
      choose: (id: string) => void;
      cursor?: LetterCursor | null | undefined;
      onBoardKey?: ((event: KeyboardEvent, id: string) => boolean) | undefined;
    };

type Turn = {
  letters: readonly HeldLetter[];
  rules: LetterRules;
  controls: { commands: JSX.Element; response: JSX.Element } | null;
};
type Offer = { message: JSX.Element; answers: JSX.Element | null };
type Play = Base & { points: boolean; bonuses: boolean; finished: boolean } & (
    | {
        task: 'puzzle';
        practice?: boolean;
        turn: Turn;
        progress: JSX.Element;
        blank: JSX.Element;
      }
    | {
        task: 'match';
        turn: Turn | null;
        scoring: JSX.Element;
        offer?: Offer | null | undefined;
        /** The board shows a recorded game, so there is no rack to keep private. */
        replay?: boolean | undefined;
      }
  );

function active(play: Play) {
  const rules = play.turn?.rules;
  return rules?.mode === 'place' ? rules : undefined;
}

function recorded(play: Play): boolean {
  return play.task === 'match' && play.replay === true;
}

function Squares(props: { play: Play; id: string }) {
  const readOnly = () =>
    (props.play.turn?.rules.mode ?? 'observe') === 'observe';
  const placementId = () => (active(props.play) ? props.id : undefined);
  const board = () => (
    <WordTileBoard
      dropBoardId={placementId()}
      onMoveTile={(source, to) => active(props.play)?.move(source, to)}
      readOnly={readOnly()}
      measure="compact"
      label={
        props.play.task === 'puzzle'
          ? t`Puzzle board, fifteen columns and fifteen rows`
          : t`Word board, fifteen columns and fifteen rows`
      }
      testId={props.play.testId}
      columnLabels={files.slice(0, Math.sqrt(props.play.cells.length))}
      rowLabels={ranks.slice(0, Math.sqrt(props.play.cells.length))}
      cells={props.play.cells}
      squareText={props.play.bonuses ? bonusMark : startOnly}
      showPoints={props.play.points}
      canActivate={(id) => active(props.play)?.eligible(id) ?? false}
      onActivate={(id) => active(props.play)?.choose(id)}
      cursor={active(props.play)?.cursor}
      onBoardKey={(event, id) =>
        active(props.play)?.onBoardKey?.(event, id) ?? false
      }
    />
  );
  return (
    <Show when={props.play.task === 'puzzle'} fallback={board()}>
      <Section purpose="puzzle">{board()}</Section>
    </Show>
  );
}

function Rack(props: { play: Play; id: string }) {
  const placement = () => {
    const rules = active(props.play);
    return rules
      ? { boardId: props.id, swap: rules.swap, place: rules.place }
      : undefined;
  };
  return (
    <Show
      when={props.play.turn}
      fallback={
        <Show when={!props.play.finished && !recorded(props.play)}>
          <Narrative purpose="overview">{t`Racks stay private to their players.`}</Narrative>
        </Show>
      }
    >
      {(turn) => (
        <Show when={!props.play.finished || turn().letters.length > 0}>
          <TileRack
            enteringPractice={
              props.play.task === 'puzzle' && props.play.practice === true
            }
            placement={placement()}
            label={t`Your rack`}
            testId={`${props.play.testId}-rack`}
            tiles={turn().letters}
            showPoints={props.play.points}
            onActivate={(id) => {
              const rules = turn().rules;
              if (rules.mode !== 'observe') rules.select(id);
            }}
          />
        </Show>
      )}
    </Show>
  );
}

function Commands(props: { play: Play; part: 'response' | 'commands' }) {
  const permitted = () =>
    props.play.task === 'match'
      ? props.play.turn?.controls != null
      : props.part === 'response' || !props.play.finished;
  const content = () => props.play.turn?.controls?.[props.part];
  return (
    <Show when={permitted()}>
      <Section purpose="playDetails">
        <Show when={props.play.task === 'match'} fallback={content()}>
          <WordTileWorkbench>{content()}</WordTileWorkbench>
        </Show>
      </Section>
    </Show>
  );
}

function offered(play: Play): Offer | null {
  return play.task === 'match' ? (play.offer ?? null) : null;
}

function OfferPart(props: { children: JSX.Element }) {
  return (
    <Show when={props.children}>
      <Section purpose="playDetails">
        <WordTileWorkbench>{props.children}</WordTileWorkbench>
      </Section>
    </Show>
  );
}

function TurnWorkspace(props: { play: Play }) {
  const id = createUniqueId();
  return (
    <WordTileWorkspace
      task={props.play.task}
      notice={props.play.task === 'match' ? props.play.scoring : undefined}
      finished={props.play.task === 'match' && props.play.finished}
      board={<Squares play={props.play} id={id} />}
      rack={
        <Show when={props.play.task === 'match' || !props.play.finished}>
          <Rack play={props.play} id={id} />
        </Show>
      }
      actions={
        <Show
          when={offered(props.play)}
          fallback={<Commands play={props.play} part="commands" />}
        >
          {(offer) => <OfferPart>{offer().answers}</OfferPart>}
        </Show>
      }
      feedback={
        <Show
          when={offered(props.play)}
          fallback={<Commands play={props.play} part="response" />}
        >
          {(offer) => <OfferPart>{offer().message}</OfferPart>}
        </Show>
      }
    />
  );
}

/** Private letters never enter the observer's model. One placement permission governs taps, drag and keyboard. */
export function WordPlay(props: Play) {
  const progress = () => (props.task === 'puzzle' ? props.progress : undefined);
  const blank = () => (props.task === 'puzzle' ? props.blank : undefined);
  return (
    <Show
      when={props.task === 'puzzle'}
      fallback={
        <Show when={props.finished ? 'review' : 'playing'} keyed>
          {(_mode) => <TurnWorkspace play={props} />}
        </Show>
      }
    >
      <Section purpose="puzzleSession">
        <Section purpose="playDetails">
          <Section purpose="supplement">{progress()}</Section>
        </Section>
        {blank()}
        <TurnWorkspace play={props} />
      </Section>
    </Show>
  );
}

const prospectPurpose = {
  prompt: 'overview',
  playable: 'conclusion',
  pending: 'objective',
} as const;

/**
 * One status line under the board: what to do first, what the proposed word
 * scores, or why it cannot be played yet.
 */
export function WordProspect(
  props:
    | { state: 'waiting' }
    | {
        state: 'prompt' | 'playable' | 'pending';
        message: string;
        testId: string;
      }
) {
  const result = () => (props.state === 'waiting' ? undefined : props);
  return (
    <Show
      when={result()}
      fallback={<Narrative purpose="annotation">{'\u00a0'}</Narrative>}
    >
      {(value) => (
        <Section
          purpose="unit"
          dataSet={{ testid: `${value().testId}-preview` }}
        >
          <Narrative
            purpose={prospectPurpose[value().state]}
            update="event"
            dataSet={{ testid: `${value().testId}-status` }}
          >
            <Show when={value().state === 'prompt'} fallback={value().message}>
              <Supplement purpose="instruction">{value().message}</Supplement>
              {'\u00a0'}
            </Show>
          </Narrative>
        </Section>
      )}
    </Show>
  );
}

/** The letter a placed blank plays: chosen here, changeable until submitted. */
export function BlankChoice(props: {
  testId: string;
  bonuses: boolean;
  onChoose: (letter: string) => void;
  onCancel: () => void;
  cells: readonly WordTileBoardCell[];
  index: number;
  summary: string;
}): JSX.Element {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

  return (
    <Surface
      purpose="decision"
      visible
      onClose={props.onCancel}
      title={t`Choose the letter your blank plays`}
      name={t`Choose the letter your blank plays`}
    >
      <Section purpose="progress">
        <WordTileBlankContext
          cells={props.cells}
          index={props.index}
          summary={props.summary}
          squareText={props.bonuses ? bonusMark : startOnly}
          testId={props.testId}
        />
        <WordTileLetterChoices
          label={t`Choose the letter your blank plays`}
          onLetter={props.onChoose}
        >
          <For each={letters}>
            {(letter) => (
              <Action
                purpose="alternative"
                label={letter}
                dataSet={{ testid: `${props.testId}-blank-${letter}` }}
                run={() => props.onChoose(letter)}
              />
            )}
          </For>
        </WordTileLetterChoices>
        <Action
          purpose="alternative"
          label={t`Cancel blank placement`}
          run={props.onCancel}
        />
      </Section>
    </Surface>
  );
}

/** Unseen tile inventory and words currently on the board. */
export function TileBagDrawer(props: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly testId: string;
  readonly bagCount: number;
  readonly opponentRackCount: number;
  readonly vowels: number;
  readonly consonants: number;
  readonly blanks: number;
  readonly letters: readonly TileBagLetter[];
  readonly history?: readonly TileBagWord[] | undefined;
  readonly words: readonly TileBagWord[];
  readonly viewerSeated: boolean;
}): JSX.Element {
  return (
    <Surface
      purpose="details"
      visible={props.visible}
      onClose={props.onClose}
      title={t`Tile bag & board words`}
      name={t`Tile bag & board words`}
      dataSet={{ testid: `${props.testId}-tile-bag-surface` }}
    >
      <Section purpose="chapter">
        <WordTileBagContent
          testId={props.testId}
          bagCount={props.bagCount}
          opponentRackCount={props.opponentRackCount}
          vowels={props.vowels}
          consonants={props.consonants}
          blanks={props.blanks}
          letters={props.letters}
          history={props.history}
          words={props.words}
          viewerSeated={props.viewerSeated}
        />
      </Section>
    </Surface>
  );
}
