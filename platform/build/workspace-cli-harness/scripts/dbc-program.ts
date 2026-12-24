// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import ts from 'typescript';
import type { DbcFinding } from './dbc-rules';
import { analyzeDbcWithTypeChecker, asksForTypes } from './dbc-type-check';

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
  const rootPrefix = `${slashPath(repoRoot)}/`;
  const pathInPackage = (fileName: string): string | null => {
    const normalized = slashPath(fileName);
    return normalized.startsWith(`${rootPrefix}${pkgDir}/`)
      ? normalized.slice(rootPrefix.length)
      : null;
  };
  const typesAreAsked = parsed.fileNames.some((fileName) => {
    const path = pathInPackage(fileName);
    return path !== null && asksForTypes(path, readFileSync(fileName, 'utf8'));
  });
  if (!typesAreAsked) return [];
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    host: cachedCompilerHost(parsed.options),
  });
  const checker = program.getTypeChecker();
  return program.getSourceFiles().flatMap((sourceFile) => {
    const path = pathInPackage(sourceFile.fileName);
    if (path === null || sourceFile.isDeclarationFile) return [];
    return analyzeDbcWithTypeChecker(sourceFile, checker, path).map(
      (finding) => ({ path, finding })
    );
  });
}
