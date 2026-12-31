import { type Context, createContext, useContext } from 'solid-js';

export type Slot<Offer> = {
  readonly Slot: Context<Offer>;
  readonly useOffer: () => Offer;
};

export function createSlot<Offer>(whileNobodyOffers: Offer): Slot<Offer> {
  const Slot = createContext<Offer>(whileNobodyOffers);
  return { Slot, useOffer: () => useContext(Slot) };
}
