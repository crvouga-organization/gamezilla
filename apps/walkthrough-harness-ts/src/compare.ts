import type { Manifest, Version } from '@pkgs/experience-harness-ts/contracts';
import { affects } from '@pkgs/experience-harness-ts/impact';
import { git, productPath } from './version';
export function changedFiles(a: Version, b: Version) {
  if (a.revision === b.revision) return [];
  const dirty = a.changed.concat(b.changed);
  if (a.commit === b.commit) return [...new Set(dirty)].filter(productPath);
  if (![a, b].every((v) => /^[a-f0-9]{40}$/.test(v.commit)))
    return ['Revision unavailable'];
  try {
    const paths = git('diff', '--name-only', a.commit, b.commit, '--').split(
      '\n'
    );
    return [...new Set([...dirty, ...paths])].filter(
      (path) => path && productPath(path)
    );
  } catch {
    return ['Revision unavailable locally'];
  }
}
export function compare(a: Manifest, b: Manifest) {
  if (a.scenario.id !== b.scenario.id) throw Error('Different journeys');
  return {
    files: changedFiles(a.version, b.version).filter((p) =>
      affects(b.scenario, p)
    ),
    steps: [...new Set([...a.timeline, ...b.timeline].map((s) => s.id))].map(
      (id) => {
        const left = a.timeline.find((s) => s.id === id),
          right = b.timeline.find((s) => s.id === id);
        return {
          id,
          before: left?.start,
          after: right?.start,
          expectedChanged: left?.expected !== right?.expected,
          passedBefore: left?.passed,
          passedAfter: right?.passed,
        };
      }
    ),
  };
}
