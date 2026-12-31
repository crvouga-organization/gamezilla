import type { Sandbox } from '@platform/factory-shared/agent-ports';
import type { Change } from '@platform/factory-shared/work';
import type { Container } from './container';
import type { SandboxConfig } from './sandbox-config';
import type { Files } from './wall-node-fs';

const CHECK_SECONDS = 900;
const RUN_SECONDS = 300;

export function workspace(
  files: Files,
  box: Container,
  config: Pick<SandboxConfig, 'format' | 'checks'>
): Sandbox {
  const apply = (changes: readonly Change[]) => {
    files.reset();
    for (const { path, content } of changes) files.write(path, content);
  };
  return {
    async tidy(changes) {
      apply(changes);
      const command = config.format(changes.map(({ path }) => path));
      if (command !== undefined) box(command, RUN_SECONDS);
      return changes.map(({ path }) => ({ path, content: files.read(path) }));
    },
    async run(changes, command) {
      apply(changes);
      return box(command, RUN_SECONDS).text;
    },
    async check(changes) {
      apply(changes);
      for (const step of config.checks(changes.map(({ path }) => path))) {
        const result = box(step, CHECK_SECONDS);
        if (!result.ok) return `${step} failed:\n${result.text}`;
      }
      return undefined;
    },
  };
}
