"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { LookupResult } from "@/lib/ai/lookups";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Message, useHydrated } from "./ui/form";
import { inputClass } from "./ui/form-styles";

type Turn = { question: string; answer: string; results: LookupResult[] };
type Ask = (value: {
  question: string;
  history: { question: string; answer: string }[];
}) => Promise<{ error: string } | { answer: string; results: LookupResult[] }>;

export function AssistantChat({ ask, examples }: { ask: Ask; examples: string[] }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [, start] = useTransition();
  const hydrated = useHydrated();
  const latest = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (turns.length) latest.current?.scrollIntoView({ block: "start" });
  }, [turns.length]);

  const send = (question: string) => {
    if (!question.trim() || waiting) return;
    setError(undefined);
    setWaiting(question);
    start(async () => {
      const history = turns
        .slice(-4)
        .map((t) => ({ question: t.question, answer: t.answer.slice(0, 4000) }));
      const reply = await ask({ question, history }).catch(() => ({
        error: "The connection was lost. Try again.",
      }));
      setWaiting(null);
      if ("error" in reply) return setError(reply.error);
      setTurns((all) => [...all, { question, ...reply }]);
      setText("");
    });
  };

  return (
    <div className="space-y-5">
      {turns.length > 0 && (
        <ol className="space-y-5">
          {turns.map((t, i) => (
            <li key={i} ref={i === turns.length - 1 ? latest : null} className="scroll-mt-5">
              <Card className="space-y-4">
                <h2 className="text-lg font-bold break-words text-navy-800">{t.question}</h2>
                <p className="max-w-prose break-words whitespace-pre-line">{t.answer}</p>
                {t.results.map((r, n) => (
                  <Records key={n} result={r} />
                ))}
              </Card>
            </li>
          ))}
        </ol>
      )}
      <Card>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <label className="block">
            <span className="mb-1 block font-bold text-navy-800">
              {turns.length ? "Ask something else" : "Your question"}
            </span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(text);
                }
              }}
              rows={2}
              maxLength={1000}
              disabled={!hydrated}
              className={cn(inputClass, "h-auto py-2")}
            />
          </label>
          <Message state={error ? { error } : undefined} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!hydrated || waiting !== null}>
              Ask
            </Button>
            {turns.length > 0 && !waiting && (
              <Button type="button" variant="outline" onClick={() => setTurns([])}>
                Start over
              </Button>
            )}
            <span role="status" className="text-muted">
              {waiting && "Looking through the records. This can take up to a minute."}
            </span>
          </div>
        </form>
        {turns.length === 0 && examples.length > 0 && (
          <ul className="mt-5 space-y-1 border-t border-line pt-4">
            {examples.map((e) => (
              <li key={e}>
                <button
                  type="button"
                  disabled={!hydrated || waiting !== null}
                  onClick={() => {
                    setText(e);
                    send(e);
                  }}
                  className="cursor-pointer text-left text-blue-600 hover:underline disabled:text-muted"
                >
                  {e}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-sm text-muted">
        Answers use only records you may see. Check important figures in the tables. The
        conversation is not saved.
      </p>
    </div>
  );
}

/** The records come straight from the database, so an answer can be checked against them. */
function Records({ result: r }: { result: LookupResult }) {
  return (
    <details>
      <summary className="cursor-pointer font-bold text-blue-600">
        {r.title}: {r.total} {r.total === 1 ? "row" : "rows"}
      </summary>
      {r.total > r.rows.length && (
        <p className="mt-2 text-muted">The first {r.rows.length} are listed.</p>
      )}
      {r.notes.map((n) => (
        <p key={n} className="mt-2 text-muted">
          {n}
        </p>
      ))}
      {r.rows.length > 0 && (
        <div className="mt-3 relative max-h-96 overflow-auto">
          <table className="w-full min-w-2xl text-left text-sm">
            <thead className="sticky top-0 bg-white">
              <tr>
                {r.columns.map((c) => (
                  <th key={c} className="border-b border-line py-2 pr-4">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.rows.map((row, i) => (
                <tr key={i} className="border-b border-line align-top">
                  {row.map((c, n) => (
                    <td key={n} className="py-2 pr-4">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
