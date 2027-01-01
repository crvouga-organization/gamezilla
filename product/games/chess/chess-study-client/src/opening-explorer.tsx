import { i18n } from '@lingui/core';
import { plural, t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { ecoAt } from '@product/chess-companion-shared/openings';
import { positionPartOf } from '@product/chess-rules-shared/fen';
import { OPENING_MINIMUM } from '@product/chess-rules-shared/opening-position';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  type Lookup,
  namedOpeningMoves,
  openingScores,
  type Reply,
  SCORE_MINIMUM,
} from './opening-lookup';
import { play, START } from './study-lines';
import { loadOpening } from './wall-opening';

type Props = {
  position: string;
  play: (uci: string) => void;
  disabled?: boolean | undefined;
  lookup?: Lookup | undefined;
};

function takeaway(
  moves: Reply[],
  side: string,
  alternative: Reply | undefined
) {
  const first = moves[0];
  if (!first) return '';
  const { san, score, games } = first;
  if (games < OPENING_MINIMUM)
    return t`Too few games per move to spot a clear trend.`;
  if (games === moves[1]?.games)
    return t`${san} tied for most played. ${side} scored ${score}% with it.`;
  if (alternative && alternative.score >= score + 3)
    return t`${san} was played most. ${side} scored ${score}% with it and ${alternative.score}% with ${alternative.san}.`;
  return t`${san} was played most. ${side} scored ${score}% with it.`;
}

function resultCounts(wins: number, draws: number, losses: number) {
  return [
    plural(wins, { one: '# win', other: '# wins' }),
    plural(draws, { one: '# draw', other: '# draws' }),
    plural(losses, { one: '# loss', other: '# losses' }),
  ].join(' · ');
}

function ReplyList(
  props: Props & {
    shown: readonly Reply[];
    total: () => number;
    side: string;
  }
) {
  return (
    <Collection
      scope="topic"
      title={t`${props.side}’s score`}
      summary={t`A win earns one point and a draw earns half. Tap a move to try it.`}
    >
      <For each={props.shown}>
        {({ san, uci, score, games, wins, draws, losses }) => {
          const title = createMemo(() => {
            const next = play(props.position, uci);
            const opening = next && ecoAt(next.fen);
            return opening ? t`${san} · ${opening.name}` : san;
          });
          const share = () =>
            games / props.total() < 0.0005
              ? t`Under 0.1%`
              : i18n.number(games / props.total(), {
                  style: 'percent',
                  maximumFractionDigits: 1,
                });
          const counts = () => resultCounts(wins, draws, losses);
          const gamesLabel = () =>
            plural(games, { one: '# game', other: '# games' });
          const frequency = () => t`${gamesLabel()} (${share()})`;
          return (
            <Entry
              behavior="perform"
              title={title()}
              description={t`${frequency()} · ${counts()}`}
              value={t`${score}%`}
              name={t`Play ${title()}, ${frequency()}, ${counts()}, ${score}% for ${props.side}`}
              disabled={props.disabled}
              run={() => props.play(uci)}
            />
          );
        }}
      </For>
    </Collection>
  );
}

function Results(props: Props & { moves: Reply[] }) {
  const [all, setAll] = createSignal(false);
  const [order, setOrder] = createSignal<'games' | 'score'>('games');
  const scores = createMemo(() => openingScores(props.moves));
  const ranked = () => order() === 'score';
  const replies = () => (ranked() ? scores() : props.moves);
  const total = createMemo(() => props.moves.reduce((n, m) => n + m.games, 0));
  const number = (n: number) => i18n.number(n);
  const side = () => (props.position.includes(' w ') ? t`White` : t`Black`);
  return (
    <Section purpose="sequence">
      <Show when={scores().length > 1}>
        <Choice<'games' | 'score'>
          purpose="sort"
          accessibleName={t`Compare replies`}
          options={[
            { key: 'games', label: t`Most played` },
            { key: 'score', label: t`Highest score` },
          ]}
          value={order()}
          change={(next) => {
            setAll(false);
            setOrder(next);
          }}
        />
      </Show>
      <Narrative purpose="instruction" update="event">
        {ranked()
          ? t`Only moves played at least ${SCORE_MINIMUM} times, ranked by ${side()}’s score. Move frequencies include all games.`
          : takeaway(props.moves, side(), scores()[0])}
      </Narrative>
      <Narrative purpose="metadata">{t`${number(total())} rated games · Lichess, January 2013`}</Narrative>
      <ReplyList
        position={props.position}
        play={props.play}
        disabled={props.disabled}
        shown={all() ? replies() : replies().slice(0, 4)}
        total={total}
        side={side()}
      />
      <Show when={replies().length > 4}>
        <Action
          purpose="support"
          scope="item"
          expanded={all()}
          label={
            all() ? t`Show top four` : t`Show all ${replies().length} moves`
          }
          run={() => setAll(!all())}
        />
      </Show>
      <Narrative purpose="metadata">{t`These are past results. A few games can give a misleading score.`}</Narrative>
    </Section>
  );
}

function searchText(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

function NamedMoves(props: Props) {
  const [query, setQuery] = createSignal('');
  const moves = createMemo(() => namedOpeningMoves(props.position));
  const found = createMemo(() => {
    const term = searchText(query());
    return moves().filter(({ san, uci, name, code }) =>
      searchText(`${san} ${uci} ${name} ${code}`).includes(term)
    );
  });
  return (
    <Show when={moves().length}>
      <Show when={moves().length > 4}>
        <Field
          meaning="search"
          accessibleName={t`Find a named move`}
          placeholder={t`Move, opening or code`}
          value={query()}
          onEdit={setQuery}
        />
      </Show>
      <Show
        when={found().length}
        fallback={
          <Narrative
            purpose="instruction"
            update="event"
          >{t`No named moves match this search.`}</Narrative>
        }
      >
        <Collection
          scope="topic"
          title={t`Named moves on this device`}
          summary={t`Listed by opening name. Choose a move to explore it.`}
        >
          <For each={found()}>
            {({ san, uci, code, name }) => (
              <Entry
                behavior="perform"
                title={t`${san} · ${name}`}
                value={code}
                name={t`Play ${san} · ${name}, ${code}`}
                disabled={props.disabled}
                run={() => props.play(uci)}
              />
            )}
          </For>
        </Collection>
      </Show>
    </Show>
  );
}

function useReplies(props: Props) {
  const [retry, setRetry] = createSignal(0);
  const [moves, setMoves] = createSignal<Reply[] | null>();
  const title = createMemo(() => {
    const entry = ecoAt(props.position);
    if (entry) return entry.code + ' · ' + entry.name;
    return positionPartOf(props.position) === positionPartOf(START)
      ? t`Starting position`
      : t`Unclassified position`;
  });
  createSteadyEffect(
    () => ({ fen: props.position, attempt: retry() }),
    ({ fen }) => {
      let current = true;
      setMoves(undefined);
      void (props.lookup ?? loadOpening)(fen).then((result) => {
        if (current) setMoves(result);
      });
      return () => {
        current = false;
      };
    }
  );
  return { moves, title, reload: () => setRetry((n) => n + 1) };
}

export function OpeningResults(props: Props): JSX.Element {
  const { moves, title, reload } = useReplies(props);
  return (
    <Section purpose="sequence">
      <Narrative purpose="label">{title()}</Narrative>
      <Switch
        fallback={
          <Narrative
            purpose="metadata"
            update="event"
          >{t`Finding moves…`}</Narrative>
        }
      >
        <Match when={moves() === null}>
          <Narrative
            purpose="annotation"
            meaning="failure"
            update="event"
          >{t`Couldn’t load these games. Reconnect and try again.`}</Narrative>
          <Action
            purpose="alternative"
            label={t`Retry opening explorer`}
            run={reload}
          />
        </Match>
        <Match when={moves()} keyed>
          {(found) => (
            <Show
              when={found.length}
              fallback={
                <Narrative
                  purpose="metadata"
                  update="event"
                >{t`No sample here. We show positions with at least ${OPENING_MINIMUM} games in the first six moves of each side.`}</Narrative>
              }
            >
              <Results
                position={props.position}
                play={props.play}
                moves={found}
                disabled={props.disabled}
              />
            </Show>
          )}
        </Match>
      </Switch>
      <Show when={moves() !== undefined && !moves()?.length}>
        <NamedMoves
          position={props.position}
          disabled={props.disabled}
          play={props.play}
        />
      </Show>
    </Section>
  );
}

export function ReviewExplorer(props: Props): JSX.Element {
  const [open, toggle] = createSignal(false);
  return (
    <>
      <Action
        purpose="alternative"
        expanded={open()}
        label={open() ? t`Hide opening explorer` : t`Opening explorer`}
        run={() => toggle(!open())}
      />
      <Show when={open()}>
        <OpeningResults
          lookup={props.lookup}
          position={props.position}
          play={props.play}
          disabled={props.disabled}
        />
      </Show>
    </>
  );
}

export function StudyExplorer(
  props: Props & { line: string; back: () => void }
): JSX.Element {
  const [open, toggle] = createSignal(false);
  return (
    <>
      <Action
        purpose="alternative"
        scope="item"
        opens="dialog"
        label={t`Opening explorer`}
        run={() => toggle(true)}
      />
      <Show when={open()}>
        <Surface
          purpose="review"
          title={t`Opening explorer`}
          visible
          onClose={() => toggle(false)}
        >
          <Section purpose="workflow">
            <Show when={props.line}>
              <Narrative purpose="identifier">{props.line}</Narrative>
              <Action
                purpose="alternative"
                scope="item"
                task="back"
                label={t`Undo move`}
                run={props.back}
              />
            </Show>
            <OpeningResults
              lookup={props.lookup}
              position={props.position}
              play={props.play}
              disabled={props.disabled}
            />
          </Section>
        </Surface>
      </Show>
    </>
  );
}
