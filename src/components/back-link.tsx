import { Link } from "@/client/router";

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <p className="mb-3">
      <Link href={href} className="text-blue-600 hover:underline">
        ← {children}
      </Link>
    </p>
  );
}
