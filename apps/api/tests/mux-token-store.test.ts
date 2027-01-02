// @io-wall-ok network
import { expect, test } from 'bun:test';
import { MuxTokenStore } from '@apps/api/mux-token-store';
import {
  noteSocket,
  type SocketNote,
} from '@platform/pubsub-websocket-server/attachment-store';

function makeAttachedSocket(note: SocketNote): WebSocket {
  let held: unknown = null;
  const socket: unknown = Object.assign(Object.create(WebSocket.prototype), {
    serializeAttachment(value: unknown) {
      held = value;
    },
    deserializeAttachment() {
      return held;
    },
  });
  if (!(socket instanceof WebSocket)) throw new Error('Missing fake socket');
  noteSocket(socket, note);
  return socket;
}

test('MuxTokenStore restores live hibernated mux sockets on rebind and rejects non-mux or closed sockets', () => {
  const muxWs = makeAttachedSocket({
    connId: 'conn-mux',
    grants: ['user:alice'],
    topics: [],
    mux: true,
    identity: { actorId: 'alice', deviceId: 'dev-1', accountId: 'alice' },
  });
  const plainWs = makeAttachedSocket({
    connId: 'conn-plain',
    grants: ['user:bob'],
    topics: [],
  });
  const store = new MuxTokenStore({
    getWebSockets: (tag) => {
      if (tag === 'conn-mux') return [muxWs];
      if (tag === 'conn-plain') return [plainWs];
      return [muxWs, plainWs];
    },
  });

  expect(store.get('conn-mux')).toBeUndefined();
  store.set('conn-mux', 'tok-after-hibernate');
  expect(store.get('conn-mux')).toBe('tok-after-hibernate');

  store.set('conn-plain', 'tok-non-mux');
  expect(store.get('conn-plain')).toBeUndefined();

  store.close('conn-mux');
  expect(store.get('conn-mux')).toBeUndefined();
  store.set('conn-mux', 'tok-after-close');
  expect(store.get('conn-mux')).toBeUndefined();
});
