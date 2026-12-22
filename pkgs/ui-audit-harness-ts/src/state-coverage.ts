import { posix } from 'node:path';
import { decodeMappings } from './executed-ranges';
import type { RenderSite } from './render-sites';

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

function positionsOf({ translation, ...site }: RenderSite): readonly string[] {
  return translation
    ? [at(site), at({ path: site.path, ...translation })]
    : [at(site)];
}

function ownerKey(site: RenderSite): string {
  return `${site.path}#${site.owner}`;
}

export function stateCoverage(input: {
  readonly root: string;
  readonly sites: readonly RenderSite[];
  readonly chunks: readonly ExecutedChunk[];
  readonly exclusions: StateExclusions;
}): StateCoverage {
  const known = new Set(input.sites.flatMap(positionsOf));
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
    .filter((site) => !positionsOf(site).some((key) => drawn.has(key)))
    .map((site) => ({
      ...site,
      loaded: positionsOf(site).some((key) => loaded.has(key)),
    }));
  const reasonFor = (site: RenderSite) =>
    input.exclusions[ownerKey(site)] ?? input.exclusions[site.path];
  const open = new Set(
    uncataloged.flatMap((site) => [site.path, ownerKey(site)])
  );
  return {
    sites: input.sites.length,
    drawn: input.sites.length - uncataloged.length,
    missing: uncataloged.filter((site) => !reasonFor(site)),
    excluded: uncataloged.filter((site) => reasonFor(site)),
    staleExclusions: Object.keys(input.exclusions).filter(
      (key) => !open.has(key)
    ),
  };
}
