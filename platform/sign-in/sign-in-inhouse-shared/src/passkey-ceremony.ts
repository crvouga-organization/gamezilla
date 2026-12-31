export const PASSKEY_PURPOSES = [
  'create',
  'connect',
  'recover',
  'sign-in',
  'renew-code',
] as const;

export type PasskeyPurpose = (typeof PASSKEY_PURPOSES)[number];

export type RegisteringPurpose = Extract<
  PasskeyPurpose,
  'create' | 'connect' | 'recover'
>;

export function isPasskeyPurpose(raw: string): raw is PasskeyPurpose {
  return PASSKEY_PURPOSES.some((purpose) => purpose === raw);
}

export const PASSKEY_ERROR = {
  unknownPasskey: 'unknown_passkey',
  passkeyRefused: 'passkey_refused',
  recoveryCodeRefused: 'recovery_code_refused',
} as const;

export type PasskeyDescriptor = {
  readonly type: 'public-key';
  readonly id: string;
  readonly transports: readonly string[];
};

export type PasskeyCreationOptions = {
  readonly challenge: string;
  readonly rp: { readonly id: string; readonly name: string };
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly displayName: string;
  };
  readonly pubKeyCredParams: readonly {
    readonly type: 'public-key';
    readonly alg: number;
  }[];
  readonly timeout: number;
  readonly attestation: 'none';
  readonly authenticatorSelection: {
    readonly residentKey: 'required';
    readonly requireResidentKey: true;
    readonly userVerification: 'required';
  };
};

export type PasskeyRequestOptions = {
  readonly challenge: string;
  readonly rpId: string;
  readonly timeout: number;
  readonly userVerification: 'required';
  readonly allowCredentials: readonly PasskeyDescriptor[];
};

export type PasskeyAttestation = {
  readonly id: string;
  readonly clientDataJSON: string;
  readonly attestationObject: string;
  readonly transports: readonly string[];
};

export type PasskeyAssertion = {
  readonly id: string;
  readonly clientDataJSON: string;
  readonly authenticatorData: string;
  readonly signature: string;
  readonly userHandle: string | null;
};

export interface PasskeyDevice {
  create(options: PasskeyCreationOptions): Promise<PasskeyAttestation>;
  get(options: PasskeyRequestOptions): Promise<PasskeyAssertion>;
}

export type LoadPasskeyDevice = () => Promise<PasskeyDevice>;
