// @io-wall-ok process
import { command } from '@pkgs/os-server-ts/setup-command';
import { reportPage } from '../tool-output';
export default () => ({
  agent: { inputs: {} },
  title: 'Lines of code',
  view: () =>
    '<p>Count lines by language with cloc, or physical lines by extension when cloc is unavailable.</p><button>Count lines</button>',
  async submit() {
    if (Bun.which('cloc'))
      return reportPage(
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
    const page = reportPage(
      JSON.stringify(
        Object.fromEntries([...totals].sort((a, b) => b[1] - a[1]))
      )
    );
    return {
      ...page,
      html:
        '<p>Physical lines by extension, including blanks and comments.</p>' +
        page.html,
    };
  },
});
