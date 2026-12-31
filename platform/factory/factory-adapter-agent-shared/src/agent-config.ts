import type { Allow } from '@platform/factory-shared/edit-policy';

export type AgentConfig = {
  readonly readable: (path: string) => boolean;
  readonly needsTest: (path: string) => boolean;
  readonly isTest: (path: string) => boolean;
  readonly testFile: string;
  readonly guideFile: string | undefined;
  readonly findExample: string;
  readonly runExample: string;
  readonly checks: string;
  readonly scope: string;
  readonly conventions: string;
};

export type Rules = AgentConfig & { readonly allow: Allow };
