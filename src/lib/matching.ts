const STOP = new Set(
  (
    "a an and or the of for to in on with by from at as is training course courses program programme " +
    "workshop session sessions batch basics basic introduction intro advanced advance fundamentals " +
    "foundation level using hands day days level1 level2 level3 masterclass bootcamp"
  ).split(" "),
);

/** Meaningful words of a title. Keeps C#, C++, .NET and similar names whole. */
export function keywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/\.?[a-z0-9][a-z0-9+#.]*/g) ?? [];
  return new Set(
    words
      .map((w) => w.replace(/\.+$/, ""))
      .filter((w) => (w.length > 1 || w === "c" || w === "r") && !STOP.has(w)),
  );
}
