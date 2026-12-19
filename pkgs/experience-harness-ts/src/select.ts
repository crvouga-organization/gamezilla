import type { Scenario } from './contracts';
import { affects } from './impact';
export function select(
  specs: Scenario[],
  command: string,
  ids: string[],
  paths: string[]
) {
  const invalid = ids.filter((id) => !specs.some((s) => s.id === id));
  if (invalid.length) throw Error('Unknown journey ' + invalid.join(', '));
  if (command === 'run' && !ids.length)
    throw Error('Choose one or more of ' + specs.map((s) => s.id).join(', '));
  const filters: Record<string, (s: Scenario) => boolean> = {
    full: (s) => s.id === 'full',
    multiplayer: (s) => s.actors.length > 1,
    changed: (s) => paths.some((path) => affects(s, path)),
  };
  const all = ['run', 'all', 'states'].includes(command);
  const feature = ['social', 'games', 'spaces', 'matchmaking'].includes(
    command
  );
  if (!all && !feature && !Object.hasOwn(filters, command))
    throw Error('Unknown walkthrough command ' + command);
  return specs.filter((s) => {
    if (ids.length && !ids.includes(s.id)) return false;
    if (feature) return s.features.includes(command);
    return all || filters[command]?.(s);
  });
}
