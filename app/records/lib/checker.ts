import { parseTags, readableTags, splitTags, UnsupportedRecord } from "./parser.ts";
import type { Kind, Parsed, Tag } from "./parser.ts";
import { ruaLengthProblem, validDomain, validLabel } from "./validation.ts";

export type Choice = Kind | "auto";
export type CheckResult = {
  tags: Tag[];
  kind?: Kind;
  owner?: string;
  // Receivers select a SWORN record from the TXT set by its literal opening,
  // and query exactly one DNS name per role, before any parsing. `ignored`
  // says why they never read this record; it is decided independently of
  // whether the record also parses. `fixed` is the value with a usable
  // opening, when the opening is the problem.
  ignored?: string;
  fixed?: string;
  // The verdict depends on something the checker cannot see: the zone
  // origin of a relative name, or a CNAME pointing here.
  conditional?: string;
  // The record parses, but no DNS response can carry it.
  undeliverable?: string;
  // The record parses, and a response carries it only if the server adds no
  // EDNS record.
  ednsOnly?: string;
  // The owner as receivers would query it, when it is known.
  name?: string;
  // Publication problems that do not stop a receiver parsing the record.
  notes: string[];
} & (
  | { ok: true; record: Parsed; bare: boolean }
  | { ok: false; reason: string; ambiguous?: boolean; unsupported?: boolean; presentation?: boolean }
);

// Zone-file syntax this checker does not read. It says nothing about the
// SWORN record itself, so it is reported apart from a malformed record.
class PresentationError extends Error {}

// Zone syntax this checker could only guess at: escaped owner names, nested
// parentheses, an owner spelled like a type or class keyword. A zone loader
// reads these by rules this page does not reproduce, so instead of a
// possibly wrong verdict it asks for the plain TXT value.
const UNREADABLE = "Can't read this zone syntax with certainty. Paste the TXT value instead, and enter its DNS name's zone in Zone origin if you want the name checked.";

// TXT RDATA is a run of character-strings, each a length octet and up to
// 255 octets; RDLENGTH caps the whole run at 65,535.
const MAX_RDATA = 65535;
// RFC 2181 section 8: a TTL is 32 bits, and a value with the top bit set is
// treated as zero. Zone loaders accept up to 2^32 - 1 and reject more.
const MAX_TTL = 2147483647;
const MAX_TTL_FIELD = 4294967295;
// BIND refuses a TTL token longer than 63 characters, however small its
// value: a BIND test loaded 62 zeroes and a 1, and rejected 63 zeroes and a 1.
const MAX_TTL_TOKEN = 63;

type Token = { text: string; quoted: boolean; escaped: boolean };

// Tokenize one logical zone-file record the way BIND's lexer does: comments
// run from an unquoted semicolon to the end of the line; parentheses let a
// record continue over lines; a quote ends an unquoted token and opens a
// quoted one, so v=SW"ORN1" is two strings; \X and \DDD escape. A second
// record after the first is refused rather than silently ignored.
function tokenize(data: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let depth = 0;
  let ended = false;
  while (i < data.length) {
    const c = data[i];
    if (c === " " || c === "\t") { i++; continue; }
    if (c === "\n" || c === "\r") {
      if (!depth && tokens.length) ended = true;
      i++;
      continue;
    }
    if (c === ";") {
      const end = data.indexOf("\n", i);
      i = end < 0 ? data.length : end;
      continue;
    }
    if (ended) throw new PresentationError("Paste one record. A record continues past a line break only inside parentheses.");
    if (c === "(" || c === ")") {
      depth += c === "(" ? 1 : -1;
      if (depth < 0) throw new PresentationError("Unbalanced parentheses in the zone line.");
      if (depth > 1) throw new PresentationError(UNREADABLE);
      i++;
      continue;
    }
    const quoted = c === '"';
    if (quoted) i++;
    let text = "";
    let escaped = false;
    while (i < data.length) {
      const d = data[i];
      if (quoted ? d === '"' : /[ \t\r\n;()"]/.test(d)) break;
      if (quoted && (d === "\n" || d === "\r")) throw new PresentationError("A quoted TXT string cannot span a line break.");
      if (d !== "\\") {
        text += d;
        i++;
        continue;
      }
      i++;
      escaped = true;
      if (i === data.length) throw new PresentationError("Incomplete zone-file escape.");
      if (/[0-9]/.test(data[i])) {
        const digits = data.slice(i, i + 3);
        if (!/^[0-9]{3}$/.test(digits) || Number(digits) > 255) throw new PresentationError("A decimal escape must be three digits from 000 to 255.");
        text += String.fromCharCode(Number(digits));
        i += 3;
      } else {
        text += data[i++];
      }
    }
    if (quoted && data[i++] !== '"') throw new PresentationError("Missing closing quote in the TXT value.");
    tokens.push({ text, quoted, escaped });
  }
  if (depth) throw new PresentationError("Missing closing parenthesis in the zone line.");
  return tokens;
}

// A BIND TTL: plain seconds, or units w/d/h/m/s in any case.
function ttlSeconds(text: string): number | undefined {
  if (/^[0-9]+$/.test(text)) return Number(text);
  if (!/^(?:[0-9]+[wdhms])+$/i.test(text)) return undefined;
  const unit: Record<string, number> = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  let total = 0;
  for (const [, n, u] of text.matchAll(/([0-9]+)([wdhms])/gi)) total += Number(n) * unit[u.toLowerCase()];
  return total;
}

const OTHER_TYPES = /^(A|AAAA|CNAME|MX|NS|PTR|SOA|SRV|CAA|SPF|DS|DNSKEY|HTTPS|SVCB)$/i;

// Does the text before the first "=" or quote read like a zone-line header:
// a TXT, generic TYPEnnn or IN token, or an opening parenthesis? A bare TXT
// value starts with its v= tag, so it never does.
function looksLikeHeader(text: string) {
  const head = text.split(/[="]/, 1)[0];
  return /(^|[ \t\n(])(TXT|TYPE[0-9]+|IN)([ \t\n(]|$)/i.test(head) || head.includes("(");
}

// An owner token in column one, then up to three TTL or class tokens (with
// parentheses and line breaks allowed between them), then a TXT or generic
// TYPEnnn type. Checked on the raw text, so it still works when the lexer
// failed or when the owner itself begins with "v=".
const RR_HEADER = /^[^\s"();]+[\s()]+(?:(?:[0-9]+[wdhms]*|IN|CH|HS)[\s()]+){0,3}(?:TXT|TYPE[0-9]+)(?=[\s()"]|$)/i;

type Unpacked = { text: string; owner?: string; omittedOwner: boolean; wire: number };

function unpack(input: string, notes: string[]): Unpacked {
  // Blank and comment-only lines before the record carry nothing, but they
  // hide which column the record line starts in, which decides whether it
  // names an owner. Drop them first.
  const trimmed = input.replace(/(?:\r?\n)+$/, "").replace(/^(?:[ \t]*(?:;[^\n]*)?\r?\n)+/, "");
  if (/^\s*\$[A-Za-z]+/.test(trimmed)) {
    throw new PresentationError("Zone directives such as $ORIGIN aren't read here. Paste one record, and enter its zone in Zone origin.");
  }
  // Is this presentation syntax at all? It is when a TXT type appears among
  // the leading tokens, before any token that looks like a SWORN tag, or when
  // the input opens with a quote or parenthesis. Otherwise it is a bare TXT
  // value, checked as receivers see it, octet for octet.
  // A zone line whose owner contains "=" (v=host.example. is a legal owner)
  // would otherwise pass for a bare value beginning v=. A zone loader reads
  // it; this page doesn't, so refuse it rather than judge the whole line.
  const rrHeader = RR_HEADER.test(trimmed);
  if (rrHeader && trimmed.split(/\s/, 1)[0].includes("=")) throw new PresentationError(UNREADABLE);
  let tokens: Token[] | undefined;
  try {
    tokens = tokenize(trimmed);
  } catch (error) {
    // A bare value is full of semicolons the lexer reads as comments, so a
    // lexer error only counts when the first line already looks like a TXT
    // record's header.
    if (rrHeader || looksLikeHeader(trimmed)) throw error;
    tokens = undefined;
  }
  // Presentation this checker does not interpret, but a zone loader may:
  // a generic TYPEnnn type, a header that does not parse as owner, TTL,
  // class and TXT (a quoted owner, an owner containing "="). Refuse rather
  // than read the whole line as a TXT value receivers would ignore.
  if (tokens && !/^[ \t]*v=/.test(trimmed)) {
    const lead = tokens.slice(0, 5);
    if (lead.some(t => !t.quoted && /^TYPE[0-9]+$/i.test(t.text))) throw new PresentationError(UNREADABLE);
  }
  const typeAt = tokens ? tokens.findIndex(t => !t.quoted && /^TXT$/i.test(t.text)) : -1;
  const headerOk = tokens && typeAt >= 0 && typeAt <= 3 && tokens.slice(0, typeAt).every(t => !t.quoted && !t.text.includes("="));
  const other = tokens?.slice(0, 4).find(t => !t.quoted && OTHER_TYPES.test(t.text) && !t.text.includes("="));
  if (!headerOk && other && !trimmed.trimStart().startsWith("v=")) {
    throw new PresentationError(`This checks TXT records, and this line is a${/^[AEIOU]/i.test(other.text) ? "n" : ""} ${other.text.toUpperCase()} record.`);
  }
  if (!headerOk && tokens && !/^[ \t]*v=/.test(trimmed)
      && (looksLikeHeader(trimmed) || tokens.slice(0, 5).some(t => !t.quoted && /^(TXT|IN)$/i.test(t.text)))) {
    throw new PresentationError(UNREADABLE);
  }
  if (!headerOk && !/^[ \t]*[("]/.test(trimmed)) {
    // A zone would split the value into 255-octet strings.
    return { text: input, omittedOwner: false, wire: input.length + Math.max(1, Math.ceil(input.length / 255)) };
  }
  // Now the line is presentation syntax; errors from here on are about it.
  tokens = tokenize(trimmed);
  const header = headerOk ? tokens.slice(0, typeAt) : [];
  const strings = headerOk ? tokens.slice(typeAt + 1) : tokens;
  // A record whose first character is blank has no owner: it inherits the
  // previous record's name, and every header token is a TTL or a class.
  const omittedOwner = !!headerOk && /^[ \t]/.test(trimmed);
  if (header.some(t => t.escaped)) throw new PresentationError(UNREADABLE);
  // An escaped type (T\XT, \084XT) is not the TXT keyword to a zone loader.
  if (headerOk && tokens[typeAt].escaped) throw new PresentationError(UNREADABLE);
  // TXT in the first column is an owner named "txt", not a type.
  if (headerOk && typeAt === 0 && !omittedOwner) throw new PresentationError(UNREADABLE);
  // RFC 3597 generic RDATA (\# length hex) needs decoding this page omits.
  if (headerOk && strings[0] && !strings[0].quoted && strings[0].escaped && strings[0].text === "#") throw new PresentationError(UNREADABLE);
  if (!omittedOwner && header.length && /^(TXT|IN|CH|HS)$/i.test(header[0].text)) throw new PresentationError(UNREADABLE);
  if (!omittedOwner && !header.length && typeAt === 0 && tokens.slice(1).some(t => !t.quoted && /^(TXT|IN)$/i.test(t.text))) {
    throw new PresentationError(UNREADABLE);
  }
  let owner: string | undefined;
  let ttls = 0;
  let classes = 0;
  header.forEach((token, index) => {
    if (index === 0 && !omittedOwner) { owner = token.text; return; }
    if (/^IN$/i.test(token.text)) { classes++; return; }
    if (/^(CH|HS)$/i.test(token.text)) throw new PresentationError("Receivers query class IN; this record is in another class.");
    if (/^[0-9]/.test(token.text) && token.text.length > MAX_TTL_TOKEN) {
      throw new PresentationError(`A zone loader rejects a TTL written with more than ${MAX_TTL_TOKEN} characters. Write it without leading zeroes.`);
    }
    const seconds = ttlSeconds(token.text);
    if (seconds === undefined) {
      throw new PresentationError(omittedOwner
        ? `The line starts with whitespace, so a zone loader reads it as having no owner name, and “${token.text}” is not a TTL or class. Remove the leading space to give it an owner.`
        : `“${token.text}” is not a TTL or class. Use seconds, or units such as 1h or 1d.`);
    }
    if (seconds > MAX_TTL_FIELD) throw new PresentationError(`The TTL is ${seconds} seconds; a TTL field holds at most ${MAX_TTL_FIELD}.`);
    if (seconds > MAX_TTL) notes.push(`The TTL is ${seconds}. Resolvers treat a TTL above ${MAX_TTL} as zero (RFC 2181 section 8), so the record would not be cached. Use at most ${MAX_TTL}.`);
    ttls++;
  });
  if (ttls > 1 || classes > 1) throw new PresentationError("The zone line may include one TTL and the IN class before TXT.");
  if (!strings.length) throw new PresentationError("The zone line needs a TXT value.");
  for (const s of strings) {
    if (s.text.length > 255) throw new PresentationError("Each zone-file character-string may contain at most 255 octets.");
  }
  return {
    text: strings.map(s => s.text).join(""),
    owner,
    omittedOwner,
    wire: strings.reduce((sum, s) => sum + s.text.length + 1, 0),
  };
}

const WHERE: Record<Kind, string> = {
  policy: "_prefixes._sworn.<operator domain>",
  key: "<selector>._sworn.<operator domain>",
  pointer: "_sworn.<12 or 16 reversed nibbles>.ip6.arpa",
  consent: "<operator domain>._report._sworn.<report domain>",
};

// DNS names compare case-insensitively, but only for ASCII letters: plain
// toLowerCase() also folds, for example, the Kelvin sign into "k".
const asciiLower = (name: string) => name.replace(/[A-Z]/g, c => c.toLowerCase());

// The owner as receivers would query it, decided once and used for both the
// role and the name checks. `name` has no trailing dot. It is absolute when
// the line ends it with a dot or a zone origin completes it; the root origin
// "." is a real origin. `undefined` name means the owner is relative and no
// origin was given.
type Resolved = { name?: string; relative?: string; nonAscii?: boolean };

function resolveOwner(raw: string, origin?: string): Resolved {
  if (/[^\x21-\x7e]/.test(raw) || /[^\x21-\x7e]/.test(origin?.trim() ?? "")) return { nonAscii: true };
  const owner = asciiLower(raw);
  if (owner.endsWith(".")) return { name: owner.slice(0, -1) };
  const zone = origin?.trim();
  if (zone) {
    const base = zone === "." ? "" : asciiLower(zone).replace(/\.$/, "");
    if (owner === "@") return { name: base };
    return { name: base ? `${owner}.${base}` : owner };
  }
  return { relative: owner };
}

function guessKind(name: string): Kind | undefined {
  // A wildcard can stand in for any role; the tags decide.
  if (/^\*(\.|$)/.test(name)) return undefined;
  if (/(^|\.)_report\._sworn(\.|$)/.test(name)) return "consent";
  if (/^_prefixes(\.|$)/.test(name)) return "policy";
  if (/^_sworn(\.|$)/.test(name)) return "pointer";
  if (/^[^.]+\._sworn(\.|$)/.test(name)) return "key";
  return undefined;
}

// Is this the one name receivers query directly for the role? Anything else
// can still be read, through a CNAME or a wildcard, so it never decides a
// definitive verdict.
function canonical(name: string, kind: Kind): boolean {
  switch (kind) {
    case "policy": {
      const m = /^_prefixes\._sworn\.(.+)$/.exec(name);
      return !!m && validDomain(m[1]);
    }
    case "key": {
      const m = /^([^.]+)\._sworn\.(.+)$/.exec(name);
      return !!m && m[1] !== "_prefixes" && validLabel(m[1]) && validDomain(m[2]);
    }
    case "pointer":
      return /^_sworn\.(?:(?:[0-9a-f]\.){12}|(?:[0-9a-f]\.){16})ip6\.arpa$/.test(name);
    case "consent": {
      const m = /^(.+)\._report\._sworn\.(.+)$/.exec(name);
      return !!m && validDomain(m[1]) && validDomain(m[2]);
    }
  }
}

// The role the tags alone point to, when they point to exactly one.
function tagKind(tags: Tag[]): Kind | undefined {
  const kinds = new Set<Kind>();
  for (const { name } of tags) {
    if (["p", "u", "rua", "t"].includes(name)) kinds.add("policy");
    if (name === "k" || name === "pk") kinds.add("key");
    if (name === "d") kinds.add("pointer");
  }
  return kinds.size === 1 ? kinds.values().next().value : undefined;
}

function detectKind(tags: Tag[], resolved?: Resolved): Kind | undefined {
  const name = resolved?.name ?? (resolved?.relative !== "@" ? resolved?.relative : undefined);
  const fromOwner = name ? guessKind(name) : undefined;
  // A name shaped like <label>._sworn.<domain> is a key name only if its
  // first label is a selector; it is just as likely a CNAME target for a
  // delegated policy (vendor._sworn.host.example). When the tags clearly say
  // another role, they win, and the name is judged as an alias for it.
  // Policy, pointer and consent names are unambiguous and keep their role.
  // More generally, a name decides the role only when it is the canonical
  // name for it. A relative name (no origin) or any other name may be an
  // alias target for whatever the tags say: _sworn.vendor.test can carry a
  // delegated policy.
  const fromTags = tagKind(tags);
  if (fromOwner && fromTags && fromTags !== fromOwner
      && (fromOwner === "key" || resolved?.name === undefined || !canonical(resolved.name, fromOwner))) return fromTags;
  if (fromOwner) return fromOwner;
  const kinds = new Set<Kind>();
  for (const { name } of tags) {
    if (["p", "u", "rua", "t"].includes(name)) kinds.add("policy");
    if (name === "k" || name === "pk") kinds.add("key");
    if (name === "d") kinds.add("pointer");
  }
  if (kinds.size > 1) return undefined;
  return kinds.values().next().value ?? "policy";
}

type OwnerCheck = { ignored?: string; conditional?: string; operator?: string };

// Any name a zone can hold: labels of 1 to 63 octets, at most 253 in all.
function dnsNameProblem(name: string): string | undefined {
  if (name.length > 253) return `The DNS name is ${name.length} octets; names are at most 253, so no zone can publish it and no receiver can query it.`;
  const long = name.split(".").find(label => label.length > 63);
  if (long) return `The label “${long.slice(0, 20)}…” is ${long.length} octets; DNS labels are at most 63, so no zone can publish this name.`;
  if (name.split(".").some(label => !label.length)) return "The DNS name has an empty label (two dots together), so no zone can publish it.";
  return undefined;
}

// Check a fully qualified name (no trailing dot) against the one name
// receivers query for the role. Key and policy names may be reached through
// a CNAME (delegated record management), so a record at another legal name
// is conditionally usable; pointers and consent records have no such rule.
function checkAbsolute(name: string, kind: Kind): OwnerCheck {
  if (name === "") {
    return { conditional: `This record is at the DNS root, which receivers never query directly. It works only as the target of a CNAME at ${WHERE[kind]}.` };
  }
  const bad = dnsNameProblem(name.replace(/^\*\./, "x."));
  if (bad) return { ignored: bad };
  if (/^\*(\.|$)/.test(name)) {
    return { conditional: `A wildcard answers a receiver's query for ${WHERE[kind]} only when that exact name has no records of its own, and the wildcard sits directly above it. Check by querying the canonical name.` };
  }
  const viaCname = (why: string) => ({
    conditional: `${why} It works only as the target of a CNAME at the canonical name, ${WHERE[kind]} (delegated record management); receivers query the canonical name and follow the CNAME here.`,
  });
  switch (kind) {
    case "policy": {
      if (/^_prefixes\._sworn$/.test(name)) return viaCname("This name has no operator domain after _prefixes._sworn, so receivers never query it directly.");
      const m = /^_prefixes\._sworn\.(.+)$/.exec(name);
      if (m && validDomain(m[1])) return { operator: m[1] };
      if (m) return viaCname(`${m[1]} is not an operator domain receivers would name, so this is not a canonical policy name.`);
      return viaCname(`${name} is not a canonical policy record name.`);
    }
    case "key": {
      if (/^[^.]+\._sworn$/.test(name)) return viaCname("This name has no operator domain after the selector, so receivers never query it directly.");
      const m = /^([^.]+)\._sworn\.(.+)$/.exec(name);
      if (m && m[1] !== "_prefixes" && validLabel(m[1]) && validDomain(m[2])) return { operator: m[2] };
      return viaCname(`${name} is not a canonical key record name.`);
    }
    case "pointer": {
      const m = /^_sworn\.((?:[0-9a-f]\.)+)ip6\.arpa$/.exec(name);
      if (!m) {
        // The draft describes CNAME delegation for key and policy records;
        // resolvers follow a CNAME at a pointer name all the same.
        return { conditional: `${name} is not a pointer name receivers query (${WHERE.pointer}). It is read only if a CNAME at the pointer name points here; the draft describes CNAME delegation for key and policy records, not pointers.` };
      }
      const nibbles = m[1].split(".").length - 1;
      const pointerAlias = (why: string) => ({
        conditional: `${why} Receivers never query this name directly; it is read only if a CNAME at an eligible pointer name (${WHERE.pointer}) points here.`,
      });
      if (nibbles !== 12 && nibbles !== 16) {
        return pointerAlias(`This name has ${nibbles} ${nibbles === 1 ? "nibble" : "nibbles"}, and receivers query pointers only for the enclosing /48 (12 nibbles) and /64 (16 nibbles).`);
      }
      const hex = m[1].split(".").slice(0, -1).reverse().join("");
      const why = ineligibleReason(hex);
      if (why) {
        return pointerAlias(`This name covers ${prefixText(hex)}, ${why}, and receivers make no DNS query for connections from there.`);
      }
      return {};
    }
    case "consent": {
      const m = /^(.+)\._report\._sworn\.(.+)$/.exec(name);
      if (!m || !validDomain(m[1]) || !validDomain(m[2])) {
        return { conditional: `Receivers look for consent at ${WHERE.consent} and never query ${name} directly. It is read only if a CNAME at the consent name points here.` };
      }
      return {};
    }
  }
}

// The prefix a pointer name covers, from its nibbles (most significant
// first), and why receivers never look it up: discovery only runs for
// ordinary global-unicast sources (EligibleSource in token.go).
function ineligibleReason(hex: string): string | undefined {
  if (hex[0] !== "2" && hex[0] !== "3") return "outside global unicast space 2000::/3";
  if (hex.startsWith("20010000")) return "inside Teredo (2001::/32)";
  if (hex.startsWith("2002")) return "inside 6to4 (2002::/16)";
  return undefined;
}
function prefixText(hex: string): string {
  const words = hex.padEnd(32, "0").match(/.{4}/g)!;
  // The URL parser compresses an IPv6 address canonically, with no lookup.
  return `${new URL(`http://[${words.join(":")}]/`).hostname.slice(1, -1)}/${hex.length * 4}`;
}

// A relative name, with no origin to complete it: say what the origin has
// to be for the record to work, and rule out only names no origin can fix.
function checkRelative(name: string, kind: Kind): OwnerCheck {
  const enter = "Enter the zone origin to check the full name.";
  if (name === "@") {
    return { conditional: `@ stands for your zone's origin, so this is right only if the zone is named exactly ${WHERE[kind]}, as a delegated zone is. ${enter}` };
  }
  const bad = dnsNameProblem(name);
  if (bad) return { ignored: bad };
  switch (kind) {
    case "pointer": {
      if (/^\*(\.|$)/.test(name)) return { conditional: `A wildcard answers a receiver's pointer query only when the exact pointer name has no records of its own. ${enter}` };
      const m = /^_sworn((?:\.[0-9a-f])*)(\.ip6(?:\.arpa)?)?$/.exec(name);
      if (!m) return { conditional: `Receivers query pointers at ${WHERE.pointer}; this name works only as the target of a CNAME from there. ${enter}` };
      const have = m[1] ? m[1].split(".").length - 1 : 0;
      if (m[2]) {
        if (have !== 12 && have !== 16) return { conditional: `This name has ${have} ${have === 1 ? "nibble" : "nibbles"}, and receivers query pointers only for the enclosing /48 (12 nibbles) and /64 (16 nibbles); it works only as the target of a CNAME from a pointer name. ${enter}` };
        return { conditional: `Right if your zone's origin is ${m[2] === ".ip6" ? "arpa." : "the root (.)"}, completing the name in ip6.arpa. ${enter}` };
      }
      if (have > 16) return { conditional: `This name already has ${have} nibbles, more than any pointer name receivers query (12 or 16), so it works only as the target of a CNAME from a pointer name. ${enter}` };
      const need = [12, 16].filter(n => n >= have).map(n => n - have).join(" or ");
      return { conditional: `Right if your reverse zone's origin supplies the remaining ${need} nibbles and ends in ip6.arpa. ${enter}` };
    }
    case "policy":
      if (name === "_prefixes") return { conditional: `Right if your zone's origin is _sworn.<operator domain>. ${enter}` };
      if (name === "_prefixes._sworn") return { conditional: `Right if your zone's origin is the operator domain. ${enter}` };
      if (/^_prefixes\._sworn\./.test(name)) return { conditional: `Right if the name and your zone's origin together make _prefixes._sworn.<operator domain>. ${enter}` };
      return { conditional: `Right only if the full name, with your zone's origin, is ${WHERE.policy} or the target of a CNAME from there. ${enter}` };
    case "key": {
      const m = /^([^.]+)\._sworn(\..+)?$/.exec(name);
      if (m && m[1] !== "_prefixes" && validLabel(m[1])) return { conditional: `Right if your zone's origin completes the operator domain. ${enter}` };
      if (/^[^.]+$/.test(name) && validLabel(name)) return { conditional: `Right if your zone's origin is _sworn.<operator domain>. ${enter}` };
      return { conditional: `Right only if the full name, with your zone's origin, is ${WHERE.key} or the target of a CNAME from there. ${enter}` };
    }
    case "consent": {
      if (/^.+\._report\._sworn(\..+)?$/.test(name)) return { conditional: `Right if your zone's origin is the report domain. ${enter}` };
      return { conditional: `Right only if the full name, with your zone's origin, is ${WHERE.consent}. ${enter}` };
    }
  }
}

function checkOwner(resolved: Resolved, kind: Kind): OwnerCheck {
  if (resolved.nonAscii) {
    return { ignored: "This DNS name contains characters outside printable ASCII. Receivers query ASCII names; write an internationalized domain in its xn-- form." };
  }
  if (resolved.name !== undefined) return checkAbsolute(resolved.name, kind);
  return checkRelative(resolved.relative ?? "", kind);
}

// The smallest DNS response that carries this record: a 12-octet header,
// the question (the owner in wire form plus type and class), and the answer
// (a compressed name pointer, type, class, TTL, length) and its RDATA. A DNS
// message, even over TCP, is at most 65,535 octets; an EDNS OPT record adds
// 11 more when the server includes one.
type SizeCheck = { note?: string; undeliverable?: boolean; ednsOnly?: boolean };

function sizeNote(rdata: number, name?: string): SizeCheck {
  const LIMIT = 65535;
  const EDNS = 11;
  const fixed = (nameWire: number) => 12 + (nameWire + 4) + (2 + 10) + rdata;
  if (name !== undefined) {
    const nameWire = name ? name.length + 2 : 1;
    const min = fixed(nameWire);
    if (min > LIMIT) return { undeliverable: true, note: `A DNS response carrying this record at ${name || "the root"} needs at least ${min} octets, over the 65,535-octet limit for any DNS message, so no server can deliver it, even over TCP. Shorten the record.` };
    if (min + EDNS > LIMIT) return { ednsOnly: true, note: `A DNS response carrying this record needs ${min} octets, which fits the 65,535-octet limit only if the server adds no EDNS record (${EDNS} more octets). Many servers add one, so shorten the record.` };
    return {};
  }
  // The owner is unknown, so bound it: the shortest name (the root) and the
  // longest (255 octets in wire form).
  if (fixed(1) > LIMIT) return { undeliverable: true, note: `Any DNS response carrying this record needs at least ${fixed(1)} octets, over the 65,535-octet limit for any DNS message, so no server can deliver it, even over TCP. Shorten the record.` };
  if (fixed(255) + EDNS > LIMIT) return { note: `This record is close to the 65,535-octet limit for a DNS message. Whether a response fits depends on the length of its DNS name and whether the server adds an EDNS record; keep it well under the limit.` };
  return {};
}

// A value whose only problem is its opening: strip what precedes the
// version tag and tidy the version tag itself, keeping every other octet as
// receivers would see it. Offered only if the result parses for the role.
function correctedOpening(text: string, kind: Kind): string | undefined {
  const m = /^[ \t;]*v[ \t]*=[ \t]*SWORN1(?=[ \t]*(?:;|$))/.exec(text);
  if (!m) return undefined;
  const candidate = "v=SWORN1" + text.slice(m[0].length);
  if (candidate === text) return undefined;
  try {
    parseTags(splitTags(candidate), kind);
    return candidate;
  } catch {
    return undefined;
  }
}

export function checkRecord(input: string, choice: Choice = "auto", origin?: string): CheckResult {
  let tags: Tag[] = [];
  let unpacked: Unpacked | undefined;
  let kind = choice === "auto" ? undefined : choice;
  const notes: string[] = [];
  let ignored: string | undefined;
  let fixed: string | undefined;
  let conditional: string | undefined;
  let operator: string | undefined;
  try {
    unpacked = unpack(input, notes);
  } catch (error) {
    return { ok: false, tags, notes, presentation: error instanceof PresentationError, reason: (error as Error).message };
  }
  if (origin?.includes("\\")) {
    return { ok: false, tags, notes, presentation: true, reason: "Can't read an escaped zone origin with certainty. Enter the origin without backslash escapes." };
  }
  const { text, owner, wire, omittedOwner } = unpacked;
  const resolved = owner ? resolveOwner(owner, origin) : undefined;
  if (resolved?.nonAscii) {
    return { ok: false, tags, notes, presentation: true, reason: `${UNREADABLE} Write an internationalized domain in its xn-- form.` };
  }
  // Receivers pick the record out of the TXT set by its literal first
  // octets, before parsing (singleSwornRecord in discover.go). Decide that
  // first, so a record that is also malformed still says it is ignored.
  if (!text.startsWith("v=SWORN1")) {
    ignored = `Receivers only read a TXT record that begins with exactly v=SWORN1. This one begins with “${text.slice(0, 12)}”.`;
  }
  if (omittedOwner) notes.push("The line has no owner name, so a zone loader gives it the previous record's name. Only the value was checked.");
  tags = (() => { try { return splitTags(text); } catch { return readableTags(text); } })();
  kind ??= detectKind(tags, resolved);
  if (!kind) {
    return { ok: false, tags, owner, ignored, notes, ambiguous: true, reason: "Tags from several record kinds are present. Choose the kind for this DNS name." };
  }
  if (ignored) fixed = correctedOpening(text, kind);
  // Once the role is known, the DNS name is judged on its own, whether or
  // not the value parses: a receiver that never queries the name never
  // reads the value either.
  if (resolved) {
    const check = checkOwner(resolved, kind);
    ignored ??= check.ignored;
    conditional = check.conditional;
    operator = check.operator;
  }
  const size: SizeCheck = wire > MAX_RDATA ? {} : sizeNote(wire, resolved?.name);
  if (size.note) notes.push(size.note);
  const undeliverable = size.undeliverable ? size.note : undefined;
  const ednsOnly = size.ednsOnly ? size.note : undefined;
  const name = resolved?.name;
  try {
    const record = parseTags(splitTags(text), kind);
    if (wire > MAX_RDATA) throw Error(`The record needs ${wire} octets of TXT data; one DNS record holds at most ${MAX_RDATA}.`);
    if (record.kind === "pointer") {
      const policyName = `_prefixes._sworn.${record.domain}`;
      if (policyName.length > 253) {
        ignored ??= `This pointer names ${record.domain}, so receivers would look for its policy at ${policyName.length} octets of DNS name; names are at most 253, so the operator can never be confirmed.`;
      }
    }
    if (record.kind === "policy") {
      if (record.listed > 64) {
        notes.push(`This policy lists ${record.listed} prefixes. Publishers must list at most 64, and receivers ignore the rest, starting with ${record.firstIgnored}.`);
      }
      const problem = record.rua && ruaLengthProblem(record.rua);
      if (problem) notes.push(`${problem} Receivers parse this rua but cannot send reports to it.`);
      const target = record.rua?.split("@")[1]?.toLowerCase();
      if (operator && target && target !== operator && !target.endsWith("." + operator)) {
        const consent = `${operator}._report._sworn.${target}`;
        if (consent.length > 253) {
          notes.push(`Reports to ${target} need its consent record at ${consent}, which is ${consent.length} octets; DNS names are at most 253, so receivers can never confirm consent and send no reports.`);
        }
      }
    }
    return { ok: true, kind, tags, owner, name, record, ignored, fixed, conditional, undeliverable, ednsOnly, bare: !owner, notes };
  } catch (error) {
    return { ok: false, kind, tags, owner, name, ignored, fixed, conditional, notes, unsupported: error instanceof UnsupportedRecord, reason: (error as Error).message };
  }
}

export function receiverAction(record: Parsed, owner?: string, origin?: string, name?: string): string {
  if (record.kind === "consent") {
    // The resolved name, when known, already has @ and the origin applied.
    const full = name ?? (owner ? asciiLower(owner).replace(/\.$/, "") : undefined);
    const match = full ? /^(.+)\._report\._sworn(?:\.(.+))?$/.exec(full) : null;
    const operator = match?.[1] ?? "the operator named in its DNS name";
    const zone = origin?.trim().replace(/\.$/, "");
    const destination = (match?.[2] && (name !== undefined || owner?.endsWith(".")) ? match[2] : [match?.[2], zone].filter(Boolean).join(".")) || "the report domain";
    return `${destination} publishes this record to consent to aggregate reports about ${operator}'s mail. Receivers send those reports; before sending to a mailbox at ${destination} they look for this record, and without it they send none. Reports to the operator's own domain or its subdomains need no consent record.`;
  }
  if (record.kind === "pointer") return `The receiver checks _prefixes._sworn.${record.domain} for a prefix covering the connecting address. If the pointer cannot be confirmed, discovery can continue through a forward-confirmed PTR.`;
  if (record.kind === "key") return "After the operator’s policy authorizes the signed prefix and unit, the receiver uses this selector’s public key to verify the token signature. DNS-only discovery does not use a signing key.";
  if (!record.prefixes.length) return "This policy lists no prefixes. It cannot confirm a connecting address or authorize a signed prefix.";
  const decision = record.testing
    ? "Checks that would otherwise pass are reported as sworn=none policy.testing=y policy.wouldbe=pass; failed checks keep their result. Neither earns credit or blame."
    : "A passing connection can accrue reputation for the operator and the source /64 (or finer), unless independent evidence establishes broader control.";
  return `The receiver checks the source against the listed prefixes. A signed token also needs an authorized prefix and a matching /${record.unit} unit. ${decision}`;
}

export function tagMeaning(name: string, kind?: Kind) {
  if (name === "v") return "Protocol version";
  if (kind === "policy") {
    switch (name) {
      case "p": return "Attested IPv6 prefixes, up to the first 64";
      case "u": return "Declared reputation unit length (default 64)";
      case "t": return "Testing flags. Only y enables observe-only mode";
      case "rua": return "Aggregate report destination";
    }
  }
  if (kind === "key" && name === "k") return "Signing algorithm";
  if (kind === "key" && name === "pk") return "Base64-encoded public key";
  if (kind === "pointer" && name === "d") return "Candidate operator domain";
  return kind ? "Ignored for this record kind" : "Choose a kind to interpret this tag";
}

// Things a record can get past the parser with but probably did not mean.
// Tag names are case-sensitive, so `T=y` is an unknown tag that receivers
// ignore. Whether that leaves the policy live depends on the parsed result:
// `t=y; T=y` is still observe-only. The revised draft prepared for IETF
// submission makes a tag name with an uppercase letter malformed.
export function recordWarnings(tags: Tag[], kind?: Kind, record?: Parsed): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    if (/[A-Z]/.test(tag.name) && tag.name !== "v") {
      const lower = tag.name.toLowerCase();
      let effect = ".";
      if (kind === "policy" && lower === "t") {
        const testing = record?.kind === "policy"
          ? record.testing
          : tags.some(t => t.name === "t" && t.value.split(":").includes("y"));
        effect = testing
          ? "; testing mode comes from the lowercase t tag, which is set."
          : ": testing mode is off and this policy is live.";
      }
      out.push(
        `Tag names are case-sensitive, so “${tag.name}” is not the “${lower}” tag and receivers ignore it${effect}` +
          " The next revision of the draft treats uppercase tag names as malformed; use lowercase.",
      );
    }
  }
  return out;
}
