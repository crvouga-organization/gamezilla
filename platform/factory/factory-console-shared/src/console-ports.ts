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
