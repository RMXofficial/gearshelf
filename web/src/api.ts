import type { ApiError, Session } from "@gearshelf/shared";

const KEY = "gearshelf.session";

export const loadSession = (): Session | null => {
  const stored = localStorage.getItem(KEY);
  return stored ? (JSON.parse(stored) as Session) : null;
};

export const saveSession = (session: Session | null) =>
  session ? localStorage.setItem(KEY, JSON.stringify(session)) : localStorage.removeItem(KEY);

export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options: { body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const token = loadSession()?.token;
  const response = await fetch(`/api${path}`, {
    method: options.body === undefined ? "GET" : "POST",
    headers: {
      ...(options.body !== undefined && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as ApiError | null;
    throw new RequestError(response.status, error?.message ?? "The server is unavailable");
  }
  return (await response.json()) as T;
}
