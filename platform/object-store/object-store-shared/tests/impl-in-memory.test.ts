import { describe } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { runObjectStoreContractTests } from '@platform/object-store-shared/object-store-contract';

describe('ObjectStore — ObjectStoreImplInMemory (port suite)', () => {
  runObjectStoreContractTests(() => new ObjectStoreImplInMemory());
});

describe('ObjectStore — ObjectStoreImplInMemory withPrefix (port suite)', () => {
  runObjectStoreContractTests(() =>
    new ObjectStoreImplInMemory().withPrefix('test/')
  );
});
