import ts from 'typescript';
import { syntaxChildren, walkSyntaxTree } from '../scripts/source-imports';
import {
  type Constants,
  collectConstants,
  objectEntries,
  property,
  resolvePattern,
  resolveString,
  unwrap,
} from './stored-name-expressions';
import { addName, hasCodeExtension, sortedNames } from './stored-name-values';

interface Reader {
  readonly source: ts.SourceFile;
  readonly constants: Constants;
  readonly out: Set<string>;
}

type ArgumentReader = (argument: ts.Expression, reader: Reader) => void;
type Resolve = typeof resolveString;

const METRIC_TYPES = new Set([
  'counter',
  'gauge',
  'histogram',
  'upDownCounter',
]);
const METER_FUNCTIONS = [
  'createCounter',
  'createHistogram',
  'createUpDownCounter',
  'createGauge',
  'createObservableCounter',
  'createObservableGauge',
  'createObservableUpDownCounter',
];
const SPAN_FUNCTIONS = [
  'withSpan',
  'startSpan',
  'startActiveSpan',
  'startFlushScope',
];
const ROUTE_METHODS = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'all',
  'use',
  'route',
];
const CREATE_TABLE =
  /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([a-zA-Z_][a-zA-Z0-9_]*)["`]?/gi;

function readTables(text: string, out: Set<string>): void {
  for (const match of text.matchAll(CREATE_TABLE))
    addName(out, 'table', match[1]);
}

function readColumns(
  table: string,
  columns: ts.Expression | null,
  out: Set<string>
): void {
  for (const [column] of objectEntries(columns))
    if (column !== '') addName(out, 'column', `${table}.${column}`);
}

function readDefinedTable(
  argument: ts.Expression,
  { constants, out }: Reader
): void {
  const table = resolveString(property(argument, 'name'), constants);
  if (!table) return;
  addName(out, 'table', table);
  readColumns(table, property(argument, 'columns'), out);
  readColumns(table, property(argument, 'retiredColumns'), out);
}

function readDefinedSchema(argument: ts.Expression, { out }: Reader): void {
  for (const [table, columns] of objectEntries(property(argument, 'tables'))) {
    if (table === '') continue;
    addName(out, 'table', table);
    readColumns(table, columns, out);
  }
}

function readMetric(
  object: ts.ObjectLiteralExpression,
  { constants, out }: Reader
): void {
  const type = resolveString(property(object, 'type'), constants);
  const name = property(object, 'name');
  if (type === null || !METRIC_TYPES.has(type) || !name) return;
  if (!property(object, 'unit')) return;
  addName(out, 'metric', resolveString(name, constants));
  for (const [dimension] of objectEntries(property(object, 'dimensions')))
    addName(out, 'attribute', dimension);
}

function readTopics(root: ts.Node, { constants, out }: Reader): void {
  walkSyntaxTree(
    root,
    (node) => {
      if (ts.isTemplateExpression(node)) {
        const topic = resolvePattern(node, constants);
        if (topic && /^[a-z0-9_-]+:/.test(topic)) addName(out, 'topic', topic);
      } else if (
        ts.isStringLiteral(node) &&
        /^[a-z0-9_-]+:[a-z0-9_*:-]*$/i.test(node.text)
      )
        addName(out, 'topic', node.text);
    },
    (node) => (ts.isTemplateExpression(node) ? [] : syntaxChildren(node))
  );
}

function addRoute(out: Set<string>, value: string | null): void {
  if (
    value?.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes(' ') &&
    !hasCodeExtension(value)
  )
    addName(out, 'route', value);
}

function argumentName(kind: string, resolve: Resolve): ArgumentReader {
  return (argument, { constants, out }) =>
    addName(out, kind, resolve(argument, constants));
}

function fieldName(kind: string, field: string): ArgumentReader {
  return (argument, { constants, out }) =>
    addName(out, kind, resolveString(property(argument, field), constants));
}

function readTopicArgument(
  argument: ts.Expression,
  { constants, out }: Reader
): void {
  const topic = resolvePattern(argument, constants);
  if (topic && /^[a-z0-9_.:*-]+$/i.test(topic)) addName(out, 'topic', topic);
}

const spanName = argumentName('span', resolvePattern);
const spanReaders = SPAN_FUNCTIONS.map((name) => [name, spanName] as const);

const FUNCTION_READERS: ReadonlyMap<string, ArgumentReader> = new Map([
  ['defineTable', readDefinedTable],
  ['defineSchema', readDefinedSchema],
  ['defineRoom', fieldName('room', 'name')],
  ['createMessageNamespace', argumentName('room', resolveString)],
  ['asKeyword', argumentName('kv_key', resolveString)],
  ['releaseKvKey', argumentName('kv_key', resolveString)],
  ['createKvState', fieldName('kv_key', 'key')],
  ['createBrowserObjectStore', fieldName('object_store_prefix', 'baseDir')],
  ['ruleKey', argumentName('alert', resolvePattern)],
  ...spanReaders,
]);

const METHOD_READERS: ReadonlyMap<string, ArgumentReader> = new Map([
  ['withPrefix', argumentName('object_store_prefix', resolveString)],
  ['setAttribute', argumentName('attribute', resolveString)],
  ['publish', readTopicArgument],
  ['subscribe', readTopicArgument],
  ...METER_FUNCTIONS.map(
    (name) => [name, argumentName('metric', resolveString)] as const
  ),
  ...ROUTE_METHODS.map((name) => {
    const read: ArgumentReader = (argument, { constants, out }) =>
      addRoute(out, resolveString(argument, constants));
    return [name, read] as const;
  }),
  ...spanReaders,
]);

function readCall(node: ts.Node, reader: Reader): void {
  if (!ts.isCallExpression(node)) return;
  const [argument] = node.arguments;
  if (argument === undefined) return;
  const callee = node.expression;
  if (ts.isIdentifier(callee))
    FUNCTION_READERS.get(callee.text)?.(argument, reader);
  else if (ts.isPropertyAccessExpression(callee))
    METHOD_READERS.get(callee.name.text)?.(argument, reader);
}

function readValues(kind: string): ArgumentReader {
  return (object, { constants, out }) => {
    for (const [, value] of objectEntries(object))
      addName(out, kind, resolveString(value, constants));
  };
}

function readAlerts(root: ts.Expression, { constants, out }: Reader): void {
  walkSyntaxTree(root, (node) => {
    if (!ts.isObjectLiteralExpression(node) || !property(node, 'severity'))
      return;
    addName(out, 'alert', resolveString(property(node, 'key'), constants));
  });
}

const VARIABLE_READERS: ReadonlyMap<string, ArgumentReader> = new Map([
  ['ATTR', readValues('attribute')],
  ['ObjectStorePrefix', readValues('object_store_prefix')],
  ['PIPELINE_ALERTS', readAlerts],
]);

function readVariable(node: ts.Node, reader: Reader): void {
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) return;
  if (!node.initializer) return;
  const name = node.name.text;
  const value = unwrap(node.initializer);
  const { constants, out } = reader;
  const read = VARIABLE_READERS.get(name);
  if (read) read(value, reader);
  else if (/_TOPIC$/.test(name))
    addName(out, 'topic', resolveString(value, constants));
  else if (/(?:_PATH|_ROUTE|_ENDPOINT|_PATH_PREFIX)$/.test(name))
    addRoute(out, resolveString(value, constants));
}

function readObject(node: ts.Node, reader: Reader): void {
  if (!ts.isObjectLiteralExpression(node)) return;
  readMetric(node, reader);
  if (property(node, 'component'))
    addRoute(
      reader.out,
      resolveString(property(node, 'path'), reader.constants)
    );
}

function readPrefixedStore(node: ts.Node, { constants, out }: Reader): void {
  if (
    ts.isNewExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'ObjectStoreWithPrefix'
  )
    addName(
      out,
      'object_store_prefix',
      resolveString(node.arguments?.[1] ?? null, constants)
    );
}

function readSql(node: ts.Node, { source, out }: Reader): void {
  if (
    ts.isTaggedTemplateExpression(node) &&
    ts.isIdentifier(node.tag) &&
    node.tag.text === 'sql'
  )
    readTables(node.template.getText(source), out);
  else if (ts.isStringLiteral(node) && node.text.includes('CREATE TABLE'))
    readTables(node.text, out);
}

function readTopicMap(node: ts.Node, reader: Reader): void {
  if (
    ts.isSatisfiesExpression(node) &&
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text === 'TopicMap'
  )
    readTopics(node.expression, reader);
}

const NODE_READERS = [
  readCall,
  readVariable,
  readObject,
  readPrefixedStore,
  readSql,
  readTopicMap,
];

export function extractFromTypeScript(
  content: string,
  fileHint = 'file.ts'
): readonly string[] {
  const source = ts.createSourceFile(
    fileHint,
    content,
    ts.ScriptTarget.Latest,
    true,
    fileHint.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const reader: Reader = {
    source,
    constants: collectConstants(source),
    out: new Set(),
  };
  walkSyntaxTree(source, (node) => {
    for (const read of NODE_READERS) read(node, reader);
  });
  if (/(?:topic-map|topics)\.tsx?$/.test(fileHint)) readTopics(source, reader);
  return sortedNames(reader.out);
}
