import type {
  ComposedMessageRouter,
  MessageRouter,
} from '@pkgs/message-shared-ts/router';

import type { LogLineContext, LogLineDraft } from './log-line';

export type EventLogRouter =
  | MessageRouter<undefined, LogLineContext, LogLineDraft | null>
  | ComposedMessageRouter<undefined, LogLineContext, LogLineDraft | null>;
