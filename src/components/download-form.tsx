import { useState } from "react";
import { save, type MadeFile } from "@/client/files";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Message, useHydrated } from "./ui/form";

/** Fields and one button for each kind of file. The file is made in this browser and saved. */
export function DownloadForm({
  make,
  files,
  className,
  children,
}: {
  make: (form: Record<string, unknown>) => Promise<MadeFile>;
  files: { format: string; label: string }[];
  className?: string;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = useHydrated();

  async function start(form: HTMLFormElement, format: string) {
    const values = { ...Object.fromEntries(new FormData(form)), format };
    setBusy(format);
    setError(null);
    try {
      save(await make(values));
    } catch (cause) {
      setError((cause as Error).message || "The file could not be made. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <form
      method="post"
      className={cn("space-y-4", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        start(event.currentTarget, button?.value || files[0].format);
      }}
    >
      {children}
      {error && <Message state={{ error }} />}
      <div className="flex flex-wrap gap-2">
        {files.map(({ format, label }, i) => (
          <Button
            key={format}
            type="submit"
            value={format}
            variant={i ? "outline" : "primary"}
            disabled={!ready || busy !== null}
          >
            {busy === format ? "Making the file…" : label}
          </Button>
        ))}
      </div>
    </form>
  );
}
