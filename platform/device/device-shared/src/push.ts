export type PushConsent = 'granted' | 'denied' | 'default';

export type HeldPush = {
  readonly endpoint: string;
  readonly messageKey: string;
  readonly messageSecret: string;
  readonly serverKey: string;
};

export type PushPort = {
  readonly needsInstall: boolean;
  readonly consent: () => PushConsent;
  readonly askConsent: () => Promise<PushConsent>;
  readonly held: () => Promise<HeldPush | null>;
  readonly take: (serverKey: string) => Promise<HeldPush>;
  readonly release: () => Promise<void>;
  readonly onOpened: (listener: (path: string) => void) => () => void;
};
