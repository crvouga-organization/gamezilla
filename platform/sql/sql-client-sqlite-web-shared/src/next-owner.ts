import type { RpcOp } from './rpc';

const OF_A_TRANSACTION = new Set<RpcOp>([
  'txQuery',
  'txRun',
  'txProgram',
  'txRunBatch',
  'commitTx',
  'rollbackTx',
]);

const LEAVES_NO_TRACE = new Set<RpcOp>([
  'query',
  'beginTx',
  'prepareProgram',
  'exportBytes',
]);

export function belongsToTransaction(op: RpcOp): boolean {
  return OF_A_TRANSACTION.has(op);
}

export function mayAskNextOwner(op: RpcOp, wasUntouched: boolean): boolean {
  if (belongsToTransaction(op)) return false;
  return wasUntouched || LEAVES_NO_TRACE.has(op);
}

export function dependsOnGoodbye(op: RpcOp): boolean {
  if (op === 'commitTx') return true;
  return mayAskNextOwner(op, true) && !mayAskNextOwner(op, false);
}
