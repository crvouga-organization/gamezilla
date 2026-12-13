import type ts from 'typescript';
import type { EvalScope, Resolved } from './sql-resolve-types';

export type Box = { value: Resolved | null | undefined };
export type Parts = readonly (readonly string[])[] | Resolved | null;
export type PartsBox = { value: Parts | undefined };
export type RowValue = readonly string[] | Resolved | null;
export type RowBox = { value: RowValue | undefined };

export type EvalJob = {
  op: 'eval';
  expr: ts.Expression;
  scope: EvalScope;
  box: Box;
};

export type StaticJob = {
  op: 'static';
  spans: readonly ts.TemplateSpan[];
  index: number;
  text: string;
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take';
  child: Box;
};

export type PropJob = {
  op: 'prop';
  child: Box;
  box: Box;
};

export type CollectJob = {
  op: 'collect';
  elements: readonly ts.Node[];
  index: number;
  strings: string[];
  tables: string[];
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take';
  child: Box;
};

export type CondJob = {
  op: 'cond';
  whenTrue: ts.Expression;
  whenFalse: ts.Expression;
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take';
  left: Box;
  right: Box;
};

export type SqlSpanJob = {
  op: 'sql-span';
  spans: readonly ts.TemplateSpan[];
  index: number;
  sqls: readonly string[];
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take';
  child: Box;
};

export type CallJob = {
  op: 'call';
  node: ts.CallExpression;
  scope: EvalScope;
  box: Box;
  phase: 'defined' | 'after-map' | 'after-rep';
  child: Box;
};

export type MapLitJob = {
  op: 'map-lit';
  node: ts.CallExpression;
  scope: EvalScope;
  box: Box;
  phase: 'start' | 'sample' | 'ask' | 'take';
  callback: ts.ArrowFunction | ts.FunctionExpression | null;
  param: string;
  samples: readonly string[];
  index: number;
  values: string[];
  child: Box;
};

export type MapRepJob = {
  op: 'map-rep';
  node: ts.CallExpression;
  scope: EvalScope;
  box: Box;
  phase: 'start' | 'body' | 'take';
  callback: ts.ArrowFunction | ts.FunctionExpression | null;
  child: Box;
};

export type InlineJob = {
  op: 'inline';
  node: ts.CallExpression;
  scope: EvalScope;
  box: Box;
  phase: 'arg' | 'take-arg' | 'finish';
  callee: string;
  declarationBody: ts.ConciseBody | undefined;
  parameters: readonly ts.ParameterDeclaration[];
  params: Map<string, import('./sql-resolve-types').Binding>;
  argIndex: number;
  pendingName: string;
  child: Box;
};

export type ReturnJob = {
  op: 'return';
  exprs: readonly ts.Expression[];
  index: number;
  found: Resolved[];
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take';
  child: Box;
};

export type IdentJob = {
  op: 'ident';
  called: 'ident' | 'idents' | 'raw' | 'unsafe';
  node: ts.CallExpression;
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take';
  child: Box;
};

export type ListJob = {
  op: 'list';
  kind: 'join' | 'bulk';
  node: ts.CallExpression;
  scope: EvalScope;
  box: Box;
  phase: 'ask' | 'take' | 'parts';
  glueIndex: number;
  separator: string;
  prefix: string;
  suffix: string;
  child: Box;
  parts: PartsBox;
};

export type ListPartsJob = {
  op: 'list-parts';
  expr: ts.Expression;
  scope: EvalScope;
  box: PartsBox;
  phase: 'array' | 'after-array' | 'map' | 'after-map' | 'eval' | 'after-eval';
  childParts: PartsBox;
  child: Box;
};

export type ArrayPartsJob = {
  op: 'array-parts';
  elements: readonly ts.Node[];
  index: number;
  parts: (readonly string[])[];
  scope: EvalScope;
  box: PartsBox;
  phase: 'ask' | 'take';
  child: Box;
  active: boolean;
};

export type MapPartsJob = {
  op: 'map-parts';
  node: ts.CallExpression;
  scope: EvalScope;
  box: PartsBox;
  phase: 'start' | 'sample' | 'ask' | 'take' | 'rep';
  callback: ts.ArrowFunction | ts.FunctionExpression | null;
  param: string;
  samples: readonly string[];
  index: number;
  parts: (readonly string[])[];
  child: Box;
  childParts: PartsBox;
};

export type BulkRowsJob = {
  op: 'bulk-rows';
  expr: ts.Expression;
  separator: string;
  scope: EvalScope;
  box: PartsBox;
  phase: 'ask' | 'take' | 'map';
  elements: readonly ts.Node[];
  index: number;
  rows: (readonly string[])[];
  childParts: RowBox;
};

export type RowJob = {
  op: 'row';
  expr: ts.Expression;
  separator: string;
  scope: EvalScope;
  box: RowBox;
  phase: 'ask' | 'take';
  childParts: PartsBox;
};

export type Job =
  | EvalJob
  | StaticJob
  | PropJob
  | CollectJob
  | CondJob
  | SqlSpanJob
  | CallJob
  | MapLitJob
  | MapRepJob
  | InlineJob
  | ReturnJob
  | IdentJob
  | ListJob
  | ListPartsJob
  | ArrayPartsJob
  | MapPartsJob
  | BulkRowsJob
  | RowJob;

export function freshBox(): Box {
  return { value: undefined };
}

export function freshParts(): PartsBox {
  return { value: undefined };
}

export function evalJob(
  expr: ts.Expression,
  scope: EvalScope,
  box: Box
): EvalJob {
  return { op: 'eval', expr, scope, box };
}

export function callJob(
  node: ts.CallExpression,
  scope: EvalScope,
  box: Box
): CallJob {
  return { op: 'call', node, scope, box, phase: 'defined', child: freshBox() };
}
