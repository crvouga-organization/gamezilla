export type Expected = 'accepted' | 'refused' | 'either';

export type DrawTalk = {
  readonly from: string | null;
  readonly agreed: readonly string[];
  readonly declined: ReadonlyMap<string, Expected>;
};

export type DrawWord = 'offer' | 'agree' | 'reject';

export type DrawSpeaker = {
  readonly person: string;
  readonly seated: boolean;
};

export const NO_DRAW_TALK: DrawTalk = {
  from: null,
  agreed: [],
  declined: new Map(),
};

export function expectedAnswerTo(
  { from, agreed, declined }: DrawTalk,
  { person, seated }: DrawSpeaker,
  word: DrawWord
): Expected {
  if (!seated) return 'refused';
  if (word === 'offer')
    return declined.get(person) ?? (from === null ? 'accepted' : 'either');
  if (from === null || from === person) return 'refused';
  return agreed.includes(person) ? 'either' : 'accepted';
}

export function talkedAboutDraw(
  talk: DrawTalk,
  person: string,
  word: DrawWord
): DrawTalk {
  if (word === 'offer') return { ...talk, from: person, agreed: [person] };
  if (word === 'agree') return { ...talk, agreed: [...talk.agreed, person] };
  return {
    from: null,
    agreed: [],
    declined:
      talk.from === null
        ? talk.declined
        : new Map([...talk.declined, [talk.from, 'refused']]),
  };
}

export function drawTalkAfterMove(
  { declined }: DrawTalk,
  mover: string | null
): DrawTalk {
  return {
    from: null,
    agreed: [],
    declined: new Map(
      [...declined].flatMap(([person, expected]) =>
        person === mover
          ? []
          : [[person, mover === null ? 'either' : expected] as const]
      )
    ),
  };
}
