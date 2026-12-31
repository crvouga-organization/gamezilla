import { afterEach, expect, test } from 'bun:test';
import { LIBRARY_COMPLAINTS } from '@platform/test-page-client/library-complaints';
import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import { TestViewportProvider } from '@platform/ui-client/test-viewport';
import { VirtualList } from '@platform/ui-client/virtual-list';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createMemo, Loading } from 'solid-js';

afterEach(cleanup);

test.each([
  { name: 'a list in its own frame', List: VirtualList },
  { name: 'a list within a page', List: InlineVirtualList },
])(
  '$name opened before its rows are known draws them once they arrive',
  async ({ List }) => {
    const heard: string[] = [];
    const stop = LIBRARY_COMPLAINTS.listen((error) =>
      heard.push(String(error))
    );
    const answer = Promise.withResolvers<readonly string[]>();
    function People() {
      const people = createMemo(() => answer.promise);
      return (
        <List
          items={people()}
          keyExtractor={(person) => person}
          renderItem={(person) => person}
        />
      );
    }
    try {
      const view = render(() => (
        <TestViewportProvider value={{ width: 300, height: 200 }}>
          <Loading fallback="Looking for people">
            <People />
          </Loading>
        </TestViewportProvider>
      ));
      expect(view.queryByText('Ada')).toBeNull();
      answer.resolve(['Ada', 'Ben']);
      await waitFor(() => view.getByText('Ben'));
      expect(view.getByText('Ada').isConnected).toBe(true);
      expect(heard).toEqual([]);
    } finally {
      stop();
    }
  }
);
