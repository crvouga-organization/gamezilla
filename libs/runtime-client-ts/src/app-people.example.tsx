export type ExamplePerson = { readonly id: string; readonly username: string };

function person(suffix: string, username: string): ExamplePerson {
  return { id: `5a1e0000-0000-4000-8000-0000000000${suffix}`, username };
}

export const AVERY = person('01', 'avery');
export const JORDAN = person('02', 'jordan_plays');
export const MORGAN = person('03', 'morgan');
export const ROBIN = person('04', 'robin_42');
export const SAM = person('05', 'sam');
export const CASEY = person('09', 'casey');
export const EVERYONE = [AVERY, JORDAN, MORGAN, ROBIN, SAM, CASEY] as const;
