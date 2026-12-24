import Link from "next/link";

export function BackLink({
  href = "/integrations",
  children = "Integrations",
}: {
  href?: string;
  children?: React.ReactNode;
}) {
  return (
    <p className="mb-3">
      <Link href={href} className="text-blue-600 hover:underline">
        ← {children}
      </Link>
    </p>
  );
}
