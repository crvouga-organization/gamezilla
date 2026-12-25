const WORKSPACE_RE = /^@(?:libs|pkgs|apps|product|platform)\//;
const REPO_PATH_RE = /^(?:\.\.?\/|(?:apps|libs|pkgs|product|platform|specs)\/)/;
const CODE_EXT_RE = /\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|toml|md)$/i;

export function sortedNames(names: Iterable<string>): readonly string[] {
  return [...new Set(names)].sort();
}

export function isExcludedValue(value: string): boolean {
  const t = value.trim();
  return (
    !t ||
    /[\r\n\t]/.test(t) ||
    WORKSPACE_RE.test(t) ||
    REPO_PATH_RE.test(t) ||
    CODE_EXT_RE.test(t)
  );
}

export function hasCodeExtension(value: string): boolean {
  return CODE_EXT_RE.test(value);
}

export function addName(
  out: Set<string>,
  kind: string,
  value: string | null | undefined
): void {
  const trimmed = value?.trim() ?? '';
  if (!isExcludedValue(trimmed)) out.add(`${kind}\t${trimmed}`);
}
