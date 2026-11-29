export interface PairingTarget {
  readonly credential: string;
  readonly baseUrl: string | null;
}

export function parsePairingInput(raw: string): PairingTarget | null {
  const value = raw.trim();
  if (!value) return null;
  if (!URL.canParse(value)) return { credential: value, baseUrl: null };

  let url = new URL(value);
  if (url.host === "pair") {
    const inner = url.searchParams.get("url");
    if (!inner || !URL.canParse(inner)) return null;
    url = new URL(inner);
  }
  const token = new URLSearchParams(url.hash.slice(1)).get("token")?.trim() || url.searchParams.get("token")?.trim();
  if (!token) return null;

  const host = url.searchParams.get("host")?.trim();
  if (host) {
    const withScheme = /^[a-z]+:\/\//i.test(host) ? host : `https://${host}`;
    return URL.canParse(withScheme) ? { credential: token, baseUrl: new URL(withScheme).origin } : null;
  }
  return { credential: token, baseUrl: url.origin };
}
