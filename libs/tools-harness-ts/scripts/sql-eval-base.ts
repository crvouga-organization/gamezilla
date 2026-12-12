import type ts from 'typescript';
import type { Machine } from './sql-machine';
import type { SqlModules } from './sql-modules';
import type { TypeOracle } from './sql-types';
import type { Binding, Value } from './sql-value';

export type Host = {
  readonly modules: SqlModules;
  readonly types: TypeOracle;
};

export type Scope = {
  readonly host: Host;
  readonly env: Map<string, Binding>;
  readonly loops: ReadonlyMap<string, readonly string[]>;
  readonly engine: boolean;
  readonly path: string;
  readonly frame: string;
  readonly inlined: readonly string[];
};

export type Request =
  | {
      readonly kind: 'expression';
      readonly node: ts.Expression;
      readonly scope: Scope;
    }
  | {
      readonly kind: 'returns';
      readonly body: ts.ConciseBody;
      readonly scope: Scope;
    };

export type Eval = Machine<Request, Value | null>;

export type Steps = Generator<Request, Value | null, Value | null>;

export function* valueOf(node: ts.Expression, scope: Scope): Steps {
  return yield { kind: 'expression', node, scope };
}

export function* bodyValue(body: ts.ConciseBody, scope: Scope): Steps {
  return yield { kind: 'returns', body, scope };
}

export function bound(scope: Scope, name: string, binding: Binding): Scope {
  const env = new Map(scope.env);
  env.set(name, binding);
  return { ...scope, env };
}
