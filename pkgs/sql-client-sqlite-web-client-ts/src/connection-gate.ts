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
const RETURN_PAUSE_MS = 1_000;

type ConnectionGateArgs = {
  readonly transport: WebSqlTransport;
  readonly prepared: PreparedCache;
  readonly logger: Logger;
  readonly timers: Timers;
  readonly onReturned: () => void;
};

class ConnectionGateImpl {
  private connecting: Promise<void> | null = null;
  private leaving: Promise<unknown> | null = null;
  private missedChanges = false;
  private disconnected = false;
  private hidden = false;
  private inUse = 0;
  private idleTimer: unknown = null;
  private returnTimer: unknown = null;
  private returning = false;

  constructor(private readonly args: ConnectionGateArgs) {}

  private async connectOnce(): Promise<void> {
    await this.leaving;
    if (this.disconnected) throw new Error('SQLite page released');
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
      !this.disconnected && this.connecting !== null,
      'ensureConnected requires an active connection attempt'
    );
    await this.connecting;
  }

  private async handOver(): Promise<void> {
    assert.ok(
      this.inUse === 0 && this.connecting === null,
      'handOver requires an idle detached connection gate'
    );
    try {
      await this.forgetConnection();
    } catch (error: unknown) {
      this.args.logger.warn('failed to hand over the database while hidden', {
        error,
      });
    }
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
    void this.handOver();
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

  private async comeBack(): Promise<void> {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer when coming back'
    );
    if (this.returning) return;
    this.returning = true;
    try {
      await this.returnToPage();
    } catch (error: unknown) {
      this.args.logger.warn('failed to reopen the database on return', {
        error,
      });
    }
    this.returning = false;
  }

  private comeBackOrStop(): void {
    if (this.missedChanges && !this.hidden && !this.disconnected)
      void this.comeBack();
    else this.args.timers.clearInterval(this.returnTimer);
  }

  private keepComingBack(): void {
    assert.ok(
      this.missedChanges,
      'only a page that missed changes has to come back'
    );
    const { timers } = this.args;
    timers.clearInterval(this.returnTimer);
    this.returnTimer = timers.setInterval(
      () => this.comeBackOrStop(),
      RETURN_PAUSE_MS
    );
  }

  setHidden(hidden: boolean): void {
    assert.boolean(hidden, 'hidden flag must be a boolean');
    this.hidden = hidden;
    this.args.timers.clearTimeout(this.idleTimer);
    if (hidden) {
      this.yieldIfIdle();
      return;
    }
    if (!this.missedChanges || this.disconnected) return;
    void this.comeBack();
    this.keepComingBack();
  }

  loseConnection(error: unknown): void {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer when losing connection'
    );
    this.args.logger.warn('lost the connection to the database', { error });
    if (this.connecting === null) return;
    this.connecting = null;
    this.missedChanges = true;
    this.keepComingBack();
  }

  forgetConnection(): Promise<void> {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer when forgetting connection'
    );
    this.connecting = null;
    const left = this.args.transport.disconnect();
    this.leaving = Promise.allSettled([this.leaving, left]);
    return left;
  }

  async disconnect(): Promise<void> {
    assert.nonNegativeInteger(
      this.inUse,
      'in-use count must be a non-negative integer before disconnect'
    );
    if (this.disconnected) return;
    this.disconnected = true;
    this.args.timers.clearInterval(this.returnTimer);
    const { transport, prepared, logger } = this.args;
    await finalizePrepared(transport, prepared, logger);
    await this.forgetConnection();
  }
}

export type ConnectionGate = Pick<
  ConnectionGateImpl,
  | 'ensureConnected'
  | 'use'
  | 'setHidden'
  | 'loseConnection'
  | 'forgetConnection'
  | 'disconnect'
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
