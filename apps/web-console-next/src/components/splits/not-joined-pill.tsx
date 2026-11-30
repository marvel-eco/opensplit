/** Marks someone added by name who hasn't joined with an account yet. */
export function NotJoinedPill() {
  return (
    <span className="ml-2 inline-flex items-center rounded-full border border-dashed border-[var(--sw-line-strong)] px-2 align-middle text-[12px] font-bold text-[var(--sw-muted)]">
      Not joined
    </span>
  );
}
