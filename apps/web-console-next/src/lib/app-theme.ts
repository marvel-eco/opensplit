/**
 * The light or dark choice made in Account → Appearance. It is kept on this
 * device, and mirrored on `<html data-sw-theme>` so every screen, the launch
 * screen included, paints in it from the first frame (OL-11). "system" stores
 * nothing and sets nothing: the phone's own setting decides.
 */
export type AppTheme = "system" | "light" | "dark";

export const APP_THEME_KEY = "opensplit.theme";
export const APP_THEME_ATTR = "data-sw-theme";

/** Runs in the root layout before anything is painted. */
export const APP_THEME_SCRIPT = `try{var t=localStorage.getItem("${APP_THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("${APP_THEME_ATTR}",t)}catch(e){}`;

export function readAppTheme(): AppTheme {
  try {
    const t = window.localStorage.getItem(APP_THEME_KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system"; // storage blocked, or on the server
  }
}

export function saveAppTheme(theme: AppTheme): void {
  if (theme === "system") document.documentElement.removeAttribute(APP_THEME_ATTR);
  else document.documentElement.setAttribute(APP_THEME_ATTR, theme);
  try {
    if (theme === "system") window.localStorage.removeItem(APP_THEME_KEY);
    else window.localStorage.setItem(APP_THEME_KEY, theme);
  } catch {
    // storage blocked: applies for this visit only
  }
}
