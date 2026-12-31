export const IDP_PROVIDER_LABEL = 'idp';

import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';

export const IDP_PROVIDER_GOOGLE = 'google' satisfies OauthProviderId;
export const IDP_PROVIDER_APPLE = 'apple' satisfies OauthProviderId;

export type GoogleOauthEndpoints = {
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly userinfoUrl: string;
  readonly revokeUrl: string;
};

export const GOOGLE_PRODUCTION_ENDPOINTS: GoogleOauthEndpoints = {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  userinfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
};

export type AppleOauthEndpoints = {
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly jwksUrl: string;
  readonly revokeUrl: string;
};

export const APPLE_CLIENT_SECRET_AUDIENCE = 'https://appleid.apple.com';
