// @io-wall-ok process
import { command } from '@pkgs/os-server-ts/setup-command';
import { reportResult } from '../tool-output';
export default () => ({
  agent: {
    inputs: {},
    notes:
      'Uses cloc when available. Otherwise counts physical lines by extension, including blanks and comments.',
  },
  title: 'Lines of code',
  async execute() {
    if (Bun.which('cloc'))
      return reportResult(
        await command(['cloc', '--vcs=git', '--quiet', '--json', '.'])
      );
    const output = await command(['git', 'grep', '-I', '-c', '^', '--', '.']);
    const totals = new Map<string, number>();
    for (const line of output.split('\n')) {
      const match = line.match(/\.([a-zA-Z0-9]+):(\d+)$/);
      if (!match?.[1]) continue;
      const suffix = match[1].toLowerCase();
      totals.set(suffix, (totals.get(suffix) ?? 0) + Number(match[2]));
    }
    return {
      done: true,
      data: Object.fromEntries([...totals].sort((a, b) => b[1] - a[1])),
    };
  },
});
