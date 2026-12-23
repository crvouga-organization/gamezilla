import type { ProductHarnessSnapshotInfo } from '@pkgs/harness-console-shared-ts/ports';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Choice,
  Membership,
  Selection,
} from '@pkgs/ui-semantic-client-ts/semantic-selection';
import {
  formatSnapshotAge,
  formatSnapshotBytes,
  formatSnapshotTitle,
} from './product-harness-snapshot-format';
import {
  useLoadSnapshot,
  type useProductHarnessSnapshots,
} from './use-product-harness-snapshots';
import type { SortKey } from './use-snapshot-chrome-state';

type SnapshotListApi = ReturnType<typeof useProductHarnessSnapshots>;

function SnapshotSurfaceExtra(props: {
  readonly sort: SortKey;
  readonly onSort: (sort: SortKey) => void;
  readonly allChecked: boolean;
  readonly someChecked: boolean;
  readonly checkedCount: number;
  readonly busy: boolean;
  readonly onToggleAll: (next: boolean) => void;
  readonly onDeleteChecked: () => void;
}) {
  return (
    <Section purpose="management">
      <Choice
        purpose="sort"
        accessibleName="Snapshot order"
        options={[
          { key: 'newest', label: 'Newest' },
          { key: 'oldest', label: 'Oldest' },
        ]}
        value={props.sort}
        change={props.onSort}
      />
      <Section purpose="pair">
        <Membership
          label={props.allChecked ? 'Clear' : 'Select all'}
          value={props.allChecked || props.someChecked}
          change={props.onToggleAll}
          disabled={props.busy}
        />
        <Action
          scope="item"
          purpose="request-removal"
          label={
            props.checkedCount === 0
              ? 'Delete'
              : `Delete ${String(props.checkedCount)}`
          }
          disabled={props.busy || props.checkedCount === 0}
          run={props.onDeleteChecked}
        />
      </Section>
    </Section>
  );
}

type SnapshotSelectProps = {
  readonly list: SnapshotListApi;
  readonly sortedSnaps: readonly ProductHarnessSnapshotInfo[];
  readonly snapById: ReadonlyMap<string, ProductHarnessSnapshotInfo>;
  readonly selectValue: string;
  readonly sort: SortKey;
  readonly nowMs: number;
  readonly checkedIds: ReadonlySet<string>;
  readonly compact: boolean;
  readonly onSelectId: (id: string) => void;
  readonly onSort: (sort: SortKey) => void;
  readonly onToggleChecked: (id: string, next: boolean) => void;
  readonly onToggleAll: (next: boolean) => void;
  readonly onDeleteChecked: () => void;
};

function snapshotDetails(props: SnapshotSelectProps, id: string) {
  const snap = props.snapById.get(id);
  if (!snap) return undefined;
  const name = formatSnapshotTitle(snap.createdAtMs);
  return {
    name,
    metadata: formatSnapshotAge(snap.createdAtMs, props.nowMs),
    quantity:
      snap.totalBytes === undefined
        ? undefined
        : formatSnapshotBytes(snap.totalBytes),
    warning: snap.compatible ? undefined : 'outdated',
    membership: {
      label: 'Select snapshot ' + name,
      included: props.checkedIds.has(id),
      change: (next: boolean) => props.onToggleChecked(id, next),
    },
  };
}

export function SnapshotSelect(props: SnapshotSelectProps) {
  const load = useLoadSnapshot(() => props.list);
  const allChecked = () =>
    props.sortedSnaps.length > 0 &&
    props.sortedSnaps.every((s) => props.checkedIds.has(s.id));
  const someChecked = () =>
    props.sortedSnaps.some((s) => props.checkedIds.has(s.id));
  return (
    <Section purpose="snapshot" scope={props.compact ? 'task' : 'item'}>
      <Selection
        purpose="resource"
        accessibleName="Snapshot"
        options={props.sortedSnaps.map((s) => ({
          value: s.id,
          label: formatSnapshotAge(s.createdAtMs, props.nowMs),
          disabled: !s.compatible,
        }))}
        value={props.selectValue}
        change={(id) => {
          const snap = props.snapById.get(id);
          if (snap === undefined || !snap.compatible) return;
          props.onSelectId(id);
          load(id);
        }}
        question="Snapshots"
        management={{
          actions: (
            <SnapshotSurfaceExtra
              sort={props.sort}
              onSort={props.onSort}
              allChecked={allChecked()}
              someChecked={someChecked()}
              checkedCount={props.checkedIds.size}
              busy={props.list.busy}
              onToggleAll={props.onToggleAll}
              onDeleteChecked={props.onDeleteChecked}
            />
          ),
          pending: props.list.busy,
          error: props.list.error,
          details: (id) => snapshotDetails(props, id),
        }}
      />
    </Section>
  );
}
