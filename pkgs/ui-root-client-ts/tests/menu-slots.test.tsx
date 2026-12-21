import { afterEach, expect, test } from 'bun:test';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import {
  MenuSection,
  MenuSectionLayoutProvider,
} from '@pkgs/ui-root-client-ts/menu-section';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, untrack } from 'solid-js';

afterEach(cleanup);

test('each visible menu slot mounts once when a settings page opens', () => {
  const mounts: string[] = [];
  function Slot(props: { readonly label: string }): JSX.Element {
    mounts.push(untrack(() => props.label));
    return <span>{props.label}</span>;
  }
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 1200, height: 900 }}>
      <MenuSectionLayoutProvider layout={() => 'aside'}>
        <MenuSection
          title={<Slot label="section" />}
          description={<Slot label="description" />}
          footer={<Slot label="footer" />}
        >
          <MenuRow
            title="Profile"
            leading={<Slot label="leading" />}
            caption={<Slot label="caption" />}
            value={<Slot label="value" />}
            trailing={<Slot label="trailing" />}
            accessory={<Slot label="accessory" />}
            onClick={() => undefined}
          />
        </MenuSection>
      </MenuSectionLayoutProvider>
    </ThemeProvider>
  ));
  expect(mounts.sort()).toEqual([
    'accessory',
    'caption',
    'description',
    'footer',
    'leading',
    'section',
    'trailing',
    'value',
  ]);
  for (const label of mounts) expect(view.getByText(label)).toBeDefined();
});

test('a phone section with its own panel skips the inside-panel footer', () => {
  let mounts = 0;
  function HiddenSlot(): JSX.Element {
    mounts += 1;
    return <span>Details</span>;
  }
  render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
      <MenuSection
        title="Account"
        ownPanel
        footerInside
        footer={<HiddenSlot />}
      >
        <MenuRow title="Profile" />
      </MenuSection>
    </ThemeProvider>
  ));
  expect(mounts).toBe(0);
});

test('a phone section explains its topic between the label and the rows', () => {
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
      <MenuSection
        title="Danger zone"
        description="Removes your account for good; you confirm first"
      >
        <MenuRow title="Delete account" />
      </MenuSection>
    </ThemeProvider>
  ));
  const label = view.getByText('Danger zone');
  const summary = view.getByText(
    'Removes your account for good; you confirm first'
  );
  const row = view.getByText('Delete account');
  expect(
    label.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    summary.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});

test('arriving and disappearing values leave the trailing control mounted', () => {
  const [value, setValue] = createSignal<number | null>(null);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
      <MenuRow title="Wins" value={value()} trailing={<span>Details</span>} />
    </ThemeProvider>
  ));
  const end = view.getByText('Details');
  setValue(0);
  flush();
  expect(view.getByText('0')).toBeDefined();
  expect(view.getByText('Details') === end).toBe(true);
  setValue(null);
  flush();
  expect(view.queryByText('0')).toBeNull();
  expect(view.getByText('Details') === end).toBe(true);
});

test('valueArrives renders arriving content directly inside its fixed container', () => {
  const [value, setValue] = createSignal<JSX.Element>(<span>Pending</span>);
  const view = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
      <MenuRow
        title="Username"
        valueArrives
        value={value()}
        trailing={<span>Edit</span>}
      />
    </ThemeProvider>
  ));
  const initial = view.getByText('Pending');
  const container = initial.parentElement;
  expect(container?.tagName).toBe('DIV');
  expect(container?.className).toContain('w-2/5');
  const trailing = view.getByText('Edit');
  setValue(<div>@player</div>);
  flush();
  expect(view.getByText('@player').parentElement).toBe(container);
  expect(view.getByText('Edit')).toBe(trailing);
});
