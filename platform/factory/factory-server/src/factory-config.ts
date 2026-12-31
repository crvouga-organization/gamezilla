import type { AgentConfig } from '@platform/factory-adapter-agent-shared/agent-config';
import type { SandboxConfig } from '@platform/factory-adapter-docker-server/sandbox-config';
import type { GitHubConfig } from '@platform/factory-adapter-github-shared/github-config';
import type { Allow } from '@platform/factory-shared/edit-policy';
import type { Schedule } from '@platform/factory-shared/schedule';

export type FactoryConfig = {
  readonly command: string;
  readonly notes: string;
  readonly allow: Allow;
  readonly schedule: Schedule;
  readonly searchRoots: readonly string[];
  readonly github: GitHubConfig;
  readonly agent: AgentConfig;
  readonly sandbox: SandboxConfig;
};
