export type HttpRequest = {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | undefined;
};
export type HttpReply = {
  readonly status: number;
  readonly body: unknown;
};
export type Send = (request: HttpRequest) => Promise<HttpReply>;

export type TokenStore = {
  readonly read: () => string | undefined;
  readonly write: (token: string) => void;
  readonly clear: () => void;
};

export type Clock = { readonly now: () => number };

export type Timers = {
  readonly every: (ms: number, run: () => void) => () => void;
};

export type Clipboard = {
  readonly copy: (text: string) => Promise<void>;
};

export type ConsoleHost = {
  readonly send: Send;
  readonly tokens: TokenStore;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly clipboard: Clipboard;
};
