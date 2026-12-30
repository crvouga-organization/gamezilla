import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import { useMyAccountId } from '@product/auth-client/use-current-user';
import { OFFER_WELCOME_STORAGE } from '@product/billing-shared/durable-billing-ids';
import {
  type Accessor,
  createContext,
  createMemo,
  untrack,
  useContext,
} from 'solid-js';
import { jsonField } from './json-field';

type Welcomed = { readonly accountId: string };

const NONE: Welcomed = { accountId: '' };

const WELCOMED_CODEC = jsonKvCodec<Welcomed>(
  asKeyword(OFFER_WELCOME_STORAGE.codec),
  (value): value is Welcomed =>
    typeof jsonField(value, 'accountId') === 'string'
);

export type OfferWelcome = {
  readonly welcomed: Accessor<boolean>;
  readonly dismiss: () => void;
};

function createOfferWelcome(): OfferWelcome {
  const accountId = useMyAccountId();
  const [stored, setStored] = createKvState<Welcomed>({
    key: asKeyword(OFFER_WELCOME_STORAGE.seen),
    default: NONE,
    codec: WELCOMED_CODEC,
  });
  const welcomed = createMemo(() => {
    const id = accountId();
    return id !== null && stored().accountId === id;
  });
  return {
    welcomed,
    dismiss: () => {
      const id = untrack(accountId);
      if (id) setStored({ accountId: id });
    },
  };
}

const OfferWelcomeContext = createContext<OfferWelcome | null>(null);

export function useOfferWelcome(): OfferWelcome {
  return useContext(OfferWelcomeContext) ?? createOfferWelcome();
}
