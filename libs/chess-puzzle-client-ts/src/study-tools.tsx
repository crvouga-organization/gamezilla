import { t } from '@lingui/core/macro';
import { studyVariations } from '@pkgs/chess-companion-shared-ts/chess-reader';
import { ecoAt } from '@pkgs/chess-companion-shared-ts/openings';
import {
  type ChessLine,
  NOTATION_LIMIT,
  readNotation,
  writePgn,
} from '@pkgs/chess-rules-shared-ts/notation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { ResponseField } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { MAX_PLIES } from './study-book';
import { trace } from './study-lines';
import type { StudyState } from './study-session';

type Tools = { state: StudyState; load: (line: ChessLine) => void };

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
            ? t`Use a valid position or a standard game of up to ${MAX_PLIES} half-moves.`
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
          run={() => edit(writePgn(props.state.path()))}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={t`Export FEN`}
          run={() => edit(props.state.fen())}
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
      <For
        each={lines()}
        fallback={
          <Narrative purpose="metadata">
            {s.status() || t`No continuation`}
          </Narrative>
        }
      >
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
        <Action
          scope="item"
          purpose="alternative"
          label={engine() ? t`Hide engine` : t`Show engine`}
          run={() => toggleEngine((v) => !v)}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={exchange() ? t`Close notation` : t`Import or export`}
          run={() => toggleExchange((v) => !v)}
        />
      </Section>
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
      <Show when={exchange()}>
        <Exchange state={props.state} load={props.load} />
      </Show>
    </Section>
  );
}
