import { afterEach, expect, spyOn, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { ExportDownload } from '../src/export-download';
import entry from '../src/personal-data-export.actor';
import { exportPart, prepareDownloads } from '../src/prepare-downloads';
import type { ExportDownloadState } from '../src/privacy-export-state';

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanup();
  for (const dispose of cleanups.splice(0)) dispose();
});

const ready = {
  kind: 'ready',
  summary: 'line 1\nline 2 & 👩',
  detail: 'a'.repeat(256 * 1024 - 1) + '🙃最後',
} as const;

function mount(initial: ExportDownloadState) {
  const [state, setState] = createSignal(initial);
  renderWithI18n(() => (
    <TaskContext scope="application" viewport={{ width: 390, height: 844 }}>
      <ExportDownload state={state()} />
    </TaskContext>
  ));
  return (next: ExportDownloadState) => {
    setState(next);
    flush();
  };
}

function objectUrls() {
  const blobs: Blob[] = [];
  const create = spyOn(URL, 'createObjectURL').mockImplementation((part) => {
    if (!(part instanceof Blob)) throw new Error('Expected a file');
    return 'blob:export-' + blobs.push(part);
  });
  const revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  cleanups.push(() => {
    create.mockRestore();
    revoke.mockRestore();
  });
  return { blobs, revoke };
}

test('authorized downloads preserve UTF-8 across part boundaries and expire together', async () => {
  const { blobs, revoke } = objectUrls();
  const parts: number[] = [];
  cleanups.push(
    installActorHost((name) => {
      expect(name).toBe('personal-data-export');
      const [client, worker] = localPorts();
      entry(worker);
      return {
        ...client,
        post(frame) {
          if (
            frame &&
            typeof frame === 'object' &&
            'data' in frame &&
            typeof frame.data === 'string'
          )
            parts.push(frame.data.length);
          client.post(frame);
        },
      };
    })
  );
  const update = mount(ready);
  expect(screen.queryByTestId('privacy-export-detail')).toBeNull();
  await waitFor(() =>
    expect(screen.getByTestId('privacy-export-detail')).toBeDefined()
  );
  expect(parts).toEqual([ready.summary.length, 256 * 1024 - 1, 4]);
  expect(
    screen.getByTestId('privacy-export-summary').getAttribute('href')
  ).toBe('blob:export-1');
  const link = screen.getByTestId('privacy-export-detail');
  expect(link.getAttribute('href')).toBe('blob:export-2');
  expect(link.getAttribute('download')).toBe('personal-data.json');
  expect(blobs[0]?.type).toBe('text/plain;charset=utf-8');
  expect(blobs[1]?.type).toBe('application/json;charset=utf-8');
  expect(await blobs[0]?.text()).toBe(ready.summary);
  expect(await blobs[1]?.text()).toBe(ready.detail);
  update({ kind: 'expired' });
  expect(screen.queryByTestId('privacy-export-detail')).toBeNull();
  expect(revoke.mock.calls).toEqual([['blob:export-1'], ['blob:export-2']]);
});

test('losing access cancels an unfinished download without local encoding or stale links', async () => {
  const { blobs } = objectUrls();
  let closed = 0;
  let started = 0;
  cleanups.push(
    installActorHost(() => ({
      listen() {},
      post() {
        started++;
      },
      close() {
        closed++;
      },
    }))
  );
  const update = mount(ready);
  expect(started).toBe(1);
  update({ kind: 'ownerDenied' });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(closed).toBe(1);
  expect(blobs).toHaveLength(0);
  expect(screen.queryByTestId('privacy-export-detail')).toBeNull();
  expect(screen.getByTestId('privacy-export-owner-denial')).toBeDefined();
});

test('small exports stay inline and the worker rejects oversized parts', () => {
  const update = mount({ ...ready, detail: '{"a":"b"}' });
  expect(
    screen.getByTestId('privacy-export-summary').getAttribute('href')
  ).toBe('data:text/plain;charset=utf-8,' + encodeURIComponent(ready.summary));
  update({ kind: 'none' });
  expect(screen.queryByTestId('privacy-export-summary')).toBeNull();
  expect(exportPart.input(ready.detail)).toBe(false);
  expect(exportPart.output(new Blob([]))).toBe(false);
});

test('an invalid worker reply falls back to complete files', async () => {
  const { blobs } = objectUrls();
  cleanups.push(
    installActorHost(() => {
      const [client, worker] = localPorts();
      worker.post({ kind: 'ready', id: 1, data: 'personal-data-export' });
      worker.listen(
        () => worker.post({ kind: 'result', id: 1, data: new Blob(['x']) }),
        () => {}
      );
      return client;
    })
  );
  const links = await prepareDownloads(ready, new AbortController().signal);
  expect(await blobs[0]?.text()).toBe(ready.summary);
  expect(await blobs[1]?.text()).toBe(ready.detail);
  links?.release();
});
