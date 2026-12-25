import type { CreateId } from '@platform/uuid-shared/create-id';

export function newCommandId(createId: CreateId): string {
  return createId();
}
