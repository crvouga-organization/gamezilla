export type Stylesheet = { readonly path: string; readonly source: string };

function registrations(source: string): readonly string[] {
  const names = source.matchAll(/@property\s+(--[\w-]+)/g);
  return [...new Set(Array.from(names, (match) => match[1] ?? ''))];
}

function cascadeLayers(source: string): readonly string[] {
  const rules = source.matchAll(/@layer\s+([\w\s,-]+?)\s*[{;]/g);
  const names = Array.from(rules, (rule) => (rule[1] ?? '').split(','));
  return [...new Set(names.flat().map((name) => name.trim()))];
}

function lateComponentLayers(sheets: readonly Stylesheet[]) {
  return sheets.flatMap(({ path, source }) => {
    const layers = cascadeLayers(source);
    const theme = layers.indexOf('theme');
    const components = layers.indexOf('ui-sdk');
    return theme === -1 || (components !== -1 && components < theme)
      ? []
      : [
          `${path} must declare '@layer ui-sdk' before its own layers: component styles are adopted after the page's stylesheets and would otherwise override them`,
        ];
  });
}

function repeatedStylesheets(sheets: readonly Stylesheet[]) {
  const owners = new Map<string, string>();
  const repeats = new Map<string, string>();
  for (const { path, source } of sheets) {
    for (const name of registrations(source)) {
      const owner = owners.get(name);
      if (owner === undefined) owners.set(name, path);
      else repeats.set(path, owner);
    }
  }
  return [...repeats].map(
    ([path, owner]) =>
      `${path} registers custom properties that ${owner} already registers: adding the second copy restyles the whole page and slows every tap after it — import '@platform/ui-client/application.css' instead of building the stylesheet again`
  );
}

export function stylesheetViolations(
  sheets: readonly Stylesheet[]
): readonly string[] {
  return [...repeatedStylesheets(sheets), ...lateComponentLayers(sheets)];
}

const PAGE_RULES = ['[data-hinted-cell]'] as const;

export function droppedRuleViolations(
  sheets: readonly Stylesheet[]
): readonly string[] {
  return PAGE_RULES.filter(
    (rule) => !sheets.some(({ source }) => source.includes(rule))
  ).map(
    (rule) =>
      `no stylesheet of the site styles ${rule}: the build leaves out a CSS module whose class names nobody imports — keep page rules in a plain .css file`
  );
}
