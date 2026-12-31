import type { PubSub } from '@platform/pubsub-shared/interface';
import {
  type Doorbells,
  doorbellTopic,
  doorbellUrl,
} from '@product/app-module-shared/doorbell';

type DoorbellPorts = {
  readonly connect: (url: string) => PubSub | null;
  readonly send: (url: string, init: RequestInit) => Promise<unknown>;
};

type AnsweredDoor = {
  readonly link: PubSub;
  listeners: number;
};

export function createDoorbells(ports: DoorbellPorts): Doorbells {
  const doors = new Map<string, AnsweredDoor>();

  const answer = (door: string): AnsweredDoor | null => {
    const held = doors.get(door);
    if (held !== undefined) return held;
    const link = ports.connect(doorbellUrl(door));
    if (link === null) return null;
    const answered = { link, listeners: 0 };
    doors.set(door, answered);
    return answered;
  };

  return {
    listen(door, onRing) {
      const answered = answer(door);
      if (answered === null) return () => undefined;
      answered.listeners += 1;
      const unsubscribe = answered.link.subscribe(doorbellTopic(door), () =>
        onRing()
      );
      let listening = true;
      return () => {
        if (!listening) return;
        listening = false;
        unsubscribe();
        answered.listeners -= 1;
        if (answered.listeners > 0) return;
        doors.delete(door);
        answered.link.close();
      };
    },
    async ring(door) {
      await ports.send(doorbellUrl(door), { method: 'POST' });
    },
  };
}
