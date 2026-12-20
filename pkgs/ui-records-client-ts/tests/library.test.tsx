import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { Library } from '@pkgs/ui-records-client-ts/library';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createSignal, flush } from 'solid-js';

function renderLibrary() {
  const first = {
    id: 'one',
    preview: 'warehouse',
    title: 'First',
    level: 'Starter',
    progress: '1 of 3',
  };
  const [items, setItems] = createSignal([first]);
  const [label, setLabel] = createSignal('Solved');
  const opened: string[] = [];
  const previews: string[] = [];
  const descriptions: string[] = [];
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <Library
        purpose="attempts"
        title="Attempts"
        items={items()}
        defaultTitle="Saved"
        renderPreview={(definition) => {
          previews.push(definition);
          return definition;
        }}
        describe={(item) => {
          descriptions.push(item.level);
          return item.level;
        }}
        progress={(item) =>
          item.progress ? label() + ' ' + item.progress : undefined
        }
        onOpen={(id) => opened.push(id)}
        testId={(id) => 'card-' + id}
      />
    </ThemeProvider>
  ));
  return { first, setItems, setLabel, opened, previews, descriptions, view };
}

test('sync refreshes a focused library card’s details without remounting its board', () => {
  const { first, setItems, setLabel, opened, previews, descriptions, view } =
    renderLibrary();
  try {
    flush();
    const card = view.getByTestId('card-one');
    const preview = view.getByTestId('content-thumbnail');
    card.focus();
    expect(card.textContent).toContain('Starter');
    expect(card.textContent).toContain('Solved 1 of 3');
    setItems([
      { ...first, title: 'Revised', level: 'Hard', progress: '2 of 3' },
    ]);
    flush();
    expect(card.textContent).toContain('Revised');
    expect(card.textContent).toContain('Hard');
    expect(card.textContent).not.toContain('Starter');
    expect(card.textContent).toContain('Solved 2 of 3');
    setLabel('Completed');
    flush();
    expect(card.textContent).toContain('Completed 2 of 3');
    expect(card.textContent).not.toContain('Solved');
    expect(descriptions).toEqual(['Starter', 'Hard']);
    expect(previews).toEqual(['warehouse']);
    expect(view.getByTestId('content-thumbnail')).toBe(preview);
    expect(document.activeElement).toBe(card);
    card.click();
    expect(opened).toEqual(['one']);
    setItems([{ ...first, progress: '' }]);
    flush();
    expect(card.textContent).not.toContain('Completed');
    setItems([]);
    flush();
    expect(view.queryByTestId('card-one')).toBeNull();
  } finally {
    view.unmount();
  }
});
