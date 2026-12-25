import { expect, test } from 'bun:test';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  SpaceOffer,
  SpaceOfferProvider,
} from '@product/spaces-client/space-offer-context';
import { render } from '@solidjs/testing-library';

test('a supplied offer shows at the top of the space', () => {
  const Offer = () => <Observation testId="offer">offer</Observation>;
  const { container } = render(() => (
    <SpaceOfferProvider offer={Offer}>
      <SpaceOffer />
    </SpaceOfferProvider>
  ));
  expect(container.querySelector('[data-testid="offer"]')).not.toBeNull();
});

test('without one, the space shows nothing there', () => {
  const { container } = render(() => <SpaceOffer />);
  expect(container.innerHTML).toBe('');
});
