# swornmail.com

The public site for the SwornMail protocol.

**The site is protocol-only.** The `public-boundary` workflow enforces that: it
fails the build if wording outside the protocol appears under `app/`, if private
identifiers or credential patterns appear anywhere, or if the copy starts
claiming adoption that does not exist.

The footer credits Val Kafedzhy as maintainer.

Next.js static export, Tailwind, published to Cloudflare Pages by GitHub
Actions on merge to `main`.

```sh
npm install
npm run dev      # http://localhost:3000
npm run build    # static export into out/
npm run serve    # serve the built export
```

## Design decisions

**Typography.** System font stacks only: a third-party font is a third-party
request, and this audience checks. With few typographic effects available, the
hierarchy carries the page: one large hero, tight heading tracking, and a
monospace small-caps label above each section. Prose is capped at 34rem: this
audience reads closely, and long lines make that harder.

**Palette.** Warm off-white instead of pure white, near-black instead of
black, one deep blue accent. Amber, the second colour, has one job: marking
what an operator should notice in otherwise uniform terminal output, the
`t=y` flag and the observe-only note. Used anywhere else it would lose that
meaning.

**Both themes are authored separately.** The dark palette is its own set of
token values, because code panels need different decisions in each: a tinted
panel that reads as "quiet" on paper reads as "disabled" on black. Measured in
a browser in both themes, the lowest text/background pair is 6.4:1 against a
WCAG AA requirement of 4.5.

**Code is the main visual content.** The terminal output and DNS records come
from running the CLI. Highlighting on record values points the eye at the part
that matters. Long lines scroll inside their block; the page itself does not
scroll sideways at a 320px viewport.

**One diagram, built from HTML.** Sender DNS on the left, receiver
verification on the right. HTML reflows to a single column on a phone, stays
selectable and searchable, and needs no accessibility retrofit. An SVG of
boxes and text would have needed all three added back.

**The oath, handled quietly.** The name suggests an attestation, so the site
borrows the register of a document: hairline rules, small-caps labels,
generous margins. A seal or wax treatment would read as costume to the people
this page is for.

**Left out on purpose:** logo wall, metrics, testimonials, pricing, gradient
hero, stock photography, animation. Each would cost credibility with readers
who have watched many protocols promise a lot.

## The cost of the framework

The site is about 11 KB of content. Through Next.js it transfers a measured
**188 KB gzipped**, because the App Router ships a React runtime whether or not
a page uses it.

Removing the only client component, the theme toggle, saves about 700 bytes.
The runtime is the framework's baseline, and Next has no supported way to opt
out of it.

The cost buys the GitHub Actions pipeline and a foundation the documentation
site shares. If page weight starts to matter more than the pipeline, this page
has no dynamic behaviour beyond one button and could go back to a single
hand-written file.

The page still reads in full with JavaScript disabled, since all content is in
the HTML at build time, and it makes zero external requests. CI enforces both.

## The adopters section

Built and disabled. It is a JSX comment inside `<section id="adoption">` in
`app/page.tsx`; search for `ADOPTERS SECTION`.

To enable it, delete the comment wrapper and add real names. It has no styles
yet, so the layout can be designed around real content.

**Do not populate it with Postfix or rspamd marks.** We wrote those
integrations; their logos under a "who's using it" heading would imply an
endorsement neither project has given. The visible section already describes
them.

## Accuracy

Each technical claim was checked against the tooling before it was written.

- Terminal output in the deploy section is captured from `sworn`
  keygen / genrecord / sign / verify against the current CLI, which applies
  policy authorisation and reports the observed unit. The only edits shorten
  the key inside the key record and leave out the DNS-panel forms and
  next-step hints. The key on the page is a throwaway generated for the
  example and is labelled as sample output. The verify commands take the
  reader's own public key in `KEY`, because the token is signed with the key
  their `keygen` wrote; with the sample key the result is
  `sworn=fail reason=bad_signature`. The outputs shown are the same for any
  key.
- Record formats match `cmd/genvectors` output.
- 123 conformance vectors = 74 token + 39 record + 10 policy-authorisation,
  counted from `spec/test-vectors/v1.json`.
- Differential corpus sizes are counted from the generators: 3,155 token cases
  at the default `--fuzz 3000` (155 structured), and 266 record cases (243
  policy, 23 eligibility).
- The Microsoft 365 IPv6 requirement comes from Microsoft's own mail-flow
  documentation. "About half of the users reaching Google" is Google's IPv6
  measurement, which counts users, not traffic.
- All repository links resolve, and all five repositories are public.

The site gives the default run, says the corpus size is a parameter of
`--fuzz`, and invites the reader to run it larger. A figure of 5,048 cases in
the original brief came from a larger run.

## Discovery files

`public/` ships three small files next to `_headers`, all same-origin:

- `favicon.svg`: the favicon as a real URL. Search engines do not use a
  `data:` URI favicon.
- `llms.txt`: a plain-text map of the project, the documentation and the
  draft, for assistants.
- `security.txt` (RFC 9116): served at `/.well-known/security.txt` by a 200
  rewrite in `_redirects`, because `deploy.yml` fails on any dot-directory in
  `out/`. **Move its `Expires` field (2027-09-01) forward before that date.**

## Deployment

Cloudflare Pages, published by `.github/workflows/deploy.yml` on merge to
`main`.

**Why Pages and not AWS.** The first plan was S3 + CloudFront + Route 53, and
the Terraform for it was written and validated. Then it turned out that **DNS
for swornmail.com and swornmail.dev was already on Cloudflare.** On AWS the
same result needed more work: an ACM validation record added by hand, apex
CNAME flattening, a grey-cloud caveat where proxying would rewrite the
security headers, thirteen Terraform resources, and Terraform state to keep
safe. Pages provisions the certificate and the apex record itself. Nothing was
created in AWS, and the Terraform was deleted.

That gives up infrastructure-as-code for the hosting. `_headers` keeps the part
that matters, the security policy, as a reviewable file in this repository.

**Why the build stays in GitHub Actions** instead of Pages' native Git
integration: Pages would build and publish the site itself, and the checks in
`deploy.yml` and `public-boundary.yml` would sit outside the publish path.
Building here and publishing with wrangler keeps them able to stop a bad
deploy.

### Setup (done)

1. Pages project `swornmail-com`: direct upload, production branch `main`,
   also served at [swornmail-com.pages.dev](https://swornmail-com.pages.dev/).
2. A scoped API token (Account → Cloudflare Pages → Edit).
3. `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository
   **secrets**, so neither prints in run logs. If either is cleared, the
   publish step skips and the run emits a warning instead of failing. A
   `workflow_dispatch` run verified the setup end to end: it built, checked
   and published, and the deployment served every header from `_headers`.
4. Custom domains `swornmail.com` and `www.swornmail.com`.

`www` → apex is a redirect rule at the zone level; Pages `_redirects` cannot
match on hostname.

### Response headers

`public/_headers` ships to the root of the deployment. The build fails if it is
missing: a site serving with no CSP is worse than a failed deploy.

**The CSP carries `script-src 'unsafe-inline'`**, which weakens it. A static
export inlines bootstrap scripts whose contents change per build, so neither a
nonce (no server) nor a fixed hash list works without extracting hashes in CI.
The page loads no third-party script and accepts no input, so the remaining
risk is low. If this site grows a form or an embed, fix this first.

## Open items

- **IETF wording.** The site says the draft "is headed for the `mailmaint`
  working group". Once it is submitted, name the published draft and link the
  datatracker entry.

The contact address the site publishes, `val@sworn.email`, is confirmed
working.

The site states that SwornMail has no public deployments. That claim is about
protocol adoption, not about this site's hosting, and it must stay accurate.
