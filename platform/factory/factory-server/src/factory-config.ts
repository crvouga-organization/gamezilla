import type { AgentConfig } from '@platform/factory-adapter-agent-shared/agent-config';
import type { SandboxConfig } from '@platform/factory-adapter-docker-server/sandbox-config';
import type { Allow } from '@platform/factory-shared/edit-policy';

export type FactoryConfig = {
  readonly allow: Allow;
  readonly searchRoots: readonly string[];
  readonly agent: AgentConfig;
  readonly sandbox: SandboxConfig;
};
