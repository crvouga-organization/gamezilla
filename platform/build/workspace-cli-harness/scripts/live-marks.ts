import { TEST_ONLY_MARKS } from '@platform/ui-shared/component-id';
import { sourceOwner } from './workspace-model';

const MARK_SELECTOR =
  /\[data-component([*^$~|]?)=\\?["']?([A-Za-z0-9]+)\\?["']?\]/g;
const TEST_SOURCE =
  /(^|\/)(tests|stories|storybook)\/|\.(test|stories|example|checks)\.tsx?$/;

function testTool(path: string): boolean {
  const pkg = sourceOwner(path);
  return (
    pkg?.layer === 'harness' ||
    pkg?.context === 'developer-tools' ||
    pkg?.name.split('/')[1]?.startsWith('ui-testing-') === true
  );
}

function leftOut(match: string, name: string): boolean {
  return TEST_ONLY_MARKS.some((mark) => {
    if (match === '^') return mark.startsWith(name);
    if (match === '$') return mark.endsWith(name);
    return match === '*' ? mark.includes(name) : mark === name;
  });
}

export function liveMarkViolations(
  files: readonly { readonly path: string; readonly text: string }[]
): readonly string[] {
  return files
    .filter(({ path }) => !TEST_SOURCE.test(path) && !testTool(path))
    .flatMap(({ path, text }) =>
      [...text.matchAll(MARK_SELECTOR)]
        .filter(([, match = '', name = '']) => leftOut(match, name))
        .map((found) => {
          const line = text.slice(0, found.index).split('\n').length;
          return `${path}:${line}: only test builds write ${found[0]}, so the live app ignores this — select an attribute or class the component always has, or write its data-component in every build`;
        })
    );
}
