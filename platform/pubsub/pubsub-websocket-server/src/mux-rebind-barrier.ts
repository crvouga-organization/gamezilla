import { crash } from '@platform/assert-shared/crash';

type RebindChain = { tail: Promise<boolean>; closed: boolean };

export type RebindWait =
  | {
      readonly kind: 'rebind';
      readonly prior: Promise<boolean>;
      readonly promise: Promise<boolean>;
      readonly resolve: (ok: boolean) => void;
      readonly chain: RebindChain;
    }
  | {
      readonly kind: 'after';
      readonly prior: Promise<boolean>;
      readonly chain: RebindChain;
    };

export class MuxRebindBarrier {
  private readonly chains = new Map<string, RebindChain>();

  enqueue(connId: string, isRebind: boolean): RebindWait | undefined {
    crash(connId.length > 0, 'rebind barrier connection id');
    if (isRebind) {
      let chain = this.chains.get(connId);
      if (chain === undefined) {
        chain = { tail: Promise.resolve(true), closed: false };
        this.chains.set(connId, chain);
      }
      const prior = chain.tail;
      const { promise, resolve } = Promise.withResolvers<boolean>();
      chain.tail = promise;
      return { kind: 'rebind', prior, promise, resolve, chain };
    }
    const chain = this.chains.get(connId);
    if (chain === undefined) return undefined;
    return { kind: 'after', prior: chain.tail, chain };
  }

  async waitForPrior(wait: RebindWait | undefined): Promise<boolean> {
    if (wait === undefined) return true;
    const priorOk = await wait.prior;
    return priorOk && !wait.chain.closed;
  }

  finish(connId: string, wait: RebindWait | undefined, ok: boolean): void {
    if (wait?.kind !== 'rebind') return;
    wait.resolve(ok);
    if (
      this.chains.get(connId) === wait.chain &&
      wait.chain.tail === wait.promise
    ) {
      this.chains.delete(connId);
    }
  }

  clear(connId: string): void {
    const chain = this.chains.get(connId);
    if (chain === undefined) return;
    chain.closed = true;
    this.chains.delete(connId);
  }
}
