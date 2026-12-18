import { ThemeToggle } from "./theme-toggle";
import { DRAFT_SHORT } from "./status";

/* The brand mark is two lifelines with one message crossing between them:
   the chart the page is built on, at the size of a favicon. */
function Mark() {
  return (
    <svg viewBox="0 0 38 38" fill="none" aria-hidden="true">
      <path d="M6 4v30M32 4v30" stroke="currentColor" strokeWidth="2" strokeDasharray="2 3" />
      <path d="M6 14h21" stroke="currentColor" strokeWidth="3" />
      <path d="M25 10l6 4-6 4z" fill="currentColor" />
      <circle cx="6" cy="14" r="3" fill="currentColor" />
      <path d="M32 25H11" stroke="currentColor" strokeWidth="3" strokeDasharray="4 3" />
      <path d="M13 21l-6 4 6 4z" fill="currentColor" />
    </svg>
  );
}

/* `records` marks the records page as current; `away` is any other page
   that isn't the home page (the 404). Off the home page the section links
   point back to it. */
export function Rail({ records = false, away = false }: { records?: boolean; away?: boolean }) {
  const home = records || away ? "/" : "";
  return (
    <header className="rail">
      <div className="rail-inner">
        <a href="/" className="brand">
          <Mark />
          SwornMail
        </a>
        <ThemeToggle />
        <nav aria-label="Primary">
          <a href={home + "#problem"}>The /64 problem</a>
          <a href={home + "#how"}>How it works</a>
          <a href={home + "#deploy"}>Deploy</a>
          <a href="/records/" aria-current={records ? "page" : undefined}>Records</a>
          <a href={home + "#status"}>Status</a>
          <a href="https://swornmail.dev/" className="gap">
            Docs
          </a>
          <a href="https://github.com/swornmail">GitHub</a>
        </nav>
        <p className="rail-note">
          <strong>{DRAFT_SHORT}</strong>
          No public deployments yet. Fail-open by design.
        </p>
      </div>
    </header>
  );
}
