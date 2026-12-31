import { present } from '@platform/assert-shared/present';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { BrowserParts } from '../src/targets';
import { BROWSER_DATABASE_TARGETS, browserTarget } from '../src/targets';

export type Kind = 'shared-worker' | 'leader-election';

export type Breaks =
  | string
  | { readonly rule: string; readonly without: string };

export function faultyBrowser(
  name: string,
  breaks: Breaks,
  kind: Kind,
  parts: Pick<BrowserParts, 'scripts' | 'tampering'>
): KnownDefect {
  const id = `browser-database/${kind}`;
  const { rule, without } =
    typeof breaks === 'string' ? { rule: breaks, without: 'none' } : breaks;
  const correct = BROWSER_DATABASE_TARGETS.find((target) => target.id === id);
  return {
    name,
    breaks: `browser-database.${rule}`,
    faulty: browserTarget(kind, {
      ...parts,
      id: `${id}@${name}`,
      without: `browser-database.${without}`,
    }),
    correct: present(correct, id),
  };
}
