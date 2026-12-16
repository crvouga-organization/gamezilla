import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import {
  type ClipboardCopy,
  CopyToClipboardField,
} from '@pkgs/ui-root-client-ts/copy-to-clipboard-field';
import type { JSX } from '@solidjs/web';
import type { Tracking } from './structure-policy';

export type { ClipboardCopy };

type TransferProps = {
  label: JSX.Element;
  value: string;
  copy: ClipboardCopy;
  dataSet?: Tracking;
} & (
  | {
      purpose: 'identifier' | 'revision';
      explanation: LocalizedString;
      acknowledgement?: never;
      copyDataSet?: never;
    }
  | {
      purpose: 'record' | 'position';
      explanation?: LocalizedString;
      acknowledgement: LocalizedString;
      copyDataSet?: Tracking;
    }
);

/** A read-only value for reuse elsewhere, including copy feedback and recovery. */
export function Transfer(props: TransferProps): JSX.Element {
  return (
    <CopyToClipboardField
      label={props.label}
      value={props.value}
      copy={props.copy}
      selectable={props.purpose === 'revision'}
      helperText={props.explanation}
      copiedLabel={props.acknowledgement}
      dataSet={props.dataSet}
      triggerDataSet={props.copyDataSet}
    />
  );
}
