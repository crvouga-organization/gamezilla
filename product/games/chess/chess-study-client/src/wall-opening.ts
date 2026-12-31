// @io-wall-ok network
import { openingLookup } from './opening-lookup';

export const loadOpening = openingLookup((path, init) => fetch(path, init));
