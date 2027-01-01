import type { Sandbox } from '@platform/factory-shared/agent-ports';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import type { Change } from '@platform/factory-shared/work';
import type { Container } from './container';
import type { SandboxConfig } from './sandbox-config';
import type { Files } from './wall-node-fs';

const RUN_SECONDS = 300;

export function workspace(
  files: Files,
  box: Container,
  config: Pick<SandboxConfig, 'format' | 'validate'>
): Sandbox {
  const apply = (changes: readonly Change[]) => {
    files.reset();
    for (const { path, content } of changes) files.write(path, content);
  };
  const check = (command: string | undefined) => {
    if (!command) return;
    const result = box(command, RUN_SECONDS);
    if (!result.ok)
      throw new InvalidProposal(result.text || 'Check failed without output');
  };
  return {
    async tidy(changes) {
      apply(changes);
      const paths = changes.map(({ path }) => path);
      check(config.format(paths));
      const formatted = paths.map((path) => ({
        path,
        content: files.read(path),
      }));
      const validation = config.validate?.(paths);
      if (validation) {
        apply(formatted);
        check(validation);
      }
      return formatted;
    },
    async run(changes, command) {
      apply(changes);
      return box(command, RUN_SECONDS).text;
    },
  };
}
