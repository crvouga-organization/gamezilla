import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { Catalogue, Library } from '@product/ui-records-client/library';
import { RecordList } from '@product/ui-records-client/listing';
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

test('the last saved puzzle can be reached by scrolling without drawing intervening boards', () => {
  const items = Array.from({ length: 600 }, (_, index) => ({
    id: String(index),
    title: 'Puzzle ' + String(index),
    preview: 'Board ' + String(index),
  }));
  const previews: string[] = [];
  const opened: string[] = [];
  const view = renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 720 }}>
      <div
        style={{ 'overflow-y': 'auto' }}
        ref={(element) => {
          Object.defineProperties(element, {
            clientWidth: { value: 390 },
            clientHeight: { value: 720 },
          });
        }}
      >
        <Library
          purpose="attempts"
          title="Attempts"
          items={items}
          defaultTitle="Saved"
          renderPreview={(definition) => {
            previews.push(definition);
            return definition;
          }}
          describe={(item) => item.id}
          onOpen={(id) => opened.push(id)}
          testId={(id) => 'attempt-' + id}
        />
      </div>
    </ThemeProvider>
  ));
  try {
    flush();
    expect(view.getByTestId('attempt-0')).toBeInTheDocument();
    expect(previews.length).toBeLessThan(30);
    const list = view.container.querySelector<HTMLElement>('[role="list"]');
    if (!list) throw new Error('Missing list');
    const scroller = list.parentElement?.parentElement;
    if (!(scroller instanceof HTMLElement))
      throw new Error('Missing puzzle scroller');
    scroller.scrollTop = Number.parseFloat(list.style.height) - 720;
    scroller.dispatchEvent(new Event('scroll'));
    flush();
    view.getByTestId('attempt-599').click();
    expect(opened).toEqual(['599']);
    expect(view.queryByTestId('attempt-0')).toBeNull();
    expect(previews.length).toBeLessThan(60);
  } finally {
    view.unmount();
  }
});

test('record labels with a position follow the record after a prepend', () => {
  const [items, setItems] = createSignal(['A', 'B']);
  const view = renderWithI18n(() => (
    <RecordList items={items()} identify={(item) => item}>
      {(item, index) => <span data-testid={item()}>{index + 1}</span>}
    </RecordList>
  ));
  try {
    expect(view.getByTestId('B').textContent).toBe('2');
    setItems(['new', 'A', 'B']);
    flush();
    expect(view.getByTestId('B').textContent).toBe('3');
  } finally {
    view.unmount();
  }
});

// regression: pack-list-end-jumps-when-the-last-packs-draw
test('a list of packs reserves full cards for the packs it has not drawn', () => {
  const packs = Array.from({ length: 18 }, (_, index) => ({
    id: String(index),
    started: index === 17,
  }));
  const view = renderWithI18n(() => (
    <Catalogue
      items={packs}
      standing={(pack) => (pack.started ? 'started' : 'waiting')}
    >
      {(group) => <span>{group().length}</span>}
    </Catalogue>
  ));
  try {
    flush();
    const list = view.container.querySelector<HTMLElement>('[role="list"]');
    expect(list?.style.height).toBe('2304px');
  } finally {
    view.unmount();
  }
});
