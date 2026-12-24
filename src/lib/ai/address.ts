/**
 * Accepts only a public https address by name. IP addresses and local names are refused, so this
 * setting cannot be used to reach services inside the hosting network.
 */
export function providerAddress(value: string): string | null {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (/\.(local|localhost|internal|lan|home|arpa)$/.test(host)) return null;
  return url.href.replace(/\/+$/, "");
}
