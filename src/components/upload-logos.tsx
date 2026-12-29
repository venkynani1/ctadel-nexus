import { useRef, useState } from "react";
import { safely } from "@/client/api";
import { readLogoFiles, saveLogos } from "@/client/files";
import { matchLogos } from "@/lib/logo-files";
import { Button } from "./ui/button";
import { Card, CardTitle } from "./ui/card";
import { Message } from "./ui/form";
import type { FormState } from "@/lib/utils";

type Account = { id: string; name: string; spellings: string[] };
const count = (n: number) => `${n} ${n === 1 ? "logo" : "logos"}`;

/** Adds the logos of many accounts together. The files are named after the accounts, and nothing is
 * saved before the person has seen which picture goes to which account. */
export function UploadLogos({
  accounts,
  withLogo,
}: {
  accounts: Account[];
  withLogo: Set<string>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ReturnType<typeof matchLogos> | null>(null);
  const [chosen, setChosen] = useState(new Set<string>());
  const [progress, setProgress] = useState<number | null>(null);
  const [state, setState] = useState<FormState>();
  const busy = progress !== null;

  async function open(files: File[]) {
    setPreview(null);
    setState(
      await safely(async () => {
        const found = await readLogoFiles(files).catch((error: Error) => {
          throw new Error(
            "code" in error ? "This zip file could not be read. Make it again." : error.message,
          );
        });
        if (!found.length) return { error: "There are no PNG or JPEG pictures in this file." };
        const result = matchLogos(found, accounts);
        setPreview(result);
        // A logo that is there already is replaced only when somebody asks for it.
        setChosen(
          new Set(result.matched.map((m) => m.account.id).filter((id) => !withLogo.has(id))),
        );
      }),
    );
  }
  async function saveAll() {
    const logos = preview!.matched.filter((m) => chosen.has(m.account.id));
    let saved = 0;
    setState(undefined);
    setProgress(0);
    const result = await saveLogos(
      logos.map((m) => ({ id: m.account.id, data: m.file.data })),
      () => setProgress(++saved),
    );
    setProgress(null);
    if (saved === logos.length) {
      setPreview(null);
      setState({ success: `${count(saved)} saved. New presentations use them.` });
    } else
      setState({
        error: `${count(saved)} saved, ${logos.length - saved} not saved. ${result?.error ?? ""}`,
      });
  }

  return (
    <Card className="mb-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <CardTitle>Add several logos</CardTitle>
          <p className="mt-1 text-muted">
            Choose one zip file or many PNG or JPEG pictures, each named after its account, such as
            Air Canada.png.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          Choose files
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          accept=".zip,.png,.jpg,.jpeg"
          aria-label="Logo files"
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            // The same files can be chosen again.
            e.target.value = "";
            if (files.length) void open(files);
          }}
        />
      </div>
      {preview && preview.matched.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {preview.matched.map(({ account, url }) => (
            <li key={account.id}>
              <label className="flex h-full cursor-pointer items-center gap-3 rounded-lg border border-line p-3">
                <input
                  type="checkbox"
                  className="size-4 shrink-0"
                  disabled={busy}
                  checked={chosen.has(account.id)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(account.id);
                    else next.delete(account.id);
                    setChosen(next);
                  }}
                />
                <img src={url} alt="" className="h-10 w-24 shrink-0 object-contain" />
                <span className="min-w-0 break-words">
                  {account.name}
                  {withLogo.has(account.id) && !busy && (
                    <span className="block text-sm text-muted">
                      Has a logo. Tick to replace it.
                    </span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {preview && preview.skipped.length > 0 && (
        <div className="rounded-lg bg-tint-50 px-3 py-2">
          <p className="font-bold">Not used</p>
          <ul className="text-sm break-words">
            {preview.skipped.map((s, i) => (
              <li key={i}>
                {s.name}: {s.why}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Message state={state} />
      {preview && preview.matched.length > 0 && (
        <div className="flex flex-wrap gap-3">
          <Button type="button" disabled={busy || !chosen.size} onClick={() => void saveAll()}>
            {busy ? `Saving ${progress} of ${chosen.size}…` : `Save ${count(chosen.size)}`}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setPreview(null)}>
            Cancel
          </Button>
        </div>
      )}
    </Card>
  );
}
