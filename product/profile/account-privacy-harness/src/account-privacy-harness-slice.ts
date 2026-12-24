import { ACCOUNT_PRIVACY_CLIENT } from '@product/account-privacy-client/sub-client';
import { createAccountPrivacyServer } from '@product/account-privacy-server/sub-server';
import { ACCOUNT_PRIVACY_SUB } from '@product/account-privacy-shared/sub';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import {
  askForExport,
  cancelDeletion,
  completeExport,
  confirmDeletion,
  confirmExportReplacement,
  openExportAddress,
  openPrivacy,
  privacyTimePasses,
  proofAges,
  proveAccount,
  requestExport,
  reviewDeletion,
  runPrivacyJobs,
} from './privacy-actions';
import {
  preserveProfileForLegalObligation,
  releaseLegalObligation,
} from './retention';

export const ACCOUNT_PRIVACY_HARNESS_SLICE: HarnessSlice = {
  name: 'account-privacy',
  sub: ACCOUNT_PRIVACY_SUB,
  client: ACCOUNT_PRIVACY_CLIENT,
  actions: [
    preserveProfileForLegalObligation,
    releaseLegalObligation,
    askForExport,
    cancelDeletion,
    confirmDeletion,
    openPrivacy,
    proveAccount,
    reviewDeletion,
    runPrivacyJobs,
    privacyTimePasses,
    proofAges,
    completeExport,
    confirmExportReplacement,
    requestExport,
    openExportAddress,
  ],
  server: (deps) =>
    createAccountPrivacyServer(deps.app.accountPrivacy, deps.rooms),
};
