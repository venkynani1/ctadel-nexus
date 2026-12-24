export type Account = { id: string; name: string; trainings: number };

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Letters to add, drop or change to turn one word into the other, counted up to 2.
 * The same letters in another order count as one. */
function typos(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  if (a[0] === b[0] && [...a].sort().join("") === [...b].sort().join("")) return 1;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  if (x === y) return 0;
  if (x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1)) return 1;
  return 2;
}

/** Pairs that are probably one account. A person decides; nothing is joined by itself. */
export function similarAccounts(accounts: Account[]) {
  const keyed = accounts.map((a) => ({
    a,
    joined: words(a.name).join(""),
    sorted: words(a.name).sort().join(" "),
  }));
  return keyed.flatMap((x, i) =>
    keyed.slice(i + 1).flatMap((y) => {
      const same =
        x.joined === y.joined ||
        x.sorted === y.sorted ||
        (Math.min(x.joined.length, y.joined.length) >= 5 && typos(x.joined, y.joined) < 2);
      if (!same) return [];
      const [keep, join] = x.a.trainings >= y.a.trainings ? [x.a, y.a] : [y.a, x.a];
      return [{ keep, join }];
    }),
  );
}
