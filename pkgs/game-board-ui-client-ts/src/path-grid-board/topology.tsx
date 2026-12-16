import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import styles from './path-grid-board.module.css';

export type PathGridTopology = {
  readonly deadEndCells?: readonly number[] | undefined;
  readonly unreachableCells?: readonly number[] | undefined;
  readonly blockedPairs?: readonly string[] | undefined;
  readonly hintedCell?: number | undefined;
};

const EMPTY_CELLS: ReadonlySet<number> = new Set();

function sameCellSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const entry of a) if (!b.has(entry)) return false;
  return true;
}

export function createTopologyFeedback(
  topology: () => PathGridTopology | undefined,
  solved: () => boolean | undefined
) {
  const deadEnds = createMemo(
    () => {
      const cells = topology()?.deadEndCells;
      return cells?.length ? new Set(cells) : EMPTY_CELLS;
    },
    { equals: sameCellSet }
  );
  const unreachable = createMemo(
    () => {
      const cells = topology()?.unreachableCells;
      return cells?.length ? new Set(cells) : EMPTY_CELLS;
    },
    { equals: sameCellSet }
  );
  const warning = createMemo<'blocked' | 'dead-end' | 'unreachable' | null>(
    () => {
      if (solved() === true) return null;
      const report = topology();
      if (report?.blockedPairs?.length) return 'blocked';
      if (report?.deadEndCells?.length) return 'dead-end';
      if (report?.unreachableCells?.length) return 'unreachable';
      return null;
    }
  );
  return { deadEnds, unreachable, warning };
}

export function TopologyWarning(props: {
  kind: 'blocked' | 'dead-end' | 'unreachable' | null;
}): JSX.Element {
  return (
    <Show when={props.kind}>
      {(kind) => (
        <div
          class={styles['topology-warning']}
          role="status"
          data-testid="numberlink-topology-warning"
          data-kind={kind()}
        >
          <Show
            when={kind() === 'blocked'}
            fallback={
              <Show
                when={kind() === 'dead-end'}
                fallback={
                  <Trans>Unreachable cells — backtrack to leave space</Trans>
                }
              >
                <Trans>Dead end — backtrack to keep a path through</Trans>
              </Show>
            }
          >
            <Trans>Pair blocked — backtrack or clear a crossing path</Trans>
          </Show>
        </div>
      )}
    </Show>
  );
}
