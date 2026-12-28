import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AdminTabs } from "@/components/admin-tabs";
import { AuthShell } from "@/components/auth-shell";
import { Loading } from "@/components/loading";
import { Missing } from "@/components/missing";
import { PasswordForm } from "@/components/password-form";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/card";
import { ActionForm, Field, PasswordField } from "@/components/ui/form";
import { can, MODULES, type CurrentUser } from "@/lib/modules";
import { ApiError, follow, get, whenChanged } from "./api";
import type { PageProps } from "./page";
import { signIn } from "./passwords";
import { forgetReportData } from "./report-data";
import { navigate, useAddress } from "./router";

type View = { default: React.ComponentType<PageProps<never>>; title: string };
type Route = {
  path: RegExp;
  /** The page's data on the server. */
  api: string;
  load: () => Promise<View>;
};
const ID = "([0-9a-fA-F-]{36})";
const route = (path: string, api: string, load: () => Promise<unknown>): Route => ({
  path: new RegExp(`^${path.replace(":id", ID)}/?$`),
  api,
  load: load as Route["load"],
});
const ROUTES = [
  route("/dashboard", "dashboard", () => import("@/pages/dashboard")),
  route("/no-access", "none", () => import("@/pages/no-access")),
  route("/settings", "none", () => import("@/pages/settings")),
  route("/vendor-enquiry", "enquiries", () => import("@/pages/enquiries")),
  route("/vendor-enquiry/new", "enquiry-new", () => import("@/pages/enquiry-new")),
  route("/vendor-enquiry/:id", "enquiry", () => import("@/pages/enquiry")),
  route("/trainer-evaluation", "evaluation", () => import("@/pages/evaluation")),
  route("/training-feedback", "feedback", () => import("@/pages/feedback")),
  route("/training-feedback/new", "feedback-new", () => import("@/pages/feedback-new")),
  route("/training-feedback/:id", "feedback-one", () => import("@/pages/feedback-one")),
  route("/training-reports", "reports", () => import("@/pages/reports")),
  route("/training-reports/settings", "report-settings", () => import("@/pages/report-settings")),
  route("/master-data", "master-data", () => import("@/pages/master-data")),
  route("/master-data/accounts", "accounts", () => import("@/pages/accounts")),
  route("/master-data/accounts/:id", "account", () => import("@/pages/account")),
  route("/master-data/attendance", "attendance", () => import("@/pages/attendance")),
  route("/master-data/attendance/:id", "attendance-list", () => import("@/pages/attendance-list")),
  route("/master-data/:id", "version", () => import("@/pages/version")),
  route("/administration", "users", () => import("@/pages/users")),
  route("/administration/users/:id", "user", () => import("@/pages/user")),
  route("/administration/roles", "roles", () => import("@/pages/roles")),
  route("/administration/ai", "ai", () => import("@/pages/ai")),
  route("/administration/audit", "audit", () => import("@/pages/audit")),
];

const NAME = "CTaDel NEXUS";
const setTitle = (title?: string) => {
  document.title = title ? `${title} | ${NAME}` : NAME;
};

export function App() {
  const address = useAddress();
  const path = address.split("?")[0];
  useEffect(() => {
    if (path === "/") navigate("/dashboard", { replace: true });
  }, [path]);
  if (path === "/") return null;
  if (path === "/login") return <Login />;
  if (path === "/change-password") return <NewPassword />;
  return <Main address={address} />;
}

/** Whoever is signed in, for the two pages that also work without. */
function useMe() {
  const [me, setMe] = useState<CurrentUser | null>();
  useEffect(() => {
    get<{ me: CurrentUser | null }>("page/me").then(
      ({ me }) => setMe(me),
      () => setMe(null),
    );
  }, []);
  return me;
}

function Login() {
  const me = useMe();
  useEffect(() => {
    setTitle("Sign in");
    forgetReportData();
    if (me) navigate(me.mustChangePassword ? "/change-password" : "/dashboard", { replace: true });
  }, [me]);
  return (
    <AuthShell title="Sign in">
      <ActionForm action={signIn} submit="Sign in" pendingLabel="Signing in…">
        <Field label="Email" name="email" type="email" autoComplete="username" required />
        <PasswordField label="Password" name="password" autoComplete="current-password" required />
      </ActionForm>
      <p className="mt-6 text-muted">Need an account or a new password? Ask your Super Admin.</p>
    </AuthShell>
  );
}

function NewPassword() {
  const me = useMe();
  useEffect(() => {
    setTitle("Choose a new password");
    if (me === null) navigate("/login", { replace: true });
    if (me && !me.mustChangePassword) navigate("/settings", { replace: true });
  }, [me]);
  return (
    <AuthShell title="Choose a new password">
      <p className="mb-5 text-muted">Replace the temporary password before you continue.</p>
      <PasswordForm />
    </AuthShell>
  );
}

const views = new Map<Route, React.LazyExoticComponent<View["default"]>>();
const viewOf = (r: Route) => {
  if (!views.has(r)) views.set(r, lazy(r.load));
  return views.get(r)!;
};

type Loaded = {
  route: Route;
  address: string;
  data: Record<string, unknown>;
  user: CurrentUser;
  /** Changes with the path, so a form never keeps what was typed for another record. */
  path: string;
};

function Main({ address }: { address: string }) {
  const [path, search = ""] = address.split("?");
  const found = ROUTES.find((r) => r.path.test(path));
  const id = found?.path.exec(path)?.[1] ?? "";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const query = Object.fromEntries(new URLSearchParams(search));
      const [data, view] = await Promise.all([
        // A wrong address still needs the menu around its message.
        get<{ me: CurrentUser | null } & Record<string, unknown>>(
          !found || found.api === "none" ? "page/me" : `page/${found.api}`,
          { ...query, ...(id && { id }) },
        ),
        found?.load(),
      ]);
      if (mine !== turn.current) return;
      if (!data.me) return navigate("/login", { replace: true });
      if (data.me.mustChangePassword) return navigate("/change-password", { replace: true });
      setTitle(view?.title);
      setError(null);
      setUser(data.me);
      setLoaded(found ? { route: found, address, path, data, user: data.me } : null);
    } catch (cause) {
      if (mine !== turn.current || follow(cause)) return;
      if (cause instanceof ApiError && cause.status === 404) setLoaded(null);
      setError(cause as Error);
    }
  }, [address, found, id, path, search]);
  useEffect(() => {
    whenChanged(() => void load());
    // Everything it sets comes after an answer from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!user)
    return error ? (
      <Problem error={error} retry={load} />
    ) : (
      <div className="p-10">
        <Loading />
      </div>
    );
  const missing = !found || (error instanceof ApiError && error.status === 404);
  let content: React.ReactNode;
  if (missing) content = <Missing />;
  else if (error) content = <Problem error={error} retry={load} />;
  else if (!loaded || loaded.path !== path) content = <Loading />;
  else {
    const View = viewOf(loaded.route) as unknown as React.ComponentType<PageProps<unknown>>;
    content = (
      <View
        data={loaded.data}
        user={loaded.user}
        id={id}
        search={Object.fromEntries(new URLSearchParams(loaded.address.split("?")[1]))}
      />
    );
  }
  if (path.startsWith("/administration") && !missing)
    content = (
      <>
        <PageHeader title="Administration" description="Users, permissions and the audit log." />
        <AdminTabs />
        {content}
      </>
    );
  return (
    <Shell user={user}>
      <Boundary key={path} retry={load}>
        <Suspense fallback={<Loading />}>{content}</Suspense>
      </Boundary>
    </Shell>
  );
}

function Shell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const items: NavItem[] = MODULES.filter((m) => can(user, m.area, "view")).map((m) => ({
    key: m.area as NavItem["key"],
    name: m.name,
    href: m.href,
  }));
  // Everyone can reach their own account.
  items.push({ key: "settings", name: "Settings", href: "/settings" });
  return (
    <div className="min-h-screen lg:flex">
      <Sidebar items={items} name={user.fullName} role={user.roleName} />
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="relative mx-auto w-full max-w-7xl flex-1 px-5 py-6 lg:px-10">
          <img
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

function Problem({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="max-w-lg space-y-4 p-5 pt-10">
      <h1 className="text-2xl font-bold text-navy-800">This page could not load</h1>
      <p>{error instanceof ApiError ? error.message : "Your data is safe."}</p>
      <p>Try again, and tell your Super Admin if it keeps happening.</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}

class Boundary extends Component<
  { retry: () => void; children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError = (error: Error) => ({ error });
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Problem
        error={this.state.error}
        retry={() => {
          this.setState({ error: null });
          this.props.retry();
        }}
      />
    );
  }
}
