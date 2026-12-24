"use client";

import {
  ChartColumn,
  ClipboardCheck,
  Database,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquareText,
  Plug,
  Settings,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOut } from "@/app/login/actions";
import { cn } from "@/lib/utils";

const ICONS = {
  dashboard: LayoutDashboard,
  vendor_enquiry: Mail,
  vendors: Users,
  trainer_evaluation: ClipboardCheck,
  training_feedback: MessageSquareText,
  training_reports: ChartColumn,
  master_data: Database,
  integrations: Plug,
  documents: FolderOpen,
  administration: ShieldCheck,
  settings: Settings,
};

export type NavItem = { key: keyof typeof ICONS; name: string; href: string; phase?: number };

export function Sidebar({ items, name, role }: { items: NavItem[]; name: string; role: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <div className="bg-navy-950 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
      <div className="flex items-center justify-between px-5 py-4">
        <Link href="/dashboard" className="block rounded">
          <span className="block text-xl font-bold">CTaDel NEXUS</span>
          <span className="block text-sm text-tint-100">Training &amp; Vendor Operations</span>
        </Link>
        <button
          type="button"
          className="cursor-pointer rounded p-2 lg:hidden"
          aria-expanded={open}
          aria-controls="main-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
        >
          {open ? <X className="size-6" /> : <Menu className="size-6" />}
        </button>
      </div>
      <div
        id="main-nav"
        className={cn("min-h-0 flex-1 flex-col lg:flex", open ? "flex" : "hidden")}
      >
        <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <ul className="space-y-0.5">
            {items.map(({ key, name: label, href, phase }) => {
              const Icon = ICONS[key] ?? FileText;
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={key}>
                  <Link
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 transition-colors",
                      active
                        ? "bg-white font-bold text-navy-950"
                        : "text-tint-100 hover:bg-white/10",
                    )}
                  >
                    <Icon className="size-4.5 shrink-0" aria-hidden />
                    <span className="flex-1">{label}</span>
                    {phase && (
                      <span className={cn("text-sm", active ? "text-muted" : "text-tint-100/70")}>
                        Phase {phase}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="flex items-center justify-between gap-2 border-t border-white/15 px-5 py-4">
          <div className="min-w-0">
            <p className="truncate font-bold">{name}</p>
            <p className="text-sm text-tint-100">{role}</p>
          </div>
          <form action={signOut}>
            <button
              type="submit"
              aria-label="Sign out"
              title="Sign out"
              className="cursor-pointer rounded p-2 text-tint-100 hover:bg-white/10"
            >
              <LogOut className="size-5" aria-hidden />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
