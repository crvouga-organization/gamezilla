import { posix } from 'node:path';
import { decodeMappings } from '@pkgs/experience-coverage-harness-ts/executed-ranges';
import type { RenderSite } from '@pkgs/experience-coverage-harness-ts/render-sites';

export type ExecutedChunk = {
  readonly path: string;
  readonly code: string;
  readonly map: { readonly mappings: string; readonly sources: string[] };
  readonly marks: Uint8Array;
};

export type UncatalogedSite = RenderSite & {
  readonly loaded: boolean;
};

export type StateExclusions = Readonly<Record<string, string>>;

export type StateCoverage = {
  readonly sites: number;
  readonly drawn: number;
  readonly missing: readonly UncatalogedSite[];
  readonly excluded: readonly UncatalogedSite[];
  readonly staleExclusions: readonly string[];
};

function at(site: { path: string; line: number; column: number }): string {
  return `${site.path}:${site.line}:${site.column}`;
}

export function stateCoverage(input: {
  readonly root: string;
  readonly sites: readonly RenderSite[];
  readonly chunks: readonly ExecutedChunk[];
  readonly exclusions: StateExclusions;
}): StateCoverage {
  const known = new Set(input.sites.map(at));
  const loaded = new Set<string>();
  const drawn = new Set<string>();
  for (const chunk of input.chunks) {
    const sources = chunk.map.sources.map((source) =>
      posix.relative(
        input.root,
        posix.resolve(posix.dirname(chunk.path), source.replace(/\?.*$/, ''))
      )
    );
    const first = new Set<string>();
    for (const mapping of decodeMappings(chunk.map.mappings, chunk.code)) {
      const path = sources[mapping.source];
      if (path === undefined) continue;
      const site = at({ path, line: mapping.line, column: mapping.column });
      if (first.has(site) || !known.has(site)) continue;
      first.add(site);
      loaded.add(site);
      if (chunk.marks[mapping.offset] === 1) drawn.add(site);
    }
  }
  const uncataloged = input.sites
    .filter((site) => !drawn.has(at(site)))
    .map((site) => ({ ...site, loaded: loaded.has(at(site)) }));
  const open = new Set(uncataloged.map((site) => site.path));
  return {
    sites: known.size,
    drawn: drawn.size,
    missing: uncataloged.filter((site) => !input.exclusions[site.path]),
    excluded: uncataloged.filter((site) => input.exclusions[site.path]),
    staleExclusions: Object.keys(input.exclusions).filter(
      (path) => !open.has(path)
    ),
  };
}
