import { parsePrefix, validatePublicKey, validDomain, validRua } from "./validation.ts";
import type { Prefix } from "./validation.ts";

export type Kind = "policy" | "key" | "pointer" | "consent";
export type Tag = { name: string; value: string };
export type Parsed =
  | { kind: "policy"; prefixes: Prefix[]; unit: number; testing: boolean; rua?: string; listed: number; firstIgnored?: string }
  | { kind: "key"; publicKey: string }
  | { kind: "pointer"; domain: string }
  | { kind: "consent" };

// Neither an unknown version nor a future algorithm establishes an identity.
// Keep them distinct from malformed SWORN1 records in receiver-facing text.
export class UnsupportedRecord extends Error {}

function readPair(segment: string): Tag | undefined {
  const equals = segment.indexOf("=");
  if (equals < 0) return undefined;
  return { name: segment.slice(0, equals).trim(), value: segment.slice(equals + 1).trim() };
}

// For diagnostics only. A malformed segment need not hide readable peers.
export function readableTags(text: string): Tag[] {
  const pairs: Tag[] = [];
  for (const segment of text.split(";")) {
    if (/[^\x20-\x7e\t]/.test(segment)) continue;
    const tag = readPair(segment);
    if (tag?.name) pairs.push(tag);
  }
  return pairs;
}

// splitTags in sworn/record.go checks all tag syntax before interpreting
// any value. Preserve the original octets until after the ASCII gate.
export function splitTags(text: string): Tag[] {
  if (/[^\x20-\x7e\t]/.test(text)) throw Error("Only printable ASCII and horizontal tabs are allowed.");
  const tags: Tag[] = [];
  const seen = new Set<string>();
  for (const segment of text.split(";")) {
    if (!segment.trim()) continue;
    const tag = readPair(segment);
    if (!tag) throw Error("Each tag needs a name and an equals sign.");
    const { name, value } = tag;
    if (!name) throw Error("A tag name is empty.");
    if (!tags.length && name !== "v") throw Error("The first tag must be v=SWORN1.");
    if (/[ \t]/.test(value)) throw Error(`Whitespace inside the ${name} value is invalid.`);
    if (seen.has(name)) throw Error(`Duplicate tag “${name}”.`);
    seen.add(name);
    tags.push(tag);
  }
  return tags;
}

export function parseTags(tags: Tag[], kind: Kind): Parsed {
  if (tags[0]?.name !== "v") throw Error("Missing version tag v=SWORN1.");
  if (tags[0].value !== "SWORN1") throw new UnsupportedRecord("Unsupported record version. A receiver ignores TXT records for other versions.");

  if (kind === "key") {
    const algorithm = tags.find(t => t.name === "k");
    // ParseRecord checks k before decoding pk, regardless of tag order.
    if (algorithm && algorithm.value !== "ed25519") {
      throw new UnsupportedRecord("Unsupported algorithm. A receiver reports sworn=none for an unimplemented k value.");
    }
    if (!algorithm) throw Error("Missing signing algorithm (k).");
    const pk = tags.find(t => t.name === "pk");
    if (!pk) throw Error("Missing public key (pk).");
    validatePublicKey(pk.value);
    return { kind, publicKey: pk.value };
  }
  if (kind === "pointer") {
    const domain = tags.find(t => t.name === "d")?.value;
    if (!domain || !validDomain(domain)) throw Error("The d tag must name a valid operator domain.");
    return { kind, domain: domain.toLowerCase() };
  }

  // A report-consent record only has to carry v=SWORN1; any other tag is
  // ignored, the way receivers ignore unknown tags everywhere else.
  if (kind === "consent") return { kind };

  const record: Extract<Parsed, { kind: "policy" }> = { kind, prefixes: [], unit: 64, testing: false, listed: 0 };
  for (const { name, value } of tags) {
    switch (name) {
      case "p":
        for (const item of value.split(",")) {
          if (!item) continue;
          // Receivers stop at the 64th, like ParsePolicyRecord. Keep counting
          // so the checker can tell a publisher how many were dropped.
          record.listed++;
          if (record.prefixes.length === 64) {
            record.firstIgnored ??= item;
            continue;
          }
          try {
            record.prefixes.push(parsePrefix(item));
          } catch (error) {
            throw Error(`Prefix “${item}”. ${(error as Error).message}`);
          }
        }
        break;
      case "u":
        if (!/^[1-9][0-9]{0,2}$/.test(value) || Number(value) > 64) {
          throw Error("The u tag must be a decimal integer from 1 to 64 with no sign or leading zero.");
        }
        record.unit = Number(value);
        break;
      case "t":
        record.testing = value.split(":").includes("y");
        break;
      case "rua":
        if (!validRua(value)) throw Error("The rua tag must be a single mailto: address with a dot-atom mailbox and valid domain.");
        record.rua = value;
        break;
    }
  }
  if (record.prefixes.some(p => p.length > record.unit)) throw Error("The unit must be at least as long as every listed prefix.");
  return record;
}

export function parseRecord(text: string, kind: Kind) {
  return parseTags(splitTags(text), kind);
}
