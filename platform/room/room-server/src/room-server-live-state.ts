import { assert } from '@platform/assert-shared/singleton';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type { RoomCommandPayload } from '@platform/room-shared/types';

export class LiveStateWriter {
  private serial: Promise<void> = Promise.resolve();

  constructor(
    private readonly args: {
      readonly storage: RoomStorage;
      readonly topic: string;
      readonly tip: () => number;
      readonly acceptsLiveState: (payload: RoomCommandPayload) => boolean;
    }
  ) {}

  async write(
    payload: RoomCommandPayload,
    revision?: number
  ): Promise<boolean> {
    const { storage, topic, tip, acceptsLiveState } = this.args;
    assert.nonEmptyString(topic, 'live state topic must be non-empty');
    const atSeq = tip();
    assert.nonNegativeInteger(
      atSeq,
      'live state tip sequence must be a nonnegative integer'
    );
    if (!acceptsLiveState(payload)) return false;
    if (revision !== undefined)
      return storage.replaceLiveState(topic, atSeq, payload, revision);

    const result = this.serial.then(() =>
      tip() === atSeq ? storage.replaceLiveState(topic, atSeq, payload) : false
    );
    this.serial = result.then(
      () => {},
      () => {}
    );
    return result;
  }
}
