import { heavy } from "./heavy";

/** Runs beside the page, so reading a workbook or making a file never freezes the screen. */
type Call = { id: number; name: keyof typeof heavy; args: unknown[] };
self.addEventListener("message", async ({ data }: MessageEvent<Call>) => {
  try {
    const work = heavy[data.name] as (...args: unknown[]) => unknown;
    self.postMessage({ id: data.id, value: await work(...data.args) });
  } catch (error) {
    const { name, message } = error as Error;
    self.postMessage({ id: data.id, error: { name, message, shown: isShown(error) } });
  }
});
/** Only messages written for people are shown. */
const isShown = (error: unknown) => (error as { kind?: string }).kind === "shown";
