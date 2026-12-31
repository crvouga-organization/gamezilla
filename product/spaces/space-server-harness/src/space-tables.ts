import { registerTables } from '@platform/db-schema-shared/register-tables';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { uniqueTables } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

export const SPACE_TABLES = [
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...PROFILE_TABLES,
  ...SPACES_TABLES,
  ...OUTBOX_TABLES,
];

export const SPACE_SCHEMA = registerTables(uniqueTables(SPACE_TABLES));

export const SPACE_ID = 'the-space';
