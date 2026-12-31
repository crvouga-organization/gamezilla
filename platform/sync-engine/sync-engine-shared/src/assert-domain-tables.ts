import { FRAMEWORK_TABLE_NAMES } from './framework-server-ddl';

// Durable/cache disjointness of the framework lists is a static invariant,
// asserted directly in domain-tables.test.ts; this guard checks domain names.
export function assertDomainTablesAvoidFrameworkNames(
  domainTableNames: readonly string[]
): void {
  const reserved = new Set<string>(FRAMEWORK_TABLE_NAMES);
  const violations: string[] = [];

  for (const name of domainTableNames) {
    if (name.startsWith('local_')) {
      violations.push(
        `${name}: local_ prefix forbidden (use CACHE domain tables)`
      );
    }
    if (reserved.has(name)) {
      violations.push(`${name}: framework table listed as domain`);
    }
  }

  if (violations.length > 0) {
    throw new Error(
      `Domain table category check failed:\n${violations.map((v) => `  - ${v}`).join('\n')}`
    );
  }
}
