import { assert } from '@pkgs/assert-root-shared-ts/singleton';

function isThenable(value: unknown): boolean {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof Reflect.get(value, 'then') === 'function'
  );
}

function chainSettle<R>(result: R, onSettled: () => void): R {
  void Promise.resolve(result).then(onSettled, onSettled);
  return result;
}

export class StackAsyncLocalStorage<T> {
  private store: T | undefined;
  private readonly stack: (T | undefined)[] = [];

  disable(): void {
    assert.array(this.stack, 'async local storage stack must be an array');
  }

  enable(): void {
    assert.array(this.stack, 'async local storage stack must be an array');
  }

  enterWith(store: T): void {
    assert.array(this.stack, 'async local storage stack must be an array');
    this.store = store;
  }

  getStore(): T | undefined {
    return this.store;
  }

  run<R>(store: T, callback: (...args: never[]) => R, ...args: never[]): R {
    assert.ok(
      typeof callback === 'function',
      'async local storage run requires a callback function'
    );
    this.stack.push(this.store);
    this.store = store;
    const restore = (): void => {
      this.store = this.stack.pop();
    };
    try {
      const result = callback(...args);
      if (isThenable(result)) return chainSettle(result, restore);
      restore();
      return result;
    } catch (err) {
      restore();
      throw err;
    }
  }
}
