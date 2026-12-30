import { assert } from '@platform/assert-shared/singleton';
import { SCHEMA_EPOCH } from '@platform/sync-engine-snapshots-client/local-schema';
import {
  exampleLocalSchemaExtraColumn,
  exampleLocalSchemaExtraTable,
  notesAllWithColorQuery,
  setNoteColor,
  setTag,
  tagsAllQuery,
} from './hardening-fixtures';
import type { RestartClientOpts } from './lifecycle';
import { exampleMutationRegistry, exampleQueryRegistry } from './registries';

export type ExampleSchemaVariant =
  | 'baseline'
  | 'extraColumn'
  | 'extraTable'
  | 'epochBump';

export function exampleRestartOptsForVariant(
  variant: ExampleSchemaVariant
): RestartClientOpts {
  const preserve = { preserveLocalDb: true as const };
  switch (variant) {
    case 'baseline':
      return preserve;
    case 'extraColumn':
      return {
        ...preserve,
        localSchema: exampleLocalSchemaExtraColumn,
        mutationRegistry: {
          ...exampleMutationRegistry,
          [setNoteColor.name]: setNoteColor,
        },
        queryRegistry: {
          ...exampleQueryRegistry,
          [notesAllWithColorQuery.name]: notesAllWithColorQuery,
        },
        sessionQuery: { name: 'notesAll', params: {} },
      };
    case 'extraTable':
      return {
        ...preserve,
        localSchema: exampleLocalSchemaExtraTable,
        mutationRegistry: {
          ...exampleMutationRegistry,
          [setTag.name]: setTag,
        },
        queryRegistry: {
          ...exampleQueryRegistry,
          [tagsAllQuery.name]: tagsAllQuery,
        },
        sessionQuery: { name: 'notesAll', params: {} },
      };
    case 'epochBump':
      return { ...preserve, schemaEpoch: SCHEMA_EPOCH + 1 };
    default:
      return assert.never(variant, 'unhandled example schema variant');
  }
}
