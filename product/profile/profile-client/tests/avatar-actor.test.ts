import { expect, test } from 'bun:test';
import {
  installActorHost,
  openRemoteActor,
} from '@platform/actor-shared/actor';
import {
  envelope,
  localPorts,
  readyFrame,
} from '@platform/actor-shared/actor-protocol';
import { avatarContract } from '@product/profile-client/avatar-actor';
import {
  prefetchAvatarStyles,
  renderAvatarSvg,
} from '@product/profile-client/avatar-style';
import portraits from '@product/profile-client/avatar-svg.actor';
import { loadAvatarStyle } from '@product/profile-shared/dicebear-styles';
import { createMemo, createRoot, createSignal, flush } from 'solid-js';

function portrait(seed: string) {
  return { style: 'initials', seed, options: {} };
}

test('the portrait actor renders the requested SVG dimensions and rejects malformed input', async () => {
  const remove = installActorHost(() => {
    const [client, worker] = localPorts();
    portraits(worker);
    return client;
  });
  const actor = openRemoteActor(avatarContract);
  try {
    if (!actor) throw new Error('Expected portrait actor');
    const config = JSON.stringify(portrait('worker'));
    expect(await actor.ask({ config, size: 48 })).toContain('width="48"');
    await expect(actor.ask({ config, size: -1 })).rejects.toThrow(
      'Invalid actor input'
    );
    await expect(actor.ask({ config: 'null', size: 48 })).rejects.toThrow(
      'Invalid portrait'
    );
  } finally {
    actor?.stop();
    remove();
  }
});

function delayed() {
  const asks: number[] = [];
  const cancelled: number[] = [];
  let released = 0;
  let reply: (frame: unknown) => void = () => undefined;
  const remove = installActorHost((name) => {
    if (name !== avatarContract.name) throw new Error('Unknown actor');
    return {
      listen(receive) {
        reply = receive;
        receive(readyFrame(name));
      },
      post(raw) {
        const message = envelope(raw);
        if (message?.kind === 'ask') asks.push(message.id);
        if (message?.kind === 'cancel') cancelled.push(message.id);
      },
      close: () => released++,
    };
  });
  return {
    remove,
    asks,
    cancelled,
    released: () => released,
    async send(id: number, svg: string, kind = 'result') {
      reply({ kind, id, data: svg });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      flush();
    },
  };
}

function watchPortrait(seed: string) {
  return createRoot((dispose) => {
    const [current, change] = createSignal(seed);
    const svg = createMemo(() => renderAvatarSvg(portrait(current()), 48));
    return { dispose, change, svg };
  });
}

test('identical portraits share one request and stale artwork cannot replace the current seed', async () => {
  const host = delayed();
  const a = watchPortrait('first');
  const b = watchPortrait('first');
  try {
    expect(a.svg()).toBeUndefined();
    expect(b.svg()).toBeUndefined();
    expect(host.asks).toEqual([1]);
    a.change('new');
    flush();
    expect(a.svg()).toBeUndefined();
    expect(host.asks).toEqual([1, 2]);
    expect(host.cancelled).toEqual([]);
    await host.send(2, '<svg>new</svg>');
    expect(a.svg()).toBe('<svg>new</svg>');
    await host.send(1, '<svg>old</svg>');
    expect(a.svg()).toBe('<svg>new</svg>');
    expect(b.svg()).toBe('<svg>old</svg>');
    expect(host.released()).toBe(1);
    expect(renderAvatarSvg(portrait('new'), 48)).toBe('<svg>new</svg>');
    expect(host.asks).toEqual([1, 2]);
  } finally {
    a.dispose();
    b.dispose();
    host.remove();
  }
});

test('the last reader cancels obsolete artwork and actor failure falls back to approved local styling', async () => {
  await Promise.all([prefetchAvatarStyles(), loadAvatarStyle('initials')]);
  const host = delayed();
  const a = watchPortrait('abandoned');
  try {
    expect(a.svg()).toBeUndefined();
    a.change('retry');
    flush();
    expect(a.svg()).toBeUndefined();
    expect(host.cancelled).toEqual([1]);
    await host.send(1, 'abandoned', 'failure');
    await host.send(2, 'unavailable', 'failure');
    expect(a.svg()).toContain('width="48"');
    expect(host.released()).toBe(1);
  } finally {
    a.dispose();
    host.remove();
  }
});

test('a delayed worker retains cancellation credits during rapid portrait replacement', async () => {
  await Promise.all([prefetchAvatarStyles(), loadAvatarStyle('initials')]);
  const host = delayed();
  const pinned = watchPortrait('pinned');
  try {
    expect(pinned.svg()).toBeUndefined();
    for (let wave = 0; wave < 6; wave++) {
      const seen = Array.from({ length: 32 }, (_, i) =>
        watchPortrait('wave-' + wave + '-' + i)
      );
      for (const item of seen) expect(item.svg()).toBeUndefined();
      for (let i = 0; i < 8; i++) await Promise.resolve();
      flush();
      for (const item of seen) {
        expect(item.svg()).toBeUndefined();
        item.dispose();
      }
      for (let i = 0; i < 8; i++) await Promise.resolve();
      flush();
    }
    expect(host.asks).toHaveLength(48);
    expect(host.cancelled).toHaveLength(47);
    const latest = watchPortrait('visible');
    expect(latest.svg()).toBeUndefined();
    await host.send(1, '<svg>pinned</svg>');
    expect(latest.svg()).toBeUndefined();
    await host.send(1, '<svg>visible</svg>');
    expect(latest.svg()).toBe('<svg>visible</svg>');
    latest.dispose();
  } finally {
    pinned.dispose();
    host.remove();
  }
});
