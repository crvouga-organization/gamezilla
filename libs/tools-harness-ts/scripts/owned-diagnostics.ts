import ts from 'typescript';
import { isRecord } from './json-narrow';

const cachedLibSourceFiles = new Map<string, ts.SourceFile>();

function createCachedHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (
    fileName,
    languageVersion,
    onError,
    shouldCreateNewSourceFile
  ) => {
    if (!shouldCreateNewSourceFile && fileName.includes('/node_modules/')) {
      const hit = cachedLibSourceFiles.get(fileName);
      if (hit) return hit;
      const loaded = originalGetSourceFile(
        fileName,
        languageVersion,
        onError,
        shouldCreateNewSourceFile
      );
      if (loaded) cachedLibSourceFiles.set(fileName, loaded);
      return loaded;
    }
    return originalGetSourceFile(
      fileName,
      languageVersion,
      onError,
      shouldCreateNewSourceFile
    );
  };
  return host;
}

function formatDiagnostic(d: ts.Diagnostic): string {
  return (
    'TS' +
    String(d.code) +
    ' ' +
    ts.flattenDiagnosticMessageText(d.messageText, '\n')
  );
}

export function ownedDiagnostics(
  paths: readonly string[],
  config: string,
  root: string
): string[] {
  const base: unknown = JSON.parse(config);
  if (!isRecord(base) || !isRecord(base['compilerOptions']))
    throw new Error('Missing base options');
  const options = ts.convertCompilerOptionsFromJson(
    base['compilerOptions'],
    root
  );
  if (options.errors.length) throw new Error('Invalid compiler options');
  const compilerOptions: ts.CompilerOptions = {
    ...options.options,
    skipLibCheck: false,
    noCheck: false,
  };
  const program = ts.createProgram(
    [...paths],
    compilerOptions,
    createCachedHost(compilerOptions)
  );
  const problems = [
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
  ].map(formatDiagnostic);
  return problems.concat(
    paths.flatMap((path) => {
      const input = program.getSourceFile(path);
      if (!input) throw new Error('Missing TypeScript input ' + path);
      return [
        ...program.getSyntacticDiagnostics(input),
        ...program.getSemanticDiagnostics(input),
      ].map((d) => path + ' ' + formatDiagnostic(d));
    })
  );
}
