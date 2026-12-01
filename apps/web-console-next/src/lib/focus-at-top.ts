/**
 * Focus a field at the top of a sheet without the browser scrolling to it.
 * On phones, autofocus during a slide-in animation makes the browser scroll
 * the page to wherever the field happens to be mid-transform, so the field
 * ends up off-screen under the keyboard. Reset the scroller, then focus.
 */
export function focusAtTop(
  input: { focus: (opts?: FocusOptions) => void } | null,
  scroller: { scrollTop: number } | null,
): void {
  if (scroller) scroller.scrollTop = 0;
  input?.focus({ preventScroll: true });
}
