import type { Answers } from "@/lib/microsoft/forms";

/** One response as it was given. */
export function ResponseAnswers({ a }: { a: Answers }) {
  const score = (v: number | null) => v ?? "–";
  return (
    <div className="min-w-0">
      <p>
        Administration {score(a.admin)}, material {score(a.material)}, trainer {score(a.trainer)}
        {a.overall !== null && `, overall ${a.overall}`}
      </p>
      {a.unreadable.length > 0 && (
        <p className="text-warn">Not a score from 0 to 5: {a.unreadable.join("; ")}</p>
      )}
      {a.comments.map((c, i) => (
        <p key={i} className="break-words whitespace-pre-line text-muted">
          “{c}”
        </p>
      ))}
    </div>
  );
}
