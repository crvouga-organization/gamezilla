import { materialVariables } from '@platform/ui-shared/document-palette';
import { flatValue } from './storybook/flat-values';

export const THEME_CONTRACT: readonly string[] = materialVariables().map(
  ([name]) => name
);

export function flatTheme(): ReadonlyMap<string, string> {
  return new Map(
    [...new Set(THEME_CONTRACT)].map((name) => [name, flatValue(name)])
  );
}

export function productionTheme(): ReadonlyMap<string, string> {
  return new Map(materialVariables().map(([name, value]) => [name, value]));
}
