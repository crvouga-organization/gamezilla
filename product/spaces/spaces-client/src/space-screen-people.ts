import type {
  SpacePresencePerson,
  SpacePerson as SpaceShellPerson,
} from '@product/space-ui-client/visit';

type SpaceScreenFace = {
  readonly id: string;
  readonly name: string | null;
  readonly dinosaur?: SpaceShellPerson['dinosaur'];
  readonly svg: string | undefined;
};

export type SpaceScreenPeopleInput = {
  readonly faces: readonly SpaceScreenFace[];
  readonly hostId: string | null;
  readonly myId: string;
  readonly idle: ReadonlySet<string>;
};

export type SpaceScreenPresenceInput = {
  readonly faces: readonly Pick<SpaceScreenFace, 'id' | 'name'>[];
  readonly hostId: string | null;
  readonly myId: string;
  readonly idle: ReadonlySet<string>;
};

export function spaceScreenPresence(
  input: SpaceScreenPresenceInput
): readonly SpacePresencePerson[] {
  const people = input.faces.map(
    (face): SpacePresencePerson => ({
      id: face.id,
      name: face.name ?? '',
      you: face.id === input.myId,
      host: face.id === input.hostId,
      active: !input.idle.has(face.id),
    })
  );
  return [
    ...people.filter((person) => person.host === true),
    ...people.filter((person) => person.host !== true),
  ];
}

export function spaceScreenPeople(
  input: SpaceScreenPeopleInput
): readonly SpaceShellPerson[] {
  const people = input.faces.map((face): SpaceShellPerson => {
    const name = face.name ?? '';
    return {
      id: face.id,
      kind: 'person',
      name,
      you: face.id === input.myId,
      host: face.id === input.hostId,
      status: input.idle.has(face.id) ? 'away' : undefined,
      svg: face.svg,
      dinosaur: face.dinosaur,
    };
  });
  return [
    ...people.filter((person) => person.host === true),
    ...people.filter((person) => person.host !== true),
  ];
}
