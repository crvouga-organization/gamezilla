import { stripSqlComments } from './statements';
import type { MigrationPhase } from './types';

function classifyCreate(upper: string): MigrationPhase | undefined {
  if (
    /^CREATE\s+(TABLE|INDEX|UNIQUE\s+INDEX|VIEW|FUNCTION|SCHEMA|EXTENSION|SEQUENCE|TYPE)\b/.test(
      upper
    )
  )
    return 'expand';
  return undefined;
}

function classifyAlterAddColumn(upper: string): MigrationPhase {
  const addColumn = upper.slice(upper.indexOf('ADD COLUMN'));
  if (/\bNOT\s+NULL\b/.test(addColumn) && !/\bDEFAULT\b/.test(addColumn))
    return 'contract';
  return 'expand';
}

function classifyAlterTable(upper: string): MigrationPhase {
  if (/\bDROP\s+NOT\s+NULL\b/.test(upper) || /\bDROP\s+DEFAULT\b/.test(upper))
    return 'expand';
  if (/\bADD\s+COLUMN\b/.test(upper)) return classifyAlterAddColumn(upper);
  if (/\bADD\s+(UNIQUE|PRIMARY\s+KEY)\b/.test(upper)) return 'contract';
  if (
    /\bADD\s+CONSTRAINT\b/.test(upper) &&
    /\b(UNIQUE|PRIMARY\s+KEY)\b/.test(upper)
  )
    return 'contract';
  if (
    /\bSET\s+NOT\s+NULL\b/.test(upper) ||
    /\bALTER\s+COLUMN\b[^;]*\bTYPE\b/.test(upper)
  )
    return 'contract';
  if (/\bADD\s+(FOREIGN\s+KEY|CONSTRAINT|CHECK)\b/.test(upper))
    return 'contract';
  if (/\bRENAME\b/.test(upper) || /\bDROP\s+/.test(upper)) return 'contract';
  return 'unknown';
}

export function classifyStatement(statement: string): MigrationPhase {
  const upper = stripSqlComments(statement).trim().toUpperCase();
  return (
    classifyCreate(upper) ??
    (/^DROP\s+(TABLE|COLUMN|INDEX|VIEW|CONSTRAINT|TYPE|SEQUENCE|FUNCTION|SCHEMA)\b/.test(
      upper
    )
      ? 'contract'
      : undefined) ??
    (/^TRUNCATE\b/.test(upper) || /^RENAME\b/.test(upper)
      ? 'contract'
      : undefined) ??
    (/^ALTER\s+TABLE\b/.test(upper) ? classifyAlterTable(upper) : undefined) ??
    (/^(INSERT|UPDATE|DELETE)\b/.test(upper) ? 'data' : 'unknown')
  );
}

export function classifyStatements(
  statements: readonly string[]
): MigrationPhase {
  let hasExpand = false;
  let hasContract = false;
  let hasData = false;
  for (const statement of statements) {
    const phase = classifyStatement(statement);
    if (phase === 'expand') hasExpand = true;
    if (phase === 'contract') hasContract = true;
    if (phase === 'data') hasData = true;
  }
  if (hasExpand && hasContract) return 'mixed';
  if (hasContract) return 'contract';
  if (hasExpand) return 'expand';
  if (hasData) return 'data';
  return 'unknown';
}
