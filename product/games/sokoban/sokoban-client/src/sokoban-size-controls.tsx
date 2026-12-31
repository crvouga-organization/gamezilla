import { createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { SokobanBoard } from '@product/sokoban-shared/sokoban-types';
import type { JSX } from '@solidjs/web';

/** Resizing can remove pieces. Only apply the new dimensions when confirmed. */
export function SokobanSizeControls(props: {
  board: Pick<SokobanBoard, 'width' | 'height'>;
  disabled: boolean;
  onResize: (columns: number, rows: number) => void;
}): JSX.Element {
  const { t } = useLingui();
  const [columns, setColumns] = createSteadySignal(() =>
    String(props.board.width)
  );
  const [rows, setRows] = createSteadySignal(() => String(props.board.height));
  const whole = (text: string): number =>
    /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
  return (
    <Details
      purpose="configuration"
      title={t`Board size · ${props.board.width} × ${props.board.height}`}
      toggleTestId="sokoban-size-toggle"
      dataSet={{ testid: 'sokoban-size' }}
    >
      <Section purpose="form">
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
        </Section>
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
