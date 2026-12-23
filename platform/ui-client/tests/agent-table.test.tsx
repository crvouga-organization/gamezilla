import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Table } from '@platform/ui-client/table';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { createAgent } from '@ui-sdk/solid/agent';

test('an agent opens the named table row', async () => {
  const opened: string[] = [];
  renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 960, height: 640 }}>
      <Table
        rows={['Ada', 'Grace']}
        columns={[{ key: 'player', header: 'Player', render: (name) => name }]}
        rowKey={(name) => name}
        compactRow={(name) => name}
        rowLabel={(name) => `View ${name}`}
        onRowPress={(name) => opened.push(name)}
      />
    </ThemeProvider>
  ));
  const result = await createAgent().act({
    steps: [{ ref: 'View Grace', action: 'activateRow' }],
  });
  expect(result.error?.message).toBeUndefined();
  expect(opened).toEqual(['Grace']);
});
