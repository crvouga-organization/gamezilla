import type { StepKind } from './registry';

const STEP_KINDS: readonly StepKind[] = ['Given', 'When', 'Then', 'Step'];

function isStepKind(word: string | undefined): word is StepKind {
  return STEP_KINDS.some((kind) => kind === word);
}

export type ExtractedStep = {
  readonly kind: StepKind;
  readonly text: string;
  readonly file: string;
  readonly line: number;
  readonly pending: boolean;
};

export type Extraction = {
  readonly steps: readonly ExtractedStep[];
  readonly problems: readonly string[];
};

const CALL = /\b(Given|When|Then|Step)\(\s*/g;
const LITERAL = /^(['"])((?:\\.|(?!\1)[^\\\n])*)\1/;

function lineOf(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function unescape(literal: string): string {
  return literal.replace(/\\(['"\\])/g, '$1');
}

function bodyIsPending(source: string, from: number): boolean {
  const rest = source.slice(from, from + 200);
  return /^\s*,\s*pending\(/.test(rest);
}

export function extractSteps(source: string, file: string): Extraction {
  const steps: ExtractedStep[] = [];
  const problems: string[] = [];
  for (const call of source.matchAll(CALL)) {
    const start = call.index + call[0].length;
    const literal = LITERAL.exec(source.slice(start));
    const line = lineOf(source, call.index);
    const kind = call[1];
    if (!isStepKind(kind)) {
      problems.push(
        `${file}:${String(line)}: unknown step keyword "${String(kind)}"`
      );
      continue;
    }
    if (literal === null) {
      problems.push(
        `${file}:${String(line)}: ${kind}(…) must take a plain string literal (the catalog and the spec check read it statically)`
      );
      continue;
    }
    steps.push({
      kind,
      text: unescape(literal[2] ?? ''),
      file,
      line,
      pending: bodyIsPending(source, start + literal[0].length),
    });
  }
  return { steps, problems };
}

function isStepImport(specifier: string): boolean {
  return (
    specifier.startsWith('@') ||
    (specifier.startsWith('.') && specifier.endsWith('.steps'))
  );
}

export function extractStepImports(source: string): readonly string[] {
  const out: string[] = [];
  for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
    const specifier = match[1] ?? '';
    if (isStepImport(specifier)) out.push(specifier);
  }
  for (const match of source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) {
    const specifier = match[1] ?? '';
    if (isStepImport(specifier)) out.push(specifier);
  }
  return out;
}

export type StubInput = {
  readonly packageName: string;
  readonly featurePath: string;
  readonly featureUri: string;
  readonly stepsEntry: string;
  readonly bridge: string;
  readonly skip?: readonly string[] | undefined;
  readonly slice?: StubSlice | undefined;
  readonly reportDir?: string | undefined;
  readonly layer?: 'system' | 'release' | undefined;
};

export type StubSlice = { readonly index: number; readonly count: number };

function sliceSuffix(slice: StubSlice | undefined): string {
  return slice === undefined
    ? ''
    : `-s${String(slice.index)}of${String(slice.count)}`;
}

export function stubFileName(specKey: string, slice?: StubSlice): string {
  return `${specKey
    .replace(/\.feature$/, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')}${sliceSuffix(slice)}.feature.test.ts`;
}

function sliceOption(slice: StubSlice | undefined): string {
  return slice === undefined ? '' : `, slice: ${JSON.stringify(slice)}`;
}

function evidenceOptions(input: StubInput): string {
  const q = JSON.stringify;
  return [
    input.reportDir === undefined ? '' : `, reportDir: ${q(input.reportDir)}`,
    input.layer === undefined ? '' : `, layer: ${q(input.layer)}`,
  ].join('');
}

function skipOption(skip: readonly string[] | undefined): string {
  return skip === undefined || skip.length === 0
    ? ''
    : `, skip: ${JSON.stringify(skip)}`;
}

export function stubSource(input: StubInput): string {
  const q = JSON.stringify;
  return [
    `import ${q(input.stepsEntry)};`,
    `import { runFeature } from ${q(input.bridge)};`,
    '',
    `const source = await Bun.file(${q(input.featurePath)}).text();`,
    `runFeature(source, { packageName: ${q(input.packageName)}, featureUri: ${q(input.featureUri)}${skipOption(input.skip)}${sliceOption(input.slice)}${evidenceOptions(input)} });`,
    '',
  ].join('\n');
}
