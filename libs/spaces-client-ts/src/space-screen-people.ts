import type { SpacePerson as SpaceShellPerson } from '@pkgs/space-ui-client-ts/visit';

export type SpaceScreenFace = {
  readonly id: string;
  readonly deviceCount?: number;
  readonly name: string | null;
  readonly svg: string | undefined;
};

export type SpaceScreenPeopleInput = {
  readonly faces: readonly SpaceScreenFace[];
  readonly hostId: string | null;
  readonly myId: string;
  readonly idle: ReadonlySet<string>;
};

export function spaceScreenPeople(
  input: SpaceScreenPeopleInput
): readonly SpaceShellPerson[] {
  const people = input.faces.map((face): SpaceShellPerson => {
    const name = face.name ?? '';
    return {
      id: face.id,
      deviceCount: face.deviceCount ?? 1,
      kind: 'person',
      name,
      you: face.id === input.myId,
      host: face.id === input.hostId,
      status: input.idle.has(face.id) ? 'away' : undefined,
      svg: face.svg,
    };
  });
  return [
    ...people.filter((person) => person.host === true),
    ...people.filter((person) => person.host !== true),
  ];
}
