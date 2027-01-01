import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { RatingHistory } from '@product/game-companion-client/review';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  type Dimension,
  findGames,
  createPersonalIndex,
  matchingScore,
  type PersonalGame,
  type PersonalHistory,
  ratingTrend,
  type Score,
} from './personal-history';

type Props = {
  readonly names: ReadonlyMap<string, string>;
  readonly friends: ReadonlySet<string>;
};
export type Selection = { by: Dimension; key: string };

function ScoreLine(props: { score: Score }) {
  const extra = () =>
    props.score.played - props.score.won - props.score.lost - props.score.draw;
  return (
    <>
      <Plural value={props.score.won} one="# win" other="# wins" /> ·{' '}
      <Plural value={props.score.draw} one="# draw" other="# draws" /> ·{' '}
      <Plural value={props.score.lost} one="# loss" other="# losses" />
      <Show when={extra()}>
        {' '}
        · <Trans>{extra()} unscored</Trans>
      </Show>
      <Show when={props.score.flags}>
        {' '}
        · <Trans>{props.score.flags} lost on time</Trans>
      </Show>
      <Show when={props.score.imported}>
        {' '}
        · <Trans>{props.score.imported} imported</Trans>
      </Show>
    </>
  );
}

export function groupName(by: Dimension, key: string, names: Props['names']) {
  if (by === 'people') return names.get(key) ?? t`Player`;
  if (by === 'colour') return key === 'white' ? t`White` : t`Black`;
  if (by === 'strength')
    return key === 'stronger'
      ? t`Higher rated`
      : key === 'weaker'
        ? t`Lower rated`
        : t`Same rating`;
  return key;
}

type GroupProps = {
  groups: ReadonlyMap<string, Score>;
  by: Dimension;
  names: Props['names'];
  friends: Props['friends'];
  pick?: (selection: Selection) => void;
};
function sortedGroups(props: GroupProps) {
  return Array.from(props.groups)
    .filter(([key]) => props.by !== 'people' || props.friends.has(key))
    .sort((a, b) => b[1].played - a[1].played);
}
function GroupRows(props: GroupProps) {
  const rows = createMemo(() => sortedGroups(props));
  const [limit, more] = createSignal(8);
  return (
    <Section purpose="sequence">
      <Show when={!rows().length}>
        <Narrative purpose="annotation">
          <Trans>No games with friends on this device yet.</Trans>
        </Narrative>
      </Show>
      <Collection scope="sequence">
        <For each={rows().slice(0, limit())}>
          {([key, score]) => {
            const title = () => groupName(props.by, key, props.names);
            const value = () => (
              <Plural value={score.played} one="# game" other="# games" />
            );
            return (
              <Show
                when={props.pick}
                fallback={
                  <Entry
                    behavior="read"
                    title={title()}
                    value={value()}
                    description={<ScoreLine score={score} />}
                  />
                }
              >
                {(pick) => (
                  <Entry
                    behavior="open"
                    title={title()}
                    description={<ScoreLine score={score} />}
                    value={value()}
                    run={() => pick()({ by: props.by, key })}
                    dataSet={{ testid: 'personal-group', sensitive: 'true' }}
                  />
                )}
              </Show>
            );
          }}
        </For>
      </Collection>
      <Show when={rows().length > limit()}>
        <Action
          scope="task"
          purpose="support"
          label={t`Show more results`}
          run={() => more((n) => n + 16)}
        />
      </Show>
    </Section>
  );
}

function Trend(props: { pool: string; rows: readonly PersonalGame[] }) {
  const trend = createMemo(() => ratingTrend(props.rows, props.pool));
  return (
    <Section purpose="sequence">
      <RatingHistory
        label={<Trans>Latest starting rating</Trans>}
        rating={String(trend().values.at(-1) ?? '')}
        values={trend().values}
        showChange={false}
      />
      <Narrative purpose="metadata">
        <Trans>Starting ratings, oldest first. Net change {trend().net}.</Trans>
      </Narrative>
    </Section>
  );
}

type Loaded = Props & { history: PersonalHistory };

function choicesFor(history: PersonalHistory) {
  const choices: { key: Dimension; label: string }[] = [
    { key: 'game', label: t`Game` },
    { key: 'people', label: t`Friends` },
    { key: 'colour', label: t`Colour` },
    { key: 'opening', label: t`Opening` },
    { key: 'clock', label: t`Clock` },
    { key: 'strength', label: t`Opponent` },
    { key: 'pool', label: t`Rating` },
  ];
  return choices.filter(
    ({ key }) => key === 'people' || history.groups[key].size > 0
  );
}

function Overview(
  props: Loaded & {
    by: Dimension;
    change: (by: Dimension) => void;
    pick: (value: Selection) => void;
  }
) {
  return (
    <>
      <Heading purpose="section">
        <Plural
          value={props.history.total.played}
          one="# game"
          other="# games"
        />
      </Heading>
      <Narrative purpose="metadata">
        <ScoreLine score={props.history.total} />
      </Narrative>
      <Choice<Dimension>
        purpose="classification"
        accessibleName={t`Compare results by`}
        options={choicesFor(props.history)}
        value={props.by}
        change={props.change}
        dataSet={{ testid: 'personal-by' }}
      />
      <Show when={props.by === 'strength'}>
        <Narrative purpose="annotation">
          <Trans>
            Compared with the highest rated opponent at the start. Games without
            ratings are left out.
          </Trans>
        </Narrative>
      </Show>
      <GroupRows
        by={props.by}
        names={props.names}
        friends={props.friends}
        groups={props.history.groups[props.by]}
        pick={props.pick}
      />
    </>
  );
}

function Breakdown(
  props: Loaded & { selection: Selection; matches: readonly PersonalGame[] }
) {
  const detail = createMemo(() => ({
    score: props.history.groups[props.selection.by].get(props.selection.key),
    games: props.history.together.get(props.selection.key),
  }));
  return (
    <>
      <Heading purpose="section">
        {groupName(props.selection.by, props.selection.key, props.names)}
      </Heading>
      <Show when={detail().score !== undefined}>
        <Narrative purpose="metadata">
          <ScoreLine score={detail().score ?? matchingScore(props.matches)} />
        </Narrative>
      </Show>
      <Show
        when={props.selection.by === 'people' && detail().games !== undefined}
      >
        <GroupRows
          groups={detail().games ?? new Map()}
          by="game"
          names={props.names}
          friends={props.friends}
        />
      </Show>
      <Show when={props.selection.by === 'pool'}>
        <Trend pool={props.selection.key} rows={props.matches} />
      </Show>
    </>
  );
}

/** Compare the current search and outcome, then narrow the list to one group. */
export function PersonalComparison(
  props: Loaded & {
    query: string;
    initial: Selection | undefined;
    apply: (group: Selection) => void;
  }
) {
  const [by, change] = createSignal<Dimension>(() => props.initial?.by ?? 'game');
  const [selection, pick] = createSignal(() => props.initial);
  const history = createMemo(() => {
    if (!props.query) return props.history;
    const rows = findGames(props.history, props.query, props.names);
    return createPersonalIndex().replace(rows);
  });
  const dimension = () =>
    choicesFor(history()).some((option) => option.key === by()) ? by() : 'game';
  const selected = createMemo(() => {
    const group = selection();
    if (!group || !history().groups[group.by].has(group.key)) return;
    if (group.by === 'people' && !props.friends.has(group.key)) return;
    return group;
  });
  return (
    <Section purpose="workflow" dataSet={{ sensitive: 'true' }}>
      <Show
        when={selected()}
        fallback={
          <Overview
            history={history()}
            friends={props.friends}
            names={props.names}
            by={dimension()}
            change={change}
            pick={pick}
          />
        }
      >
        {(group) => (
          <>
            <Action
              scope="item"
              purpose="support"
              task="back"
              label={t`All comparisons`}
              run={() => pick(undefined)}
            />
            <Breakdown
              history={history()}
              names={props.names}
              friends={props.friends}
              selection={group()}
              matches={findGames(history(), '', props.names, group())}
            />
            <Action
              purpose="primary"
              label={t`Show games`}
              run={() => props.apply(group())}
              dataSet={{ testid: 'personal-show-games' }}
            />
          </>
        )}
      </Show>
    </Section>
  );
}
