import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkRecord, receiverAction, recordWarnings } from "../app/records/lib/checker.ts";
import { parseRecord } from "../app/records/lib/parser.ts";
import { generateRecords } from "../app/records/lib/generator.ts";

const vectors = JSON.parse(readFileSync(new URL("./fixtures/v1.json", import.meta.url), "utf8"));
for (const { name, kind, txt, expect } of vectors.records) {
  test(name, () => {
    if (expect === "ok") assert.equal(parseRecord(txt, kind).kind, kind);
    else { assert.equal(expect, "error"); assert.throws(() => parseRecord(txt, kind)); }
    for (const choice of [kind, "auto"]) assert.equal(checkRecord(txt, choice).ok, expect === "ok");
  });
}

test("baseline key and policy", () => {
  assert.equal(parseRecord(vectors.key_record, "key").publicKey, Buffer.from(vectors.ed25519_public_hex, "hex").toString("base64"));
  assert.equal(parseRecord(vectors.policy_record, "policy").prefixes[0].text, "2001:db8:f00::/48");
});

// These vectors test authorization of a token after parsing the policy.
// Each policy is well formed, even when the subsequent authorization fails.
for (const vector of vectors.authorization) {
  test("parse policy from " + vector.name, () => {
    const policy = parseRecord(vector.policy_record, "policy");
    assert.equal(policy.unit, Number(/u=(\d+)/.exec(vector.policy_record)?.[1] ?? 64));
    assert.equal(policy.testing, vector.policy_record.includes("t=y"));
    assert.deepEqual(policy.prefixes.map(p => p.text), /p=([^;]+)/.exec(vector.policy_record)?.[1].split(",") ?? []);
  });
}

const example = {
  domain: "mailer.example.com", selector: "2026a", prefixes: "2001:db8:f00::/48", unit: "64",
  key: "fNHryB1muA5Jo+1L8bqtFWDUzNPBPrZsoVQPAmIGHIE=", testing: true, pointers: true, rua: "",
};
test("Deploy example, both output formats and reverse name", () => {
  const { records, notes } = generateRecords(example);
  const expected = [
    [`2026a._sworn.mailer.example.com`, "2026a._sworn", `v=SWORN1; k=ed25519; pk=${example.key}`],
    ["_prefixes._sworn.mailer.example.com", "_prefixes._sworn", "v=SWORN1; p=2001:db8:f00::/48; u=64; t=y"],
    ["_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa", "_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa.", "v=SWORN1; d=mailer.example.com"],
  ];
  assert.equal(records.length, expected.length);
  for (const [i, record] of records.entries()) {
    const [qname, name, value] = expected[i];
    assert.deepEqual([record.name, record.value, record.zone], [name, value, `${qname}. 3600 IN TXT "${value}"`]);
    for (const pasted of [record.zone, record.value]) assert.equal(checkRecord(pasted).record.kind, record.kind);
  }
  assert.match(notes[0], /observe-only/);
});

test("generator enforces CLI publication rules at the input field", () => {
  const long = "a".repeat(63);
  for (const [field, value] of [
    ["prefixes", ""], ["prefixes", Array(65).fill(example.prefixes).join(",")],
    ["prefixes", "2001:db8::/48,2001:DB8:0:0:0:0:0:0/48"],
    ...["2001:db8::1/48", "2001:0::/48", "2002:db8::/32", "fd00::/32", "192.0.2.0/24", "2001:db8::/31", "2001:db8::/65"].map(p => ["prefixes", p]),
    ["unit", "47"], ["unit", "65"], ["unit", ""], ["unit", "64.0"], ["rua", "mailto:a..b@example.com"],
    ["domain", "example.com."], ["domain", [long,long,long,"a".repeat(45)].join(".")],
    ["selector", "a.b"], ["selector", "-a"], ["selector", long+"a"], ["key", example.key + "; x=y"],
    ["key", Buffer.alloc(64).toString("base64")], ["key", "AgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="],
  ]) assert.ok(generateRecords({ ...example, [field]: value }).errors[field], field + " " + value);
});

test("long policy splits at 255 octets and round-trips with notes", () => {
  const prefixes = Array.from({ length: 64 }, (_, i) => `2001:db8:${i.toString(16)}::/48`);
  const result = generateRecords({ ...example, prefixes: prefixes.join("\n"), pointers: false, testing: false, rua: "mailto:user@other.example" });
  // key, policy, and the consent record other.example must publish
  assert.equal(result.records.length, 3);
  const policy = result.records[1];
  const chunks = [...policy.zone.matchAll(/"([^"]*)"/g)].map(m => m[1]);
  assert.equal(chunks[0].length, 255);
  assert.equal(chunks.join(""), policy.value);
  assert.equal(checkRecord(policy.zone).record.prefixes.length, 64);
  assert.doesNotMatch(policy.value, /; t=/);
  assert.equal(result.records[2].zone, 'mailer.example.com._report._sworn.other.example. 3600 IN TXT "v=SWORN1"');
  assert.match(result.notes.join(" "), /other\.example has to publish the consent record/);
  assert.match(result.notes.join(" "), /character-strings/);
  assert.equal(checkRecord(policy.value + ",broken", "policy").ok, false); // invalid rua
  assert.equal(checkRecord("v=SWORN1; p=" + prefixes.join(",") + ",broken").record.prefixes.length, 64);
});

test("explicit kind, owner, unknown tags and DNS character-strings", () => {
  assert.equal(checkRecord("v=SWORN1; d=MAILER.Example").record.domain, "mailer.example");
  assert.equal(checkRecord("v=SWORN1; d=-bad", "pointer").ok, false);
  assert.equal(checkRecord("v=SWORN1; d=example.com; p=", "policy").ok, true);
  assert.equal(checkRecord("v=SWORN1; d=example.com; p=").ambiguous, true);
  assert.equal(checkRecord('_prefixes._sworn.Example. TXT "v=SW" "ORN1; d=x" ; comment').record.kind, "policy");
  assert.equal(checkRecord('_prefixes._sworn.Example. TXT "v=SWORN1; x=\\010"').ok, false);
  assert.equal(checkRecord('v=SWORN1\n').ok, false);
  assert.equal(checkRecord('v=SWORN1; pk=bad; k=future').reason.includes("sworn=none"), true);
  assert.equal(checkRecord("v=SWORN1; x=1; x=2").ok, false);
  assert.equal(checkRecord("v=SWORN1; p=2001:db8::/56; u=48").ok, false);
  assert.equal(checkRecord('v=SWORN1; p=2001:db8::0.0.0.0/48').record.prefixes[0].text, "2001:db8::/48");
  assert.equal(checkRecord('v=SWORN1; t=future:y').record.testing, true);
  assert.equal(checkRecord('v=SWORN1; rua=mailto:x..y@example.com').ok, false);
});

for (const vector of vectors.cases.filter(v => v.public_key_hex)) {
  test("parse public key from " + vector.name, () => {
    // The reference accepts the point as a record key. Signature verification
    // later rejects a small-order key in either of these token cases.
    const key = Buffer.from(vector.public_key_hex, "hex").toString("base64");
    assert.equal(parseRecord("v=SWORN1; k=ed25519; pk=" + key, "key").publicKey, key);
  });
}

test("only eligible prefixes produce pointers and short prefixes get a note", () => {
  const { records, notes } = generateRecords({ ...example, prefixes: "2001:db8::/32,2001:db8:f00:1234::/64" });
  assert.equal(records.filter(r => r.kind === "pointer").length, 1);
  assert.equal(records[2].name, "_sworn.4.3.2.1.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa.");
  assert.match(notes.join(" "), /shorter than \/48/);
});

test("a malformed record keeps readable tags for the breakdown", () => {
  const result = checkRecord("v=SWORN1; u=64; u=48");
  assert.equal(result.ok, false);
  assert.match(result.reason, /Duplicate/);
  assert.equal(result.tags.length, 3);
});

test("one-line grouped TXT strings join without inserting spaces", () => {
  const result = checkRecord('_prefixes._sworn IN 1h TXT ("v=SW" "ORN1; t=y") ; test');
  assert.equal(result.record.testing, true);
});

test("an uppercase testing tag parses but is flagged as live", () => {
  const result = checkRecord("v=SWORN1; p=2001:db8:f00::/48; T=y");
  assert.equal(result.ok, true);
  assert.equal(result.record.testing, false);
  const warnings = recordWarnings(result.tags, result.kind);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /testing mode is off/);
  assert.deepEqual(recordWarnings(checkRecord("v=SWORN1; p=2001:db8:f00::/48; t=y").tags, "policy"), []);
});

test("a value receivers never select is reported as ignored, with the fix", () => {
  for (const value of ["v = SWORN1; p=2001:db8:f00::/48", " v=SWORN1; p=2001:db8:f00::/48", "; v=SWORN1; p=2001:db8:f00::/48"]) {
    const result = checkRecord(value);
    assert.equal(result.ok, true);
    assert.match(result.ignored, /begins with exactly v=SWORN1/);
    assert.equal(result.fixed, "v=SWORN1; p=2001:db8:f00::/48");
    assert.equal(checkRecord(result.fixed).ignored, undefined);
  }
  assert.equal(checkRecord("v=SWORN1; p=2001:db8:f00::/48").bare, true);
});

test("zone-line DNS names are checked against the record's role", () => {
  const ptr = '"v=SWORN1; d=mailer.example.com"';
  const ignored = name => checkRecord(name).ignored;
  // A non-canonical pointer name may still be a CNAME target: conditional.
  assert.equal(ignored(`_sworn.0.ip6.arpa. TXT ${ptr}`), undefined);
  assert.match(checkRecord(`_sworn.0.ip6.arpa. TXT ${ptr}`).conditional, /1 nibble,.*CNAME/s);
  assert.equal(ignored(`_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa. TXT ${ptr}`), undefined);
  assert.equal(ignored(`_sworn.4.3.2.1.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa. TXT ${ptr}`), undefined);
  // A policy or key elsewhere may be a CNAME target, so it is conditional.
  assert.match(checkRecord('wrong.example. TXT "v=SWORN1; p=2001:db8::/32"').conditional, /CNAME/);
  // A legal DNS name that isn't the canonical one can still be a CNAME
  // target; only a name no zone can hold is ignored outright.
  assert.match(checkRecord('_prefixes._sworn.-bad.example. TXT "v=SWORN1; p=2001:db8::/32"').conditional, /target of a CNAME/);
  assert.match(checkRecord('bad_sel._sworn.mailer.example.com. TXT "v=SWORN1; k=ed25519; pk=fNHryB1muA5Jo+1L8bqtFWDUzNPBPrZsoVQPAmIGHIE="').conditional, /target of a CNAME/);
  assert.match(ignored(`_prefixes._sworn.${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}. TXT "v=SWORN1; p=2001:db8::/32"`), /at most 253/);
  // relative names are checked as far as they go, with a note on the assumption
  const relative = checkRecord('_prefixes._sworn TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(relative.ignored, undefined);
  assert.match(relative.conditional, /origin is the operator domain/);
});

test("report-consent records are recognised by their DNS name", () => {
  const result = checkRecord('mailer.example.com._report._sworn.other.example. 3600 IN TXT "v=SWORN1"');
  assert.equal(result.ok, true);
  assert.equal(result.kind, "consent");
  assert.equal(result.ignored, undefined);
});

test("a policy over 64 prefixes passes parsing but gets a publication note", () => {
  const items = Array.from({ length: 65 }, (_, i) => `2001:db8:${i.toString(16)}::/48`);
  const result = checkRecord("v=SWORN1; p=" + items.join(","));
  assert.equal(result.ok, true);
  assert.equal(result.record.prefixes.length, 64);
  assert.match(result.notes.join(" "), /lists 65 prefixes.*2001:db8:40::\/48/);
});

test("zone syntax follows BIND: TTL range, touching strings, parentheses", () => {
  const owner = "_prefixes._sworn.mailer.example.com.";
  assert.match(checkRecord(`${owner} 999999999999 IN TXT "v=SWORN1"`).reason, /at most 4294967295/);
  assert.equal(checkRecord(`${owner} 2147483647 IN TXT "v=SWORN1; p=2001:db8::/32"`).ok, true);
  assert.equal(checkRecord(`${owner} 1w2d IN TXT "v=SWORN1; p=2001:db8::/32"`).ok, true);
  assert.equal(checkRecord(`${owner} IN TXT "v=SW""ORN1; p=2001:db8::/32"`).ignored, undefined);
  const multiline = checkRecord(`${owner} 3600 IN TXT ( "v=SWORN1; "  ; comment\n  "p=2001:db8::/32" )`);
  assert.equal(multiline.ok, true);
  assert.equal(multiline.record.prefixes[0].text, "2001:db8::/32");
  assert.equal(checkRecord(`${owner} TXT "v=SWORN1"\n${owner} TXT "v=SWORN1"`).ok, false);
});

test("TXT data beyond one DNS record's capacity is malformed", () => {
  const huge = `mailto:${"a".repeat(65535)}@example.com`;
  const result = checkRecord(`v=SWORN1; p=2001:db8::/32; rua=${huge}`, "policy");
  assert.equal(result.ok, false);
  assert.match(result.reason, /at most 65535/);
});

test("SMTP length limits on rua: note in the checker, error in the generator", () => {
  const long = `mailto:${"a".repeat(65)}@mailer.example.com`;
  assert.match(checkRecord(`v=SWORN1; p=2001:db8::/32; rua=${long}`).notes.join(" "), /local part is 65/);
  assert.match(generateRecords({ ...example, rua: long }).errors.rua, /at most 64/);
});

test("consent owner over 253 octets is refused before it is recommended", () => {
  const far = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(50), "example"].join(".");
  const result = generateRecords({ ...example, rua: `mailto:r@${far}` });
  assert.equal(result.ok, false);
  assert.match(result.errors.rua, /octets; DNS names are at most 253/);
});

test("DNS-only generation needs no selector or key and ends with the CLI checks", () => {
  const result = generateRecords({ ...example, selector: "", key: "", dnsOnly: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.records.map(r => r.kind), ["policy", "pointer"]);
  assert.deepEqual(result.checks, ["sworn record mailer.example.com", "sworn discover --ip <one of your MTA's IPv6 addresses>"]);
  assert.doesNotMatch(result.notes.join(" "), /--testing=false/);
  assert.match(generateRecords(example).checks[0], /--selector 2026a/);
});

test("key and prefix fields trim whitespace exactly as Go's strings.TrimSpace", () => {
  assert.equal(generateRecords({ ...example, key: "\u0085" + example.key + " " }).ok, true);
  assert.equal(generateRecords({ ...example, key: "﻿" + example.key }).ok, false);
  assert.equal(generateRecords({ ...example, prefixes: " " + example.prefixes }).ok, true);
  assert.equal(generateRecords({ ...example, prefixes: "﻿" + example.prefixes }).ok, false);
});

test("several pointers get distinct labels", () => {
  const result = generateRecords({ ...example, prefixes: "2001:db8:f00::/48\n2001:db8:f01:1::/64" });
  const abouts = result.records.filter(r => r.kind === "pointer").map(r => r.about);
  assert.deepEqual(abouts, ["2001:db8:f00::/48", "2001:db8:f01:1::/64"]);
});

// ---- second review round --------------------------------------------------

const PK = "fNHryB1muA5Jo+1L8bqtFWDUzNPBPrZsoVQPAmIGHIE=";

// Receivers never query these names directly, but a CNAME at the canonical
// name can point to them (the policy case was confirmed through Go discovery
// against BIND), so the verdict is conditional, not ignored.
test("absolute owners without an operator domain are only CNAME targets", () => {
  const policy = checkRecord('_prefixes._sworn. IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(policy.ignored, undefined);
  assert.match(policy.conditional, /no operator domain.*CNAME/s);
  assert.match(checkRecord(`s._sworn. IN TXT "v=SWORN1; k=ed25519; pk=${PK}"`).conditional, /no operator domain.*CNAME/s);
});

test("a relative pointer with too many nibbles works only as a CNAME target", () => {
  const r = checkRecord('_sworn.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0 IN TXT "v=SWORN1; d=mailer.example.com"');
  assert.equal(r.ignored, undefined);
  assert.match(r.conditional, /17 nibbles.*CNAME/s);
});

test("relative names get a conditional verdict, and a zone origin completes them", () => {
  const bare = checkRecord('_sworn IN TXT "v=SWORN1; d=mailer.example.com"');
  assert.equal(bare.ignored, undefined);
  assert.match(bare.conditional, /12 or 16 nibbles/);
  const full = checkRecord('_sworn IN TXT "v=SWORN1; d=mailer.example.com"', "auto", "0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa");
  assert.equal(full.ignored, undefined);
  assert.equal(full.conditional, undefined);
  const apex = checkRecord('@ IN TXT "v=SWORN1; p=2001:db8::/32"', "auto", "_prefixes._sworn.mailer.example.com");
  assert.equal(apex.ok, true);
  assert.equal(apex.ignored, undefined);
  assert.equal(apex.conditional, undefined);
});

test("a key or policy elsewhere is usable only through a CNAME", () => {
  const r = checkRecord('policy.esp.example. IN TXT "v=SWORN1; p=2001:db8::/32"', "policy");
  assert.equal(r.ignored, undefined);
  assert.match(r.conditional, /CNAME/);
});

test("owner names are folded only for ASCII letters", () => {
  assert.equal(checkRecord(`K._sworn.mailer.example.com. IN TXT "v=SWORN1; k=ed25519; pk=${PK}"`).presentation, true);
  const upper = checkRecord(`K._sworn.Mailer.Example.COM. IN TXT "v=SWORN1; k=ed25519; pk=${PK}"`);
  assert.equal(upper.ignored, undefined);
});

test("receiver selection is reported even when the record is also malformed", () => {
  const r = checkRecord(" v=SWORN1; p=bad");
  assert.equal(r.ok, false);
  assert.match(r.ignored, /exactly v=SWORN1/);
  const mixed = checkRecord(";v=SWORN1; p=2001:db8::/32; k=ed25519");
  assert.equal(mixed.ambiguous, true);
  assert.match(mixed.ignored, /exactly v=SWORN1/);
});

test("the relative consent record the generator prints checks as consent", () => {
  const r = checkRecord('mailer.example.com._report._sworn IN TXT "v=SWORN1"', "auto", "reports.example.net");
  assert.equal(r.kind, "consent");
  assert.equal(r.ignored, undefined);
  assert.match(receiverAction(r.record, r.owner, "reports.example.net"), /reports\.example\.net publishes this record/);
  assert.match(receiverAction(r.record, r.owner, "reports.example.net"), /Receivers send those reports/);
});

test("a policy whose rua needs an impossible consent name is flagged", () => {
  const long = ["a", "b", "c"].map(c => c.repeat(60)).join(".") + "." + "d".repeat(40) + ".example";
  const r = checkRecord(`_prefixes._sworn.mailer.example.com. IN TXT "v=SWORN1; p=2001:db8::/32; rua=mailto:r@" "${long}"`);
  assert.equal(r.ok, true);
  assert.ok(r.notes.some(n => /265 octets/.test(n)));
});

test("an uppercase T is only called live when testing is really off", () => {
  const both = checkRecord("v=SWORN1; t=y; T=y");
  assert.match(recordWarnings(both.tags, both.kind, both.record)[0], /which is set/);
  const only = checkRecord("v=SWORN1; T=y");
  assert.match(recordWarnings(only.tags, only.kind, only.record)[0], /testing mode is off/);
});

test("BIND-valid presentation forms are accepted", () => {
  for (const line of [
    '_prefixes._sworn.mailer.example.com. IN TXT v=SW"ORN1; p=2001:db8::/32"',
    '_prefixes._sworn.mailer.example.com. ( IN TXT "v=SWORN1; p=2001:db8::/32" )',
    '_prefixes._sworn.mailer.example.com. IN TXT "v=SWORN1; p=2001:db8::/32"\n; trailing comment',
  ]) {
    const r = checkRecord(line);
    assert.equal(r.ok, true, line);
    assert.equal(r.ignored, undefined, line);
  }
});

test("an indented line has no owner, and an indented owner is a zone error", () => {
  const omitted = checkRecord('  3600 IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(omitted.ok, true);
  assert.ok(omitted.notes.some(n => /previous record's name/.test(n)));
  const bad = checkRecord('  _prefixes._sworn.mailer.example.com. IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(bad.ok, false);
  assert.equal(bad.presentation, true);
});

test("TTLs: over 2^32-1 is a zone error, over 2^31-1 only a warning", () => {
  const huge = checkRecord('_prefixes._sworn.mailer.example.com. 999999999999 IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(huge.presentation, true);
  const high = checkRecord('_prefixes._sworn.mailer.example.com. 4294967295 IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(high.ok, true);
  assert.ok(high.notes.some(n => /RFC 2181/.test(n)));
});

test("two records, or a different record type, are zone errors, not malformed SWORN", () => {
  const two = checkRecord('_prefixes._sworn.a.example. IN TXT "v=SWORN1; p=2001:db8::/32"\n_prefixes._sworn.b.example. IN TXT "v=SWORN1"');
  assert.equal(two.presentation, true);
  assert.equal(checkRecord("mailer.example.com. IN CNAME policy.esp.example.").presentation, true);
});

test("a record near the RDATA limit gets a size note that depends on what is known", () => {
  // No DNS name: whether it fits depends on the name and EDNS, so the note
  // is conditional, not "impossible".
  const r = checkRecord("v=SWORN1; p=2001:db8::/32; x=" + "a".repeat(65150));
  assert.equal(r.ok, true);
  assert.ok(r.notes.some(n => /close to the 65,535-octet limit/.test(n)));
  assert.ok(!r.notes.some(n => /no server can deliver/.test(n)));
});

test("generated panel names say which zone they are relative to", () => {
  const g = generateRecords({ domain: "mailer.example.com", selector: "2026a", key: PK, prefixes: "2001:db8:f00::/48", unit: "64", testing: true, pointers: true, rua: "mailto:r@reports.example.net" });
  assert.equal(g.ok, true);
  assert.equal(g.records.find(r => r.kind === "policy").origin, "mailer.example.com");
  assert.equal(g.records.find(r => r.kind === "pointer").origin, undefined);
  assert.equal(g.records.find(r => r.kind === "consent").origin, "reports.example.net");
  assert.match(g.notes[0], /policy\.wouldbe=pass/);
});


const zoneLine = (owner, rdata) => {
  // A policy value split into 255-octet strings, so its RDATA is exactly `rdata`.
  const strings = Math.ceil(rdata / 256);
  const text = "v=SWORN1; p=2001:db8::/32; x=" + "a".repeat(rdata - strings - 29);
  const chunks = text.match(/.{1,255}/g).map(c => `"${c}"`).join(" ");
  return `${owner} IN TXT ${chunks}`;
};

test("the opening correction keeps every other octet and is offered only when it parses", () => {
  const safe = checkRecord(" v=SWORN1; p=2001:db8:f00::/48; t=y");
  assert.equal(safe.fixed, "v=SWORN1; p=2001:db8:f00::/48; t=y");
  const spaced = checkRecord("v = SWORN1; p=2001:db8:f00::/48; t=y");
  assert.equal(spaced.fixed, "v=SWORN1; p=2001:db8:f00::/48; t=y");
  // The pasted value carries a line break, so no publishable
  // correction exists; offering one used to drop t=y.
  const broken = checkRecord(" v=SWORN1; p=2001:db8:f00::/48; t=y\n; x=ok");
  assert.ok(broken.ignored);
  assert.equal(broken.fixed, undefined);
});

test("zone syntax the checker can't read with certainty is refused, not guessed", () => {
  for (const line of [
    '_prefixes\\._sworn.escaped.example.test. IN TXT "v=SWORN1; p=2001:db8::/32"',
    '\\@ IN TXT "v=SWORN1; p=2001:db8::/32"',
    'txt IN TXT "v=SWORN1; p=2001:db8::/32"',
    '_prefixes._sworn.x.test. IN TXT ( ( "v=SWORN1; p=2001:db8::/32" ) )',
  ]) {
    const r = checkRecord(line, "auto", "x.test");
    assert.equal(r.presentation, true, line);
    assert.match(r.reason, /Can't read this zone syntax/);
  }
  // Comment-only lines before an indented record no longer hide its owner column.
  const indented = checkRecord('; note\n  _prefixes._sworn.x.test. IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(indented.presentation, true);
  assert.match(indented.reason, /no owner name/);
});

test("the owner is resolved and folded once, before the role is chosen", () => {
  const at = checkRecord('@ IN TXT "v=SWORN1"', "auto", "mailer.example.com._report._sworn.reports.example.net");
  assert.equal(at.kind, "consent");
  assert.equal(at.conditional, undefined);
  const upper = checkRecord('MAILER.EXAMPLE.COM._REPORT._SWORN.REPORTS.EXAMPLE.NET. IN TXT "v=SWORN1"');
  assert.equal(upper.kind, "consent");
  assert.equal(upper.ignored, undefined);
  const root = checkRecord('_prefixes._sworn.x.test IN TXT "v=SWORN1; p=2001:db8::/32"', "auto", ".");
  assert.equal(root.conditional, undefined);
  assert.equal(root.ignored, undefined);
  const bare = checkRecord('_prefixes IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.match(bare.conditional, /origin is _sworn\.<operator domain>/);
  assert.doesNotMatch(bare.conditional, /only through a CNAME/);
});

test("CNAME advice checks DNS name limits first", () => {
  const vendor = checkRecord('_prefixes._sworn._vendor.example.test. IN TXT "v=SWORN1; p=2001:db8::/32"');
  assert.equal(vendor.ignored, undefined);
  assert.match(vendor.conditional, /target of a CNAME/);
  const long = checkRecord(`${"a".repeat(64)}.example.test. IN TXT "v=SWORN1; p=2001:db8::/32"`, "policy");
  assert.match(long.ignored, /at most 63/);
  assert.equal(long.conditional, undefined);
});

test("the DNS name and the value are judged independently", () => {
  const r = checkRecord('_sworn.0.ip6.arpa. IN TXT "v=SWORN1; d=bad..name"');
  assert.equal(r.ok, false);
  assert.match(r.conditional, /1 nibble/);
  assert.match(r.reason, /valid operator domain/);
  // On a canonical name the value problem is the verdict, and both show.
  const canon = checkRecord('_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa. IN TXT "v=SWORN1; d=bad..name"');
  assert.equal(canon.conditional, undefined);
  assert.match(canon.reason, /valid operator domain/);
});

test("the size note uses the real name length and never calls a fitting record impossible", () => {
  const owner = "_prefixes._sworn.mailer.example.com.";
  // BIND returned a complete 65,530-octet TCP answer for 65,465 RDATA octets.
  const fits = checkRecord(zoneLine(owner, 65465));
  assert.ok(!fits.notes.some(n => /no server can deliver/.test(n)), fits.notes.join(" | "));
  const tooBig = checkRecord(zoneLine(owner, 65500));
  assert.ok(tooBig.notes.some(n => /no server can deliver/.test(n)), tooBig.notes.join(" | "));
});

// Round of fixes from the fourth external review. Expected verdicts were
// checked against the Go reference: EligibleSource rejects fd00::, 2001::/32
// and 2002::/16 sources before any discovery query; ParseRecord accepts the
// generator's key under an ip6.arpa domain; a 238-octet d= leads to a
// 255-octet policy name no resolver can query.

const zoneStrings = text => text.match(/.{1,255}/gs).map(s => `"${s}"`).join(" ");

test("an ineligible pointer name is only an alias target; an unqueryable policy name is ignored", () => {
  const at = nibbles => `_sworn.${nibbles}.ip6.arpa. IN TXT "v=SWORN1; d=mailer.example.com"`;
  // Receivers never query these names, but a CNAME from an eligible pointer
  // name can point at one (Go confirmed the operator that way).
  assert.match(checkRecord(at("0.0.0.0.0.0.0.0.0.0.d.f")).conditional, /fd00::\/48, outside global unicast.*CNAME/s);
  assert.match(checkRecord(at("0.0.0.0.0.0.0.0.1.0.0.2")).conditional, /Teredo/);
  assert.match(checkRecord(at("0.0.0.0.0.0.d.c.2.0.0.2")).conditional, /6to4/);
  assert.equal(checkRecord(at("0.0.0.0.0.0.0.0.0.0.d.f")).ignored, undefined);
  const usable = checkRecord(at("0.0.f.0.8.b.d.0.1.0.0.2"));
  assert.equal(usable.ok, true);
  assert.equal(usable.ignored, undefined);
  const long = ["a", "b", "c"].map(c => c.repeat(63)).join(".");
  const d238 = `${long}.${"d".repeat(46)}`;
  assert.match(checkRecord(at("0.0.f.0.8.b.d.0.1.0.0.2").replace("mailer.example.com", d238)).ignored, /255 octets of DNS name/);
  const d236 = `${long}.${"d".repeat(44)}`;
  assert.equal(checkRecord(at("0.0.f.0.8.b.d.0.1.0.0.2").replace("mailer.example.com", d236)).ignored, undefined);
});

test("auto-detect reads a key under an ip6.arpa operator domain as a key", () => {
  const r = checkRecord(`2026a._sworn.b.d.0.1.0.0.2.ip6.arpa. IN TXT "v=SWORN1; k=ed25519; pk=${PK}"`);
  assert.equal(r.kind, "key");
  assert.equal(r.ok, true);
  assert.equal(r.ignored, undefined);
});

test("a record no DNS response can carry gets an undeliverable verdict", () => {
  const head = "v=SWORN1; p=2001:db8:f00::/48; x=";
  // 255 strings of 255 octets plus one of 219: 65,500 octets of RDATA.
  const huge = head + "a".repeat(255 * 255 + 219 - head.length);
  const r = checkRecord(`_prefixes._sworn.huge.example.test. IN TXT ${zoneStrings(huge)}`);
  assert.equal(r.ok, true);
  assert.match(r.undeliverable, /65564 octets/);
  // 65,465 octets fits a response without EDNS, so it stays a note.
  const fits = head + "a".repeat(255 * 256 + 185 - 256 - head.length);
  const f = checkRecord(`_prefixes._sworn.mailer.example.com. IN TXT ${zoneStrings(fits)}`);
  assert.equal(f.undeliverable, undefined);
  assert.ok(f.notes.some(n => /EDNS/.test(n)));
});

test("consent prose names the report domain from the resolved name", () => {
  const origin = "mailer.example.com._report._sworn.reports.example.net.";
  const r = checkRecord('@ IN TXT "v=SWORN1"', "auto", origin);
  assert.equal(r.kind, "consent");
  const text = receiverAction(r.record, r.owner, origin, r.name);
  assert.match(text, /^reports\.example\.net publishes/);
  assert.match(text, /about mailer\.example\.com's mail/);
  assert.match(text, /a mailbox at reports\.example\.net/);
});

test("zone presentation this page doesn't interpret is refused, never judged", () => {
  const pol = '"v=SWORN1; p=2001:db8:f00::/48"';
  for (const line of [
    `_prefixes._sworn.mailer.example.com. IN T\\XT ${pol}`,
    `_prefixes._sworn.mailer.example.com. IN \\084XT ${pol}`,
    `TXT ${pol}`,
    "_prefixes._sworn.mailer.example.com. IN TXT \\# 4 03616263",
    `_prefixes._sworn.mailer.example.com. IN TYPE16 ${pol}`,
    `"_prefixes._sworn.mailer.example.com." IN TXT ${pol}`,
    `_prefixes._sworn.a=b.example. IN TXT ${pol}`,
    `_prefixes._sworn.mailer.example.com. IN ( ( 3600\n TXT ${pol} ) )`,
  ]) {
    const r = checkRecord(line);
    assert.equal(r.presentation, true, line);
    assert.equal(r.ignored, undefined, line);
  }
  const escapedOrigin = checkRecord('_sworn IN TXT "v=SWORN1; d=mailer.example.com"', "auto", "0.0.f.0.8.b.d.0.1.0.0.2.ip6.\\097rpa");
  assert.equal(escapedOrigin.presentation, true);
});

test("wildcards, aliases and completable relative names are conditional", () => {
  const wildPolicy = checkRecord('*._sworn.wild.example.test. IN TXT "v=SWORN1; p=2001:db8:f00::/48"');
  assert.equal(wildPolicy.kind, "policy");
  assert.equal(wildPolicy.ok, true);
  assert.match(wildPolicy.conditional, /wildcard/i);
  const vendor = checkRecord('vendor._sworn.host.example.test. IN TXT "v=SWORN1; p=2001:db8:f00::/48"');
  assert.equal(vendor.kind, "policy");
  assert.match(vendor.conditional, /CNAME/);
  const wildPointer = checkRecord('*.ip6.arpa. IN TXT "v=SWORN1; d=mailer.example.com"');
  assert.equal(wildPointer.ignored, undefined);
  assert.match(wildPointer.conditional, /wildcard/i);
  const aliasPointer = checkRecord('ptr.vendor.example. IN TXT "v=SWORN1; d=mailer.example.com"', "pointer");
  assert.equal(aliasPointer.ignored, undefined);
  assert.match(aliasPointer.conditional, /CNAME/);
  const rel = '_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6 IN TXT "v=SWORN1; d=mailer.example.com"';
  const relNoOrigin = checkRecord(rel);
  assert.equal(relNoOrigin.ignored, undefined);
  assert.match(relNoOrigin.conditional, /arpa\./);
  const relArpa = checkRecord(rel, "auto", "arpa.");
  assert.equal(relArpa.ok, true);
  assert.equal(relArpa.ignored, undefined);
  assert.equal(relArpa.conditional, undefined);
  const relRoot = checkRecord('_sworn.0.0.f.0.8.b.d.0.1.0.0.2.ip6.arpa IN TXT "v=SWORN1; d=mailer.example.com"', "auto", ".");
  assert.equal(relRoot.ignored, undefined);
  assert.equal(relRoot.conditional, undefined);
});

// One rule now covers every name that isn't the
// canonical name for its role, or whose role depends on an alias or an
// origin the checker can't see: the verdict is conditional, never
// Malformed or Ignored on the strength of the name. Go confirmed operators
// through each of these aliases.

test("a non-canonical name never earns Ignored or a role-guessed Malformed", () => {
  const vendor = checkRecord('_sworn.vendor.test. IN TXT "v=SWORN1; p=2001:db8:f00::/48"');
  assert.equal(vendor.kind, "policy");
  assert.equal(vendor.ok, true);
  assert.equal(vendor.ignored, undefined);
  assert.match(vendor.conditional, /CNAME/);
  // @ with no origin: the same bytes are a valid (empty) policy at a policy apex.
  const apex = checkRecord('@ IN TXT "v=SWORN1; d=bad..name"');
  assert.equal(apex.ok, false);
  assert.equal(apex.ignored, undefined);
  assert.ok(apex.conditional);
  for (const nibbles of ["0", "0.0.0.0.0.0.0.0.0.0.d.f"]) {
    const r = checkRecord(`_sworn.${nibbles}.ip6.arpa. IN TXT "v=SWORN1; d=mailer.example.com"`);
    assert.equal(r.ignored, undefined, nibbles);
    assert.match(r.conditional, /CNAME/, nibbles);
  }
  const consent = checkRecord('consent.vendor.example. IN TXT "v=SWORN1"', "consent");
  assert.equal(consent.ignored, undefined);
  assert.match(consent.conditional, /CNAME/);
});

test("the DNS root is a legal name and non-ASCII presentation is refused", () => {
  const root = checkRecord('. IN TXT "v=SWORN1; p=2001:db8:f00::/48"', "policy");
  assert.equal(root.ignored, undefined);
  assert.match(root.conditional, /CNAME/);
  const cafe = checkRecord('café.example. IN TXT "v=SWORN1; p=2001:db8:f00::/48"', "policy");
  assert.equal(cafe.presentation, true);
  assert.equal(cafe.ignored, undefined);
});

test("a zone line whose owner starts with v= is not read as a bare value", () => {
  const pol = '"v=SWORN1; p=2001:db8:f00::/48"';
  for (const line of [
    `v=host.example. IN TXT ${pol}`,
    `v=SWORN1.example. IN TXT ${pol}`,
    `a=b.example. ( ( 3600 )\n TXT ${pol} )`,
  ]) {
    const r = checkRecord(line);
    assert.equal(r.presentation, true, line);
    assert.equal(r.ignored, undefined, line);
  }
});

test("a TTL spelled longer than a zone loader accepts is refused", () => {
  const owner = "_prefixes._sworn.mailer.example.com.";
  const long = checkRecord(`${owner} ${"0".repeat(63)}1 IN TXT "v=SWORN1; p=2001:db8:f00::/48"`);
  assert.equal(long.presentation, true);
  const ok = checkRecord(`${owner} ${"0".repeat(62)}1 IN TXT "v=SWORN1; p=2001:db8:f00::/48"`);
  assert.equal(ok.ok, true);
});

test("a record that fits only without EDNS says so in its verdict", () => {
  const head = "v=SWORN1; p=2001:db8:f00::/48; x=";
  const fits = head + "a".repeat(255 * 256 + 185 - 256 - head.length);
  const f = checkRecord(`_prefixes._sworn.mailer.example.com. IN TXT ${zoneStrings(fits)}`);
  assert.equal(f.ok, true);
  assert.equal(f.undeliverable, undefined);
  assert.match(f.ednsOnly, /EDNS/);
});
