import type { Scenario } from './contracts';
import { affects } from './impact';
import { limitations } from './limitations';

function targetJourneys(specs: Scenario[], id: string) {
  const file = /^(?:\.\/)?specs\/([a-z0-9-]+\/[a-z0-9-]+)\.feature$/.exec(
    id
  )?.[1];
  if (!file) return [id];
  const matches = specs
    .filter((spec) => spec.sources.includes(file))
    .map((spec) => spec.id);
  if (matches.length) return matches;
  const reason = limitations[file]?.reason;
  if (reason)
    throw Error(
      'No recorded journey for ' +
        id +
        '. ' +
        reason +
        ' Functional check only — bun run spec ' +
        id
    );
  throw Error('No mapped product specification ' + id);
}
export function select(
  specs: Scenario[],
  command: string,
  ids: string[],
  paths: string[]
) {
  const wanted = new Set(ids.flatMap((id) => targetJourneys(specs, id)));
  const invalid = [...wanted].filter((id) => !specs.some((s) => s.id === id));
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
    if (wanted.size && !wanted.has(s.id)) return false;
    if (feature) return s.features.includes(command);
    return all || filters[command]?.(s);
  });
}
