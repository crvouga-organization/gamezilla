import { t } from '@lingui/core/macro';
import { ChessEvaluation } from '@pkgs/chess-board-root-client-ts/position';
import { studyVariations } from '@pkgs/chess-companion-shared-ts/chess-reader';
import { ecoAt } from '@pkgs/chess-companion-shared-ts/openings';
import { start960 } from '@pkgs/chess-rules-shared-ts/chess960';
import {
  type ChessLine,
  NOTATION_LIMIT,
  readNotation,
  writePgn,
} from '@pkgs/chess-rules-shared-ts/notation';
import type { Variant } from '@pkgs/chess-rules-shared-ts/variant';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { ResponseField } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { MAX_PLIES } from './study-book';
import { trace } from './study-lines';
import type { StudyState } from './study-session';

type Tools = {
  state: StudyState;
  load: (line: ChessLine, bot?: boolean) => void;
};

function exportPosition(state: StudyState) {
  const line = state.outcome();
  return line?.variant === 'Chess960' ? line.fen : state.fen();
}

function Exchange(props: Tools) {
  const [text, setText] = createSignal('');
  const [invalid, setInvalid] = createSignal(false);
  const edit = (value: string) => {
    setInvalid(false);
    setText(value);
  };
  const load = () => {
    const line = readNotation(text(), MAX_PLIES);
    if (!line) {
      setInvalid(true);
      return;
    }
    props.load(line);
  };
  return (
    <Section purpose="actions">
      <ResponseField
        meaning="description"
        label={t`PGN or FEN`}
        value={text()}
        onEdit={edit}
        limit={NOTATION_LIMIT}
        invalid={invalid()}
        error={
          invalid()
            ? t`Use a valid position or a supported game of up to ${MAX_PLIES} half-moves.`
            : undefined
        }
        help={t`Paste a game or position to load it. Export fills this field for copying.`}
      />
      <Section purpose="tools">
        <Action
          scope="item"
          label={t`Load`}
          disabled={!text().trim()}
          run={load}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={t`Export PGN`}
          run={() =>
            edit(
              writePgn({ ...props.state.path(), variant: props.state.variant })
            )
          }
        />
        <Action
          scope="item"
          purpose="alternative"
          label={t`Export FEN`}
          run={() => edit(exportPosition(props.state))}
        />
      </Section>
    </Section>
  );
}

function scoreLabel(score: number, mate: number | null) {
  if (mate !== null)
    return mate > 0
      ? t`White mates in ${mate}`
      : t`Black mates in ${Math.abs(mate)}`;
  return (score > 0 ? '+' : '') + (score / 100).toFixed(2);
}

function Variations(props: { state: StudyState }) {
  const s = props.state;
  const lines = createMemo(() => studyVariations(s.fen()));
  return (
    <Section purpose="actions">
      <Narrative purpose="label">{t`Engine lines · White’s perspective`}</Narrative>
      <Show
        when={lines()[0]}
        fallback={
          <Narrative purpose="metadata">
            {s.status() || t`No continuation`}
          </Narrative>
        }
      >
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
      <Narrative purpose="metadata">{t`Select a line to play its first move. Scores are local estimates in pawns.`}</Narrative>
      <Action
        scope="item"
        purpose="support"
        label={t`Undo move`}
        disabled={!s.moves().length}
        run={() => s.browse('back')}
      />
    </Section>
  );
}

export function StudyTools(props: Tools) {
  const opening = createMemo(() => ecoAt(props.state.fen()));
  const [engine, toggleEngine] = createSignal(false);
  const [exchange, toggleExchange] = createSignal(false);
  return (
    <Section purpose="actions">
      <Section purpose="tools">
        <Show when={!props.state.variant}>
          <Action
            scope="item"
            purpose="alternative"
            label={engine() ? t`Hide engine` : t`Show engine`}
            run={() => toggleEngine((v) => !v)}
          />
        </Show>
        <Action
          scope="item"
          purpose="alternative"
          label={exchange() ? t`Close notation` : t`Import or export`}
          run={() => toggleExchange((v) => !v)}
        />
      </Section>
      <Action
        purpose="alternative"
        label={props.state.bot ? t`Play both sides` : t`Play bot from here`}
        disabled={
          props.state.waiting() ||
          (!props.state.bot && !props.state.interactive())
        }
        run={() =>
          props.load(
            { ...props.state.path(), variant: props.state.variant },
            !props.state.bot
          )
        }
      />
      <Show when={!props.state.variant && opening()}>
        {(entry) => (
          <Narrative purpose="label">
            {entry().code} · {entry().name}
          </Narrative>
        )}
      </Show>
      <Show when={!props.state.variant}>
        <VariantPicker state={props.state} load={props.load} />
        <FischerRandom state={props.state} load={props.load} />
      </Show>
      <Show when={engine()}>
        <Variations state={props.state} />
      </Show>
      <Show when={exchange()}>
        <Exchange state={props.state} load={props.load} />
      </Show>
    </Section>
  );
}

export function variantName(variant: Variant) {
  if (variant === 'Chess960') return t`Chess960`;
  return variant === 'Three-check' ? t`Three-Check` : t`King of the Hill`;
}
function VariantPicker(props: Tools) {
  const begin = (variant: Variant) =>
    props.load({ position: props.state.fen(), actions: [], variant });
  return (
    <Section purpose="actions">
      <Narrative purpose="label">{t`Play both sides from this position`}</Narrative>
      <Section purpose="tools">
        <Action
          scope="item"
          purpose="alternative"
          label={variantName('King of the Hill')}
          run={() => begin('King of the Hill')}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={variantName('Three-check')}
          run={() => begin('Three-check')}
        />
      </Section>
    </Section>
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
        label={show() ? t`Hide Chess960 setup` : t`Set up Chess960`}
        run={() => toggle((v) => !v)}
      />
      <Show when={show()}>
        <ResponseField
          meaning="description"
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

function variantGoal(state: StudyState) {
  const outcome = state.outcome();
  if (!outcome) return '';
  if (outcome.variant === 'Chess960')
    return t`Use the castle buttons when the king and rook have a safe path.`;
  if (outcome.variant === 'King of the Hill')
    return t`Reach d4, e4, d5 or e5 with your king, or checkmate.`;
  return t`Checks · White ${outcome.checks.w}/3 · Black ${outcome.checks.b}/3`;
}

export function VariantStatus(props: { state: StudyState }) {
  return (
    <Show when={props.state.outcome()}>
      {(_outcome) => (
        <Section purpose="actions">
          <Narrative purpose="label">{variantGoal(props.state)}</Narrative>
          <Narrative purpose="metadata">{t`Local play. Export PGN in My lines to keep this game.`}</Narrative>
        </Section>
      )}
    </Show>
  );
}
export function VariantControls(props: {
  state: StudyState;
  leave: () => void;
}) {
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
      <Action
        label={props.state.bot ? t`Take back turn` : t`Undo move`}
        disabled={
          props.state.bot
            ? !props.state.bot.canUndo()
            : !props.state.moves().length
        }
        run={() => props.state.browse('back')}
      />
      <Action
        purpose="alternative"
        label={props.state.variant ? t`Standard study` : t`Stop bot`}
        run={props.leave}
      />
    </>
  );
}

export function BotStyle(props: { state: StudyState }) {
  const bot = props.state.bot;
  if (!bot) return null;
  return (
    <>
      <Narrative purpose="label">{t`Local bot · Take back turn undoes both moves.`}</Narrative>
      <Show when={bot.repertoire()}>
        <Narrative purpose="metadata">
          {bot.counter()
            ? t`Counterplay · Sicilian against e4, Nf6 against d4`
            : t`Classical · e5 against e4, d5 against d4`}
        </Narrative>
        <Action
          scope="item"
          purpose="alternative"
          disabled={bot.waiting()}
          label={
            bot.counter() ? t`Switch to Classical` : t`Switch to Counterplay`
          }
          run={bot.switchStyle}
        />
      </Show>
    </>
  );
}
