"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="max-w-lg space-y-4 pt-10">
      <h1 className="text-2xl font-bold text-navy-800">This page could not load</h1>
      <p>Your data is safe. Try again, and tell your Super Admin if it keeps happening.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
