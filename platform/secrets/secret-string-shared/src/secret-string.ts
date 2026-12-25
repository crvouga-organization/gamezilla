import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class SecretString {
  readonly #name: string;
  readonly #value: string;

  constructor(name: string, value: string) {
    assert.ok(name.trim().length > 0, 'SecretString name must be non-empty');
    assert.string(value, 'SecretString value must be a string');
    this.#name = name;
    this.#value = value;
  }

  get name(): string {
    return this.#name;
  }

  readSecretValue(): string {
    return this.#value;
  }

  toString(): string {
    return `SecretString(${this.#name})`;
  }

  toJSON(): string {
    return this.toString();
  }

  valueOf(): string {
    return this.toString();
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString();
  }
}
