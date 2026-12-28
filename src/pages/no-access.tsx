import { PageHeader } from "@/components/ui/card";

export const title = "No access";

export default function NoAccess() {
  return (
    <>
      <PageHeader title="You do not have access" />
      <p>
        Your role does not include this page. A Super Admin can change that under Administration.
      </p>
    </>
  );
}
