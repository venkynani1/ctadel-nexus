import Image from "next/image";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { can, requireUser } from "@/lib/auth";
import { MODULES } from "@/lib/modules";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const items: NavItem[] = MODULES.filter((m) => can(user, m.area, "view")).map((m) => ({
    key: m.area as NavItem["key"],
    name: m.name,
    href: m.href,
    phase: m.phase,
  }));
  // Everyone can reach their own account.
  items.push({ key: "settings", name: "Settings", href: "/settings" });
  return (
    <div className="min-h-screen lg:flex">
      <Sidebar items={items} name={user.fullName} role={user.roleName} />
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="relative mx-auto w-full max-w-7xl flex-1 px-5 py-6 lg:px-10">
          <Image
            src="/ctadel-logo.png"
            alt="Hexaware Hexavarsity CTaDel"
            width={120}
            height={62}
            className="absolute top-4 right-10 hidden md:block"
          />
          {children}
        </main>
        <footer className="px-5 py-4 text-sm text-muted lg:px-10">Hexaware · Hexavarsity</footer>
      </div>
    </div>
  );
}
