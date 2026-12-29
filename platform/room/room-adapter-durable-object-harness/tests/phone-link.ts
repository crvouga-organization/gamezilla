import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';

export type Line = {
  readonly server: WebSocket;
  readonly phone: PhoneLink;
  readonly tags: string[];
  isOpen: boolean;
  isDeaf: boolean;
};

function withoutAnnouncing(payload: unknown): unknown {
  if (typeof payload !== 'object' || payload === null) return payload;
  return Object.fromEntries(
    Object.entries(payload).filter(
      ([field]) => field !== 'keepsEntries' && field !== 'returns'
    )
  );
}

export class PhoneLink implements ClientTransport {
  readonly sent: unknown[] = [];
  readonly heard: unknown[] = [];
  private readonly readers = new Set<(raw: unknown) => void>();
  private readonly lifecycle = new Set<ClientTransportHandlers>();
  private line: Line | null = null;
  isOldApp = false;
  version = '';
  changing: ((frame: unknown) => unknown) | null = null;

  constructor(
    readonly person: string,
    readonly clientId: string,
    private readonly dial: (phone: PhoneLink) => Line,
    private readonly say: (line: Line, raw: string) => void
  ) {}

  get isConnected(): boolean {
    return this.line?.isOpen === true;
  }

  connect(): void {
    if (this.isConnected) return;
    this.line = this.dial(this);
    for (const { onOpen } of this.lifecycle) onOpen?.();
  }

  loseWhatComes(): void {
    if (this.line !== null) this.line.isDeaf = true;
  }

  walkOutOfReach(): Line | null {
    const { line } = this;
    this.loseWhatComes();
    this.line = null;
    for (const { onClose } of this.lifecycle) onClose?.();
    return line;
  }

  lose(line: Line): void {
    line.isOpen = false;
    if (this.line !== line) return;
    this.line = null;
    for (const { onClose } of this.lifecycle) onClose?.();
  }

  hangUp(): Line | null {
    const { line } = this;
    if (line !== null) this.lose(line);
    return line;
  }

  sendJson(payload: unknown): void {
    if (this.line === null) return;
    const known = this.isOldApp ? withoutAnnouncing(payload) : payload;
    const frame = this.changing === null ? known : this.changing(known);
    this.sent.push(frame);
    this.say(this.line, JSON.stringify(frame));
  }

  hear(raw: string): void {
    const frame: unknown = JSON.parse(raw);
    this.heard.push(frame);
    for (const read of this.readers) read(frame);
  }

  subscribe(read: (raw: unknown) => void): () => void {
    this.readers.add(read);
    return () => this.readers.delete(read);
  }

  onHandlers(handlers: ClientTransportHandlers): () => void {
    this.lifecycle.add(handlers);
    return () => this.lifecycle.delete(handlers);
  }

  destroy(): void {
    this.readers.clear();
    this.lifecycle.clear();
  }
}
