// Only publish seller records. Discard dashboard comments, reject other data.
export function rewardSellers(block: string | undefined): string[] {
  if (!block?.trim()) return [];
  const records: string[] = [];
  let direct = false;
  for (const line of block.split(/\r?\n/)) {
    const content = line.split('#')[0]?.trim();
    if (!content) continue;
    const parts = content.split(',').map((part) => part.trim());
    const [domain, id, relation, authority] = parts;
    if (
      !domain ||
      !/^[\w.-]+\.[a-z]+$/i.test(domain) ||
      !id ||
      !/^[\w.:-]+$/.test(id) ||
      !relation ||
      !/^(DIRECT|RESELLER)$/i.test(relation) ||
      parts.length > 4 ||
      (authority !== undefined && !/^[\w-]+$/.test(authority))
    )
      return [];
    if (
      domain.toLowerCase() === 'applixir.com' &&
      relation.toUpperCase() === 'DIRECT'
    )
      direct = true;
    records.push(parts.join(', '));
  }
  return direct ? [...new Set(records)] : [];
}
