import { COORDINATION_CASES } from './cases/coordination-cases';
import { FILE_CASES } from './cases/file-cases';
import { LIFECYCLE_CASES } from './cases/lifecycle-cases';
import { STORAGE_CASES } from './cases/storage-cases';
import type { ContractCase } from './contract';

export const CONTRACT_CASES: readonly ContractCase[] = [
  ...STORAGE_CASES,
  ...FILE_CASES,
  ...COORDINATION_CASES,
  ...LIFECYCLE_CASES,
];
