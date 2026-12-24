export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse space-y-5 pt-2">
      <div className="h-9 w-64 rounded bg-line" />
      <div className="h-28 rounded-xl bg-line/70" />
      <div className="h-64 rounded-xl bg-line/70" />
    </div>
  );
}
