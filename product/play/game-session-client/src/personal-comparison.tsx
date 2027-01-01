import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { useDeviceBack } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { RatingHistory } from '@product/game-companion-client/review';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import {
  createPersonalIndex,
  type Dimension,
  findGames,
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
          <Trans>No games with friends in these results.</Trans>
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
  props: Loaded & { selection: Selection; back: () => void; apply: () => void }
) {
  const detail = createMemo(() => {
    const { by, key } = props.selection;
    const score = props.history.groups[by].get(key);
    return {
      score: score && { ...score },
      games: props.history.together.get(key),
    };
  });
  return (
    <>
      <Action
        scope="item"
        purpose="support"
        task="back"
        label={t`All comparisons`}
        run={props.back}
      />
      <Heading purpose="section">
        {groupName(props.selection.by, props.selection.key, props.names)}
      </Heading>
      <Show when={detail().score}>
        {(score) => (
          <Narrative purpose="metadata">
            <ScoreLine score={score()} />
          </Narrative>
        )}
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
        <Trend pool={props.selection.key} rows={props.history.rows} />
      </Show>
      <Action
        purpose="primary"
        label={t`Show games`}
        run={props.apply}
        dataSet={{ testid: 'personal-show-games' }}
      />
    </>
  );
}

type ComparisonProps = Loaded & {
  query: string;
  initial: Selection | undefined;
  apply: (group: Selection) => void;
};

function Comparison(
  props: ComparisonProps & {
    by: Dimension;
    change: (by: Dimension) => void;
  }
) {
  const [selection, pick] = createSignal(untrack(() => props.initial));
  const history = createMemo(() => {
    if (!props.query) return props.history;
    const rows = findGames(props.history, props.query, props.names);
    return createPersonalIndex().replace(rows);
  });
  const dimension = () =>
    choicesFor(history()).some((option) => option.key === props.by)
      ? props.by
      : 'game';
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
            change={props.change}
            pick={pick}
          />
        }
      >
        {(group) => (
          <Breakdown
            history={history()}
            names={props.names}
            friends={props.friends}
            selection={group()}
            back={() => pick(undefined)}
            apply={() => props.apply(group())}
          />
        )}
      </Show>
    </Section>
  );
}

export function CompareGames(props: ComparisonProps & { disabled: boolean }) {
  const [by, change] = createSignal<Dimension>('game');
  const [open, setOpen] = createSignal(false);
  const launcher = useContinuation();
  const close = () => {
    setOpen(false);
    launcher.resume();
  };
  useDeviceBack(() => (open() ? close : undefined), '/profile?tab=matches');
  return (
    <>
      <Action
        scope="item"
        purpose="support"
        label={t`Compare`}
        opens="dialog"
        expanded={open()}
        continuation={launcher}
        run={() => setOpen(true)}
        disabled={props.disabled}
        dataSet={{ testid: 'personal-compare' }}
      />
      <Surface
        purpose="activity"
        visible={open()}
        onClose={close}
        title={t`Compare results`}
        closeDataSet={{ testid: 'personal-compare-close' }}
        dataSet={{ testid: 'personal-comparison', sensitive: 'true' }}
      >
        <Show when={open()}>
          <Comparison
            history={props.history}
            names={props.names}
            friends={props.friends}
            by={by()}
            change={change}
            query={props.query}
            initial={props.initial}
            apply={(group) => {
              props.apply(group);
              close();
            }}
          />
        </Show>
      </Surface>
    </>
  );
}
