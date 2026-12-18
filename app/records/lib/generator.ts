import { goTrim, parsePrefix, ruaLengthProblem, validatePublicKey, validDomain, validLabel, validRua } from "./validation.ts";
import type { Prefix } from "./validation.ts";
import type { Kind } from "./parser.ts";

export type Inputs = {
  domain: string; selector: string; key: string; prefixes: string; unit: string;
  testing: boolean; pointers: boolean; rua: string;
  // DNS-only deployment: the policy record and optional pointers, without a
  // signing key. Discovery never reads the key record.
  dnsOnly?: boolean;
};
export type Errors = Partial<Record<keyof Inputs, string>>;
// `about` distinguishes records of the same kind (one pointer per prefix).
// `origin` is the zone a relative panel name belongs to; absolute names end
// with a dot and need none.
export type DnsRecord = { kind: Kind; name: string; value: string; zone: string; origin?: string; about?: string };
export type Generation = { ok: false; errors: Errors } | { ok: true; records: DnsRecord[]; notes: string[]; checks: string[] };

const MAX_NAME = 253;

function dnsRecord(kind: Kind, qname: string, value: string, zone: string, about?: string): DnsRecord {
  const relative = qname.endsWith("." + zone);
  const name = relative ? qname.slice(0, -(zone.length + 1)) : qname + ".";
  // All generated values are ASCII, so a code unit is an octet here.
  const chunks = value.match(/.{1,255}/g)!.map(chunk => `"${chunk}"`);
  return { kind, name, value, zone: `${qname}. 3600 IN TXT ${chunks.join(" ")}`, origin: relative ? zone : undefined, about };
}

// The CLI uses flag.Int (strconv.ParseInt base 0) and prints canonical decimal.
function cliUnit(input: string) {
  if (!/^\+?(?:0[xX]_?[\da-fA-F](?:_?[\da-fA-F])*|0[bB]_?[01](?:_?[01])*|0[oO]_?[0-7](?:_?[0-7])*|0(?:_?[0-7])*|[1-9](?:_?\d)*)$/.test(input)) return NaN;
  return Number(input.replace(/^\+/, "").replaceAll("_", "").replace(/^0(?=[0-7])/, "0o"));
}

export function generateRecords(input: Inputs): Generation {
  const { domain, selector, testing, rua } = input;
  const dnsOnly = !!input.dnsOnly;
  const errors: Errors = {};
  const keyName = `${selector}._sworn.${domain}`;
  const policyName = `_prefixes._sworn.${domain}`;
  if (!validDomain(domain)) errors.domain = "Use a domain of up to 253 characters. Each label must have 1–63 ASCII letters, digits or hyphens, with no leading or trailing hyphen.";
  if (!dnsOnly && !validLabel(selector)) errors.selector = "Use one DNS label of 1–63 ASCII letters, digits or hyphens, with no leading or trailing hyphen.";
  if (!errors.domain && !errors.selector && Math.max(dnsOnly ? 0 : keyName.length, policyName.length) > MAX_NAME) {
    errors.domain = `The full DNS record name exceeds ${MAX_NAME} octets. Shorten the domain${dnsOnly ? "" : " or selector"}.`;
  }
  const key = goTrim(input.key);
  if (!dnsOnly) {
    try { validatePublicKey(key); } catch (error) { errors.key = (error as Error).message; }
  }

  const items = input.prefixes.split(/[,\n]/).map(goTrim).filter(Boolean);
  const prefixes: Prefix[] = [];
  const seen = new Set<string>();
  if (!items.length || items.length > 64) errors.prefixes = "Enter between 1 and 64 IPv6 prefixes.";
  else {
    for (const item of items) {
      try {
        const prefix = parsePrefix(item);
        if (seen.has(prefix.text)) throw Error("This prefix is listed twice.");
        seen.add(prefix.text);
        prefixes.push(prefix);
      } catch (error) {
        errors.prefixes = `${item} — ${(error as Error).message}`;
        break;
      }
    }
  }
  const longest = Math.max(32, ...prefixes.map(prefix => prefix.length));
  const unit = cliUnit(input.unit);
  if (!(unit >= longest && unit <= 64)) errors.unit = `Use a unit from ${longest} to 64. It must fit inside every listed prefix.`;

  const target = rua.split("@")[1]?.toLowerCase();
  const external = !!target && target !== domain.toLowerCase() && !target.endsWith("." + domain.toLowerCase());
  const consentName = `${domain}._report._sworn.${target}`;
  if (rua) {
    const problem = validRua(rua) ? ruaLengthProblem(rua) : "Enter one mailto: address with a dot-atom mailbox and a valid domain.";
    if (problem) errors.rua = problem;
    else if (external && !errors.domain && consentName.length > MAX_NAME) {
      errors.rua = `The consent record ${target} would have to publish is named ${consentName}, ${consentName.length} octets; DNS names are at most ${MAX_NAME}. Use a report mailbox at a shorter domain.`;
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  let value = `v=SWORN1; p=${prefixes.map(p => p.text).join(",")}; u=${unit}`;
  if (testing) value += "; t=y";
  if (rua) value += "; rua=" + rua;
  const records: DnsRecord[] = [];
  if (!dnsOnly) records.push(dnsRecord("key", keyName, `v=SWORN1; k=ed25519; pk=${key}`, domain));
  records.push(dnsRecord("policy", policyName, value, domain));
  if (input.pointers) {
    for (const prefix of prefixes) {
      if (prefix.length !== 48 && prefix.length !== 64) continue;
      const reverse = prefix.hex.slice(0, prefix.length / 4).split("").reverse().join(".");
      records.push(dnsRecord("pointer", `_sworn.${reverse}.ip6.arpa`, `v=SWORN1; d=${domain}`, domain, prefix.text));
    }
  }
  if (external) records.push(dnsRecord("consent", consentName, "v=SWORN1", target!, `published by ${target}`));

  const notes = [testing
    ? "t=y is set, so this is observe-only: checks that would otherwise pass are reported as sworn=none policy.testing=y policy.wouldbe=pass, failed checks keep their result, and receivers stake no reputation on you, for credit or blame. Watch your traffic, then untick Testing mode, generate again and publish the new policy record to accept accountability."
    : "t=y is NOT set: publishing this accepts accountability for every address in the listed prefixes, including sub-allocations whose PTRs you do not control."];
  notes.push(input.pointers && records.some(r => r.kind === "pointer")
    ? "Publish each reverse-tree pointer in your reverse zone if you control it. Where you don't, discovery uses your MTA's forward-confirmed PTR instead: its hostname must resolve back to the sending address."
    : "Without reverse-tree pointers, discovery uses your MTA's forward-confirmed PTR: its hostname must resolve back to the sending address, and sit at or under the operator domain.");
  if (dnsOnly) notes.push("No key record: DNS-only discovery never reads one. Add a key record, with sworn keygen, only when you deploy signed tokens.");
  if (external) notes.push(`The rua mailbox is outside ${domain}, so receivers must confirm consent before sending anything: ${target} has to publish the consent record above.`);
  if (prefixes.some(p => p.length < 48)) notes.push("Mode-1 discovery queries the reverse tree only at the enclosing /48 and /64, so a prefix shorter than /48 is found through the forward-confirmed PTR path or through Mode 2.");
  if (value.length > 255) notes.push(`The policy value is ${value.length} octets; the zone form above is already split into ${Math.ceil(value.length / 255)} character-strings, but some DNS panels refuse values over 255.`);

  // The CLI's closing advice: check the published records from a machine
  // that can resolve DNS.
  const checks = [
    dnsOnly ? `sworn record ${domain}` : `sworn record ${domain} --selector ${selector}`,
    "sworn discover --ip <one of your MTA's IPv6 addresses>",
  ];
  return { ok: true, records, notes, checks };
}
