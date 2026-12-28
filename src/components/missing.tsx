import { PageHeader } from "./ui/card";

export function Missing() {
  return (
    <>
      <PageHeader title="This page could not be found" />
      <p>The address may be wrong, or the record is no longer there.</p>
    </>
  );
}
