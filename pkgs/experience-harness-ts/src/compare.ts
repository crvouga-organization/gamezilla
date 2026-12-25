import type { Manifest, Version } from './contracts';
import { affects } from './impact';
import type { WalkthroughRepository } from './repository';
import { git, productPath } from './version';
export function changedFiles(
  repository: WalkthroughRepository,
  a: Version,
  b: Version
) {
  if (a.revision === b.revision) return [];
  const dirty = a.changed.concat(b.changed);
  if (a.commit === b.commit)
    return [...new Set(dirty)].filter((path) => productPath(repository, path));
  if (![a, b].every((v) => /^[a-f0-9]{40}$/.test(v.commit)))
    return ['Revision unavailable'];
  try {
    const paths = git(
      repository.root,
      'diff',
      '--name-only',
      a.commit,
      b.commit,
      '--'
    ).split('\n');
    return [...new Set([...dirty, ...paths])].filter(
      (path) => path && productPath(repository, path)
    );
  } catch {
    return ['Revision unavailable locally'];
  }
}
export function compare(
  repository: WalkthroughRepository,
  a: Manifest,
  b: Manifest
) {
  if (a.scenario.id !== b.scenario.id) throw Error('Different journeys');
  return {
    files: changedFiles(repository, a.version, b.version).filter((p) =>
      affects(repository, b.scenario, p)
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
