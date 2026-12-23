import { behaviorStatechart } from '@libs/synthetic-population-shared-ts/behavior-statechart';
import type { Inspection } from '@libs/synthetic-population-shared-ts/inspection';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Section,
  Supplementary,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

type BehaviorNode = typeof behaviorStatechart.root;
type BehaviorValue = Parameters<
  typeof behaviorStatechart.resolveState
>[0]['value'];

const WALK_LIMIT = 256;

function walkBounded<Item extends object>(
  roots: readonly Item[],
  children: (item: Item) => readonly Item[],
  visit: (item: Item) => void
): boolean {
  const pending = [...roots].reverse();
  for (let step = 0; step < WALK_LIMIT; step++) {
    const next = pending.pop();
    if (next === undefined) return true;
    visit(next);
    pending.push(...[...children(next)].reverse());
  }
  return pending.length === 0;
}

type BehaviorRow = { readonly node: BehaviorNode; readonly depth: number };

function childRows(row: BehaviorRow): readonly BehaviorRow[] {
  return Object.values(row.node.states).map((node) => ({
    node,
    depth: row.depth + 1,
  }));
}

function listBehaviorRows(): readonly BehaviorRow[] {
  const rows: BehaviorRow[] = [];
  const roots = Object.values(behaviorStatechart.root.states).map((node) => ({
    node,
    depth: 0,
  }));
  const complete = walkBounded(roots, childRows, (row) => {
    rows.push(row);
  });
  if (!complete)
    throw new RangeError('The behavior statechart exceeds the row walk limit');
  return rows;
}

const BEHAVIOR_ROWS = listBehaviorRows();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBehaviorValue(value: unknown): value is BehaviorValue {
  const check = { wellFormed: true };
  const complete = walkBounded(
    [{ value }],
    (entry) => {
      if (isRecord(entry.value))
        return Object.values(entry.value).map((child) => ({ value: child }));
      return [];
    },
    (entry) => {
      if (typeof entry.value !== 'string' && !isRecord(entry.value))
        check.wellFormed = false;
    }
  );
  return check.wellFormed && complete;
}

type StatePathEntry = {
  readonly path: readonly string[];
  readonly value: unknown;
};

function nextStatePaths(
  prefix: readonly string[],
  value: unknown
): readonly StatePathEntry[] {
  if (typeof value === 'string')
    return [{ path: [...prefix, value], value: undefined }];
  if (isRecord(value))
    return Object.entries(value).map(([key, child]) => ({
      path: [...prefix, key],
      value: child,
    }));
  return [];
}

function activeStatePaths(value: unknown): ReadonlySet<string> {
  const paths = new Set<string>();
  const complete = walkBounded(
    nextStatePaths([], value),
    (entry) => nextStatePaths(entry.path, entry.value),
    (entry) => {
      paths.add(entry.path.join('.'));
    }
  );
  if (!complete)
    throw new RangeError('The active behavior state exceeds the walk limit');
  return paths;
}

function activeBehaviorPaths(
  snapshot: Inspection | null,
  activity: string
): ReadonlySet<string> | null {
  try {
    const raw: unknown =
      snapshot === null ? activity : JSON.parse(snapshot.state);
    if (!isBehaviorValue(raw))
      throw new TypeError('The behavior state is not a state value');
    return activeStatePaths(
      behaviorStatechart.resolveState({ value: raw }).value
    );
  } catch {
    return null;
  }
}

function Indented(props: {
  depth: number;
  children: JSX.Element;
}): JSX.Element {
  const wrapped = createMemo(() => {
    assert.inRange(
      props.depth,
      0,
      WALK_LIMIT,
      'statechart indentation depth must be within walk limit'
    );
    return Array.from({ length: props.depth }).reduce<JSX.Element>(
      (content) => (
        <Supplementary subject="statechart">
          <Section purpose="workspace">{content}</Section>
        </Supplementary>
      ),
      props.children
    );
  });
  return <>{wrapped()}</>;
}

function BehaviorStateRow(props: {
  row: BehaviorRow;
  active: () => ReadonlySet<string> | null;
}): JSX.Element {
  const { t } = useLingui();
  const selected = () =>
    props.active()?.has(props.row.node.path.join('.')) ?? false;
  return (
    <Indented depth={props.row.depth}>
      <Entry
        behavior="read"
        title={props.row.node.key}
        value={selected() ? t`Current` : ''}
        selected={selected()}
        dataSet={{
          testid: `synthetic-population-state-${props.row.node.path.join('-')}`,
        }}
      />
    </Indented>
  );
}

export function SyntheticUserStatechart(props: {
  activity: string;
  snapshot: Inspection | null;
}): JSX.Element {
  const active = createMemo(() =>
    activeBehaviorPaths(props.snapshot, props.activity)
  );
  return (
    <Collection scope="topic" title={<Trans>Behavior Statechart</Trans>}>
      <For each={BEHAVIOR_ROWS}>
        {(row) => <BehaviorStateRow row={row} active={active} />}
      </For>
      <Show when={props.snapshot}>
        {(snapshot) => (
          <>
            <Entry
              behavior="read"
              title={<Trans>Active state</Trans>}
              value={snapshot().state}
            />
            <Entry
              behavior="read"
              title={<Trans>Available transitions</Trans>}
              value={snapshot().transitions.join(', ')}
            />
          </>
        )}
      </Show>
    </Collection>
  );
}
