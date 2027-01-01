import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { ChessEvaluation } from '@product/chess-board-client/position';
import {
  type KingExit,
  studyEnding,
  studyVariations,
  type TrappedKing,
} from '@product/chess-companion-shared/chess-reader';
import { ecoAt } from '@product/chess-companion-shared/openings';
import { start960 } from '@product/chess-rules-shared/chess960';
import type { ChessLine } from '@product/chess-rules-shared/notation';
import { type Variant, variantLine } from '@product/chess-rules-shared/variant';
import { pieceName } from '@product/chess-study-client/chess-move-words';
import {
  MAX_PLIES,
  type TrainingSide,
} from '@product/chess-study-client/study-book';
import {
  type ComputerGame,
  levels,
} from '@product/chess-study-client/study-computer';
import { START, trace } from '@product/chess-study-client/study-lines';
import type { StudyState } from '@product/chess-study-client/study-session';
import { createMemo, createSignal, For, Show } from 'solid-js';

type Tools = {
  state: StudyState;
  load: (line: ChessLine) => void;
};

function scoreLabel(score: number, mate: number | null) {
  if (mate !== null)
    return mate > 0
      ? t`White mates in ${mate}`
      : t`Black mates in ${Math.abs(mate)}`;
  return (score > 0 ? '+' : '') + (score / 100).toFixed(2);
}

function sources(pieces: TrappedKing['checkers']) {
  return pieces
    .map(({ piece, square }) => t`${pieceName(piece)} on ${square}`)
    .join(', ');
}

function explainKing(end: TrappedKing, side: string) {
  const { checkers, king } = end;
  if (!checkers.length)
    return t`The king on ${king} is safe, but ${side} has no legal move.`;
  const from = sources(checkers);
  if (checkers.length > 1)
    return t`Double check on ${king} from ${from}. The king has no escape.`;
  return t`The ${from} checks the king on ${king}. No legal move stops the check.`;
}

function exitReason({ square, blocked, guards }: KingExit, side: string) {
  if (blocked)
    return t`${square} · Occupied by ${side}’s ${pieceName(blocked)}.`;
  return t`${square} · Covered by the ${sources(guards)}.`;
}

function KingSquares(props: { end: TrappedKing }) {
  const [open, toggle] = createSignal(false);
  const white = props.end.turn === 'w';
  const side = white ? t`White` : t`Black`;
  const mate = white ? t`Checkmate · Black wins` : t`Checkmate · White wins`;
  return (
    <Section purpose="actions">
      <Narrative purpose="label" update="event">
        {props.end.checkers.length ? mate : t`Stalemate · Draw`}
      </Narrative>
      <Narrative purpose="instruction" testId="study-king-status">
        {explainKing(props.end, side)}
      </Narrative>
      <Action
        purpose="alternative"
        scope="item"
        label={open() ? t`Hide king squares` : t`Inspect king squares`}
        expanded={open()}
        dataSet={{ testid: 'study-inspect-king' }}
        run={() => toggle(!open())}
      />
      <Show when={open()}>
        <For each={props.end.exits}>
          {(exit) => (
            <Narrative purpose="metadata" testId={'study-exit-' + exit.square}>
              {exitReason(exit, side)}
            </Narrative>
          )}
        </For>
      </Show>
    </Section>
  );
}

function StudyEnding(props: { fen: string }) {
  return (
    <Show when={props.fen} keyed>
      {(fen) => {
        const end = studyEnding(fen);
        if (end && typeof end === 'object') return <KingSquares end={end} />;
        return (
          <Narrative purpose="instruction" update="event">
            {end === 'material'
              ? t`Draw. Neither side has enough material to checkmate.`
              : end === 'fifty moves'
                ? t`Draw. Fifty moves by each side have passed without a capture or a pawn move.`
                : t`No continuation`}
          </Narrative>
        );
      }}
    </Show>
  );
}

function Variations(props: { state: StudyState }) {
  const s = props.state;
  const lines = createMemo(() => studyVariations(s.fen()));
  return (
    <Section purpose="actions">
      <Narrative purpose="label">{t`Engine lines · White’s perspective`}</Narrative>
      <Show when={lines()[0]} fallback={<StudyEnding fen={s.fen()} />}>
        {(best) => (
          <ChessEvaluation
            score={best().score}
            mate={best().mate}
            label={t`Evaluation from White’s perspective: ${scoreLabel(best().score, best().mate)}`}
          >
            <For each={lines()}>
              {(line) => {
                const moves = () =>
                  trace(s.fen(), line.actions)
                    .map((move) => move.san)
                    .join(' ');
                const score = scoreLabel(line.score, line.mate);
                return (
                  <Action
                    scope="item"
                    purpose="alternative"
                    label={t`${score} · ${moves()}`}
                    disabled={s.moves().length >= MAX_PLIES}
                    run={() => s.attempt(line.actions[0] ?? '')}
                  />
                );
              }}
            </For>
          </ChessEvaluation>
        )}
      </Show>
      <Show when={lines().length > 0}>
        <Narrative purpose="metadata">{t`Select a line to play its first move. Scores are local estimates in pawns.`}</Narrative>
      </Show>
      <Show when={s.moves().length > 0}>
        <Action
          scope="item"
          purpose="support"
          label={t`Undo move`}
          run={() => s.browse('back')}
        />
      </Show>
    </Section>
  );
}

/** The study tools: browse the moves, take one back and ask for a hint. */
export function StudyTools(props: Tools) {
  const opening = createMemo(() => ecoAt(props.state.fen()));
  const [engine, toggleEngine] = createSignal(false);
  return (
    <Section purpose="actions">
      <Action
        scope="item"
        purpose="alternative"
        expanded={engine()}
        dataSet={{ testid: 'study-engine' }}
        label={engine() ? t`Hide engine` : t`Show engine`}
        run={() => toggleEngine((v) => !v)}
      />
      <Show when={opening()}>
        {(entry) => (
          <Narrative purpose="label">
            {entry().code} · {entry().name}
          </Narrative>
        )}
      </Show>
      <Show when={engine()}>
        <Variations state={props.state} />
      </Show>
      <VariantPicker state={props.state} load={props.load} />
      <FischerRandom state={props.state} load={props.load} />
    </Section>
  );
}

export function variantName(variant: Variant) {
  if (variant === 'Chess960') return t`Chess960`;
  return variant === 'Three-check' ? t`Three-Check` : t`King of the Hill`;
}
function VariantPicker(props: Tools) {
  const candidates = ['King of the Hill', 'Three-check'] as const;
  const playable = createMemo(() =>
    candidates.filter(
      (variant) => variantLine(props.state.fen(), [], variant)?.result === null
    )
  );
  const begin = (variant: Variant) =>
    props.load({ position: props.state.fen(), actions: [], variant });
  return (
    <Show when={playable().length > 0}>
      <Section purpose="actions">
        <Narrative purpose="label">{t`Play both sides from this position`}</Narrative>
        <Section purpose="tools">
          <For each={playable()}>
            {(variant) => (
              <Action
                scope="item"
                purpose="alternative"
                dataSet={{
                  testid:
                    variant === 'Three-check'
                      ? 'study-three-check'
                      : 'study-hill',
                }}
                label={variantName(variant)}
                run={() => begin(variant)}
              />
            )}
          </For>
        </Section>
      </Section>
    </Show>
  );
}
function FischerRandom(props: Tools) {
  const [show, toggle] = createSignal(false);
  const [seed, edit] = createSignal('3');
  const valid = () => /^\d{1,3}$/.test(seed()) && Number(seed()) < 960;
  return (
    <Section purpose="actions">
      <Action
        purpose="alternative"
        expanded={show()}
        label={show() ? t`Hide Chess960 setup` : t`Set up Chess960`}
        run={() => toggle((v) => !v)}
      />
      <Show when={show()}>
        <Field
          meaning="digits"
          label={t`Chess960 position`}
          help={t`Choose 0–959. Position 518 has the standard layout.`}
          value={seed()}
          onEdit={edit}
          limit={3}
          invalid={!valid()}
          error={!valid() ? t`Enter a number from 0 to 959.` : undefined}
        />
        <Action
          purpose="alternative"
          label={t`Start Chess960`}
          disabled={!valid()}
          run={() =>
            props.load({
              position: start960(Number(seed())),
              actions: [],
              variant: 'Chess960',
            })
          }
        />
      </Show>
    </Section>
  );
}

type VariantBoard = Pick<StudyState, 'outcome' | 'attempt' | 'interactive'>;
function variantGoal(outcome: ReturnType<StudyState['outcome']>) {
  if (!outcome) return '';
  if (outcome.variant === 'Chess960')
    return t`Use the castle buttons when the king and rook have a safe path.`;
  if (outcome.variant === 'King of the Hill')
    return t`Reach d4, e4, d5 or e5 with your king, or checkmate.`;
  return t`Checks · White ${outcome.checks.w}/3 · Black ${outcome.checks.b}/3`;
}

export function VariantStatus(props: {
  outcome: StudyState['outcome'];
  practice?: boolean;
}) {
  return (
    <Show when={props.outcome()}>
      {(outcome) => (
        <Section purpose="actions">
          <Narrative purpose="label">{variantGoal(outcome())}</Narrative>
          <Show when={!props.practice}>
            <Narrative purpose="metadata">{t`Local play. Export PGN in Study tools to keep this game.`}</Narrative>
          </Show>
        </Section>
      )}
    </Show>
  );
}
export function CastleControls(props: { state: VariantBoard }) {
  const castles = () => {
    const line = props.state.outcome();
    return line?.variant === 'Chess960' ? line.castles : [];
  };
  return (
    <>
      <For each={castles()}>
        {(castle) => (
          <Action
            purpose="alternative"
            label={
              castle.san.startsWith('O-O-O')
                ? t`Castle queenside`
                : t`Castle kingside`
            }
            disabled={!props.state.interactive()}
            run={() => props.state.attempt(castle.uci)}
          />
        )}
      </For>
    </>
  );
}

type Level = ComputerGame['level'];
type Opponent = ComputerGame['opponent'];

function name(key: Level) {
  return {
    first: t`First steps`,
    learner: t`Learner`,
    casual: t`Casual`,
    steady: t`Steady`,
    sharp: t`Sharp`,
    skilled: t`Skilled`,
    advanced: t`Advanced`,
    summit: t`Summit`,
  }[key];
}

function label(key: Level) {
  const { rating } = present(
    levels.find((level) => level.key === key),
    'selected practice level'
  );
  return t`${name(key)} · ~${rating}`;
}

const players = { ellis: 'Ellis', kit: 'Kit', rue: 'Rue' } as const;

function style(key: Opponent) {
  if (key === 'kit')
    return t`Kit looks for checks and captures to keep the pressure on.`;
  if (key === 'rue')
    return t`Rue develops pieces early and prefers to castle before trading.`;
  return t`Ellis balances attack and defense without favoring trades.`;
}

export function opponentLabel(config: ComputerGame) {
  return t`${players[config.opponent]} · ${label(config.level)}`;
}

export function NextLevel(props: {
  config: ComputerGame;
  start: (config: ComputerGame) => void;
}) {
  const index = levels.findIndex(({ key }) => key === props.config.level);
  const next = levels[index + 1];
  if (!next) return null;
  return (
    <Action
      purpose="primary"
      label={t`Try ${label(next.key)}`}
      run={() => props.start({ ...props.config, level: next.key })}
    />
  );
}

function canPlay(state: StudyState) {
  if (!state.interactive()) return false;
  if (state.variant) return true;
  const status = state.boardStatus();
  return status && !status.isCheckmate && !status.isDraw;
}

function OpponentChoice(props: {
  value: Opponent;
  select: (key: Opponent) => void;
}) {
  return (
    <>
      <Choice<Opponent>
        purpose="mode"
        accessibleName={t`Opponent`}
        value={props.value}
        change={props.select}
        options={(['ellis', 'kit', 'rue'] as const).map((key) => ({
          key,
          label: players[key],
          testid: 'opponent-' + key,
        }))}
      />
      <Narrative purpose="instruction" update="event">
        {style(props.value)}
      </Narrative>
    </>
  );
}

function LevelChoice(props: { value: Level; select: (level: Level) => void }) {
  return (
    <>
      <Choice<Level>
        purpose="mode"
        accessibleName={t`Computer level`}
        value={props.value}
        change={props.select}
        options={levels.map(({ key }) => ({
          key,
          label: label(key),
          testid: 'level-' + key,
        }))}
      />
      <Narrative purpose="metadata">{t`Estimates come from standard chess games between levels. Your rating and study stay unchanged.`}</Narrative>
    </>
  );
}

export function ComputerStart(props: {
  state?: StudyState;
  start: (config: ComputerGame) => void;
}) {
  const [open, toggle] = createSignal(false);
  const [level, choose] = createSignal<Level>('steady');
  const [opponent, select] = createSignal<Opponent>('ellis');
  const start = (side: TrainingSide) => {
    toggle(false);
    props.start({
      position: props.state?.line.position ?? START,
      history: props.state?.moves() ?? [],
      variant: props.state?.variant,
      side,
      level: level(),
      opponent: opponent(),
    });
  };
  return (
    <Show when={!props.state || canPlay(props.state)}>
      <Action
        purpose="alternative"
        scope="item"
        label={props.state ? t`Play from here` : t`Play the computer`}
        dataSet={{ testid: 'study-computer' }}
        opens="dialog"
        run={() => toggle(true)}
      />
      <Show when={open()}>
        <Surface
          purpose="setup"
          title={t`Play against the computer`}
          visible
          onClose={() => toggle(false)}
          closeDataSet={{ testid: 'study-computer-cancel' }}
        >
          <Section purpose="workflow">
            <OpponentChoice value={opponent()} select={select} />
            <LevelChoice value={level()} select={choose} />
            <Section purpose="tools">
              <Action
                purpose="alternative"
                scope="choice"
                label={t`Play as White`}
                dataSet={{ testid: 'study-play-white' }}
                run={() => start('white')}
              />
              <Action
                purpose="alternative"
                scope="choice"
                label={t`Play as Black`}
                run={() => start('black')}
              />
            </Section>
          </Section>
        </Surface>
      </Show>
    </Show>
  );
}
