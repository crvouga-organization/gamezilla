import { describe, expect, mock, test } from 'bun:test';
import { Catalog, type CatalogItem } from '@pkgs/ui-catalog-client-ts/catalog';
import { ContentEdgePaddingProvider } from '@pkgs/ui-root-client-ts/content-edge-padding';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { cssOf, renderUi } from './render';

const ITEMS: readonly CatalogItem[] = [
  { id: 'btn', label: 'Button', category: 'Inputs' },
  { id: 'chk', label: 'Checkbox', category: 'Inputs' },
  { id: 'badge', label: 'Badge', category: 'Data display' },
  { id: 'misc', label: 'Misc thing' },
];

describe('catalog search', () => {
  // regression: ui-explorer-list-without-panels
  test('renders each group as a menu section panel of rows and selects by id', () => {
    const onSelect = mock();
    renderUi(() => (
      <Catalog purpose="find" items={ITEMS} onSelect={onSelect} />
    ));
    const inputs = screen.getByRole('heading', { name: 'Inputs' });
    expect(inputs.className).toMatch(/\btextSectionLabel\b/);
    expect(
      screen.getByRole('heading', { name: 'Data display' })
    ).toBeInTheDocument();
    const sections = document.querySelectorAll(
      '[data-component="MenuSection"]'
    );
    expect(sections).toHaveLength(3);
    const panels = document.querySelectorAll('[data-component="MenuList"]');
    expect(panels).toHaveLength(3);
    const rows = screen.getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Button',
      'Checkbox',
      'Badge',
      'Misc thing',
    ]);
    for (const row of rows) {
      expect(row).toHaveAttribute('data-component', 'MenuRow');
      expect(row.closest('[data-component="MenuList"]')).not.toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: /Badge/ }));
    expect(onSelect).toHaveBeenCalledWith('badge');
  });

  test('search field filters rows and shows the empty state', () => {
    renderUi(() => (
      <Catalog purpose="find" items={ITEMS} onSelect={() => {}} />
    ));
    const input = screen.getByRole('searchbox', { name: 'Search…' });
    fireEvent.input(input, { target: { value: 'check' } });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: /Checkbox/ })
    ).toBeInTheDocument();
    fireEvent.input(input, { target: { value: 'zzz' } });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('No matching items')).toBeInTheDocument();
  });
});

describe('catalog traversal', () => {
  test('prev/next buttons navigate in flattened order and clamp at ends', () => {
    const onNavigate = mock();
    const [current, setCurrent] = createSignal('btn');
    renderUi(() => (
      <Catalog
        purpose="traverse"
        items={ITEMS}
        currentId={current()}
        onNavigate={onNavigate}
      />
    ));
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(screen.getByText('1 of 4')).toBeInTheDocument();
    const prev = screen.getByRole('button', { name: 'Previous' });
    const next = screen.getByRole('button', { name: 'Next' });
    expect(prev).toBeDisabled();
    expect(cssOf(next)).toMatch(/width:44px/);
    fireEvent.click(next);
    expect(onNavigate).toHaveBeenCalledWith('chk');
    setCurrent('misc');
    flush();
    expect(screen.getByText('4 of 4')).toBeInTheDocument();
    expect(next).toBeDisabled();
    fireEvent.click(prev);
    expect(onNavigate).toHaveBeenLastCalledWith('badge');
  });

  test('unknown id shows a dash position with both ends disabled', () => {
    renderUi(() => (
      <Catalog
        purpose="traverse"
        items={ITEMS}
        currentId="nope"
        onNavigate={() => {}}
      />
    ));
    expect(screen.getByText('— of 4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
});

describe('reading a catalog entry', () => {
  test('renders children plus a bottom nav bar when onNavigate is set', () => {
    const onNavigate = mock();
    renderUi(() => (
      <Catalog
        purpose="read"
        items={ITEMS}
        currentId="chk"
        onNavigate={onNavigate}
      >
        <p>Body copy</p>
      </Catalog>
    ));
    expect(screen.getByText('Body copy')).toBeInTheDocument();
    expect(screen.getByText('2 of 4')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onNavigate).toHaveBeenCalledWith('badge');
  });

  test('omits the nav without onNavigate and shows not-found for unknown ids', () => {
    renderUi(() => (
      <>
        <Catalog purpose="read" items={ITEMS} currentId="chk">
          <p>Known body</p>
        </Catalog>
        <Catalog purpose="read" items={ITEMS} currentId="ghost">
          <p>Never shown</p>
        </Catalog>
      </>
    ));
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.getByText('Item not found')).toBeInTheDocument();
    expect(
      screen.getByText('No catalog entry for "ghost".')
    ).toBeInTheDocument();
    expect(screen.queryByText('Never shown')).toBeNull();
  });

  test('embedding in a padded shell cancels the shell edge padding on the nav bar', () => {
    renderUi(() => (
      <ContentEdgePaddingProvider step={4}>
        <Catalog
          purpose="read"
          items={ITEMS}
          currentId="chk"
          onNavigate={() => {}}
        >
          <p>x</p>
        </Catalog>
      </ContentEdgePaddingProvider>
    ));
    const nav = screen.getByRole('navigation');
    const bar = nav.parentElement;
    if (!(bar instanceof HTMLElement)) throw new Error('missing bar');
    const css = cssOf(bar);
    expect(css).toMatch(/margin-left:-16px|margin:0-16px|margin-right:-16px/);
  });
});
