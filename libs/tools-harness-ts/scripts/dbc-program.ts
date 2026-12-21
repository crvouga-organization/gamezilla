// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import ts from 'typescript';
import type { DbcFinding } from './dbc-rules';
import { analyzeDbcWithTypeChecker } from './dbc-type-check';

const cachedLibs = new Map<string, ts.SourceFile>();

function cachedCompilerHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (!shouldCreate && fileName.includes('/node_modules/')) {
      const hit = cachedLibs.get(fileName);
      if (hit !== undefined) return hit;
    }
    const source = readSource(fileName, languageVersion, onError, shouldCreate);
    if (source !== undefined && fileName.includes('/node_modules/')) {
      cachedLibs.set(fileName, source);
    }
    return source;
  };
  return host;
}

export type TypeCheckedFinding = {
  readonly path: string;
  readonly finding: DbcFinding;
};

export function analyzePackageTypes(
  repoRoot: string,
  pkgDir: string
): readonly TypeCheckedFinding[] {
  const preferred = join(repoRoot, pkgDir, 'tsconfig.tc.json');
  const fallback = join(repoRoot, pkgDir, 'tsconfig.json');
  const configPath = existsSync(preferred) ? preferred : fallback;
  if (!existsSync(configPath)) return [];
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: () => undefined,
    }
  );
  if (parsed === undefined || parsed.errors.length > 0) return [];
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    host: cachedCompilerHost(parsed.options),
  });
  const checker = program.getTypeChecker();
  const rootPrefix = `${slashPath(repoRoot)}/`;
  const pkgPrefix = `${pkgDir}/`;
  const results: TypeCheckedFinding[] = [];
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    const normalized = slashPath(sourceFile.fileName);
    if (!normalized.startsWith(rootPrefix)) continue;
    const rel = normalized.slice(rootPrefix.length);
    if (!rel.startsWith(pkgPrefix)) continue;
    for (const finding of analyzeDbcWithTypeChecker(sourceFile, checker, rel)) {
      results.push({ path: rel, finding });
    }
  }
  return results;
}
