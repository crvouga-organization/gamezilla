import { expect, test } from 'bun:test';
import { contractViolations } from './semantic-boundary';

function errors(text: string) {
  return contractViolations('libs/client-client-ts', [
    { path: 'src/feature.tsx', text },
  ]);
}
const templates = `
  import {Page as Screen, Directory} from '@pkgs/ui-semantic-client-ts/semantic-page';
  import {Surface} from '@pkgs/ui-semantic-client-ts/semantic-surface';
  import {Task, Section, Records, Region} from '@pkgs/ui-semantic-client-ts/semantic-section';
  import {Narrative} from '@pkgs/ui-semantic-client-ts/semantic-content';
  import {Action as Save, Activate} from '@pkgs/ui-semantic-client-ts/semantic-action';
`;
test.each([
  '<Screen><Show><Directory /></Show></Screen>',
  '<Surface><Screen /></Surface>',
  '<Screen purpose="document"><Section><Region /></Section></Screen>',
  '<Surface><Records /></Surface>',
  '<Records><Region /></Records>',
  '<Task><Section><Task /></Section></Task>',
  '<Activate><Section><Save /></Section></Activate>',
  '<Narrative><Section /></Narrative>',
  '<Section>Loose copy</Section>',
  '<Section><Save /><><Save purpose="primary" /></></Section>',
  '<Save label={"  "} />',
  '<Surface title="" />',
])('prevents conflicting UI patterns in %s', (jsx) => {
  expect(errors(templates + 'const screen = ' + jsx)).toEqual([
    expect.stringContaining('composition'),
  ]);
});

test.each([
  '<Directory><Records><Section /></Records></Directory>',
  '<Screen purpose="workbench"><Region /></Screen>',
  '<Section><Save /><Save purpose="alternative" /></Section>',
  '<Section><Save selected={first} /><Save selected={second} /></Section>',
  '<Task><Surface><Task /></Surface></Task>',
  '<Section><Narrative>Copy</Narrative><LocalControl /></Section>',
])('supports established template composition in %s', (jsx) => {
  expect(errors(templates + 'const screen = ' + jsx)).toEqual([]);
});

test.each([
  'screen-base',
  'responsive-surface',
  'modal-content',
  'form-screen',
])('domain UI uses the semantic owner of %s', (part) => {
  const file = {
    path: 'src/feature.tsx',
    text: "import {Frame} from '@pkgs/ui-root-client-ts/" + part + "';",
  };
  expect(contractViolations('pkgs/game-ui-client-ts', [file])).toHaveLength(1);
  expect(contractViolations('pkgs/ui-semantic-client-ts', [file])).toEqual([]);
});

test('template catalog points to public modules and available examples', async () => {
  const root = new URL('../../../', import.meta.url);
  const catalog = await Bun.file(
    new URL('pkgs/ui-semantic-client-ts/templates.json', root)
  ).json();
  for (const entry of catalog) {
    const [, pkg, name] = entry.module.split('/');
    const manifest = await Bun.file(
      new URL('pkgs/' + pkg + '/package.json', root)
    ).json();
    expect(manifest.exports['./' + name]).toBeDefined();
    if (entry.reference) {
      expect(await Bun.file(new URL(entry.reference, root)).exists()).toBe(
        true
      );
    }
  }
});
