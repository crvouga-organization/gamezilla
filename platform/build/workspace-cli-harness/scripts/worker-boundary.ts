import ts from 'typescript';
import { walkSyntax } from './bounded-walk';
import { fileKind, type PolicyFile } from './determinism-policy';

const browser = 'platform/system/browser-client/src';
const sql = 'platform/sql/sql-client-sqlite-web-client/src';
const wire = 'platform/sql/sql-client-sqlite-web-shared/src';

const owners: Readonly<Record<string, readonly string[]>> = {
  [`${browser}/actor-transport.ts`]: [
    'web-tab-workers',
    'MessagePort',
    'MessageChannel',
    'postMessage',
  ],
  'product/app-shell/app-actors-client/src/actor-host.ts': ['worker import'],
  [`${browser}/web-tab-workers.ts`]: ['Worker', 'SharedWorker'],
  [`${browser}/web-tab-channels.ts`]: ['BroadcastChannel', 'postMessage'],
  [`${sql}/spawn-sqlite-worker.ts`]: ['web-tab-workers'],
  [`${sql}/warm-web-sql-client.ts`]: ['web-tab-workers', 'SharedWorker'],
  [`${sql}/recover-in-process.ts`]: ['web-tab-workers', 'postMessage'],
  [`${sql}/shared-worker-transport.ts`]: [
    'web-tab-workers',
    'SharedWorker',
    'MessagePort',
    'postMessage',
  ],
  [`${sql}/db-host-shared-worker.ts`]: [
    'SharedWorkerGlobalScope',
    'postMessage',
  ],
  [`${sql}/sql-host-entry.ts`]: ['postMessage'],
  [`${wire}/broker-core.ts`]: ['postMessage'],
  [`${wire}/sqlite-worker-client.ts`]: ['postMessage'],
  [`${wire}/sqlite-worker-host.ts`]: ['postMessage'],
  'platform/device/device-capacitor-client/src/wall-capacitor-drawing-input.ts':
    ['MessagePort', 'postMessage'],
  'platform/testing/test-runtime-shared/src/idle.ts': [
    'MessageChannel',
    'postMessage',
  ],
  'product/app-shell/app-root-client/src/wall-offline-play.ts': ['postMessage'],
};

const primitives = new Set([
  'Worker',
  'SharedWorker',
  'WorkerGlobalScope',
  'DedicatedWorkerGlobalScope',
  'SharedWorkerGlobalScope',
  'MessageChannel',
  'MessagePort',
  'BroadcastChannel',
  'SharedArrayBuffer',
  'Atomics',
  'postMessage',
]);

function isModuleSpecifier(parent: ts.Node): boolean {
  if (ts.isCallExpression(parent))
    return (
      parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(parent.expression) &&
        parent.expression.text === 'require')
    );
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
  );
}

function moduleUse(node: ts.StringLiteralLike): string | undefined {
  if (!isModuleSpecifier(node.parent)) return;
  if (/(^|\/)web-tab-workers(?:\.[cm]?[jt]s)?$/.test(node.text))
    return 'web-tab-workers';
  if (/^(node:)?worker_threads$/.test(node.text)) return 'worker_threads';
  if (/[?&](?:shared)?worker(?:&|$)/.test(node.text)) return 'worker import';
  return undefined;
}

function primitive(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) {
    if (!ts.isElementAccessExpression(node.parent)) return moduleUse(node);
  } else if (!ts.isIdentifier(node)) return;
  if (!primitives.has(node.text)) return;
  const parent = node.parent;
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isMethodDeclaration(parent)) &&
    parent.name === node
  )
    return;
  return node.text;
}

export function workerBoundaryViolations(
  pkg: string,
  file: PolicyFile
): string[] {
  if (fileKind(file.path) !== 'production' || file.path.startsWith('scripts/'))
    return [];
  if (
    !/Worker|Channel|MessagePort|postMessage|SharedArrayBuffer|Atomics|worker|\\u/.test(
      file.text
    )
  )
    return [];
  const path = `${pkg}/${file.path}`;
  const source = ts.createSourceFile(
    file.path,
    file.text,
    ts.ScriptTarget.Latest,
    true
  );
  const seen = new Set(owners[path]);
  const errors: string[] = [];
  walkSyntax(source, (node) => {
    const name = primitive(node);
    if (name === undefined || seen.has(name)) return;
    seen.add(name);
    const line =
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    errors.push(
      `${path}:${line}: raw ${name} belongs in a transport adapter. Use a typed actor or domain port and inject the host at composition.`
    );
  });
  return errors;
}
