import { expect, test } from 'bun:test';
import {
  type PlanetscaleIo,
  syncPlanetscaleIssues,
} from '@product/infra-observability-server/planetscale-issue-sync';

const ENV = {
  GITHUB_REPOSITORY: 'owner/repo',
  CI_TRIAGE_OWNER: 'owner',
  PLANETSCALE_SERVICE_TOKEN_ID: 'fixture-id',
  PLANETSCALE_SERVICE_TOKEN: 'fixture-token',
  PRODUCT_IDENTITY: JSON.stringify({
    external: { planetscaleOrganization: 'fixture-org' },
    technical: { namespace: 'fixture-db' },
  }),
};

function row(number: number, index: string) {
  return {
    number,
    state: 'open',
    recommendation_type: 'unused_index',
    title: 'Remove unused index',
    table_name: 'notes',
    ddl_statement: `DROP INDEX "${index}"`,
    html_url: 'https://app.planetscale.com/fixture',
  };
}

function harness(status = 200) {
  const issues: { number: number; body: string }[] = [];
  const urls: string[] = [];
  const writes: string[] = [];
  const lines: string[] = [];
  const io: PlanetscaleIo = {
    gh(args, input = '') {
      const verb = args.slice(0, 2).join(' ');
      if (verb === 'issue list')
        return args.includes('open') ? JSON.stringify(issues) : '[]';
      writes.push(verb);
      if (verb === 'issue create') {
        expect(args.filter((_, i) => args[i - 1] === '--label')).toEqual([
          'planetscale-insight',
        ]);
        expect(args[args.indexOf('--assignee') + 1]).toBe('owner');
        issues.push({ number: issues.length + 1, body: input });
      }
      return '';
    },
    http: {
      fetch(input) {
        const url = String(input);
        urls.push(url);
        const page = new URL(url).searchParams.get('page');
        const body = url.includes('/agent/runs')
          ? { data: [] }
          : page === '1'
            ? { data: [row(1, 'ix_live')], next_page: 2 }
            : { data: [row(2, 'ix_gone')], next_page: null };
        return Promise.resolve(Response.json(body, { status }));
      },
    },
    readLiveIndexes: () =>
      Promise.resolve([{ name: 'ix_live', retiring: false }]),
    nowMs: () => Date.parse('2026-12-22T12:00:00Z'),
    print: (line) => lines.push(line),
  };
  return { io, issues, urls, writes, lines };
}

test('every page is read, only the live index is raised, and a second run writes nothing', async () => {
  const world = harness();
  await syncPlanetscaleIssues(ENV, world.io);
  expect(world.writes).toEqual(['label create', 'issue create']);
  expect(world.issues[0]?.body).toContain('ix_live');
  expect(world.urls).toHaveLength(3);
  for (const url of world.urls)
    expect(url).toStartWith(
      'https://api.planetscale.com/v1/organizations/fixture-org/databases/fixture-db-production/'
    );
  await syncPlanetscaleIssues(ENV, world.io);
  expect(world.writes).toHaveLength(2);
});

test('a refused token is raised to the owner without failing the run', async () => {
  const world = harness(403);
  await syncPlanetscaleIssues(ENV, world.io);
  expect(world.issues).toHaveLength(1);
  expect(world.issues[0]?.body).toContain('read_database');
});

test('a PlanetScale outage fails the run before any issue changes', async () => {
  const world = harness(503);
  await expect(syncPlanetscaleIssues(ENV, world.io)).rejects.toThrow('503');
  expect(world.writes).toEqual([]);
});
