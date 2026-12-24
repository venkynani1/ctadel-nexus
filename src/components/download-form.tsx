"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Message, useHydrated } from "./ui/form";

const nameIn = (response: Response) =>
  decodeURIComponent(
    /filename\*=UTF-8''([^;]+)/.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
      "file",
  );

/** Fields and one button for each kind of file. The file is made on the server and saved here. */
export function DownloadForm({
  url,
  files,
  className,
  children,
}: {
  url: string;
  files: { format: string; label: string }[];
  className?: string;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = useHydrated();

  async function make(form: HTMLFormElement, format: string) {
    const body = new FormData(form);
    body.set("format", format);
    setBusy(format);
    setError(null);
    try {
      const response = await fetch(url, { method: "POST", body, redirect: "error" });
      if (!response.ok) return setError(await response.text());
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = nameIn(response);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch {
      setError("The file could not be made. Check your connection and try again.");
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
        make(event.currentTarget, button?.value || files[0].format);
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
