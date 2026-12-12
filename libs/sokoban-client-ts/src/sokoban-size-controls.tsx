import type { SokobanBoard } from '@libs/sokoban-shared-ts/sokoban-types';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { DisclosureCard } from '@pkgs/ui-root-client-ts/disclosure-card';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Field } from '@pkgs/ui-root-client-ts/semantic-field';
import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

/**
 * The board's size, set once and then out of the way: one closed line
 * ("Board size · 7 × 6") after the board on a phone; open under the tools
 * beside the board where there is room. Resizing can remove pieces, so a
 * new size applies only when chosen.
 */
export function SokobanSizeControls(props: {
  board: Pick<SokobanBoard, 'width' | 'height'>;
  disabled: boolean;
  onResize: (columns: number, rows: number) => void;
}): JSX.Element {
  const { t } = useLingui();
  const mode = useLayoutMode();
  const [columns, setColumns] = createSignal(() => String(props.board.width));
  const [rows, setRows] = createSignal(() => String(props.board.height));
  const whole = (text: string): number =>
    /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
  return (
    <DisclosureCard
      title={t`Board size · ${props.board.width} × ${props.board.height}`}
      defaultOpen={mode() === 'wide'}
      toggleTestId="sokoban-size-toggle"
      dataSet={{ testid: 'sokoban-size' }}
    >
      <StackHorizontal gap="sm" align="end">
        <Field
          meaning="dimension"
          label={t`Columns`}
          value={columns()}
          limit={3}
          disabled={props.disabled}
          onEdit={setColumns}
          dataSet={{ testid: 'sokoban-columns' }}
        />
        <Field
          meaning="dimension"
          label={t`Rows`}
          value={rows()}
          limit={3}
          disabled={props.disabled}
          onEdit={setRows}
          dataSet={{ testid: 'sokoban-rows' }}
        />
        <Action
          purpose="alternative"
          label={t`Change size`}
          disabled={props.disabled}
          run={() => props.onResize(whole(columns()), whole(rows()))}
          dataSet={{ testid: 'sokoban-resize' }}
        />
      </StackHorizontal>
    </DisclosureCard>
  );
}
