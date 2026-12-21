import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
export const EM_DASH = '\u2014';

export function parseTrimmedStringAttr(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  return t.length > 0 ? t : null;
}

export function formatTimestamp(value: string | null): string {
  if (value === null) return EM_DASH;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return value;
  return dateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(ms);
}

const PLATFORM_NAMES: Readonly<Record<string, string>> = {
  web: 'Web',
  ios: 'iOS',
  android: 'Android',
};

export function formatPlatform(platform: string | null): string {
  if (platform === null) return EM_DASH;
  return PLATFORM_NAMES[platform.toLowerCase()] ?? platform;
}

export function formatOsLine(
  osName: string | null,
  osVersion: string | null
): string {
  if (osName !== null && osVersion !== null) {
    return `${osName} ${osVersion}`;
  }
  if (osName !== null) return osName;
  if (osVersion !== null) return osVersion;
  return EM_DASH;
}

export function formatModelLine(
  deviceBrand: string | null,
  deviceModelName: string | null
): string {
  const parts = [deviceBrand, deviceModelName].filter(
    (x): x is string => x !== null && x.length > 0
  );
  if (parts.length === 0) return EM_DASH;
  return parts.join(' ');
}

export function formatAppLine(
  appVersion: string | null,
  appBuildNumber: string | null
): string {
  if (appVersion !== null && appBuildNumber !== null) {
    return `${appVersion} (build ${appBuildNumber})`;
  }
  if (appVersion !== null) return appVersion;
  if (appBuildNumber !== null) return `Build ${appBuildNumber}`;
  return EM_DASH;
}

export function formatDay(value: string | null): string | null {
  if (value === null) return null;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return dateTimeFormat(undefined, { dateStyle: 'medium' }).format(ms);
}

export function deviceGivenName(args: {
  deviceName: string | null;
  deviceBrand: string | null;
  deviceModelName: string | null;
}): string | null {
  const name = args.deviceName?.trim() ?? '';
  if (name.length > 0) return name;
  const model = formatModelLine(args.deviceBrand, args.deviceModelName);
  return model === EM_DASH ? null : model;
}

export function knownOrNull(line: string): string | null {
  return line === EM_DASH ? null : line;
}
