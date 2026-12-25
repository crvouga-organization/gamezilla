import {
  type ContentRules,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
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

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function generateRandomUsername(
  rules: ContentRules,
  seed: number | string
): string {
  const rng = createSeededRng(String(seed));
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = `${capitalized(rng.pick(adjectives))}${capitalized(rng.pick(animals))}${100 + rng.int(900)}`;
    if (validateUsername(candidate, rules) === null) return candidate;
  }
  throw new MutationError('USERNAME_BLOCKED', 'No allowed username was found.');
}
