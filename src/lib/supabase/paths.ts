export function getBasePath(): string {
  return process.env.NEXT_PUBLIC_BASE_PATH ?? "";
}

export function getAuthCallbackUrl(): string | null {
  if (typeof window === "undefined") return null;
  return new URL(`${getBasePath()}/auth/callback/`, window.location.origin).toString();
}

export function getAppPath(path = ""): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${getBasePath()}${normalizedPath}` || "/";
}
