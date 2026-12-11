import type { PropsWithChildren } from "react";

type Tone = "info" | "success" | "warning" | "danger";

export function Notice({ tone = "info", children }: PropsWithChildren<{ tone?: Tone }>) {
  return (
    <p className="notice fill" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      {children}
    </p>
  );
}

export const Loading = ({ what }: { what: string }) => <p role="status">Loading {what}…</p>;

export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="stack">
      <Notice tone="danger">{error.message}</Notice>
      <button className="button ghost" onClick={retry}>
        Try again
      </button>
    </div>
  );
}
