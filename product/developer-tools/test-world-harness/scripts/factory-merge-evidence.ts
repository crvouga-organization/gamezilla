// @io-wall-ok clock filesystem process
import { readFileSync, statSync } from 'node:fs';
import { verifyCriticalEvidence } from './factory-coverage-evidence';
import { count, list, record, text } from './factory-samples';
import { verifyUiEvidence } from './factory-ui-evidence';

type Row = ReturnType<typeof record>;
const areas =
  'correctness requirements security maintainability architecture tests regression performance accessibility integrity complexity scope sideEffects'.split(
    ' '
  );
const gates =
  'scope integrity security compatibility migration deployment verification coverage'.split(
    ' '
  );

function id(value: unknown) {
  const n = count(value);
  if (!n) throw new Error('Missing identity');
  return n;
}

function sha(value: unknown) {
  const revision = text(value);
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Invalid revision');
  return revision;
}

function describe(value: unknown) {
  if (text(value).trim().length < 12) throw new Error('Incomplete review');
}

function findings(values: unknown) {
  const seen = new Set<string>();
  for (const item of list(values).map(record)) {
    const name = text(item['id']);
    if (
      !/^[a-z0-9-]{1,64}$/.test(name) ||
      seen.has(name) ||
      item['status'] !== 'resolved' ||
      !['critical', 'high', 'medium', 'low'].includes(text(item['severity']))
    )
      throw new Error('Unresolved or invalid finding');
    describe(item['action']);
    describe(item['resolution']);
    seen.add(name);
  }
}

function reviewBody(review: Row, role: string, base: string, member: Row) {
  const body = record(JSON.parse(text(review['body'])));
  if (
    body['schema'] !== 1 ||
    body['role'] !== role ||
    body['head'] !== member['head'] ||
    body['base'] !== base
  )
    throw new Error('Stale or unrelated review');
  const checks = record(body['checks']);
  for (const area of areas) describe(checks[area]);
  if (role === 'policy') {
    for (const area of list(member['impacts']).map(text))
      describe(record(body['impacts'])[area]);
  }
  findings(body['findings']);
}

function latestReviews(page: Row, observedAt: number) {
  const all = list(page['reviews']).map(record);
  if (all.length !== count(page['total_count']))
    throw new Error('Incomplete review history');
  const latest = new Map<number, Row>();
  const seen = new Set<number>();
  let previous = 0;
  for (const review of all) {
    const key = id(review['id']);
    if (seen.has(key)) throw new Error('Duplicated review');
    seen.add(key);
    if (review['state'] === 'PENDING') continue;
    const submitted = Date.parse(text(review['submitted_at']));
    if (
      !Number.isFinite(submitted) ||
      submitted < previous ||
      submitted > observedAt * 1000
    )
      throw new Error('Unordered review history');
    previous = submitted;
    if (review['state'] === 'COMMENTED') continue;
    const user = id(record(review['user'])['id']);
    latest.set(user, review);
  }
  return latest;
}

function authorities(target: Row) {
  const general = id(target['reviewerId']);
  const policy = id(target['policyReviewerId']);
  const issuer = id(target['attestorAppId']);
  if (general === policy || issuer === 15368)
    throw new Error('Conflicting authorities');
  return { general, policy, issuer };
}

function eligibleMember(target: Row, member: Row, page: Row) {
  if (
    page['number'] !== id(member['number']) ||
    page['head'] !== sha(member['head']) ||
    page['base'] !== target['base'] ||
    page['state'] !== 'open' ||
    page['draft'] !== false ||
    page['unresolvedThreads'] !== 0
  )
    throw new Error('Ineligible or stale queue member');
}
function verifyMember(target: Row, member: Row, page: Row) {
  eligibleMember(target, member, page);
  const contributors = list(member['contributors']).map(id);
  if (!contributors.length) throw new Error('Unknown contributors');
  contributors.push(id(member['author']), id(member['pusher']));
  const reviews = latestReviews(page, count(target['observedAt']));
  const ids = authorities(target);
  for (const role of ['general', 'policy'] as const) {
    const user = ids[role];
    const latest = record(reviews.get(user));
    if (
      contributors.includes(user) ||
      latest['id'] !== id(record(member['reviewIds'])[role]) ||
      latest['state'] !== 'APPROVED' ||
      latest['commit_id'] !== member['head']
    )
      throw new Error('Missing independent approval');
    reviewBody(latest, role, sha(target['base']), member);
  }
}

function verifyMembers(target: Row, proof: Row) {
  const expected = list(target['members']).map(record);
  const pages = list(proof['members']).map(record);
  const numbers = new Set(expected.map((member) => id(member['number'])));
  const heads = new Set(expected.map((member) => sha(member['head'])));
  if (
    !expected.length ||
    numbers.size !== expected.length ||
    heads.size !== expected.length ||
    expected.length !== pages.length
  )
    throw new Error('Incomplete or ambiguous queue membership');
  for (const [i, member] of expected.entries())
    verifyMember(target, member, record(pages[i]));
  return expected.map((member) => ({
    number: member['number'],
    head: member['head'],
  }));
}

function subject(target: Row, now: number) {
  const identity = currentTarget(target, now);
  const { event, head, revision } = identity;

  if (event === 'pull_request') {
    const members = list(target['members']);
    if (
      members.length !== 1 ||
      record(members[0])['head'] !== head ||
      head === revision
    )
      throw new Error('Mismatched PR integration');
  } else if (event !== 'merge_group' || head !== revision)
    throw new Error('Mismatched integration event');
  return identity;
}
function currentTarget(target: Row, now: number) {
  const event = text(target['event']);
  const base = sha(target['base']);
  const revision = sha(target['revision']);
  const head = sha(target['head']);
  const observed = count(target['observedAt']);
  if (
    target['branch'] !== 'main' ||
    target['paused'] !== false ||
    base === revision ||
    head === base ||
    observed > count(now) ||
    now - observed >= 1800
  )
    throw new Error('Stale or ineligible target');
  return {
    repositoryId: id(target['repositoryId']),
    event,
    base,
    head,
    revision,
  };
}

function sameIntegration(gate: Row, proof: Row) {
  for (const field of ['repositoryId', 'event', 'head', 'base', 'revision']) {
    if (gate[field] !== proof[field])
      throw new Error('Gate belongs to a different integration result');
  }
}
function currentVerdict(gate: Row, latest: Row, name: string) {
  if (
    latest['name'] !== name ||
    latest['status'] !== 'completed' ||
    latest['conclusion'] !== 'success' ||
    gate['completedAt'] !== latest['completedAt'] ||
    gate['issuer'] !== id(latest['issuer']) ||
    gate['runId'] !== id(latest['runId']) ||
    gate['attempt'] !== id(latest['attempt'])
  )
    throw new Error('Superseded gate ' + name);
}
function verifyGates(target: Row, proof: Row, now: number) {
  const expected = record(target['gates']);
  const entries = list(proof['gates']).map(record);
  if (entries.length !== gates.length)
    throw new Error('Incomplete integration gates');
  for (const name of gates) {
    const gate = record(entries.find((item) => item['name'] === name));
    const latest = record(expected[name]);
    sameIntegration(gate, proof);
    sameIntegration(latest, proof);
    currentVerdict(gate, latest, name);
    const completed = count(gate['completedAt']);
    if (
      gate['status'] !== 'completed' ||
      gate['conclusion'] !== 'success' ||
      completed > count(target['observedAt']) ||
      now - completed >= 1800
    )
      throw new Error('Unsuccessful or stale gate ' + name);
  }
}

export function verifyMergeEvidence(
  candidate: unknown,
  evidence: unknown,
  baseline: unknown,
  now: number
) {
  const target = record(candidate);
  const proof = record(evidence);
  const identity = subject(target, now);
  for (const [key, value] of Object.entries(identity)) {
    if (proof[key] !== value) throw new Error('Integration candidate moved');
  }
  const members = verifyMembers(target, proof);
  verifyGates(target, proof, now);
  const ui = record(proof['ui']);
  const audit = verifyUiEvidence(
    { ...record(target['ui']), ...identity, observedAt: target['observedAt'] },
    ui['run'],
    ui['page'],
    now
  );
  const inputs = record(target['coverage']);
  const range =
    identity.base +
    (identity.event === 'pull_request' ? '..' : '...') +
    identity.revision;
  if (inputs['head'] !== identity.revision || inputs['range'] !== range)
    throw new Error('Stale source inventory');
  const coverage = verifyCriticalEvidence(baseline, proof['coverage'], {
    revision: identity.revision,
    range,
    digest: text(inputs['digest']),
    inventory: record(inputs['inventory']),
  });
  return {
    ...identity,
    members,
    issuer: authorities(target).issuer,
    shards: audit.shards,
    coverage,
  };
}

function read(path: string | undefined): unknown {
  if (!path)
    throw new Error(
      'Provide current target, authenticated evidence and trusted reference JSON'
    );
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
    throw new Error('Expected bounded evidence files');
  return JSON.parse(readFileSync(path, 'utf8'));
}

if (import.meta.main) {
  const [target, evidence, reference] = process.argv.slice(2);
  const result = verifyMergeEvidence(
    read(target),
    read(evidence),
    read(reference),
    Math.floor(Date.now() / 1000)
  );
  process.stdout.write(JSON.stringify(result) + '\n');
}
