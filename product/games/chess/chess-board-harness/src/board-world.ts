import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { createExampleApp } from './example-app';

export type BoardWorld = {
  auditedMarkups: Set<string>;
  readonly session: Session;
  app: ReturnType<typeof createExampleApp>;
  changedByEarlierArrival?: string;
  otherActivityControl?: HTMLElement;
};

export type BoardScript = SystemScript<BoardWorld>;
