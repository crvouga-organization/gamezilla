import type { SourceMapping } from './executed-ranges';
import type { RenderSite } from './render-sites';

export function executedSites(
  sites: readonly RenderSite[],
  mappings: readonly SourceMapping[],
  executed: Uint8Array,
  source: number
): readonly RenderSite[] {
  const ran = new Set(
    mappings
      .filter(
        (mapping) => mapping.source === source && executed[mapping.offset] === 1
      )
      .map((mapping) => `${mapping.line}:${mapping.column}`)
  );
  return sites.filter((site) => ran.has(`${site.line}:${site.column}`));
}
