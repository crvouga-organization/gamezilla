import type { ServerOperation } from '@platform/db-schema-shared/operations';
import {normalizePgPhysical,PG_TYPE_SQL} from '@platform/db-schema-shared/type-map';
import type {Schema} from '@platform/db-schema-shared/types';
import sql,{ident,raw} from '@platform/sql-shared/sql';

export function atSchemaRelease(schema: Schema, release: number):Schema {
  if (!Number.isSafeInteger(release) || release < 1) throw new Error('Expected a positive schema release');
  return Object.freeze({snapshot:schema.snapshot,_declared:Object.freeze({...schema._declared,release})});
}

function expansionTag(table:string,column:string,physical:string,release:number,source?:string){
  return `db-schema:expand:${table}:${column}:${normalizePgPhysical(physical)}:${String(release)}:${source??''}`;
}

export function expansionComment(op:Extract<ServerOperation,{kind:'add_column'}>,release:number,source?:string) {
  const tag=expansionTag(op.table,op.column,op.physicalPostgres??PG_TYPE_SQL[op.type],release,source);
  if(!/^[a-z_0-9: -]+$/.test(tag))throw new Error('Invalid expansion marker');
  return sql`COMMENT ON COLUMN ${ident(op.table)}.${ident(op.column)} IS ${raw("'" + tag + "'")}`;
}

export function expansionMetadata(row:{table_name:string; column_name:string;udt_name:string; expansion_tag?:string|null}){
  const tag=row.expansion_tag;
  if(!tag)return {};
  const parts=tag.split(':');
  const release=Number(parts[5]);
  const source=parts[6];
  if(source && !/^[a-z][a-z0-9_]*$/.test(source))return {};
  if(!Number.isSafeInteger(release)||release<1||tag!==expansionTag(row.table_name,row.column_name,row.udt_name,release,source))return {};
  return {addedInRelease:release,...(source?{copySource:source}:{})};
}
