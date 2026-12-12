// One Idempotency-Key per request content, kept across page reloads, so a resend is recognised.
// Admin data only: never pass anything secret, it is stored in sessionStorage.
const slot = (scope: string) => `request-key:${scope}`;

export function requestKey(scope: string, content: unknown): string {
  const text = JSON.stringify(content);
  const saved = JSON.parse(sessionStorage.getItem(slot(scope)) ?? "null");
  if (saved?.content === text) return saved.key;
  const key = crypto.randomUUID();
  sessionStorage.setItem(slot(scope), JSON.stringify({ content: text, key }));
  return key;
}

export const forgetRequestKey = (scope: string) => sessionStorage.removeItem(slot(scope));
