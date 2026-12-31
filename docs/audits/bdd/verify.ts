// @io-wall-ok filesystem process
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  cell,
  check,
  EVIDENCE,
  HERE,
  isRecord,
  keyOf,
  parseJsonArray,
  parseStringArray,
  type Row,
  readPhysicalHashes,
  sameSet,
  table,
  tally,
  unique,
  writeLine,
} from './verify-io';
import { verifyRepairs } from './verify-repairs';

function readManifestHashes(
  physical: ReadonlyMap<string, string>
): Map<string, string> {
  const manifest = new Map<string, string>();
  const lines = readFileSync(join(EVIDENCE, 'manifest.sha256'), 'utf8').split(
    '\n'
  );
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = /^(\S+)\s+(.+)$/.exec(line);
    check(match !== null, line);
    const [, digest = '', name = ''] = match;
    check(!manifest.has(name), name);
    manifest.set(name, digest);
    check(physical.get(name) === digest, name);
  }
  return manifest;
}

function checkAssessments(
  units: ReadonlyMap<string, Row>,
  assessments: ReadonlyMap<string, Row>
): Map<string, number> {
  const unitCounts = new Map<string, number>();
  for (const [k, r] of assessments) {
    const u = units.get(k);
    check(u !== undefined, k);
    for (const col of [
      'specification',
      'classification',
      'verdict',
      'findings',
    ])
      check(r[col] === u[col], `${k}:${col}`);
    const total =
      Number(r['observed_pass']) +
      Number(r['observed_fail']) +
      Number(r['unverified']);
    check(total === Number(u['examples_or_checks']), `assessment counts ${k}`);
    const p = u['path'] ?? '';
    unitCounts.set(p, (unitCounts.get(p) ?? 0) + 1);
  }
  return unitCounts;
}

function verifyManifestAndUnits(workingTree: boolean): {
  readonly files: Map<string, Row>;
  readonly units: Map<string, Row>;
  readonly assessments: Map<string, Row>;
} {
  const physical = readPhysicalHashes(workingTree);
  const manifest = readManifestHashes(physical);
  const files = unique('files', 'path');
  const fileNames = new Set([...files.values()].map((r) => r['path'] ?? ''));
  const physicalKeys = new Set(physical.keys());
  check(
    sameSet(physicalKeys, new Set(manifest.keys())) &&
      sameSet(physicalKeys, fileNames),
    'file set changed'
  );
  const units = unique('units', 'path', 'line');
  const assessments = unique('assessment', 'path', 'line');
  check(
    sameSet(new Set(units.keys()), new Set(assessments.keys())),
    'assessment coverage'
  );
  const unitCounts = checkAssessments(units, assessments);
  for (const row of files.values()) {
    const p = row['path'] ?? '';
    check(
      (unitCounts.get(p) ?? 0) === Number(row['units']),
      `units by file ${p}`
    );
  }
  for (const p of unitCounts.keys())
    check(physical.has(p), `orphaned units ${p}`);
  return { files, units, assessments };
}

function checkContrastRow(
  key: string,
  row: Row,
  scenarios: ReadonlyMap<string, Row>,
  rules: ReadonlyMap<string, Row>
): void {
  const original = scenarios.get(key);
  check(
    original !== undefined &&
      row['verdict'] === original['review'] &&
      row['findings'] === original['findings'],
    `comparison verdict ${key}`
  );
  const parent = rules.get(
    JSON.stringify([row['path'] ?? '', row['rule_line'] ?? ''])
  );
  check(parent !== undefined, key);
  const peers = new Set(parseStringArray(parent['case_lines']));
  peers.delete(String(Number(row['case_line'])));
  const alt = new Set(parseStringArray(row['alternative_inputs_and_outcomes']));
  const sameIn = new Set(parseStringArray(row['identical_inputs']));
  const sameOut = new Set(parseStringArray(row['identical_outcomes']));
  const union = new Set([...alt, ...sameIn, ...sameOut]);
  const overlap = [...alt].some((x) => sameIn.has(x) || sameOut.has(x));
  check(sameSet(peers, union) && !overlap, `sibling set ${key}`);
}

function verifyScenariosAndContrasts(): {
  readonly scenarios: Map<string, Row>;
  readonly declarations: Set<string>;
} {
  const scenarios = unique('scenarios', 'path', 'case_line');
  const rules = unique('rules', 'path', 'line');
  const declarations = new Set(
    table('structures')
      .filter((r) => (r['construct'] ?? '').startsWith('Scenario'))
      .map((r) => keyOf(r, ['path', 'line']))
  );
  const scenarioDecls = new Set(
    [...scenarios.values()].map((s) => keyOf(s, ['path', 'declaration_line']))
  );
  check(sameSet(declarations, scenarioDecls), 'scenario declaration mismatch');
  const scenarioRules = new Set(
    [...scenarios.values()]
      .filter((s) => Boolean(s['rule_line']))
      .map((s) => keyOf(s, ['path', 'rule_line']))
  );
  check(sameSet(new Set(rules.keys()), scenarioRules), 'rule mismatch');
  check(
    sameSet(
      new Set(scenarios.keys()),
      new Set(unique('outcomes', 'path', 'line').keys())
    ),
    'outcome mismatch'
  );
  const contrasts = unique('contrasts', 'path', 'case_line');
  check(
    sameSet(new Set(scenarios.keys()), new Set(contrasts.keys())),
    'case comparison mismatch'
  );
  check(
    sameSet(
      new Set(rules.keys()),
      new Set(unique('rule-coverage', 'path', 'rule_line').keys())
    ),
    'rule coverage mismatch'
  );
  for (const [k, r] of contrasts) checkContrastRow(k, r, scenarios, rules);
  return { scenarios, declarations };
}

function verifyExceptions(
  expected: ReadonlyMap<string, Row>,
  clauses: readonly Row[]
): void {
  const exceptions = unique('exceptions', 'path', 'obligation');
  const excFails = new Set(
    [...exceptions.entries()]
      .filter(([, v]) => v['execution'] === 'FAIL')
      .map(([k]) => k)
  );
  const expFails = new Set(
    [...expected.entries()]
      .filter(([, v]) => v['execution'] === 'FAIL')
      .map(([k]) => k)
  );
  check(sameSet(excFails, expFails), 'failure mismatch');
  const expNonPass = new Set(
    [...expected.entries()]
      .filter(([, r]) => r['execution'] !== 'PASS')
      .map(([k]) => k)
  );
  check(
    sameSet(new Set(exceptions.keys()), expNonPass),
    'missing exception detail'
  );
  for (const [k, r] of exceptions) {
    const e = expected.get(k);
    check(
      e !== undefined &&
        e['case_line'] === r['case_line'] &&
        e['execution'] === r['execution'],
      k
    );
    if (!r['clause_line']) continue;
    check(
      clauses.some(
        (c) =>
          c['path'] === r['path'] &&
          c['example_line'] === r['case_line'] &&
          c['clause_line'] === r['clause_line'] &&
          c['binding'] === r['binding']
      ),
      `failure reference ${k}`
    );
  }
}

function verifyScenarioTallies(
  scenarios: ReadonlyMap<string, Row>,
  expected: ReadonlyMap<string, Row>
): void {
  const byCase = new Map<string, number>();
  for (const r of expected.values()) {
    const k = keyOf(r, ['path', 'case_line', 'execution']);
    byCase.set(k, (byCase.get(k) ?? 0) + 1);
  }
  const fields = [
    ['PASS', 'observed_pass'],
    ['FAIL', 'observed_fail'],
    ['UNVERIFIED', 'unverified_fast'],
  ] as const;
  for (const s of scenarios.values()) {
    for (const [status, field] of fields) {
      const k = JSON.stringify([cell(s, 'path'), cell(s, 'case_line'), status]);
      check((byCase.get(k) ?? 0) === Number(s[field]), `${k}:${field}`);
    }
  }
}

function verifyClausesAndObservations(scenarios: ReadonlyMap<string, Row>): {
  readonly clauses: Map<string, Row>;
  readonly callbacks: Map<string, Row>;
  readonly expected: Map<string, Row>;
} {
  const clauses = unique('clauses', 'path', 'example_line', 'ordinal');
  const callbacks = unique('steps', 'site');
  const used = new Map<string, number>();
  const owners = new Set<string>();
  for (const row of clauses.values()) {
    const bk = JSON.stringify([row['binding'] ?? '']);
    used.set(bk, (used.get(bk) ?? 0) + 1);
    owners.add(keyOf(row, ['path', 'example_line']));
  }
  check(
    sameSet(new Set(used.keys()), new Set(callbacks.keys())),
    'binding closure'
  );
  for (const [k, v] of callbacks)
    check(used.get(k) === Number(v['uses']), `use counts ${k}`);
  check(sameSet(new Set(scenarios.keys()), owners), 'clause ownership');
  const observed = new Set(
    table('observations')
      .filter((r) => (r['obligation'] ?? '').startsWith('scenario:'))
      .map((r) => keyOf(r, ['path', 'obligation']))
  );
  const expected = unique('variants', 'path', 'expected_obligation');
  const ran = new Set(
    [...expected.entries()]
      .filter(([, r]) => r['execution'] !== 'UNVERIFIED')
      .map(([k]) => k)
  );
  check(sameSet(observed, ran), 'recorded scenario evidence');
  verifyExceptions(expected, [...clauses.values()]);
  verifyScenarioTallies(scenarios, expected);
  return { clauses, callbacks, expected };
}

function checkShardRow(row: Row): void {
  const parts = parseJsonArray(row['assignments']);
  const sizes = new Set<number>();
  const indices: number[] = [];
  for (const part of parts) {
    check(Array.isArray(part) && isRecord(part[1]), row['path']);
    const slice = part[1];
    sizes.add(typeof slice['count'] === 'number' ? slice['count'] : 1);
    indices.push(typeof slice['index'] === 'number' ? slice['index'] : 0);
  }
  indices.sort((a, b) => a - b);
  const want = Array.from({ length: parts.length }, (_, i) => i);
  check(
    sizes.size === 1 &&
      sizes.has(parts.length) &&
      JSON.stringify(indices) === JSON.stringify(want),
    row['path']
  );
}

function verifyDecisionLayers(cases: ReadonlyMap<string, Row>): void {
  const layers = new Map<string, number>();
  for (const c of cases.values()) {
    for (const layer of parseStringArray(c['active_layers'])) {
      const k = JSON.stringify([cell(c, 'path'), cell(c, 'decision'), layer]);
      layers.set(k, (layers.get(k) ?? 0) + 1);
    }
  }
  for (const r of table('decision-layers')) {
    const count = layers.get(keyOf(r, ['path', 'decision', 'layer'])) ?? 0;
    check(count === Number(r['applied']), r['binding']);
  }
}

function verifyDecisionRules(cases: ReadonlyMap<string, Row>): void {
  for (const r of table('decision-rules')) {
    for (const c of parseStringArray(r['case_ids'])) {
      const found = cases.get(
        JSON.stringify([cell(r, 'path'), cell(r, 'decision'), c])
      );
      check(
        found !== undefined &&
          parseStringArray(found['rules']).includes(cell(r, 'rule')),
        r['rule']
      );
    }
  }
}

function verifyModels(): void {
  const objIndicators = new Set(
    table('objectives').map((r) => keyOf(r, ['path', 'indicator']))
  );
  check(
    sameSet(
      objIndicators,
      new Set(unique('measures', 'path', 'indicator').keys())
    ),
    'indicator coverage'
  );
  const replay = new Map<string, number>();
  for (const r of table('model-replay')) {
    const line = cell(r, 'journey_line');
    replay.set(line, (replay.get(line) ?? 0) + 1);
  }
  for (const r of table('model-journeys')) {
    check(
      (replay.get(cell(r, 'line')) ?? 0) === Number(r['event_count']),
      r['title']
    );
  }
}

function verifyShardsDecisionsAndModels(
  scenarios: ReadonlyMap<string, Row>
): void {
  for (const r of table('partition-validation'))
    check(
      Number(r['seen_slices']) === Number(r['expected_slices']),
      'partition coverage'
    );
  for (const r of table('shards')) checkShardRow(r);
  for (const row of table('feature-findings')) {
    const s = scenarios.get(keyOf(row, ['path', 'case_line']));
    check(
      s !== undefined &&
        cell(s, 'findings').split(/\s+/).includes(cell(row, 'finding')),
      row['evidence']
    );
    check(s['review'] === 'FAIL', s['title']);
  }
  const cases = unique('decision-cases', 'path', 'decision', 'case');
  verifyDecisionLayers(cases);
  verifyDecisionRules(cases);
  verifyModels();
}

function checkAxes(
  rows: ReadonlyMap<string, Row>,
  axes: string,
  mapping: Readonly<Record<string, readonly string[]>>
): void {
  for (const [k, r] of rows) {
    const codes = (r['findings'] ?? '').split(/\s+/).filter(Boolean);
    for (const axis of axes) {
      if (!r[axis] && (axis === 'S' || axis === 'L')) continue;
      const failed = codes.some((code) => (mapping[code] ?? []).includes(axis));
      check((r[axis] === 'FAIL') === failed, `criterion ${axis} ${k}`);
    }
  }
}

function checkEvidenceFindings(ids: Readonly<Record<string, string>>): void {
  const files = readdirSync(EVIDENCE)
    .filter((f) => f.endsWith('.tsv'))
    .sort();
  for (const file of files) {
    for (const r of table(file.slice(0, -4))) {
      const codes = [
        ...(r['finding'] ?? '').split(/\s+/),
        ...(r['findings'] ?? '').split(/\s+/),
      ].filter(Boolean);
      for (const code of codes)
        check(Object.hasOwn(ids, code), `${file}: ${code}`);
    }
  }
}

function verifySummaryAndLinks(units: ReadonlyMap<string, Row>): void {
  const summary = readFileSync(join(HERE, 'summary.md'), 'utf8');
  const byUnit = tally('units', 'verdict');
  const cols = [
    units.size,
    byUnit['PASS'] ?? 0,
    byUnit['FAIL'] ?? 0,
    byUnit['UNVERIFIED'] ?? 0,
  ];
  check(
    summary.includes(`|**Specifications**|**${cols.join('**|**')}**|`),
    'summary totals'
  );
  check(
    summary.includes(
      `[${String(table('feature-findings').length)} feature finding rows]`
    ),
    'summary finding rows'
  );
  const results = tally('variants', 'execution');
  const fastTotals = (['PASS', 'FAIL', 'UNVERIFIED'] as const)
    .map((s) => `${(results[s] ?? 0).toLocaleString('en-US')} ${s}`)
    .join(', ');
  check(summary.includes(fastTotals), 'fast totals');
  for (const file of readdirSync(HERE).filter((f) => f.endsWith('.md'))) {
    const text = readFileSync(join(HERE, file), 'utf8');
    for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
      const link = match[1] ?? '';
      if (!link.startsWith('https://'))
        check(
          existsSync(join(HERE, link.split('#')[0] ?? '')),
          `${file}: ${link}`
        );
    }
  }
}

function verifyRubricAndSummary(
  units: ReadonlyMap<string, Row>,
  assessments: ReadonlyMap<string, Row>,
  scenarios: ReadonlyMap<string, Row>
): Record<string, string> {
  const text = readFileSync(join(HERE, 'findings.md'), 'utf8');
  const ids: Record<string, string> = {};
  const mapping: Record<string, string[]> = {};
  for (const match of text.matchAll(/^### (\w+) · (\w+) · ([A-Z, ]+) ·/gm)) {
    const [, id = '', sev = '', axes = ''] = match;
    ids[id] = sev;
    mapping[id] = axes.split(', ');
  }
  check(
    sameSet(new Set(Object.keys(mapping)), new Set(Object.keys(ids))),
    'rubric mapping'
  );
  checkAxes(assessments, 'CDBRIEFSAUXLT', mapping);
  checkAxes(scenarios, 'BRIEF', mapping);
  checkEvidenceFindings(ids);
  verifySummaryAndLinks(units);
  return ids;
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  if (args.has('--repairs')) verifyRepairs(args.has('--working-tree'));
  const { files, units, assessments } = verifyManifestAndUnits(
    args.has('--working-tree')
  );
  const { scenarios, declarations } = verifyScenariosAndContrasts();
  const { clauses, callbacks, expected } =
    verifyClausesAndObservations(scenarios);
  verifyShardsDecisionsAndModels(scenarios);
  const ids = verifyRubricAndSummary(units, assessments, scenarios);
  writeLine(
    'Reconciled',
    files.size,
    'files,',
    units.size,
    'units,',
    declarations.size,
    'declarations,',
    scenarios.size,
    'examples,',
    clauses.size,
    'clauses,',
    callbacks.size,
    'definitions and',
    expected.size,
    'fast instances'
  );
  for (const [name, field] of [
    ['files', 'verdict'],
    ['units', 'verdict'],
    ['scenarios', 'review'],
    ['variants', 'execution'],
    ['adapter-checks', 'result'],
  ] as const)
    writeLine(name, tally(name, field));
  const sevCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(ids))
    if (k !== 'Q03') sevCounts[v] = (sevCounts[v] ?? 0) + 1;
  writeLine('Violation severities', sevCounts);
}

main();
