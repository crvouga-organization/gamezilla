import type {
  SubscriptionProviderModule,
  SubscriptionProviderSecretDef,
} from '@platform/payments-shared/provider-module';
import { APPLE_PROVIDER, GOOGLE_PROVIDER } from './store-providers';

export const AppleSecretKeys = {
  keyId: 'APPLE_IAP_KEY_ID',
  issuerId: 'APPLE_IAP_ISSUER_ID',
  privateKey: 'APPLE_IAP_PRIVATE_KEY',
  bundleId: 'APPLE_IAP_BUNDLE_ID',
  environment: 'APPLE_IAP_ENVIRONMENT',
} as const;

export const GoogleSecretKeys = {
  serviceAccountJson: 'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON',
  packageName: 'GOOGLE_PLAY_PACKAGE_NAME',
  pubsubToken: 'GOOGLE_PLAY_PUBSUB_TOKEN',
} as const;

function nonEmpty(name: string, value: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${name} must not be empty`);
  }
}

const appleSecretDefs: readonly SubscriptionProviderSecretDef[] = [
  {
    name: AppleSecretKeys.keyId,
    hint: 'App Store Connect In-App Purchase API Key ID',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) =>
      nonEmpty(AppleSecretKeys.keyId, secretValue),
  },
  {
    name: AppleSecretKeys.issuerId,
    hint: 'App Store Connect Issuer ID UUID',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) =>
      nonEmpty(AppleSecretKeys.issuerId, secretValue),
  },
  {
    name: AppleSecretKeys.privateKey,
    hint: 'App Store Connect In-App Purchase ES256 PKCS8 PEM private key',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) => {
      if (!secretValue.includes('BEGIN PRIVATE KEY')) {
        throw new Error(
          `${AppleSecretKeys.privateKey} must be a PKCS8 PEM key`
        );
      }
    },
  },
  {
    name: AppleSecretKeys.bundleId,
    hint: 'iOS application bundle identifier for StoreKit verification',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) =>
      nonEmpty(AppleSecretKeys.bundleId, secretValue),
  },
  {
    name: AppleSecretKeys.environment,
    hint: 'Optional StoreKit environment override ("production" or "sandbox")',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) => {
      if (secretValue !== 'production' && secretValue !== 'sandbox') {
        throw new Error(
          `${AppleSecretKeys.environment} must be "production" or "sandbox"`
        );
      }
    },
  },
];

const googleSecretDefs: readonly SubscriptionProviderSecretDef[] = [
  {
    name: GoogleSecretKeys.serviceAccountJson,
    hint: 'Google Play Developer API service account JSON credentials',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) => {
      const { parseGoogleServiceAccount } = await import(
        './google-subscription'
      );
      parseGoogleServiceAccount(secretValue);
    },
  },
  {
    name: GoogleSecretKeys.packageName,
    hint: 'Android applicationId registered in Google Play Console',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) =>
      nonEmpty(GoogleSecretKeys.packageName, secretValue),
  },
  {
    name: GoogleSecretKeys.pubsubToken,
    hint: 'Shared bearer token authenticating Google Play RTDN Pub/Sub push notifications',
    optional: true,
    pushToApiWorker: true,
    validate: async ({ secretValue }) =>
      nonEmpty(GoogleSecretKeys.pubsubToken, secretValue),
  },
];

export const APPLE_SUBSCRIPTION_PROVIDER: SubscriptionProviderModule = {
  provider: APPLE_PROVIDER,
  secrets: appleSecretDefs,
  async create(env) {
    const [keyId, issuerId, privateKeyPem, bundleId, environment] =
      await Promise.all([
        env.readSecret(AppleSecretKeys.keyId),
        env.readSecret(AppleSecretKeys.issuerId),
        env.readSecret(AppleSecretKeys.privateKey),
        env.readSecret(AppleSecretKeys.bundleId),
        env.readSecret(AppleSecretKeys.environment),
      ]);
    const present = [keyId, issuerId, privateKeyPem, bundleId].filter(
      (v) => v !== null
    );
    if (present.length === 0) return null;
    if (
      keyId === null ||
      issuerId === null ||
      privateKeyPem === null ||
      bundleId === null
    ) {
      throw new Error(
        'Apple IAP requires APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_PRIVATE_KEY, and APPLE_IAP_BUNDLE_ID'
      );
    }
    const { AppleSubscriptionBilling } = await import('./apple-subscription');
    return new AppleSubscriptionBilling({
      keyId,
      issuerId,
      privateKeyPem,
      bundleId,
      ...(environment === 'sandbox' || environment === 'production'
        ? { environment }
        : {}),
      offer: env.offer,
      now: env.now,
      fetch: env.fetch,
    });
  },
};

export const GOOGLE_SUBSCRIPTION_PROVIDER: SubscriptionProviderModule = {
  provider: GOOGLE_PROVIDER,
  secrets: googleSecretDefs,
  async create(env) {
    const [serviceAccountRaw, packageName, pubsubVerificationToken] =
      await Promise.all([
        env.readSecret(GoogleSecretKeys.serviceAccountJson),
        env.readSecret(GoogleSecretKeys.packageName),
        env.readSecret(GoogleSecretKeys.pubsubToken),
      ]);
    if (serviceAccountRaw === null && packageName === null) return null;
    if (serviceAccountRaw === null || packageName === null) {
      throw new Error(
        'Google Play billing requires GOOGLE_PLAY_SERVICE_ACCOUNT_JSON and GOOGLE_PLAY_PACKAGE_NAME'
      );
    }
    const { GoogleSubscriptionBilling, parseGoogleServiceAccount } =
      await import('./google-subscription');
    return new GoogleSubscriptionBilling({
      packageName,
      serviceAccount: parseGoogleServiceAccount(serviceAccountRaw),
      pubsubVerificationToken,
      offer: env.offer,
      now: env.now,
      fetch: env.fetch,
    });
  },
};
