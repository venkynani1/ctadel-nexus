"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { name: "Users", href: "/administration" },
  { name: "Role permissions", href: "/administration/roles" },
  { name: "AI provider", href: "/administration/ai" },
  { name: "Audit log", href: "/administration/audit" },
];

export function AdminTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Administration" className="mb-5 flex gap-1 relative overflow-x-auto">
      {TABS.map((tab) => {
        const active =
          tab.href === "/administration"
            ? pathname === tab.href || pathname.startsWith("/administration/users")
            : pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-4 py-2 font-bold whitespace-nowrap",
              active ? "bg-navy-800 text-white" : "text-navy-800 hover:bg-tint-100",
            )}
          >
            {tab.name}
          </Link>
        );
      })}
    </nav>
  );
}
