import type { Metadata } from "next";
import { Rail } from "./rail";

export const metadata: Metadata = {
  title: "Not found | SwornMail",
  robots: { index: false },
};

/* The 404, as an exchange that got no answer: the same lanes as the home
   page's trace, one query out, and NXDOMAIN back. The static export writes
   it to 404.html, which Cloudflare Pages serves for any unknown path. */
export default function NotFound() {
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <div className="frame">
        <Rail away />
        <main id="main" className="content">
          <div className="sheet">
            <div className="intro">
              <h1>No such page.</h1>
              <p className="definition">
                The address you asked for doesn&rsquo;t resolve to anything on
                this site. In DNS terms, it&rsquo;s an NXDOMAIN: nothing exists at
                that name, and nothing is wrong with you for asking.
              </p>
              <pre className="code-block not-found-trace" tabIndex={0} aria-label="An example DNS query that returns NXDOMAIN">
                <code>
                  <span className="tok-c">$</span> dig +short TXT this-page.swornmail.com{"\n"}
                  <span className="tok-c">;; status: NXDOMAIN</span>
                </code>
              </pre>
              <ul className="not-found-links">
                <li><a href="/">The home page</a></li>
                <li><a href="/records/">Generate or check records</a></li>
                <li><a href="https://swornmail.dev/">Documentation</a></li>
              </ul>
            </div>
          </div>
        </main>
      </div>
    </>
  );
}
