import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';

import type { OutboxConsumerRegistry } from './define-consumer';

const registries = new WeakMap<SqlTx, OutboxConsumerRegistry>();

export function localConsumers(tx: SqlTx, type: string): readonly string[] {
  return (
    registries
      .get(tx)
      ?.consumersForType(type)
      .map((consumer) => consumer.id) ?? []
  );
}

const CAUSATION = Symbol('outbox-causation');
type CausalTransaction = SqlTx & { readonly [CAUSATION]?: string };

export function withOutboxCausation(
  tx: SqlTx,
  causationId: string | null,
  registry?: OutboxConsumerRegistry
): SqlTx {
  if (causationId === null) return tx;
  const scoped: CausalTransaction = {
    query: (query) => tx.query(query),
    run: (query) => tx.run(query),
    [CAUSATION]: causationId,
  };
  if (registry) registries.set(scoped, registry);
  return propagateRequestMeta(tx, scoped);
}

export function outboxCausation(tx: SqlTx): string | null {
  if (!(CAUSATION in tx)) return null;
  const causation = tx[CAUSATION];
  return typeof causation === 'string' ? causation : null;
}
