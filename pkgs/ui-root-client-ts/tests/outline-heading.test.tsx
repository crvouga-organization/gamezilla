import { expect, test } from 'bun:test';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { OutlineDialog } from '@pkgs/ui-root-client-ts/outline-heading';
import { render } from '@solidjs/testing-library';

function outline(container: Element): string[] {
  return [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(
    (heading) => `${heading.localName} ${heading.textContent}`
  );
}

test('a section heading takes its level from what is titled above it', () => {
  const view = render(() => (
    <>
      <h1>{'Settings'}</h1>
      <MenuSection title="Your account">
        <MenuSection title="Devices">{'Phone'}</MenuSection>
      </MenuSection>
      <MenuSection>
        <MenuSection title="App">{'Version'}</MenuSection>
      </MenuSection>
    </>
  ));
  expect(outline(view.container)).toEqual([
    'h1 Settings',
    'h2 Your account',
    'h3 Devices',
    'h2 App',
  ]);
  view.unmount();
});

test('a section in a dialog sits under the dialog title', () => {
  const view = render(() => (
    <MenuSection title="Members">
      <OutlineDialog>
        <h2>{'Invite'}</h2>
        <MenuSection title="Friends">{'Ada'}</MenuSection>
      </OutlineDialog>
    </MenuSection>
  ));
  expect(outline(view.container)).toEqual([
    'h2 Members',
    'h2 Invite',
    'h3 Friends',
  ]);
  view.unmount();
});
