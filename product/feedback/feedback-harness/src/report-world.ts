import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { ExampleApp } from './example-app';
import type { ExamplePerson } from './example-person';

export type FeedbackReportingWorld = {
  readonly session: Session;
  readonly app: ExampleApp;
  readonly alice: ExamplePerson;
};

export const MINUTE_MS = 60_000;
