import type { Clock, Timers } from '@platform/clock-shared/types';

import type { PubSub } from '@platform/pubsub-shared/interface';

export type PubSubContractEnv = {
  make: () => Promise<PubSub>;
  makePublishOnly?: () => Promise<PubSub>;
  disruptTransport?: (p: PubSub) => Promise<void>;
  injectMalformedInbound?: (subscriber: PubSub, topic: string) => Promise<void>;
  clock: Clock;
  timers: Timers;
  teardown: () => Promise<void>;
};

export type PubSubContractFactory = () => Promise<PubSubContractEnv>;

export type PubSubContractOptions = {
  readonly supportsDisruptTransport: boolean;
};
