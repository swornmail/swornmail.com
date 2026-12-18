"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The opening command with a copy button. The command is plain text in the
 * server-rendered HTML and selectable without JavaScript; the button is
 * hidden by CSS until the bootstrap script marks the page `.js`.
 */
export function CopyCommand({ command, label }: { command: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");
  const codeRef = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A pending reset must not fire after the component is gone.
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    let next: "copied" | "selected" | "idle" = "idle";
    try {
      await navigator.clipboard.writeText(command);
      next = "copied";
    } catch {
      // Clipboard access can be refused (permissions, an insecure context).
      // Selecting the text still leaves the reader one keystroke away.
      const node = codeRef.current;
      const selection = window.getSelection();
      if (node && selection) {
        const range = document.createRange();
        range.selectNodeContents(node);
        selection.removeAllRanges();
        selection.addRange(range);
        // Report a selection only once it is really there.
        if (selection.rangeCount > 0) next = "selected";
      }
    }
    if (next === "idle") return;
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 3000);
  }

  let message = "";
  if (state === "copied") message = label ? `${label} copied.` : "Command copied.";
  if (state === "selected") message = label ? "Text selected. Copy it with your keyboard." : "Command selected; copy it with your keyboard.";

  return (
    <>
      <div className="command">
        <code ref={codeRef}>{command}</code>
        <button type="button" className="copy" onClick={copy} aria-label={label ? `Copy ${label}` : `Copy the command: ${command}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="8.5" y="8.5" width="12" height="13" rx="1.5" />
            <path d="M15.5 6V3.5h-12v13H6" />
          </svg>
          {/* The visible label stays "Copy" so it always matches the button's
              accessible name; the live status below announces the result. */}
          <span>Copy</span>
        </button>
      </div>
      <p className="copy-status" role="status">
        {message}
      </p>
    </>
  );
}
