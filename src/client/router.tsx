import { useSyncExternalStore } from "react";

/** The few parts of a router this app needs: links, the address, and going somewhere. */
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
window.addEventListener("popstate", changed);

export function navigate(href: string, { replace = false } = {}) {
  history[replace ? "replaceState" : "pushState"](null, "", href);
  window.scrollTo(0, 0);
  changed();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** Path and search together, such as "/dashboard?year=2026". */
export const useAddress = () =>
  useSyncExternalStore(subscribe, () => location.pathname + location.search);
export const usePathname = () => useAddress().split("?")[0];

export function Link({ href, onClick, ...props }: React.ComponentProps<"a"> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        // A new tab, a new window or a download stays with the browser.
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
          return;
        e.preventDefault();
        navigate(href);
      }}
      {...props}
    />
  );
}

/** Search boxes are plain forms. They change the address without loading the app again. */
document.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  if (e.defaultPrevented || form.method !== "get") return;
  e.preventDefault();
  const query = new URLSearchParams();
  for (const [name, value] of new FormData(form))
    if (typeof value === "string" && value) query.append(name, value);
  navigate(`${location.pathname}${query.size ? `?${query}` : ""}`);
});
