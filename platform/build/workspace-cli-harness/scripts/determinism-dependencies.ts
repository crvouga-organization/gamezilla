type Confinement = {
  readonly packages: readonly string[];
  readonly why: string;
};

const DENIED: ReadonlyMap<string, string> = new Map([
  ['uuid', 'mints ids from entropy; inject createId (@platform/uuid-shared)'],
  ['nanoid', 'mints ids from entropy; inject createId (@platform/uuid-shared)'],
  ['ulid', 'mints ids from the clock and entropy; inject createId'],
  ['cuid', 'mints ids from the clock and entropy; inject createId'],
  ['@paralleldrive/cuid2', 'mints ids from entropy; inject createId'],
  ['short-uuid', 'mints ids from entropy; inject createId'],
  ['shortid', 'mints ids from entropy; inject createId'],
  ['uniqid', 'mints ids from the clock; inject createId'],
  ['ksuid', 'mints ids from the clock and entropy; inject createId'],
  [
    'moment',
    'defaults to the wall clock and the local time zone; take an instant and format with an explicit zone',
  ],
  [
    'moment-timezone',
    'defaults to the wall clock and the local time zone; take an instant and format with an explicit zone',
  ],
  [
    'dayjs',
    'defaults to the wall clock and the local time zone; take an instant and format with an explicit zone',
  ],
  [
    'luxon',
    'defaults to the wall clock and the local time zone; take an instant and format with an explicit zone',
  ],
  ['date-fns', 'local-time defaults; use UTC arithmetic on explicit instants'],
  [
    'date-fns-tz',
    'local-time defaults; use UTC arithmetic on explicit instants',
  ],
  [
    'lodash',
    'ships random, uniqueId, now and debounce; use the standard library',
  ],
  [
    '@faker-js/faker',
    'unseeded entropy; use a seeded generator from @platform/uuid-shared',
  ],
  [
    'faker',
    'unseeded entropy; use a seeded generator from @platform/uuid-shared',
  ],
  [
    'chance',
    'unseeded entropy; use a seeded generator from @platform/uuid-shared',
  ],
  [
    'axios',
    'opens its own sockets; inject an HttpClient (@platform/http-client-shared)',
  ],
  [
    'node-fetch',
    'opens its own sockets; inject an HttpClient (@platform/http-client-shared)',
  ],
  [
    'got',
    'opens its own sockets; inject an HttpClient (@platform/http-client-shared)',
  ],
  [
    'ky',
    'opens its own sockets; inject an HttpClient (@platform/http-client-shared)',
  ],
  [
    'undici',
    'opens its own sockets; inject an HttpClient (@platform/http-client-shared)',
  ],
  ['ws', 'opens its own sockets; use the room transport ports'],
]);

const CONFINED: ReadonlyMap<string, Confinement> = new Map([
  [
    'jose',
    {
      packages: [
        'platform/sign-in/sign-in-inhouse-server',
        'platform/payments/payments-app-stores-server',
      ],
      why: 'signs and verifies with the wall clock unless given the instant; every call there passes it explicitly',
    },
  ],
  [
    'stripe',
    {
      packages: [
        'platform/payments/payments-stripe-server',
        'platform/payments/payments-stripe-shared',
        'platform/payments/payments-stripe-harness',
        'product/billing/billing-harness',
        'product/developer-tools/test-world-harness',
      ],
      why: 'mints idempotency keys and reads the clock; reached only through the billing provider port',
    },
  ],
  [
    'pg',
    {
      packages: ['platform/sql/sql-client-postgres-server'],
      why: 'the Postgres driver; reached only through the SqlClient port',
    },
  ],
  [
    'better-sqlite3',
    {
      packages: [
        'platform/sql/sql-client-sqlite-server',
        'platform/sql/sql-client-harness',
      ],
      why: 'the SQLite driver; reached only through the SqlClient port',
    },
  ],
  [
    '@aws-sdk/client-s3',
    {
      packages: [
        'platform/object-store/object-store-s3-server',
        'platform/object-store/object-store-s3-shared',
        'product/infrastructure/infra-server',
        'product/infrastructure/infra-secrets-server',
      ],
      why: 'signs requests with the wall clock; reached only through the ObjectStore port or infrastructure tooling',
    },
  ],
]);

type Manifest = {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
};

export function dependencyViolations(
  pkg: string,
  manifest: Manifest
): readonly string[] {
  const names = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
  ]);
  const messages: string[] = [];
  for (const name of [...names].sort()) {
    const denied = DENIED.get(name);
    if (denied !== undefined)
      messages.push(
        `package.json depends on ${name}, which ${denied}. Third-party code that reads time, entropy or sockets by itself breaks replay.`
      );
    const confined = CONFINED.get(name);
    if (confined !== undefined && !confined.packages.includes(pkg))
      messages.push(
        `package.json depends on ${name}, which ${confined.why}; only ${confined.packages.join(', ')} may depend on it.`
      );
  }
  return messages;
}
