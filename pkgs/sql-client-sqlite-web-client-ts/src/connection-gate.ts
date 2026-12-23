import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import type { Logger } from '@pkgs/logger-shared-ts/logger';
import type { WebSqlTransport } from './shared-worker-transport';
import { discardWarmSqliteWorker } from './spawn-sqlite-worker';

type PreparedEntry = {
  readonly sql: string;
  ready: Promise<string>;
  stmtId: string | null;
};

export type PreparedCache = Map<string, PreparedEntry>;

async function finalizeStatement(
  transport: WebSqlTransport,
  stmtId: string,
  logger: Logger
): Promise<void> {
  try {
    await transport.request('finalize', { stmtId });
  } catch (error: unknown) {
    logger.warn('failed to finalize a prepared statement', {
      stmtId,
      error,
    });
  }
}

async function finalizePrepared(
  transport: WebSqlTransport,
  prepared: PreparedCache,
  logger: Logger
): Promise<void> {
  for (const [, prep] of prepared) {
    if (prep.stmtId !== null) {
      await finalizeStatement(transport, prep.stmtId, logger);
    }
  }
  prepared.clear();
}

const HIDDEN_IDLE_MS = 250;

type ConnectionGateArgs = {
  readonly transport: WebSqlTransport;
  readonly prepared: PreparedCache;
  readonly logger: Logger;
  readonly timers: Timers;
  readonly onReturned: () => void;
};

class ConnectionGateImpl {
  private connecting: Promise<void> | null = null;
  private yielding: Promise<void> | null = null;
  private missedChanges = false;
  private disconnected = false;
  private hidden = false;
  private inUse = 0;
  private idleTimer: unknown = null;

  constructor(private readonly args: ConnectionGateArgs) {}

  private async connectOnce(): Promise<void> {
    if (this.yielding !== null) await this.yielding;
    await this.args.transport.connect();
  }

  private async returnToPage(): Promise<void> {
    await this.ensureConnected();
    if (this.hidden || !this.missedChanges) return;
    assert.defined(
      this.args.onReturned,
      'returning to page requires onReturned callback'
    );
    this.missedChanges = false;
    this.args.onReturned();
  }

  async ensureConnected(): Promise<void> {
    this.disconnected = false;
    if (this.connecting === null) {
      const attempt = this.connectOnce().finally(discardWarmSqliteWorker);
      this.connecting = attempt;
      attempt.catch(() => {
        if (this.connecting === attempt) this.connecting = null;
      });
    }
    assert.ok(
      this.isConnectActive(),
      'ensureConnected requires an active connection attempt'
    );
    await this.connecting;
  }

  private isConnectActive(): boolean {
    return !this.disconnected && this.connecting !== null;
  }

  private async handOver(): Promise<void> {
    assert.ok(
      this.inUse === 0 && this.connecting === null,
      'handOver requires an idle detached connection gate'
    );
    const { transport, logger } = this.args;
    try {
      await transport.disconnect();
    } catch (error: unknown) {
      logger.warn('failed to hand over the database while hidden', { error });
    }
    this.yielding = null;
  }

  private yieldIfIdle(): void {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer'
    );
    if (!this.hidden || this.inUse > 0 || this.args.prepared.size > 0) return;
    if (this.connecting === null || this.disconnected) return;
    this.connecting = null;
    this.missedChanges = true;
    this.yielding = this.handOver();
  }

  private yieldSoon(): void {
    assert.ok(
      this.hidden && this.inUse === 0,
      'yieldSoon requires a hidden idle connection gate'
    );
    const { timers } = this.args;
    timers.clearTimeout(this.idleTimer);
    this.idleTimer = timers.setTimeout(
      () => this.yieldIfIdle(),
      HIDDEN_IDLE_MS
    );
  }

  async use<T>(work: () => Promise<T>): Promise<T> {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer before acquiring'
    );
    this.inUse += 1;
    try {
      await this.ensureConnected();
      return await work();
    } finally {
      this.inUse -= 1;
      assert.nonNegativeInteger(
        this.inUse,
        'in-use count must not underflow after releasing'
      );
      if (this.hidden && this.inUse === 0) this.yieldSoon();
    }
  }

  setHidden(hidden: boolean): void {
    assert.boolean(hidden, 'hidden flag must be a boolean');
    const { timers, logger } = this.args;
    this.hidden = hidden;
    timers.clearTimeout(this.idleTimer);
    if (hidden) {
      this.yieldIfIdle();
      return;
    }
    if (!this.missedChanges || this.disconnected) return;
    this.returnToPage().catch((error: unknown) => {
      logger.warn('failed to reopen the database on return', { error });
    });
  }

  async forgetConnection(): Promise<void> {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer when forgetting connection'
    );
    await this.args.transport.disconnect();
    this.connecting = null;
  }

  async disconnect(): Promise<void> {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer before disconnect'
    );
    if (this.disconnected) return;
    this.disconnected = true;
    const { transport, prepared, logger } = this.args;
    await finalizePrepared(transport, prepared, logger);
    await this.forgetConnection();
  }
}

export type ConnectionGate = Pick<
  ConnectionGateImpl,
  'ensureConnected' | 'use' | 'setHidden' | 'forgetConnection' | 'disconnect'
>;

export function createConnectionGate(args: ConnectionGateArgs): ConnectionGate {
  return new ConnectionGateImpl(args);
}

type VisibilityTarget = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
};

export function yieldWhileHidden(
  target: VisibilityTarget,
  setHidden: (hidden: boolean) => void
): void {
  const reportsSuspension = 'onfreeze' in target;
  if (reportsSuspension) return;
  target.addEventListener('visibilitychange', () => {
    setHidden(target.visibilityState === 'hidden');
  });
}
