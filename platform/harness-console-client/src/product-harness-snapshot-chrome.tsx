import type { ProductHarnessSession } from '@platform/harness-console-shared/ports';
import { Command } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { useFindTask } from '@platform/ui-shell-client/tasks';
import { SnapshotChromeModals } from './product-harness-snapshot-modals';
import { SnapshotSelect } from './product-harness-snapshot-select';
import {
  useLoadSnapshot,
  useProductHarnessSnapshots,
  useSaveSnapshot,
} from './use-product-harness-snapshots';
import { useSnapshotChromeState } from './use-snapshot-chrome-state';

type SnapshotListApi = ReturnType<typeof useProductHarnessSnapshots>;
function SnapshotChromeActions(props: {
  readonly list: SnapshotListApi;
  readonly hasCompatibleSelection: boolean;
  readonly selectedId: string | null;
  readonly hasIncompatible: boolean;
  readonly onSaved: (id: string) => void;
  readonly onPurge: () => void;
  readonly openPalette: () => void;
}) {
  const save = useSaveSnapshot(props.list, props.onSaved);
  const load = useLoadSnapshot(props.list);
  return (
    <>
      <Command
        intent="save-snapshot"
        label="Save snapshot"
        disabled={props.list.busy}
        run={save}
      />
      <Command
        intent="reload-snapshot"
        label="Reload current snapshot"
        disabled={props.list.busy || !props.hasCompatibleSelection}
        run={() => {
          if (props.selectedId === null) return;
          load(props.selectedId);
        }}
      />
      {props.hasIncompatible ? (
        <Command
          intent="purge-snapshots"
          label="Purge incompatible snapshots"
          disabled={props.list.busy}
          run={props.onPurge}
        />
      ) : null}
      <Command
        intent="find-command"
        label="Open command palette"
        run={props.openPalette}
      />
    </>
  );
}
export function ProductHarnessSnapshotSurface(props: {
  readonly session: ProductHarnessSession;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const list = useProductHarnessSnapshots(() => props.session);
  const state = useSnapshotChromeState(list);
  const findTask = useFindTask();
  const nowMs = () => {
    list.snaps;
    list.busy;
    return props.session.clock.now();
  };
  return (
    <>
      <CompactSnapshotSurface
        open={() => props.open}
        setOpen={(value) => {
          if (!value) props.onClose();
        }}
        list={list}
        state={state}
        findTask={findTask}
        nowMs={nowMs}
      />
      <SnapshotChromeModals state={state} />
    </>
  );
}
function CompactSnapshotSurface(props: {
  readonly open: () => boolean;
  readonly setOpen: (value: boolean) => void;
  readonly list: SnapshotListApi;
  readonly state: ReturnType<typeof useSnapshotChromeState>;
  readonly findTask: () => void;
  readonly nowMs: () => number;
}) {
  return (
    <Surface
      purpose="commands"
      visible={props.open()}
      onClose={() => props.setOpen(false)}
      title="Snapshots"
      name="Harness snapshots"
      taskId="product-harness-snapshot-controls"
    >
      <Section purpose="chapter">
        <SnapshotSelect
          list={props.list}
          sortedSnaps={props.state.sortedSnaps}
          snapById={props.state.snapById}
          selectValue={props.state.selectedId ?? ''}
          sort={props.state.sort}
          nowMs={props.nowMs()}
          checkedIds={props.state.checkedIds}
          compact
          onSelectId={props.state.setSelectedId}
          onSort={props.state.setSort}
          onToggleChecked={props.state.onToggleChecked}
          onToggleAll={props.state.onToggleAll}
          onDeleteChecked={() =>
            props.state.setPendingDeleteIds([...props.state.checkedIds])
          }
        />
        <Section purpose="attribute">
          <SnapshotChromeActions
            list={props.list}
            hasCompatibleSelection={props.state.hasCompatibleSelection}
            selectedId={props.state.selectedId}
            hasIncompatible={props.state.hasIncompatible}
            onSaved={props.state.setSelectedId}
            onPurge={() => props.state.setPurgeOpen(true)}
            openPalette={props.findTask}
          />
        </Section>
      </Section>
    </Surface>
  );
}
