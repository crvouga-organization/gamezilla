// @io-wall-ok build dynamic

import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import {
  APP_VERSION,
  getCommitDate,
  getCommitHash,
  getShortCommitHash,
  hasCommitProvenance,
  SECURITY_CONTACT,
} from '@product/app-root-shared/app-metadata';
import { writeClipboardText } from '@product/app-root-shared/write-clipboard-text';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { AboutScreenView, type CommitProvenance } from './about-screen-view';
import { formatCommitDate } from './format-commit-date';

function useCommitProvenance(): Accessor<CommitProvenance | null> {
  const { i18n } = useLinguiRuntime();
  return createMemo(() => {
    if (!hasCommitProvenance()) return null;
    return {
      fullHash: getCommitHash(),
      shortHash: getShortCommitHash(),
      committedAt: formatCommitDate(getCommitDate(), i18n().locale),
    };
  });
}

function detectRuntimePlatform(): string {
  const cap: unknown = Reflect.get(globalThis, 'Capacitor');
  if (typeof cap !== 'object' || cap === null) return 'Web';
  const getPlatform: unknown = Reflect.get(cap, 'getPlatform');
  if (typeof getPlatform !== 'function') return 'Web';
  const platform: unknown = Reflect.apply(getPlatform, cap, []);
  if (platform === 'ios') return 'iOS';
  if (platform === 'android') return 'Android';
  return 'Web';
}

/** `/more/about`: wires `AboutScreenView` to the build-time metadata. */
export function AboutScreen(): JSX.Element {
  const provenance = useCommitProvenance();
  const env = useOptionalClientEnv();
  return (
    <AboutScreenView
      version={APP_VERSION}
      platform={detectRuntimePlatform()}
      buildMode={import.meta.env.DEV ? 'development' : 'production'}
      provenance={provenance()}
      securityContact={SECURITY_CONTACT}
      copy={env !== undefined ? env.clipboard.writeText : writeClipboardText}
    />
  );
}
