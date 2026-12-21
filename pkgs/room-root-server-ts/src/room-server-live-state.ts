import type { RoomStorage } from '@pkgs/room-root-shared-ts/server-core-storage';
import type { RoomCommandPayload } from '@pkgs/room-root-shared-ts/types';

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

  write(payload: RoomCommandPayload, revision?: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const { storage, topic, tip, acceptsLiveState } = this.args;
      const atSeq = tip();
      if (!acceptsLiveState(payload)) {
        resolve(false);
        return;
      }
      if (revision !== undefined) {
        resolve(storage.replaceLiveState(topic, atSeq, payload, revision));
        return;
      }

      const result = this.serial.then(() =>
        tip() === atSeq
          ? storage.replaceLiveState(topic, atSeq, payload)
          : false
      );
      this.serial = result.then(
        () => undefined,
        () => undefined
      );
      resolve(result);
    });
  }
}
