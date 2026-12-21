import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Attributes } from './attributes';
import {
  type ErrorReproduction,
  errorReproduction,
} from './error-reproduction';

export class ReproducibleError extends Error {
  readonly diagnostic: Readonly<Attributes>;

  constructor(
    message: string,
    options: ErrorOptions,
    reproduction: ErrorReproduction
  ) {
    assert.nonEmptyString(
      message,
      'ReproducibleError message must be non-empty'
    );
    assert.defined(
      reproduction,
      'ReproducibleError requires reproduction metadata'
    );
    super(message, options);
    this.name = 'ReproducibleError';
    this.diagnostic = Object.freeze(errorReproduction(reproduction));
    Object.defineProperty(this, 'diagnostic', {
      enumerable: false,
      writable: false,
    });
  }
}

export function reproductionAttributes(error: unknown): Attributes {
  return error instanceof ReproducibleError ? error.diagnostic : {};
}
