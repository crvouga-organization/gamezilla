import ts from 'typescript';
import { firstResult, syntaxChildren } from './bounded-walk';

const NPM_CLIS: Readonly<Record<string, string>> = {
  wrangler: 'wrangler',
};

type Manifest = {
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
};

function invokesCli(
  source: { path: string; text: string },
  bin: string
): boolean {
  if (!source.text.includes(bin)) return false;
  const file = ts.createSourceFile(
    source.path,
    source.text,
    ts.ScriptTarget.Latest
  );
  return (
    firstResult<ts.Node, true>([file], (node) => {
      const first =
        ts.isCallExpression(node) || ts.isNewExpression(node)
          ? node.arguments?.[0]
          : ts.isArrayLiteralExpression(node)
            ? node.elements[0]
            : undefined;
      if (first && ts.isStringLiteralLike(first) && first.text === bin)
        return { result: true };
      return { result: null, children: syntaxChildren(node) };
    }) === true
  );
}

export function spawnedCliViolations(input: {
  readonly manifest: Manifest;
  readonly sources: ReadonlyArray<{ path: string; text: string }>;
}): readonly string[] {
  const declared = new Set([
    ...Object.keys(input.manifest.dependencies ?? {}),
    ...Object.keys(input.manifest.devDependencies ?? {}),
  ]);
  const errors: string[] = [];
  for (const [bin, pkg] of Object.entries(NPM_CLIS)) {
    if (declared.has(pkg)) continue;
    for (const source of input.sources) {
      if (invokesCli(source, bin)) {
        errors.push(
          `${source.path} spawns \`${bin}\` but package.json does not declare "${pkg}" (add "${pkg}": "catalog:" to devDependencies)`
        );
      }
    }
  }
  return errors;
}
