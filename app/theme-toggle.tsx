"use client";

import { useEffect, useState } from "react";

/**
 * The only interactive element on the site, and the only client component.
 *
 * Progressive enhancement: both themes already work without it, chosen by
 * prefers-color-scheme. The button is hidden by CSS until the bootstrap script
 * in the layout adds `js` to the root element, so a reader with JavaScript
 * disabled never sees a control that cannot work.
 */
export function ThemeToggle() {
  // Rendered as null on the server and on first paint. The correct label
  // depends on localStorage and the OS preference, neither of which exists at
  // build time, and rendering a guess would either flash or lie.
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  // Set by the first click. Until then the page follows the OS, and the
  // label has to follow it too.
  const [overridden, setOverridden] = useState(false);

  useEffect(() => {
    const explicit = document.documentElement.dataset.theme;
    if (explicit === "light" || explicit === "dark") {
      setTheme(explicit);
      return;
    }
    // No override, so the CSS is following prefers-color-scheme and can
    // switch while the page is open. Reading it once left the label stale
    // after an OS switch, and the first click then asked for the theme
    // already showing. The listener is removed as soon as there is an
    // override, because from then on the OS no longer decides.
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setTheme(system.matches ? "dark" : "light");
    follow();
    system.addEventListener("change", follow);
    return () => system.removeEventListener("change", follow);
  }, [overridden]);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Private mode or blocked storage. The theme still applies for this
      // page view; it just will not be remembered, which is not worth an error.
    }
    setTheme(next);
    setOverridden(true);
  }

  // Nothing is rendered until the label is known, so the control never
  // exists, focusable or not, without an accurate accessible name.
  if (theme === null) return null;

  return (
    <button
      type="button"
      onClick={toggle}
      aria-live="polite"
      className="theme-toggle"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
      </svg>
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </button>
  );
}
