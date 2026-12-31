type Life = Readonly<Record<never, never>>;

function lives() {
  const begun: Life[] = [];
  return {
    begin(): () => void {
      const life: Life = {};
      begun.push(life);
      return () => {
        const at = begun.indexOf(life);
        if (at >= 0) begun.splice(at, 1);
      };
    },
    per<T>(make: () => T): () => T {
      const usual = make();
      const others = new WeakMap<Life, { readonly value: T }>();
      return () => {
        const life = begun.at(-1);
        if (life === undefined) return usual;
        const known = others.get(life);
        if (known !== undefined) return known.value;
        const value = make();
        others.set(life, { value });
        return value;
      };
    },
  };
}

const starts = lives();
const installs = lives();

export const startAfresh: () => () => void = starts.begin;

export const perStart: <T>(make: () => T) => () => T = starts.per;

export function installAfresh(): () => void {
  const leaveInstall = installs.begin();
  const leaveStart = startAfresh();
  return () => {
    leaveStart();
    leaveInstall();
  };
}

export const perInstall: <T>(make: () => T) => () => T = installs.per;
