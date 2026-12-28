import { screenCapture } from '@platform/ui-semantic-client/testing/examples';
import type {
  BugReportAnnotation,
  FeedbackCategory,
} from '@product/feedback-shared/types';
import { createSignal, untrack } from 'solid-js';
import {
  BugReportFormView,
  type BugReportFormViewProps,
} from './bug-report-form';
import type { BugReportState } from './controller';

export const autoScreenshot: BugReportState['screenshots'] = [
  { id: 'auto', url: screenCapture('Board') },
];

export const markedUpScreenshots: BugReportState['screenshots'] = [
  { id: 'marked', url: screenCapture('Board'), annotated: true },
  { id: 'second', url: screenCapture('Lobby') },
];

export const sampleAnnotations: readonly BugReportAnnotation[] = [
  {
    index: 1,
    subject: {
      testIds: ['play-start-btn', 'chess-lobby'],
      component: 'Button',
      screen: 'chess-lobby',
      name: 'Start match',
      role: 'button',
      box: { x: 24, y: 120, width: 180, height: 44 },
      viewport: { width: 390, height: 844 },
      pointer: null,
      selectedText: null,
    },
    note: 'Clipped behind safe-area bar on iPhone',
  },
  {
    index: 2,
    subject: {
      testIds: ['clock-pill', 'chess-lobby'],
      component: 'StatusPill',
      screen: 'chess-lobby',
      name: '3:00 Blitz',
      role: 'status',
      box: { x: 240, y: 64, width: 112, height: 32 },
      viewport: { width: 390, height: 844 },
      pointer: null,
      selectedText: null,
    },
    note: 'Label wraps awkwardly at narrow widths',
  },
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
  const [category, setCategory] = createSignal<FeedbackCategory | null>(
    untrack(() => props.category ?? null)
  );
  return (
    <BugReportFormView
      screenshots={props.screenshots}
      attachments={props.attachments}
      annotations={props.annotations}
      adding={props.adding}
      capturing={props.capturing}
      compressing={props.compressing}
      phase={props.phase}
      notice={props.notice}
      waiting={props.waiting}
      category={category()}
      onSelectCategory={(next) => {
        setCategory(next);
        props.onSelectCategory?.(next);
      }}
      onPickElements={props.onPickElements}
      onRemoveAnnotation={props.onRemoveAnnotation}
      onCaptureScreen={props.onCaptureScreen}
      onAnnotateScreenshot={props.onAnnotateScreenshot}
      onRetryWaiting={props.onRetryWaiting}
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
