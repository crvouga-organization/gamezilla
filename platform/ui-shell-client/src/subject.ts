import type { BrowserPort } from '@platform/feedback-shared/browser';
import type { BugReportSubject } from '@platform/feedback-shared/types';
import {
  installContextMenu,
  type SubjectActions,
  sessions,
} from './context-menu';

export type { SubjectActions } from './context-menu';
export function enableSubjectActions(options: {
  readonly document: Document;
  readonly browser: BrowserPort;
  readonly onReport: (subject: BugReportSubject) => void;
}): SubjectActions {
  const control = installContextMenu(options);
  const actions = {
    active: () => control.state().open,
    subscribe: control.subscribe,
    dispose: () => {
      sessions.delete(actions);
      control.dispose();
    },
  };
  sessions.set(actions, control);
  return actions;
}
