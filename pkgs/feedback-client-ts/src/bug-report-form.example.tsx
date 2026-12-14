import { screenCapture } from '@pkgs/ui-semantic-client-ts/testing/examples';
import { createSignal, untrack } from 'solid-js';
import {
  BugReportFormView,
  type BugReportFormViewProps,
} from './bug-report-form';
import type { BugReportState } from './controller';
export const autoScreenshot: BugReportState['screenshots'] = [
  { id: 'auto', url: screenCapture('Board') },
];

export const fullScreenshots: BugReportState['screenshots'] = [
  ...autoScreenshot,
  { id: 'second', url: screenCapture('Lobby') },
  { id: 'third', url: screenCapture('Settings') },
  { id: 'fourth', url: screenCapture('Profile') },
];

export const someAttachments: BugReportState['attachments'] = [
  { id: 'video', name: 'board-froze.mp4', size: 3_400_000 },
  { id: 'log', name: 'console.log', size: 12_000 },
];

export const fullAttachments: BugReportState['attachments'] = [
  ...someAttachments,
  { id: 'trace', name: 'trace.zip', size: 800_000 },
  { id: 'notes', name: 'notes.pdf', size: 250_000 },
];

export function EditableBugReport(props: BugReportFormViewProps) {
  const [description, setDescription] = createSignal(
    untrack(() => props.description)
  );
  return (
    <BugReportFormView
      screenshots={props.screenshots}
      attachments={props.attachments}
      adding={props.adding}
      compressing={props.compressing}
      phase={props.phase}
      notice={props.notice}
      waiting={props.waiting}
      onAddFiles={props.onAddFiles}
      onRemoveScreenshot={props.onRemoveScreenshot}
      onRemoveAttachment={props.onRemoveAttachment}
      onSend={props.onSend}
      onDiscard={props.onDiscard}
      onClose={props.onClose}
      description={description()}
      onDescribe={(value) => {
        setDescription(value);
        props.onDescribe(value);
      }}
    />
  );
}
