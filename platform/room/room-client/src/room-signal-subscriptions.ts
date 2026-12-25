import { assert } from '@platform/assert-shared/singleton';
import type { MessageTag } from '@platform/message-shared/message';
import type { RoomSignalListener } from '@platform/room-shared/signals';
import type {
  RoomCommandPayload,
  RoomError,
} from '@platform/room-shared/types';

type LiveError = { readonly id: string; readonly error: RoomError };
export class RoomSignalSubscriptions {
  private closed = false;
  private readonly errors = new Set<(event: LiveError) => void>();

  channel(send: (message: RoomCommandPayload) => string | null) {
    return {
      send,
      watch: (listener: RoomSignalListener) => this.subscribe(listener),
      on: <P>(tag: MessageTag<P>, listener: (payload: P) => void) =>
        this.subscribe((message) => {
          if (tag.is(message)) listener(message.payload);
        }),
      onError: (listener: (event: LiveError) => void) => {
        if (!this.closed) this.errors.add(listener);
        return () => {
          this.errors.delete(listener);
        };
      },
    };
  }

  reject(id: string, error: RoomError): void {
    for (const listener of [...this.errors])
      if (this.errors.has(listener)) listener({ id, error });
  }

  private snapshot: readonly RoomSignalListener[] | undefined;
  private readonly listeners = new Set<RoomSignalListener>();

  private subscribe(listener: RoomSignalListener): () => void {
    assert.defined(
      listener,
      'RoomSignalSubscriptions.subscribe requires a listener'
    );
    if (!this.closed) this.listeners.add(listener);
    this.snapshot = undefined;
    return () => {
      this.listeners.delete(listener);
      this.snapshot = undefined;
    };
  }

  publish(payload: RoomCommandPayload): void {
    assert.defined(
      payload,
      'RoomSignalSubscriptions.publish requires a payload'
    );
    for (const listener of (this.snapshot ??= [...this.listeners]))
      if (this.listeners.has(listener)) listener(payload);
  }

  clear(): void {
    this.closed = true;
    this.errors.clear();
    this.listeners.clear();
    this.snapshot = undefined;
    assert.equals(
      this.listeners.size,
      0,
      'RoomSignalSubscriptions.clear must remove all listeners'
    );
  }
}
