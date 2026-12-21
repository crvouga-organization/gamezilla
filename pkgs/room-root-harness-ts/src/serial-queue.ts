import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class SerialQueue {
  private chain: Promise<void> = Promise.resolve();

  enqueue(work: () => Promise<void>): Promise<void> {
    assert.ok(
      typeof work === 'function',
      'serial queue work item must be a function'
    );
    const run = this.chain.then(work, work);
    this.chain = run.catch(() => undefined);
    return run;
  }

  flush(): Promise<void> {
    return this.chain.then(() => undefined);
  }
}
