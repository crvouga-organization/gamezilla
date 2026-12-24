import type { GitHubAccess } from '@platform/exploratory-findings-server/gh-command';
import type { CommandSurroundings } from '../src/command';

export const NOW = Date.parse('2026-12-22T11:00:00.000Z');

export function recordedSurroundings(access: GitHubAccess | null) {
  const outputs: Record<string, string> = {};
  const printed: string[] = [];
  const surroundings: CommandSurroundings = {
    clock: { now: () => NOW },
    timers: {
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      setInterval: () => 0,
      clearInterval: () => undefined,
    },
    stopRequested: () => false,
    github: () => {
      if (access === null) throw new Error('this command needs no GitHub');
      return access;
    },
    workflow: {
      campaign: '77-1',
      branch: 'main',
      url: 'https://github.com/example/repo/actions/runs/77',
    },
    print: (text) => printed.push(text),
    summarize: (text) => printed.push(text),
    output: (values) => {
      Object.assign(outputs, values);
    },
  };
  return { surroundings, outputs, printed };
}
