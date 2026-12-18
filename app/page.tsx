import { CopyCommand } from "./copy-command";
import { DRAFT_SENTENCE, DRAFT_SHORT } from "./status";
import { ThemeToggle } from "./theme-toggle";

function C({ children }: { children: React.ReactNode }) {
  return <code className="inline-code">{children}</code>;
}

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

/* One message on the trace. `ab` runs between the two MTAs; `bc` is a
   query from the receiver to DNS and `cb` its answer, drawn dashed. The
   value is the literal query or answer; the label says it in words. Each
   item names its sender and recipient for a screen reader, so the list is
   the diagram's text alternative. */
function Msg({
  dir,
  step,
  who,
  label,
  value,
}: {
  dir: "ab" | "bc" | "cb";
  step: number;
  who: string;
  label: string;
  value: string;
}) {
  return (
    <li className={`msg ${dir}`} style={{ "--step": step } as React.CSSProperties}>
      <small>
        <span className="sr-only">{who}: </span>
        <span>{label}</span>
      </small>
      <strong>
        <span>{value}</span>
      </strong>
      <div className="wire" aria-hidden="true">
        <i className="packet" />
      </div>
    </li>
  );
}

/* A small arrow drawn like the trace's messages: a shaft with a filled
   origin and a solid head. */
function Arrow({ left = false }: { left?: boolean }) {
  return (
    <svg className="arrow-glyph" viewBox="0 0 22 10" aria-hidden="true" style={left ? { transform: "scaleX(-1)" } : undefined}>
      <circle cx="2.5" cy="5" r="2" fill="currentColor" />
      <path d="M2.5 5h12" stroke="currentColor" strokeWidth="1.6" />
      <path d="M13 1.5 20.5 5 13 8.5z" fill="currentColor" />
    </svg>
  );
}

const DEPLOY_COMMAND = "sworn keygen --selector 2026a";

export default function Home() {
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>

      <div className="frame">
        <header className="rail">
          <div className="rail-inner">
            <a href="/" className="brand">
              <Mark />
              SwornMail
            </a>
            <ThemeToggle />
            <nav aria-label="Primary">
              <a href="#problem">The /64 problem</a>
              <a href="#how">How it works</a>
              <a href="#deploy">Deploy</a>
              <a href="#status">Status</a>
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

        <div className="content">
        <main id="main">
          <div className="sheet">
            {/* ============ opening: one connection, traced ============ */}
            <div className="intro">
              <h1>Before message data.</h1>
              <p className="definition">
                Operators publish, in DNS, which IPv6 prefix they answer for;
                receivers check it at connection time and key reputation on{" "}
                <span className="nowrap">(domain, /64)</span> instead of on 2
                <sup>64</sup> separate addresses.
              </p>
              <div className="actions">
                <CopyCommand command={DEPLOY_COMMAND} />
                <a href="#deploy" className="draft-link">
                  The three commands
                </a>
                <a href="https://github.com/swornmail/spec" className="draft-link">
                  Read the Internet-Draft
                </a>
              </div>

              <figure className="trace" aria-labelledby="trace-title">
                <figcaption className="trace-head">
                  <h2 id="trace-title">
                    One connection, DNS-only mode: PTR fallback (no confirming
                    reverse-tree pointer)
                  </h2>
                  <p className="trace-result">
                    <b>Reputation keyed on</b>{" "}
                    <code>(mailer.example.com, 2001:db8:f00:1234::/64)</code> on
                    pass
                  </p>
                </figcaption>
                <div className="lanes">
                  <div className="stations" aria-hidden="true">
                    <span>Sending MTA</span>
                    <span>Receiving MTA</span>
                    <span>DNS</span>
                  </div>
                  <div className="stem a" aria-hidden="true" />
                  <div className="stem b" aria-hidden="true" />
                  <div className="stem c" aria-hidden="true" />
                  {/* role="list" restores list semantics that Safari drops
                      from a list styled with list-style: none. */}
                  <ol className="messages" role="list" aria-label="The exchange, in connection order">
                    <Msg dir="ab" step={0} who="Sending MTA to receiving MTA" label="SMTP connection opens" value="connect from 2001:db8:f00:1234::25" />
                    <Msg dir="bc" step={1} who="Receiving MTA to DNS" label="Reverse DNS for the source address" value="5.2.0.0…0.8.b.d.0.1.0.0.2.ip6.arpa. PTR?" />
                    <Msg dir="cb" step={2} who="DNS to receiving MTA" label="Its name" value="PTR mailer.example.com." />
                    <Msg dir="bc" step={3} who="Receiving MTA to DNS" label="Forward-confirm: does the name resolve back?" value="mailer.example.com. AAAA?" />
                    <Msg dir="cb" step={4} who="DNS to receiving MTA" label="It does: the source address is listed" value="AAAA 2001:db8:f00:1234::25" />
                    <Msg dir="bc" step={5} who="Receiving MTA to DNS" label="The operator’s policy record" value="_prefixes._sworn.mailer.example.com. TXT?" />
                    <Msg dir="cb" step={6} who="DNS to receiving MTA" label="The prefixes the operator stands behind, and the unit" value={'TXT "v=SWORN1; p=2001:db8:f00::/48; u=64"'} />
                    <li className="decide">
                      <span>Receiver confirms the address is inside the attested prefix</span>
                    </li>
                    <Msg dir="ab" step={7} who="Sending MTA to receiving MTA" label="The SMTP session carries on as usual" value="EHLO · MAIL FROM · RCPT TO" />
                    <li className="boundary">
                      <span>DATA: message content follows the server&rsquo;s 354 reply</span>
                    </li>
                  </ol>
                </div>
              </figure>
              <p className="caption">
                Discovery can instead use a pointer record published in the
                reverse zone of the enclosing /64 or /48. A search that
                completes without a confirming policy gives <C>none</C>; a
                timeout, SERVFAIL or exhausted query budget gives{" "}
                <C>temperror</C>; a malformed record gives <C>permerror</C>. The
                PTR name is shortened; the full name has 32 nibbles. Addresses
                are from the documentation range <C>2001:db8::/32</C>. The
                protocol allows this check at connection time; the Postfix
                milter evaluates at end of message.
              </p>
            </div>

            <div className="events">
              {/* ============ the /64 problem ============ */}
              <section id="problem" className="event">
                <h2>Per-address IP reputation is arithmetically dead on IPv6.</h2>
                <p className="lede">
                  A single IPv6 /64 (the ordinary subnet boundary, the one every
                  SLAAC network uses) contains 18,446,744,073,709,551,616
                  addresses. Let the sender declare the unit.
                </p>

                <figure className="my-10">
                  <div
                    className="scale-bar"
                    role="img"
                    aria-label="A bar representing one IPv6 /64. The entire IPv4 address space, drawn at the same scale, would be one 2 to the 32nd of its width, far narrower than a pixel; the hairline at the far left is drawn much too wide."
                  />
                  <div className="scale-legend" aria-hidden="true">
                    <span className="with-arrow"><Arrow left />the entire IPv4 internet</span>
                    <span className="with-arrow">one /64<Arrow /></span>
                  </div>
                  <figcaption className="caption">
                    Drawn to scale, the whole IPv4 address space is 1/2
                    <sup>32</sup> of this bar, far narrower than any pixel on any
                    screen. The hairline on the left is drawn billions of times
                    too wide.
                  </figcaption>
                </figure>

                <dl className="terms">
                  <div>
                    <dt>Blocklists cannot converge</dt>
                    <dd>
                      A sender rotating source addresses never repeats one.
                      Per-address listings never catch up, and per-address
                      lookups approach a 100% cache-miss rate, which degrades
                      the blocklist infrastructure itself.
                    </dd>
                  </div>
                  <div>
                    <dt>Aggregating is a guess</dt>
                    <dd>
                      Aggregate at /64 and you punish shared infrastructure.
                      Aggregate wider and you punish an entire provider for one
                      tenant. Since RFC 9977, an address holder can publish how
                      large its end-sites are, which is the size of the unit.
                      It still does not tell you who is accountable for one.
                    </dd>
                  </div>
                  <div>
                    <dt>So IPv6 mail gets treated as suspect</dt>
                    <dd>
                      Receivers respond to an unanswerable question with blanket
                      caution, and IPv6 senders face checks IPv4 senders do
                      not. Microsoft 365, for one, may need the receiving
                      organisation to opt in before it takes anonymous IPv6 mail
                      at all, and then accepts it only from addresses with
                      reverse DNS whose mail passes SPF or DKIM. That is a
                      standing disincentive, at a point where about half of the
                      users reaching Google already do so over IPv6.
                    </dd>
                  </div>
                  <div>
                    <dt>The missing fact</dt>
                    <dd>
                      <em>Who is accountable</em> for a range of addresses is an
                      administrative fact. The mail operator knows it. The
                      receiver cannot see it at connection time, and nothing in
                      the mail stack carries it.
                    </dd>
                  </div>
                </dl>
              </section>

              {/* ============ how it works ============ */}
              <section id="how" className="event">
                <h2>The operator states the boundary, and stakes its domain on it.</h2>
                <p className="lede">
                  Two DNS TXT records: a policy record that lists the prefixes,
                  and a key record, used only by the optional signed-token mode. Receivers check at
                  connection time, before message data, and key reputation on{" "}
                  <C>(operator domain, observed /64)</C> instead of on
                  individual addresses.
                </p>

                <div className="split">
                  <div>
                    <h3>The sending operator publishes</h3>
                    <p className="records">
                      <span>{`_prefixes._sworn.mailer.example.com. IN TXT "v=SWORN1; p=2001:db8:f00::/48; u=64"`}</span>
                      <span>{`2026a._sworn.mailer.example.com. IN TXT "v=SWORN1; k=ed25519; pk=fNHryB1muA5Jo+1L8bqtFWDUzNPBPrZsoVQPAmIGHIE="`}</span>
                    </p>
                    <ul className="plain mt-4">
                      <li>Declares the prefix it stands behind</li>
                      <li>
                        Declares the unit receivers should aggregate at (
                        <C>u=64</C>)
                      </li>
                      <li>Stakes the domain&rsquo;s own reputation on both</li>
                    </ul>
                  </div>
                  <div>
                    <h3>The receiving MTA, per connection</h3>
                    <ol className="list-decimal pl-[1.15rem] [&>li+li]:mt-[0.45rem]">
                      <li>Discover the operator accountable for the source address</li>
                      <li>Fetch the policy record that operator publishes</li>
                      <li>Confirm the address falls inside the attested prefix</li>
                      <li>
                        Key reputation on{" "}
                        <C>(mailer.example.com, 2001:db8:f00:1234::/64)</C> on
                        pass
                      </li>
                    </ol>
                    <p className="caption">
                      Verification is stateless and O(1) per connection, with no
                      verifier-initiated fetch to attacker-named endpoints beyond
                      DNS.
                    </p>
                  </div>
                </div>

                <h3>Two modes</h3>
                <dl className="terms">
                  <div>
                    <dt>DNS-only</dt>
                    <dd>
                      Publish the policy record; nothing in your mail software
                      changes. A receiver finds your domain from the connecting
                      address, through reverse DNS, then confirms that the
                      address lies inside a prefix your policy record lists. No
                      signature is checked and the key record is not used. This
                      is deployable today and is the baseline the protocol is
                      designed around.
                    </dd>
                  </div>
                  <div>
                    <dt>Signed token</dt>
                    <dd>
                      An SMTP extension carries a compact token, signed with the
                      key in the key record and verified statelessly at
                      connection time, for stronger source authenticity.
                      Optional, and it requires software that speaks the
                      extension.
                    </dd>
                  </div>
                </dl>

                <p className="prose mt-6">
                  In DNS-only mode the two records above are not enough for a
                  receiver to find you. Reverse DNS has to lead to your domain,
                  one of two ways: a pointer record in the reverse zone of the
                  enclosing /64 or /48, or a PTR name for the sending address
                  that resolves back to that address and is your domain or a
                  host beneath it. A receiver follows one PTR name and tries at
                  most five names from it, stopping before a public suffix; a
                  receiver with no public-suffix list instead skips any name
                  with fewer than three labels. If neither path reaches a domain
                  whose policy lists the address, the result is <C>none</C>,
                  whatever you published. Each lookup follows at most three
                  CNAME links. A DNS failure during the walk, or a walk that
                  would need more than ten queries, gives <C>temperror</C>{" "}
                  instead.
                </p>
                <div className="remark">
                  <p className="prose">
                    <strong>Attestation is accountability, not endorsement.</strong>{" "}
                    Publishing a record does not ask anyone to trust you. It says
                    who to hold responsible. Receivers and reputation services
                    decide what that is worth. SwornMail is also fail-open by
                    design: its absence or failure must never make treatment
                    worse than a receiver&rsquo;s existing default for
                    unattested IPv6, for reputation or for delivery.
                  </p>
                </div>
              </section>

              {/* ============ deploy ============ */}
              <section id="deploy" className="event">
                <h2>Three commands and two DNS records.</h2>
                <p className="lede">
                  Real output from the <C>sworn</C> CLI, trimmed for length: the
                  key is shortened inside the key record, the token stays in a
                  shell variable, and the DNS-panel forms and next-step hints
                  are left out. Addresses are from the documentation range{" "}
                  <C>2001:db8::/32</C>.
                </p>

                <h3>Generate a signing key</h3>
                <pre className="code-block" tabIndex={0} role="region" aria-label="Terminal: sworn keygen output">
                  <code>
                    <span className="tok-c">$</span> sworn keygen --selector 2026a
                    {"\n\n"}
                    selector    2026a{"\n"}
                    private key 2026a.key{" "}
                    <span className="tok-c">(mode 0600; keep it secret and back it up)</span>
                    {"\n"}
                    public key  fNHryB1muA5Jo+1L8bqtFWDUzNPBPrZsoVQPAmIGHIE=
                  </code>
                </pre>
                <p className="caption">
                  The key shown is sample output. <C>keygen</C> makes a new key
                  each run, so yours will differ. Note the <C>public key</C>{" "}
                  value it prints: the last step needs it.
                </p>

                <h3>Generate the records</h3>
                <pre className="code-block" tabIndex={0} role="region" aria-label="Terminal: sworn genrecord output">
                  <code>
                    <span className="tok-c">$</span> sworn genrecord --domain
                    mailer.example.com --selector 2026a \{"\n"}
                    {"      "}--key 2026a.key --prefix 2001:db8:f00::/48 --unit 64
                    {"\n\n"}
                    Publish these records for mailer.example.com.{"\n\n"}
                    1. key record: the signing key receivers fetch{"\n"}
                    {"   "}zone file:{"\n"}
                    {"     "}2026a._sworn.mailer.example.com. 3600 IN TXT{" "}
                    <span className="tok-k">&quot;v=SWORN1; k=ed25519; pk=fNHryB1…HIE=&quot;</span>
                    {"\n\n"}
                    2. policy record: the prefixes you stand behind{"\n"}
                    {"   "}zone file:{"\n"}
                    {"     "}_prefixes._sworn.mailer.example.com. 3600 IN TXT{" "}
                    <span className="tok-k">
                      &quot;v=SWORN1; p=2001:db8:f00::/48; u=64;{" "}
                      <span className="tok-f">t=y</span>&quot;
                    </span>
                    {"\n\n"}
                    3. reverse-tree pointer (optional): publish in your reverse
                    zone if you{"\n"}
                    {"   "}control it; otherwise discovery uses your MTA&apos;s
                    forward-confirmed PTR{"\n"}
                    {"     "}_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa. 3600 IN TXT
                    &quot;v=SWORN1; d=mailer.example.com&quot;{"\n\n"}
                    notes:{"\n"}
                    {"  "}-{" "}
                    <span className="tok-f">t=y is set, so this is observe-only</span>
                    : receivers report sworn=none policy.testing=y{"\n"}
                    {"    "}and stake no reputation on you, for credit or blame.
                    Watch your traffic, then{"\n"}
                    {"    "}re-run with --testing=false to accept accountability.
                  </code>
                </pre>
                <p className="caption">
                  The command also prints a DNS-panel form of each record, for
                  providers without zone-file editing, and <C>--json</C> for a
                  provider API.
                </p>

                <h3>Publish them, then check from anywhere</h3>
                <pre className="code-block" tabIndex={0} role="region" aria-label="Terminal: publish and check commands">
                  <code>
                    <span className="tok-c">$</span> sworn record
                    mailer.example.com --selector 2026a{"\n"}
                    <span className="tok-c">$</span> sworn discover --ip
                    2001:db8:f00:1234::25
                  </code>
                </pre>
                <p className="caption">
                  Run <C>record</C> and <C>discover</C> against your own domain
                  and your MTA&rsquo;s egress address; the example names and
                  documentation addresses do not resolve.
                </p>

                <h3>What it looks like when it works, and when it does not</h3>
                <pre className="code-block" tabIndex={0} role="region" aria-label="Terminal: sworn verify results">
                  <code>
                    <span className="tok-c"># your own public key, as keygen printed it in step 1</span>
                    {"\n"}
                    <span className="tok-c">$</span> KEY=&apos;
                    <span className="tok-f">your public key</span>&apos;{"\n"}
                    <span className="tok-c">$</span> TOKEN=$(sworn sign --key
                    2026a.key --selector 2026a \{"\n"}
                    {"      "}--domain mailer.example.com --prefix
                    2001:db8:f00::/48){"\n\n"}
                    <span className="tok-c">
                      # against the record from step 2, which is still observe-only
                    </span>
                    {"\n"}
                    <span className="tok-c">$</span> sworn verify $TOKEN --ip
                    2001:db8:f00:1234::25 \{"\n"}
                    {"      "}--policy &apos;v=SWORN1; p=2001:db8:f00::/48; u=64;{" "}
                    <span className="tok-f">t=y</span>&apos; --key $KEY{"\n"}
                    <span className="tok-k out">
                      sworn=none policy.testing=y policy.wouldbe=pass
                      op=mailer.example.com unit=2001:db8:f00:1234::/64
                      observed=2001:db8:f00:1234::/64
                    </span>
                    {"\n"}
                    <span className="tok-c">$?</span> 4{"\n\n"}
                    <span className="tok-c">
                      # the same token, presented from outside the attested prefix
                    </span>
                    {"\n"}
                    <span className="tok-c">$</span> sworn verify $TOKEN --ip
                    2001:db8:999::25 \{"\n"}
                    {"      "}--policy &apos;v=SWORN1; p=2001:db8:f00::/48; u=64;{" "}
                    <span className="tok-f">t=y</span>&apos; --key $KEY{"\n"}
                    <span className="tok-k out">sworn=fail reason=off_prefix</span>
                    {"\n"}
                    <span className="tok-c">$?</span> 1{"\n\n"}
                    <span className="tok-c">
                      # the record genrecord --testing=false prints: no t=y
                    </span>
                    {"\n"}
                    <span className="tok-c">$</span> sworn verify $TOKEN --ip
                    2001:db8:f00:1234::25 \{"\n"}
                    {"      "}--policy &apos;v=SWORN1; p=2001:db8:f00::/48;
                    u=64&apos; --key $KEY{"\n"}
                    <span className="tok-k out">
                      sworn=pass op=mailer.example.com unit=2001:db8:f00:1234::/64
                      observed=2001:db8:f00:1234::/64
                    </span>
                    {"\n"}
                    <span className="tok-c">$?</span> 0
                  </code>
                </pre>
                <p className="caption">
                  <C>--policy</C> and <C>--key</C> hand <C>verify</C> the policy
                  record and the public key directly, so this runs before
                  anything is published; without them it fetches both from DNS.
                  Set <C>KEY</C> to the public key your own <C>keygen</C>{" "}
                  printed in step 1, not the sample key shown there: the token
                  is signed with your key, and against any other key the result
                  is <C>sworn=fail reason=bad_signature</C>. If you did not keep
                  it, it is the <C>pk=</C> value in the key record that{" "}
                  <C>genrecord</C> prints. The outputs shown do not depend on
                  the key.
                </p>
                <p className="caption">
                  A stolen key alone buys little: it can sign only for prefixes
                  the operator&rsquo;s published policy already authorises, and
                  a token verifies only from inside the prefix it names.
                </p>

                <h3>Integrations</h3>
                <p className="prose">
                  A{" "}
                  <a href="https://github.com/swornmail/swornmail-go">Postfix milter</a>{" "}
                  and an{" "}
                  <a href="https://github.com/swornmail/rspamd-swornmail">rspamd module</a>{" "}
                  are available for the receiving side. We wrote both; neither
                  implies any involvement by, or endorsement from, the Postfix or
                  rspamd projects.
                </p>
                <p className="prose">
                  Whatever reads the result must trust it only when it was
                  stamped inside your own boundary. A sender can write{" "}
                  <C>sworn=pass</C> into a message, and both integrations are set
                  up to fail open: while the one that removes forged results is
                  down, mail is still delivered and a filter that trusts an
                  inbound <C>sworn=pass</C> is scoring what the sender wrote. The
                  receiver guides for the{" "}
                  <a href="https://swornmail.dev/milter/#forged">milter</a> and{" "}
                  <a href="https://swornmail.dev/rspamd/#forged">rspamd</a> on
                  swornmail.dev cover the setup.
                </p>
                <p className="prose">
                  <a href="https://swornmail.dev/deploy/" className="with-arrow">Full operator guide<Arrow /></a>{" "}
                  on swornmail.dev, including every record tag and what to check
                  before leaving observe-only mode.
                </p>
              </section>

              {/* ============ testing mode ============ */}
              <section id="testing" className="event">
                <h2>
                  Publish <C>t=y</C> and stake nothing.
                </h2>
                <p className="lede">
                  The tooling publishes testing mode unless you explicitly turn
                  it off.
                </p>
                <div className="split">
                  <p>
                    An operator in testing mode whose checks would all pass is
                    reported as <C>sworn=none policy.testing=y</C> instead of{" "}
                    <C>pass</C>; a failing check is still reported as a failure.
                    Conforming receivers stake no reputation on them in either
                    direction, for credit or for blame. You can watch how your
                    traffic would be classified without having accepted
                    accountability for anything.
                  </p>
                  <p>
                    When you are satisfied, re-run <C>genrecord</C> with{" "}
                    <C>--testing=false</C> and publish the updated record. That
                    single change is the moment the oath is taken, and you decide
                    when to make it.
                  </p>
                </div>
                <div className="remark">
                  <p className="prose">
                    This is a conformance rule. A testing-mode operator reported
                    as passing is treated as a bug in this project, because
                    observe-only mode is no use if implementations score you
                    anyway.
                  </p>
                </div>
              </section>

              {/* ============ vs SPF/DKIM/DMARC ============ */}
              <section id="compare" className="event">
                <h2>It attests the connection, not the message.</h2>
                <p className="lede">
                  SwornMail replaces nothing. SPF, DKIM and DMARC answer
                  questions about a message and the domain it claims; RFC 9977
                  publishes how address space is divided. None of them says which
                  addresses are one accountable entity.
                </p>

                <div className="table-wrap" tabIndex={0} role="region" aria-label="Comparison with SPF, DKIM, DMARC and RFC 9977">
                  <table className="compare">
                    <thead>
                      <tr>
                        <th scope="col">Mechanism</th>
                        <th scope="col">What it authenticates</th>
                        <th scope="col">The question it answers</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">SPF</th>
                        <td>The sending host, against a domain&rsquo;s published list</td>
                        <td>
                          “Is this host <em>authorised</em> to send for the domain
                          this message claims?”
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">DKIM</th>
                        <td>The message content, cryptographically</td>
                        <td>
                          “Was this message signed by the domain it claims, and
                          unmodified since?”
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">DMARC</th>
                        <td>Alignment and policy</td>
                        <td>
                          “Do those results line up with the visible <C>From:</C>,
                          and what should I do if not?”
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">RFC 9977</th>
                        <td>
                          An address holder&rsquo;s published end-site size,
                          optionally RPKI-signed
                        </td>
                        <td>“How large is one end-site in this range?”</td>
                      </tr>
                      <tr className="ours">
                        <th scope="row">SwornMail</th>
                        <td>The connection&rsquo;s address space</td>
                        <td>
                          “Which addresses are <em>one accountable entity</em>, so
                          I have something stable to keep reputation on?”
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="remark flag">
                  <p className="prose">
                    <strong>“Doesn&rsquo;t SPF already list IPv6 ranges?”</strong>{" "}
                    It does, and it is a fair first objection. The difference is
                    what the range is <em>for</em>. An SPF range authorises hosts
                    for a domain a message claims, and is only meaningful once you
                    have a claimed identity to check it against. SwornMail&rsquo;s
                    prefix is an assertion about the address space itself: it
                    gives you a stable reputation key at connection time,
                    including for a sender whose domain you have never seen
                    before, and it names who has volunteered to be held
                    responsible for it.
                  </p>
                </div>
              </section>

              {/* ============ adoption ============ */}
              <section id="adoption" className="event">
                <h2>No public deployments yet.</h2>
                <p className="lede">SwornMail is new.</p>

                <div className="split">
                  <div>
                    <h3>What does exist</h3>
                    <ul className="plain">
                      <li>
                        A frozen <C>-01</C> wire format with 123 published
                        conformance vectors
                      </li>
                      <li>
                        Two independent implementations, in Go and Rust,
                        cross-checked by a differential harness
                      </li>
                      <li>
                        A sender CLI, a Postfix milter, and an rspamd module, all
                        written by us
                      </li>
                      <li>Apache-2.0, with a patent pledge</li>
                    </ul>
                  </div>
                  <div>
                    <h3>What we want</h3>
                    <p>
                      Operator feedback, more than adoption. If you run mail on
                      IPv6 and this is wrong, impractical, or solves a problem
                      you do not have, that is the most useful thing you could
                      tell us right now.
                    </p>
                    <p className="mt-3">
                      <a href="mailto:val@sworn.email">val@sworn.email</a>
                    </p>
                  </div>
                </div>

                {/*
                  ADOPTERS SECTION: intentionally disabled until there is a real one.

                  To enable: delete this comment wrapper and add real names. Styles
                  are deliberately not written yet, so the layout gets designed
                  around actual content rather than placeholders.

                  Do NOT populate this with Postfix or rspamd marks: we wrote those
                  integrations, and presenting them here would imply an endorsement
                  neither project has given.

                  <h3>Operators running SwornMail</h3>
                  <ul>
                    <li>Operator name: prefix count, since YYYY-MM</li>
                  </ul>
                  <blockquote>
                    <p>Quote from a named engineer at a real deploying operator.</p>
                    <footer>Name, Role, Operator</footer>
                  </blockquote>
                */}
              </section>

              {/* ============ status & limitations ============ */}
              <section id="status" className="event">
                <h2>What is settled, and what is not.</h2>

                <div className="split">
                  <div>
                    <h3>Settled</h3>
                    <ul className="plain">
                      <li>
                        The <C>-01</C> wire format is frozen: token bytes and the
                        record format do not change, and published vector cases
                        stay byte-identical as new ones are added. Within{" "}
                        <C>-01</C>, what verifiers accept has been corrected, for
                        example where two implementations read the same record
                        differently (see the{" "}
                        <a href="https://github.com/swornmail/spec/blob/main/CHANGELOG.md">
                          spec changelog
                        </a>
                        ).
                      </li>
                      <li>
                        123 conformance vectors (74 token, 39 record, 10 policy
                        authorisation), published in the spec repository.
                      </li>
                      <li>
                        Two implementations agree. A differential harness
                        generates an adversarial corpus and runs both verifiers
                        over it: 3,155 cases at the default setting, with zero
                        accept/reject or result divergences. A second harness
                        cross-checks record parsing between the Go and Lua
                        implementations across 266 cases, also with zero
                        divergences.
                      </li>
                      <li>
                        Apache-2.0. A provisional patent exists specifically to
                        keep the mechanism open, with a published pledge never to
                        assert it against implementations.
                      </li>
                    </ul>
                  </div>
                  <div>
                    <h3>Not settled</h3>
                    <ul className="plain">
                      <li>
                        <strong>This is not an IETF standard.</strong>{" "}
                        {DRAFT_SENTENCE} Nothing here is an RFC and nothing here
                        has IETF consensus.
                      </li>
                      <li>
                        No public deployments. Nobody is running this in
                        production, including us.
                      </li>
                      <li>
                        DNS-only mode is experimental in the current revision:
                        receivers should give it low weight until there is
                        operational experience.
                      </li>
                      <li>
                        The SMTP extension mode needs software that speaks the
                        extension; a milter cannot advertise it, because milters
                        can watch the SMTP conversation but cannot extend it.
                      </li>
                      <li>
                        Post-quantum signatures are designed for but not yet
                        registered.
                      </li>
                    </ul>
                  </div>
                </div>

                <div className="remark flag">
                  <p className="prose">
                    You can reproduce the differential figure above. The corpus
                    size is a parameter of the harness: run it yourself with a
                    larger fuzz count and the divergence count should stay at
                    zero. If it does not, please report it as a bug.
                  </p>
                </div>
              </section>

              {/* ============ get involved ============ */}
              <section id="involved" className="event">
                <h2>Tell us where it is wrong.</h2>
                <p className="lede">
                  We most want to hear from people who run mail on IPv6 at scale.
                </p>
                <div className="split three">
                  <div>
                    <h3>Read it</h3>
                    <ul className="plain">
                      <li>
                        <a href="https://swornmail.dev/">Reference documentation</a>
                      </li>
                      <li>
                        <a href="https://github.com/swornmail/spec">
                          Internet-Draft and threat model
                        </a>
                      </li>
                      <li>
                        <a href="https://github.com/swornmail/spec/tree/main/test-vectors">
                          Conformance vectors
                        </a>
                      </li>
                    </ul>
                  </div>
                  <div>
                    <h3>Run it</h3>
                    <ul className="plain">
                      <li>
                        <a href="https://github.com/swornmail/swornmail-go">
                          Go reference, CLI, Postfix milter
                        </a>
                      </li>
                      <li>
                        <a href="https://github.com/swornmail/swornmail">
                          Independent Rust verifier
                        </a>{" "}
                        (<a href="https://crates.io/crates/swornmail">crates.io</a>)
                      </li>
                      <li>
                        <a href="https://github.com/swornmail/rspamd-swornmail">rspamd module</a>
                      </li>
                    </ul>
                  </div>
                  <div>
                    <h3>Argue with it</h3>
                    <ul className="plain">
                      <li>
                        <a href="mailto:val@sworn.email">val@sworn.email</a>
                      </li>
                      <li>
                        <a href="https://github.com/swornmail/spec/issues">
                          Open an issue on the spec
                        </a>
                      </li>
                      <li>
                        IETF: the draft is headed for the <C>mailmaint</C> working
                        group
                      </li>
                    </ul>
                  </div>
                </div>
              </section>
            </div>


          </div>
        </main>
            <footer className="site-foot sheet">
              <div className="cols">
                <div>
                  <h2>Protocol</h2>
                  <ul>
                    <li><a href="https://swornmail.dev/">Documentation</a></li>
                    <li><a href="https://github.com/swornmail/spec">Specification</a></li>
                    <li>
                      <a href="https://github.com/swornmail/spec/blob/main/threat-model.md">Threat model</a>
                    </li>
                    <li><a href="#status">Status and limitations</a></li>
                  </ul>
                </div>
                <div>
                  <h2>Implementations</h2>
                  <ul>
                    <li><a href="https://github.com/swornmail/swornmail-go">Go</a></li>
                    <li><a href="https://github.com/swornmail/swornmail">Rust</a></li>
                    <li><a href="https://github.com/swornmail/rspamd-swornmail">rspamd</a></li>
                  </ul>
                </div>
                <div>
                  <h2>Contact</h2>
                  <ul>
                    <li><a href="mailto:val@sworn.email">val@sworn.email</a></li>
                    <li><a href="https://github.com/swornmail">github.com/swornmail</a></li>
                  </ul>
                </div>
              </div>
              <p>
                SwornMail is an open protocol, licensed Apache-2.0. Maintained by
                Val Kafedzhy. A provisional patent covering the mechanism is held
                personally and is pledged royalty-free: it exists to keep the
                mechanism open and will not be asserted against implementations.
              </p>
              <p className="!mt-3">
                This site sets no cookies, runs no analytics, and makes no
                external requests. Fonts are self-hosted.
              </p>
            </footer>
        </div>
      </div>
    </>
  );
}
