export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: "omit", ...init });
  } catch {
    throw new ApiError(`${new URL(url).host} is not reachable.`, 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.detail ?? body?.message ?? body?.error;
    throw new ApiError(message ?? `Request failed (${response.status}).`, response.status, body?.code);
  }
  return body as T;
}

export function postJson<T>(url: string, body: unknown, headers: Record<string, string> = {}) {
  return request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
