import type { SokobanBoard } from '@libs/sokoban-shared-ts/sokoban-types';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Details } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

/** Resizing can remove pieces. Only apply the new dimensions when confirmed. */
export function SokobanSizeControls(props: {
  board: Pick<SokobanBoard, 'width' | 'height'>;
  disabled: boolean;
  onResize: (columns: number, rows: number) => void;
}): JSX.Element {
  const { t } = useLingui();
  const [columns, setColumns] = createSignal(() => String(props.board.width));
  const [rows, setRows] = createSignal(() => String(props.board.height));
  const whole = (text: string): number =>
    /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
  return (
    <Details
      purpose="configuration"
      title={t`Board size · ${props.board.width} × ${props.board.height}`}
      toggleTestId="sokoban-size-toggle"
      dataSet={{ testid: 'sokoban-size' }}
    >
      <Section purpose="editor">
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
      </Section>
    </Details>
  );
}
