import type { ContractCase } from './contract';
import { COORDINATION_CASES } from './coordination-cases';
import { FILE_CASES } from './file-cases';
import { LIFECYCLE_CASES } from './lifecycle-cases';
import { STORAGE_CASES } from './storage-cases';

export const CONTRACT_CASES: readonly ContractCase[] = [
  ...STORAGE_CASES,
  ...FILE_CASES,
  ...COORDINATION_CASES,
  ...LIFECYCLE_CASES,
];
