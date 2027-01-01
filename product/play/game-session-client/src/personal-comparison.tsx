import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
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
  Phrase,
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
  localDate,
  type PersonalGame,
  type PersonalHistory,
  ratingTrend,
  type Score,
} from './personal-history';
import { revealHistoryItem } from './personal-history-focus';

type Props = {
  readonly names: ReadonlyMap<string, string>;
  readonly friends: ReadonlySet<string>;
};
export type Selection = { by: Dimension; key: string };

function ScoreLine(props: { score: Score }) {
  const extra = () =>
    props.score.played - props.score.won - props.score.lost - props.score.draw;
  return (
    <Section purpose="unit">
      <Narrative purpose="metadata">
        <Plural value={props.score.won} one="# win" other="# wins" /> ·{' '}
        <Plural value={props.score.draw} one="# draw" other="# draws" /> ·{' '}
        <Plural value={props.score.lost} one="# loss" other="# losses" />
        <Show when={extra()}>
          {' '}
          · <Trans>{extra()} unscored</Trans>
        </Show>
      </Narrative>
      <Show when={props.score.flags || props.score.imported}>
        <Narrative purpose="metadata">
          <Show when={props.score.flags}>
            <Plural
              value={props.score.flags}
              one="Includes # loss on time."
              other="Includes # losses on time."
            />{' '}
          </Show>
          <Show when={props.score.imported}>
            <Plural
              value={props.score.imported}
              one="# game imported."
              other="# games imported."
            />
          </Show>
        </Narrative>
      </Show>
    </Section>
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

type GroupProps = Props & {
  groups: ReadonlyMap<string, Score>;
  by: Dimension;
  selected?: string | undefined;
  pick?: (selection: Selection | undefined) => void;
};
function groupKeys(props: GroupProps) {
  return Array.from(props.groups)
    .filter(([key]) => props.by !== 'people' || props.friends.has(key))
    .sort((a, b) => b[1].played - a[1].played)
    .map(([key]) => key);
}
function GroupTitle(props: { name: string; played: number }) {
  return (
    <>
      {props.name}
      <Phrase purpose="metadata">
        {' · '}
        <Plural value={props.played} one="# game" other="# games" />
      </Phrase>
    </>
  );
}

function GroupEntry(props: {
  name: string;
  score: Score;
  expanded: boolean;
  toggle: (() => void) | undefined;
}) {
  const title = () => (
    <GroupTitle name={props.name} played={props.score.played} />
  );
  return (
    <Show
      when={props.toggle}
      fallback={
        <Entry
          behavior="read"
          title={title()}
          description={<ScoreLine score={props.score} />}
        />
      }
    >
      {(toggle) => (
        <Entry
          behavior="disclose"
          expanded={props.expanded}
          title={props.expanded ? t`All comparisons` : title()}
          description={!props.expanded && <ScoreLine score={props.score} />}
          run={toggle()}
          dataSet={{
            testid: 'personal-group',
            kind: 'comparison-group',
            sensitive: 'true',
          }}
        />
      )}
    </Show>
  );
}

function GroupRows(props: GroupProps) {
  const keys = createMemo(() => groupKeys(props));
  const [limit, more] = createSignal(8);
  const visible = () =>
    props.selected ? [props.selected] : keys().slice(0, limit());
  function toggle(key: string) {
    const origin = document.activeElement;
    if (props.selected) {
      more(Math.max(limit(), keys().indexOf(key) + 1));
      props.pick?.(undefined);
    } else props.pick?.({ by: props.by, key });
    if (origin?.matches('[data-kind="comparison-group"]'))
      queueMicrotask(() => revealHistoryItem(origin));
  }
  return (
    <Section purpose="sequence">
      <Show when={!keys().length}>
        <Narrative purpose="annotation">
          <Trans>No games with friends in these results.</Trans>
        </Narrative>
      </Show>
      <Collection scope="sequence">
        <For each={visible()}>
          {(key) => (
            <GroupEntry
              name={groupName(props.by, key, props.names)}
              score={present(props.groups.get(key), 'comparison group')}
              expanded={props.selected === key}
              toggle={props.pick && (() => toggle(key))}
            />
          )}
        </For>
      </Collection>
      <Show when={!props.selected && keys().length > limit()}>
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
  const { i18n } = useLingui();
  const trend = createMemo(() => ratingTrend(props.rows, props.pool));
  const latest = () => trend().values.at(-1);
  const dates = createMemo(() => {
    const { firstAt, lastAt } = trend();
    if (firstAt === undefined || lastAt === undefined) return;
    if (!localDate(firstAt) || !localDate(lastAt)) return;
    return dateTimeFormat(i18n().locale, { dateStyle: 'medium' }).formatRange(
      firstAt,
      lastAt
    );
  });
  return (
    <Section purpose="sequence">
      <RatingHistory
        label={<Trans>Latest starting rating</Trans>}
        rating={String(latest() ?? '')}
        values={trend().values}
      />
      <Narrative purpose="metadata">
        <Show
          when={trend().values.length > 1}
          fallback={
            <Trans>Rating change for this game was {trend().net}.</Trans>
          }
        >
          <Trans>
            Starting ratings from {trend().values[0]} to {latest()}, oldest
            first.
          </Trans>
        </Show>{' '}
        {dates()}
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

function Overview(props: {
  history: PersonalHistory;
  by: Dimension;
  change: (by: Dimension) => void;
}) {
  return (
    <Section purpose="workflow">
      <Heading purpose="section">
        <Plural
          value={props.history.total.played}
          one="# game"
          other="# games"
        />
      </Heading>
      <ScoreLine score={props.history.total} />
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
    </Section>
  );
}

function Breakdown(
  props: Loaded & { selection: Selection; apply: () => void }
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
      <Show when={detail().score}>
        {(score) => (
          <>
            <Heading purpose="section">
              <GroupTitle
                name={groupName(
                  props.selection.by,
                  props.selection.key,
                  props.names
                )}
                played={score().played}
              />
            </Heading>
            <ScoreLine score={score()} />
          </>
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
      <Section purpose="view" active={!selected()}>
        <Show when={!selected()}>
          <Overview
            history={history()}
            by={dimension()}
            change={props.change}
          />
        </Show>
      </Section>
      <GroupRows
        by={dimension()}
        names={props.names}
        friends={props.friends}
        groups={history().groups[dimension()]}
        selected={selected()?.key}
        pick={pick}
      />
      <Show when={selected()}>
        {(group) => (
          <Breakdown
            history={history()}
            names={props.names}
            friends={props.friends}
            selection={group()}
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
        run={() => {
          if (props.initial) change(props.initial.by);
          setOpen(true);
        }}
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
