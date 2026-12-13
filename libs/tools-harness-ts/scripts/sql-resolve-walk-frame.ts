import type ts from 'typescript';
import type { Binding, EvalScope } from './sql-resolve-types';

export type WalkFrame = {
  node: ts.Node;
  path: string;
  source: ts.SourceFile;
  env: Map<string, Binding>;
  loops: Map<string, readonly string[]>;
  engine: boolean;
  phase: 'enter' | 'children';
  children: readonly ts.Node[];
  index: number;
};

export type WalkTarget = {
  readonly node: ts.Node;
  readonly env: Map<string, Binding>;
  readonly loops: Map<string, readonly string[]>;
};

export type WalkPlan =
  | { readonly kind: 'stop' }
  | { readonly kind: 'children' }
  | {
      readonly kind: 'only';
      readonly node: ts.Node;
      readonly env: Map<string, Binding>;
      readonly loops: Map<string, readonly string[]>;
    }
  | {
      readonly kind: 'pair';
      readonly first: WalkTarget;
      readonly second: WalkTarget;
    };

export function enterFrame(seed: {
  readonly node: ts.Node;
  readonly path: string;
  readonly source: ts.SourceFile;
  readonly env: Map<string, Binding>;
  readonly loops: Map<string, readonly string[]>;
  readonly engine: boolean;
}): WalkFrame {
  return {
    node: seed.node,
    path: seed.path,
    source: seed.source,
    env: seed.env,
    loops: seed.loops,
    engine: seed.engine,
    phase: 'enter',
    children: [],
    index: 0,
  };
}

export function scopeOf(frame: WalkFrame): EvalScope {
  return { env: frame.env, loops: frame.loops, engine: frame.engine };
}
