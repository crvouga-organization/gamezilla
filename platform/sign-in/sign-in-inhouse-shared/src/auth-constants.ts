export const AUTH_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const AUTH_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const AUTH_LINK_TICKET_TTL_MS = 10 * 60 * 1000;
export const AUTH_PENDING_LINK_TTL_MS = 10 * 60 * 1000;
export const AUTH_EMAIL_LINK_TTL_MS = 10 * 60 * 1000;
export const AUTH_EMAIL_LINK_REQUEST_LIMIT = 10;
export const AUTH_EMAIL_LINK_WINDOW_MS = 10 * 60 * 1000;
export const AUTH_PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const AUTH_SET_TOKEN_HEADER = 'set-auth-token';

export const AUTH_CALLBACK_PARAM = {
  code: 'code',
  error: 'error',
  linkRequired: 'link_required',
  linkProviders: 'link_providers',
  linkEmail: 'link_email',
  linkProvider: 'link_provider',
  emailLink: 'email_link',
} as const;
