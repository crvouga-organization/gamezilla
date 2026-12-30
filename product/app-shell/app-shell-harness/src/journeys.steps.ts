// @io-wall-ok filesystem dynamic

import { hostLimit } from '@platform/gherkin-shared/failure';
import {
  type StepDefinition,
  stepDefinitions,
  stepsFor,
} from '@platform/gherkin-shared/registry';
import { Handles } from '@product/test-ids-shared/handles';
import {
  bundledRegistrations,
  ownedRegistrations,
} from '@product/test-world-harness/owned-registrations';
import {
  expectAvatarSeed,
  expectNoSearchResults,
  expectSignInOffered,
  saveAvatar,
  searchPeople,
  signOut,
} from './account-gestures';
import {
  appBooted,
  expectGoogleHandOff,
  startGoogleSignIn,
} from './anonymous-gestures';
import { expectOfferPrices, viewSubscriptionOffer } from './billing-gestures';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import { hostDeferringStop, stopHostedSpace } from './journey-space';
import type { JourneyBrowser, JourneyWorld } from './journey-types';
import { playProductRoute } from './product-journey-driver';
import {
  expectNextPuzzleReady,
  solveChessPuzzle,
  solveChessPuzzleByHint,
} from './puzzle-gestures';
import {
  expectGamesOffered,
  expectInSpace,
  expectPuzzlePlayable,
  expectSpaceEnded,
  joinFromLink,
  startChessPuzzle,
} from './space-gestures';

const { Given, When, Then, Step } = stepsFor<JourneyWorld>();

async function journeyRegistrations() {
  if (typeof Bun === 'undefined')
    return bundledRegistrations(
      'journey',
      import.meta.glob('./*-journey.steps.ts')
    );
  const journeyModules = new Bun.Glob('*-journey.steps.ts').scanSync(
    import.meta.dir
  );
  const files = await ownedRegistrations(
    'journey',
    import.meta.dir,
    journeyModules
  );
  return files.map((file) => ({ file, load: () => import(`./${file}`) }));
}

export function validateJourneySteps(
  file: string,
  prior: number,
  steps: readonly Pick<StepDefinition, 'text' | 'location' | 'body'>[]
) {
  const cached = prior === steps.length;
  const registrations = cached
    ? steps.filter((step) =>
        step.location.replaceAll('\\', '/').includes('/' + file + ':')
      )
    : steps.slice(prior);
  if (!registrations.length)
    throw new Error(file + ' registered no journey steps');
  const seen = new Set(
    cached ? [] : steps.slice(0, prior).map((step) => step.text)
  );
  for (const step of registrations) {
    if (
      typeof step.text !== 'string' ||
      !step.text.trim() ||
      typeof step.body !== 'function'
    )
      throw new Error(file + ' registered a malformed step');
    if (seen.has(step.text))
      throw new Error(file + ' registered duplicate step ' + step.text);
    seen.add(step.text);
  }
}

for (const { file, load } of await journeyRegistrations()) {
  const prior = stepDefinitions().length;
  await load();
  validateJourneySteps(file, prior, stepDefinitions());
}

function avatarSeed(w: JourneyWorld): string {
  return `synthetic-${w.journey.runId}`;
}

function providerNavigation(w: JourneyWorld): JourneyBrowser {
  const navigation = w.journey.browser ?? w.journey.providerNavigation;
  if (!navigation) throw hostLimit('No provider navigation is observable');
  return navigation;
}

Step('a person opens the app on a fresh device', async (w) => {
  await w.journey.open('anonymous');
});

Given('a person is signed in on a fresh device', async (w) => {
  await w.journey.open('signed-in');
});

Then('the app gets past its opening screen onto the tabs', async (w) => {
  await w.journey.act('appBooted', appBooted);
});

When('they start signing in with Google', async (w) => {
  providerNavigation(w);
  await w.journey.act('startGoogleSignIn', startGoogleSignIn);
});

Then(
  'Google is asked to sign them in and send them back to the app',
  async (w) => {
    await expectGoogleHandOff(providerNavigation(w));
  }
);

When('they sign out of their account', async (w) => {
  await w.journey.act('signOut', signOut);
});

Then('their account offers to sign in again', async (w) => {
  await w.journey.act('expectSignInOffered', expectSignInOffered);
});

When('they host a space', async (w) => {
  await hostDeferringStop(w);
});

Given('they are hosting a space', async (w) => {
  await hostDeferringStop(w);
});

Then('the space offers games to play', async (w) => {
  await w.journey.act('expectGamesOffered', expectGamesOffered);
});

When('they stop the space', async (w) => {
  await stopHostedSpace(w);
});

Given('a person is hosting a space', async (w) => {
  await hostDeferringStop(w);
});

Given('a person has stopped the space', async (w) => {
  await hostDeferringStop(w);
  await stopHostedSpace(w);
});

When('a guest joins the space from the link', async (w) => {
  const link = await w.journey.spaceLink();
  await w.journey.openGuest(link);
  await w.journey.actAsGuest('joinFromLink', joinFromLink);
});

Then('the guest is in the space', async (w) => {
  await w.journey.actAsGuest('expectInSpace', expectInSpace);
});

Then('the guest is told the space has stopped', async (w) => {
  await w.journey.actAsGuest('expectSpaceEnded', expectSpaceEnded);
});

Given('the app has been opened on a fresh device', async (w) => {
  await w.journey.open('anonymous');
});

Given('the device is offline', async (w) => {
  await w.journey.offline();
});

When('the connection returns and they reopen the app', async (w) => {
  await w.journey.online();
  await w.journey.reopen();
});

Then('the space shows it has stopped', async (w) => {
  await w.journey.act('expectSpaceEnded', expectSpaceEnded);
});

When('they start a chess puzzle in the space', async (w) => {
  await w.journey.act('startChessPuzzle', startChessPuzzle);
});

Given('they have started a chess puzzle in the space', async (w) => {
  await w.journey.act('startChessPuzzle', startChessPuzzle);
});

When('they solve the puzzle', async (w) => {
  await w.journey.act(
    'solveChessPuzzle',
    w.journey.showsPuzzleAnswers ? solveChessPuzzle : solveChessPuzzleByHint
  );
});

Then('the next puzzle is ready to play', async (w) => {
  await w.journey.act('expectNextPuzzleReady', expectNextPuzzleReady);
});

Then('a puzzle board is laid out and ready to play', async (w) => {
  await w.journey.act('expectPuzzlePlayable', expectPuzzlePlayable);
});

When('they save a new avatar', async (w) => {
  await w.journey.act('saveAvatar', saveAvatar(avatarSeed(w)));
});

Then('editing their avatar again shows the new one', async (w) => {
  await w.journey.act('expectAvatarSeed', expectAvatarSeed(avatarSeed(w)));
});

When('they search for people with a name nobody has', async (w) => {
  await w.journey.act(
    'searchPeople',
    searchPeople(`zz-nobody-${w.journey.runId}`)
  );
});

Then('the search finishes with no results', async (w) => {
  await w.journey.act('expectNoSearchResults', expectNoSearchResults);
});

When('they look at the subscription offer', async (w) => {
  await w.journey.act('viewSubscriptionOffer', viewSubscriptionOffer);
});

Then(
  'the optional subscription shows monthly and yearly prices and explains that play is free without ads',
  async (w) => {
    await w.journey.act('expectOfferPrices', expectOfferPrices);
  }
);

When('a guest follows its stopped link and returns to Spaces', async (w) => {
  const link = await w.journey.spaceLink();
  await playProductRoute(w, 'A stopped space link cannot restart its game', {
    events: {
      'Opens a stopped space link': () => w.journey.openGuest(link),
      'Returns to Spaces': () =>
        w.journey.actAsGuest('leave the ended space', (ui) =>
          tap(ui, Handles.spaceStoppedBack)
        ),
    },
    observations: {
      'Spaces: Stopped space': () =>
        w.journey.actAsGuest('stopped space cannot be joined', async (ui) => {
          await expectSpaceEnded(ui);
          await ui
            .get(Handles.spaceJoin)
            .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
        }),
      'Spaces: Lobby': () =>
        w.journey.actAsGuest('back in Spaces', (ui) =>
          expectVisible(ui, Handles.spaceStart)
        ),
    },
  });
});
Then(
  'the guest is offered a new space and the stopped game stays closed',
  async (w) => {
    await w.journey.actAsGuest(
      'new space offered outside any game',
      async (ui) => {
        await expectVisible(ui, Handles.spaceStart);
        await ui
          .get(Handles.spaceClose)
          .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
        await ui
          .get(Handles.spaceStopped)
          .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
      }
    );
  }
);
