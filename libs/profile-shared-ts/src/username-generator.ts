import {
  type ContentRules,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import { uniqueNamesGenerator } from 'unique-names-generator';
import { validateUsername } from './username';

const adjectives = `agile amber arctic artistic autumn azure bold brave breezy
bright brilliant calm cheerful clever cloudy coastal coral cosmic creative
curious dancing daring eager emerald epic fair fancy fast fearless friendly
gentle golden graceful grand happy helpful inventive jade joyful keen kind
lively lucky lunar magical merry mighty mint misty nimble noble patient
peaceful playful quick quiet radiant rainbow ruby sandy shining silver
skillful snowy solar sparkling spring steady stellar sunny swift thoughtful
tropical trusty vivid warm wise witty wonderful zippy`.split(/\s+/);

const animals = `albatross alpaca antelope armadillo badger bear bee beetle
bison bobcat butterfly camel capybara cardinal caribou cat chameleon cheetah
chinchilla chipmunk crane damselfly deer dolphin dove dragon dragonfly duck
eagle egret elephant elk falcon ferret finch firefly flamingo fox frog
gecko giraffe goldfish hamster hare hawk hedgehog heron hummingbird iguana
impala jaguar kangaroo kingfisher kiwi koala ladybug lark lemur leopard lion
llama lynx macaw manatee marmot meerkat moose narwhal newt nightingale ocelot
octopus orca otter owl panda panther parrot pelican penguin pony puffin puma
quokka rabbit raven reindeer robin seahorse seal snowbird sparrow squirrel
starfish swan tiger tortoise toucan turtle unicorn wallaby wolf wombat wren
zebra`.split(/\s+/);

const numbers = Array.from({ length: 900 }, (_, i) => String(100 + i));

const MAX_GENERATOR_ATTEMPTS = 8;

function generateOnce(seed: number | string | undefined): string {
  return uniqueNamesGenerator({
    dictionaries: [adjectives, animals, numbers],
    length: 3,
    separator: '',
    style: 'capital',
    ...(seed === undefined
      ? {}
      : { seed: 1 + createSeededRng(String(seed)).int(0xffffffff) }),
  });
}

export function generateRandomUsername(
  rules: ContentRules,
  seed?: number | string
): string {
  for (let attempt = 0; attempt < MAX_GENERATOR_ATTEMPTS; attempt += 1) {
    const candidate = generateOnce(
      attempt === 0 || seed === undefined
        ? seed
        : `${String(seed)}:${String(attempt)}`
    );
    if (validateUsername(candidate, rules) === null) return candidate;
  }
  throw new MutationError('USERNAME_BLOCKED', 'No allowed username was found.');
}
