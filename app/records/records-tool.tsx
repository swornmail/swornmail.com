"use client";

import { useId, useState } from "react";
import { CopyCommand } from "../copy-command";
import { checkRecord, receiverAction, recordWarnings, tagMeaning } from "./lib/checker";
import type { CheckResult, Choice } from "./lib/checker";
import { generateRecords } from "./lib/generator";
import type { DnsRecord, Errors, Generation, Inputs } from "./lib/generator";

const initial: Inputs = {
  domain: "", selector: "", key: "", prefixes: "", unit: "64", rua: "", testing: true, pointers: true, dnsOnly: false,
};
const names = { key: "Key record", policy: "Policy record", pointer: "Reverse-tree pointer", consent: "Report-consent record" };

function Field({ name, label, value, placeholder, hint, error, multiline, change }: {
  name: string; label: string; value: string; placeholder?: string; hint?: string; error?: string;
  multiline?: boolean; change: (value: string) => void;
}) {
  const id = useId();
  const props = {
    id, name, value, placeholder, autoCapitalize: "none", autoComplete: "off", spellCheck: false,
    "aria-describedby": [hint && id + "-hint", error && id + "-error"].filter(Boolean).join(" ") || undefined,
    "aria-invalid": !!error,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(event.target.value),
  };
  return (
    <div className="rec-field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="field-hint" id={id + "-hint"}>{hint}</p>}
      {multiline ? <textarea {...props} rows={name === "record" ? 5 : 2} /> : <input {...props} />}
      {error && <p className="field-error" id={id + "-error"}>{error}</p>}
    </div>
  );
}

function Output({ record }: { record: DnsRecord }) {
  // Several pointers can be generated at once, so the heading, and every
  // copy button's accessible name, carries the prefix it is for.
  const title = names[record.kind] + (record.about ? (record.kind === "pointer" ? " for " : ", ") + record.about : "");
  return (
    <section className="record-output">
      <h4>{title}</h4>
      <p className="format-name">Zone file</p>
      <CopyCommand command={record.zone} label={title + " zone line"} />
      <p className="format-name">DNS panel{record.origin ? <>, in the zone <code>{record.origin}</code></> : ", absolute name"}</p>
      <dl className="panel-fields">
        {Object.entries({ Name: record.name, Type: "TXT", Value: record.value }).map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt><dd><CopyCommand command={text} label={title + " " + label.toLowerCase()} /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Generator() {
  const [inputs, setInputs] = useState(initial);
  const [result, setResult] = useState<Generation>();
  const errors: Errors = result && !result.ok ? result.errors : {};
  function update<K extends keyof Inputs>(name: K, value: Inputs[K]) {
    setInputs(previous => ({ ...previous, [name]: value }));
    setResult(previous => {
      if (!previous || previous.ok) return undefined;
      const errors = { ...previous.errors };
      delete errors[name];
      // DNS-only hides the selector and key, so their errors go with them.
      if (name === "dnsOnly" && value) {
        delete errors.selector;
        delete errors.key;
      }
      return Object.keys(errors).length ? { ok: false, errors } : undefined;
    });
  }
  function field(name: "domain" | "selector" | "key" | "prefixes" | "unit" | "rua", label: string, placeholder: string, hint?: string) {
    return <Field {...{ name, label, placeholder, hint }} value={inputs[name]} error={errors[name]}
      multiline={name === "prefixes"} change={value => update(name, value)} />;
  }
  return (
    <div className="rec-columns">
      <form noValidate onSubmit={event => {
        event.preventDefault();
        const next = generateRecords(inputs);
        setResult(next);
        if (!next.ok) {
          const first = event.currentTarget.elements.namedItem(Object.keys(next.errors)[0]);
          if (first instanceof HTMLElement) first.focus();
        }
      }}>
        <h2>Generate records</h2>
        <div className="field-pair">
          {field("domain", "Operator domain", "mailer.example.com")}
          {!inputs.dnsOnly && field("selector", "Selector", "2026a")}
        </div>
        <label className="rec-option">
          <input type="checkbox" checked={!!inputs.dnsOnly} onChange={e => update("dnsOnly", e.target.checked)} />
          <span>DNS-only<small>Policy and pointers only. No signing key; add one when you deploy signed tokens.</small></span>
        </label>
        {!inputs.dnsOnly && field("key", "Ed25519 public key", "Base64 public key", "Paste the public key printed by sworn keygen. Keep the private key file on your machine.")}
        {field("prefixes", "IPv6 prefixes", "2001:db8:f00::/48", "Enter one per line or separate them with commas.")}
        <div className="field-pair settings">
          {field("unit", "Unit length", "64")}
          {field("rua", "Report destination (optional)", "mailto:reports@example.com")}
        </div>
        <label className="rec-option">
          <input type="checkbox" checked={inputs.testing} onChange={e => update("testing", e.target.checked)} />
          <span>Testing mode <code>t=y</code><small>Observe traffic without staking reputation.</small></span>
        </label>
        <label className="rec-option">
          <input type="checkbox" checked={inputs.pointers} onChange={e => update("pointers", e.target.checked)} />
          <span>Include reverse-tree pointers<small>For /48 and /64 prefixes whose reverse zones you control.</small></span>
        </label>
        <button className="rec-submit" type="submit">Generate records <span aria-hidden="true">→</span></button>
      </form>
      <section className="rec-results" aria-label="Generator output">
        <h3>DNS records</h3>
        <p role="status" className="result-summary">
          {result?.ok ? `${result.records.length} records generated for ${inputs.domain}.` :
            Object.keys(errors).length ? "Check the marked fields." : "Enter your settings to get zone-file lines and DNS-panel values."}
        </p>
        {result?.ok ? <>
          {result.records.map(rec => <Output key={rec.zone} record={rec} />)}
          <h4>Publication notes</h4>
          <ul className="record-notes">{result.notes.map(note => <li key={note}>{note}</li>)}</ul>
          <h4>Then check them</h4>
          <p className="format-name">From a machine that can resolve DNS, once the records are published:</p>
          {result.checks.map(command => <CopyCommand key={command} command={command} label={command} />)}
        </> : <dl className="record-guide">
          <div><dt>Key record</dt><dd><code>&lt;selector&gt;._sworn</code></dd></div>
          <div><dt>Policy record</dt><dd><code>_prefixes._sworn</code></dd></div>
          <div><dt>Optional reverse-tree pointer</dt><dd><code>_sworn.&lt;nibbles&gt;.ip6.arpa.</code></dd></div>
        </dl>}
      </section>
    </div>
  );
}

function Checker() {
  const [input, setInput] = useState("");
  const [origin, setOrigin] = useState("");
  const [choice, setChoice] = useState<Choice>("auto");
  const [result, setResult] = useState<CheckResult>();
  // Receiver selection comes first: a record receivers never read is
  // "Ignored" whether or not it would also parse.
  let verdict = "Valid";
  if (result?.ok && result.bare) verdict = "Valid TXT value";
  if (result?.ok && result.conditional) verdict = "Valid, depending on your zone";
  if (result?.ok && result.ednsOnly) verdict = "Valid TXT, deliverable only without EDNS";
  if (result?.ok && result.undeliverable) verdict = "Valid TXT, but too large to deliver";
  if (result && !result.ok) {
    verdict = "Malformed";
    if (result.unsupported) verdict = "Unsupported";
    if (result.ambiguous) verdict = "Choose a record kind";
    if (result.presentation) verdict = "Can't read this zone syntax";
    // The role, or whether receivers read this name at all, depends on an
    // alias or origin this page can't see; a value problem for the guessed
    // role is then secondary, never the verdict.
    else if (result.conditional && !result.ambiguous) verdict = "Depends on your DNS setup";
  }
  if (result?.ignored) verdict = "Ignored by receivers";
  const problem = result && !result.ok ? (result.ignored || (result.conditional && !result.presentation) ? "Also: " : "") + result.reason : undefined;
  return (
    <div className="rec-columns">
      <form onSubmit={event => { event.preventDefault(); setResult(checkRecord(input, choice, origin)); }}>
        <h2>Check a record</h2>
        <div className="rec-field">
          <label htmlFor="kind">Record kind</label>
          <select id="kind" value={choice} onChange={e => { setChoice(e.target.value as Choice); setResult(undefined); }}>
            <option value="auto">Auto-detect</option>
            {Object.entries(names).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </div>
        <Field name="record" label="TXT value or zone-file line" multiline value={input}
          placeholder="v=SWORN1; p=2001:db8:f00::/48; u=64; t=y"
          error={problem}
          change={text => { setInput(text); setResult(undefined); }} />
        <Field name="origin" label="Zone origin (optional)" value={origin} placeholder="mailer.example.com"
          hint="The zone a relative name or @ belongs to, as in $ORIGIN. Leave empty for absolute names."
          change={text => { setOrigin(text); setResult(undefined); }} />
        <button type="submit" className="rec-submit">Check record <span aria-hidden="true">→</span></button>
      </form>
      <section className="rec-results" aria-label="Checker output">
        <h3>Check result</h3>
        <p role="status" className="result-summary">
          {result ? [verdict, result.kind && names[result.kind], result.ignored, result.conditional, problem].filter(Boolean).join(" · ") :
            "Paste one record to check its syntax and see how a receiver reads it."}
        </p>
        {result?.fixed && <>
          <p className="format-name">Publish it with this opening instead:</p>
          <CopyCommand command={result.fixed} label="Corrected TXT value" />
        </>}
        {result?.ok && result.bare && <p className="field-hint">Only the value was checked. Paste the whole zone-file line to check the DNS name too.</p>}
        {result?.ok && <p className="receiver-action">{receiverAction(result.record, result.owner, origin, result.name)}</p>}
        {result?.notes.map((note, index) => (
          <p key={"n" + index} className="record-warning"><strong>Check this:</strong> {note}</p>
        ))}
        {result?.ok && recordWarnings(result.tags, result.kind, result.record).map((warning, index) => (
          <p key={index} className="record-warning"><strong>Check this:</strong> {warning}</p>
        ))}
        {!!result?.tags.length && <>
          <h4>Record tags</h4>
          <dl className="record-tags">{result.tags.map((tag, index) => <div key={index}>
            <dt><code>{tag.name}={tag.value}</code></dt><dd>{tagMeaning(tag.name, result.kind)}</dd>
          </div>)}</dl>
        </>}
      </section>
    </div>
  );
}

export function RecordsTool() {
  const [mode, setMode] = useState<"generate" | "check">("generate");
  return (
    <div className="records-tool">
      <div className="rec-modes" role="group" aria-label="Record tools">
        <button type="button" aria-pressed={mode === "generate"} aria-controls="generate" onClick={() => setMode("generate")}>Generate</button>
        <button type="button" aria-pressed={mode === "check"} aria-controls="check" onClick={() => setMode("check")}>Check</button>
      </div>
      <div hidden={mode !== "generate"} id="generate"><Generator /></div>
      <div hidden={mode !== "check"} id="check"><Checker /></div>
    </div>
  );
}
