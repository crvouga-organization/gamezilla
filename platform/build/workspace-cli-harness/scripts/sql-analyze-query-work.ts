import type { CteShape, Ctx, Node, Rel, Scope } from './sql-analyze-nodes';

export type RelBox = {
  rels?: Rel[];
  ctes?: ReadonlyMap<string, CteShape>;
};
export type OneBox = { rel?: Rel };
export type KeyBox = { keys?: readonly (readonly string[])[] };

export type SelectWork = {
  readonly op: 'select';
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly chainRoot: boolean;
  readonly box: RelBox;
  readonly ctes: Map<string, CteShape>;
  cteIndex: number;
};

export type SelectCteWork = {
  readonly op: 'select-cte';
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly chainRoot: boolean;
  readonly box: RelBox;
  readonly ctes: Map<string, CteShape>;
  readonly cteIndex: number;
  readonly stmt: Node;
  readonly name: string;
  readonly nested: Ctx;
  readonly inner: RelBox;
};

export type SelectKeysWork = {
  readonly op: 'select-keys';
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly chainRoot: boolean;
  readonly box: RelBox;
  readonly ctes: Map<string, CteShape>;
  readonly cteIndex: number;
  readonly stmt: Node;
  readonly name: string;
  readonly relations: readonly Rel[];
  readonly keys: KeyBox;
};

export type SelectBodyWork = {
  readonly op: 'select-body';
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly chainRoot: boolean;
  readonly box: RelBox;
};

export type SelectRelsWork = {
  readonly op: 'select-rels';
  readonly select: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly chainRoot: boolean;
  readonly box: RelBox;
  readonly rels: RelBox;
};

export type RelsWork = {
  readonly op: 'rels';
  readonly items: readonly Node[];
  readonly index: number;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly acc: Rel[];
  readonly box: RelBox;
};

export type RelsAfterWork = {
  readonly op: 'rels-after';
  readonly items: readonly Node[];
  readonly index: number;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly acc: Rel[];
  readonly box: RelBox;
  readonly one: OneBox;
};

export type RelWork = {
  readonly op: 'rel';
  readonly item: Node;
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly one: OneBox;
};

export type RelAfterWork = {
  readonly op: 'rel-after';
  readonly select: Node;
  readonly alias: string;
  readonly inner: RelBox;
  readonly one: OneBox;
};

export type KeysWork = {
  readonly op: 'keys';
  readonly select: Node;
  readonly relations: readonly Rel[];
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly box: KeyBox;
};

export type KeysRelsWork = {
  readonly op: 'keys-rels';
  readonly select: Node;
  readonly own: readonly (readonly string[])[];
  readonly ctx: Ctx;
  readonly outer: readonly Rel[];
  readonly box: KeyBox;
  readonly rels: RelBox;
};

export type KeysJoinWork = {
  readonly op: 'keys-join';
  readonly own: readonly (readonly string[])[];
  readonly right: KeyBox;
  readonly box: KeyBox;
};

export type WalkWork = {
  readonly op: 'walk';
  readonly pending: unknown[];
  readonly scope: Scope;
  readonly ctx: Ctx;
  steps: number;
};

export type SeqWork = {
  readonly op: 'seq';
  readonly items: readonly Work[];
  readonly index: number;
};

export type Work =
  | SelectWork
  | SelectCteWork
  | SelectKeysWork
  | SelectBodyWork
  | SelectRelsWork
  | RelsWork
  | RelsAfterWork
  | RelWork
  | RelAfterWork
  | KeysWork
  | KeysRelsWork
  | KeysJoinWork
  | WalkWork
  | SeqWork;
