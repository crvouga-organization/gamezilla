import {
  contextOfSpecFolder,
  contextSpecAt,
  isSpecPath,
} from '@platform/conformance-shared/spec-paths';

export type SpecLocationFile = {
  readonly path: string;
  readonly text: string;
};

const META_MARKER = /^\/\/ @spec-meta(?:\s|$)/m;
const INTERPRETATION_MARKER = /^\/\/ @spec-interpretation(?:\s|$)/m;
const SOURCES = /^\/\/ Sources: (.+)$/m;

function canonicalProblems(
  file: SpecLocationFile,
  campaign: boolean
): readonly string[] {
  if (/\.(?:[cm]?[jt]sx?)$/.test(file.path)) {
    return [
      `${file.path}: specs/ contains no implementation code — bindings and runners live outside specs/`,
    ];
  }
  if (
    !campaign &&
    file.path.endsWith('.qnt') &&
    (META_MARKER.test(file.text) || INTERPRETATION_MARKER.test(file.text))
  ) {
    return [
      `${file.path}: marked Quint modules require a registered spec campaign domain`,
    ];
  }
  return [];
}

export function declaredSourceFolders(text: string): readonly string[] {
  const folders = SOURCES.exec(text)?.[1]?.split(', ') ?? [];
  return folders.every((folder) => contextOfSpecFolder(folder) !== null)
    ? folders
    : [];
}

function markedModelProblems(
  file: SpecLocationFile,
  specDomains: ReadonlySet<string>
): readonly string[] {
  const problems: string[] = [];
  const meta = META_MARKER.test(file.text);
  const interpretation = INTERPRETATION_MARKER.test(file.text);
  const beginsWithMarker =
    file.text.startsWith('// @spec-meta') ||
    file.text.startsWith('// @spec-interpretation');
  if (meta === interpretation || !beginsWithMarker) {
    problems.push(
      `${file.path}: begin with exactly one of "// @spec-meta" or "// @spec-interpretation"`
    );
    return problems;
  }
  if (!interpretation) return problems;
  if (!isSpecPath(file.path)) {
    problems.push(
      `${file.path}: product Quint interpretations live in a context's specs folder`
    );
  }
  const sources = declaredSourceFolders(file.text);
  if (sources.length === 0) {
    problems.push(
      `${file.path}: a spec interpretation must declare "// Sources: specs/<domain>[, specs/<domain>...]"`
    );
    return problems;
  }
  for (const source of sources) {
    if (!specDomains.has(source)) {
      problems.push(
        `${file.path}: interpretation source ${source}/ does not exist`
      );
    }
  }
  return problems;
}

export function specLocationProblems(
  files: readonly SpecLocationFile[],
  specDomains: ReadonlySet<string>,
  campaignDomains: ReadonlySet<string> = new Set()
): readonly string[] {
  return files.flatMap((file) => {
    const canonical = isSpecPath(file.path);
    if (canonical) {
      const campaign = campaignDomains.has(
        contextSpecAt(file.path)?.context ?? ''
      );
      const problems = canonicalProblems(file, campaign);
      return campaign && file.path.endsWith('.qnt')
        ? [...problems, ...markedModelProblems(file, specDomains)]
        : problems;
    }
    if (file.path.endsWith('.feature')) {
      return [
        `${file.path}: Gherkin product specifications live in a context's specs folder`,
      ];
    }
    if (!file.path.endsWith('.qnt')) return [];
    if (!file.path.includes('/tests/')) {
      return [
        `${file.path}: Quint outside specs/ is allowed only as test machinery under tests/`,
      ];
    }
    return markedModelProblems(file, specDomains);
  });
}
