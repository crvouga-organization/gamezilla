// @io-wall-ok filesystem
import { commandResult } from '@pkgs/os-server-ts/setup-command';
import { type AgentSpec, SetupError } from '@pkgs/os-server-ts/tool-form';
import { reportResult } from './tool-output';
export function report(
  title: string,
  args: (form: FormData) => string[],
  options: { agent?: AgentSpec; file?: string; reportExit?: boolean } = {}
) {
  return () => ({
    title,
    agent: options.agent ?? { inputs: {} },
    async execute(form: FormData) {
      const argv = args(form);
      const { output, status } = await commandResult(argv, {
        env: { NO_COLOR: '1' },
        reportExit: options.reportExit ?? false,
        failure:
          'Could not run ' +
          title +
          '. Check the selected inputs, installed tools and host access.',
      });
      const result = options.file
        ? await Bun.file(options.file).text()
        : output;
      return reportResult(result, status);
    },
  });
}

export function artifact(title: string, file: string, producer: string) {
  return () => ({
    title,
    agent: { inputs: {} },
    async execute() {
      const source = Bun.file(file);
      if (!(await source.exists()))
        throw new SetupError(
          'No local report yet. Generate it with ' +
            producer +
            ' before retrying.'
        );
      return reportResult(await source.text());
    },
  });
}
