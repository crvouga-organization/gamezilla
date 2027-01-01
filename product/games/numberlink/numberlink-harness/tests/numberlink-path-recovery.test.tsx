import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import entry from '@product/numberlink-client/numberlink-path-check.actor';
import { NumberlinkReview } from '@product/numberlink-client/numberlink-replay';
import { fireEvent } from '@solidjs/testing-library';
import { renderNumberlink } from './numberlink-client-fixture';

function check(definition = 'NL1:A1A/B1B/C1C') {
  const paths = [
    {
      pairId: 'A',
      cells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    },
  ];
  const view = renderNumberlink(() => (
    <NumberlinkReview
      definition={definition}
      state={JSON.stringify({ paths })}
      disabled={false}
    />
  ));
  fireEvent.click(view.getByRole('button', { name: 'Check paths' }));
  return view;
}

test('a failed launch and rejected remote request both allow rechecking the same paths', async () => {
  let attempts = 0;
  const sent: unknown[] = [];
  const remove = installActorHost((name) => {
    expect(name).toBe('numberlink-path-check');
    attempts += 1;
    if (attempts === 1) throw new Error('Worker unavailable');
    const [client, server] = localPorts();
    const reject = attempts === 2;
    entry(server);
    return {
      ...client,
      post(message) {
        sent.push(message);
        if (reject) throw new Error('Worker refused the request');
        client.post(message);
      },
    };
  });
  const view = check();
  try {
    const retry = () => view.getByRole('button', { name: 'Try again' });
    for (const count of [1, 2]) {
      const note = await view.findByText(/path checker is unavailable/);
      expect(note).toHaveAttribute('role', 'status');
      expect(note.textContent).toContain('Your paths are unchanged');
      expect(view.queryByText(/too many possible routes/)).toBeNull();
      expect(attempts).toBe(count);
      fireEvent.click(retry());
    }
    expect(await view.findByText(/No blocked pairs found/)).toBeVisible();
    expect(attempts).toBe(3);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
  } finally {
    view.unmount();
    remove();
  }
});

test('closing a pending check stops it and leaves a fresh result intact on reopening', async () => {
  let stopped = 0;
  const remove = installActorHost(() =>
    stopped
      ? null
      : {
          post: () => undefined,
          listen: () => undefined,
          close: () => {
            stopped++;
          },
        }
  );
  const view = check();
  try {
    expect(await view.findByText(/Checking paths/)).toBeVisible();
    fireEvent.click(view.getByTestId('numberlink-review-close'));
    expect(stopped).toBe(1);
    fireEvent.click(view.getByRole('button', { name: 'Check paths' }));
    expect(await view.findByText(/No blocked pairs found/)).toBeVisible();
    expect(view.queryByText(/path checker is unavailable/)).toBeNull();
  } finally {
    view.unmount();
    remove();
  }
});

test('a genuine search limit recommends drawing another path', async () => {
  const definition = JSON.stringify({
    format: 1,
    width: 20,
    height: 20,
    coverage: 'all',
    pairs: [
      {
        id: 'A',
        label: '1',
        color: 'red',
        endpoints: [
          { x: 0, y: 0 },
          { x: 19, y: 19 },
        ],
      },
    ],
    bridges: Array.from({ length: 81 }, (_, i) => ({
      x: 1 + 2 * (i % 9),
      y: 1 + 2 * Math.floor(i / 9),
    })).slice(1),
  });
  const view = check(definition);
  try {
    expect(await view.findByText(/too many possible routes/)).toBeVisible();
    expect(view.queryByText(/path checker is unavailable/)).toBeNull();
    expect(view.queryByRole('button', { name: 'Try again' })).toBeNull();
  } finally {
    view.unmount();
  }
});
