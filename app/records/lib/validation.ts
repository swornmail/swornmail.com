// Port of the public-input checks in sworn/token.go and sworn/record.go.
export function validLabel(label: string) {
  return label.length >= 1 && label.length <= 63 && !/[^a-zA-Z0-9-]/.test(label)
    && !label.startsWith("-") && !label.endsWith("-");
}

export function validDomain(domain: string) {
  return domain.length <= 253 && domain.split(".").every(validLabel);
}

export function validRua(value: string) {
  if (!value.startsWith("mailto:")) return false;
  const parts = value.slice(7).split("@");
  if (parts.length !== 2 || !validDomain(parts[1])) return false;
  return parts[0].split(".").every(atom => atom.length && !/[^a-zA-Z0-9!#$%&'*+\-/=?^_`{|}~]/.test(atom));
}

export type Prefix = { text: string; length: number; hex: string };

export function parsePrefix(input: string): Prefix {
  const match = /^([a-fA-F0-9:.]+)\/(0|[1-9][0-9]{0,2})$/.exec(input);
  if (!match || !match[1].includes(":")) throw Error("Enter an IPv6 prefix in CIDR form, such as 2001:db8:f00::/48.");
  const length = Number(match[2]);
  if (length < 32 || length > 64) throw Error("The prefix length must be between /32 and /64.");

  // The platform IPv6 host parser handles :: and dotted tails, and serializes
  // to compressed lowercase hex. Constructing a URL performs no lookup.
  let address: string;
  try {
    address = new URL(`http://[${match[1]}]/`).hostname.slice(1, -1);
  } catch {
    throw Error("Invalid IPv6 address.");
  }
  const [left, right = ""] = address.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const words = [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  const hex = words.map(word => word.padStart(4, "0")).join("");
  const bits = BigInt("0x" + hex);
  const hostBits = BigInt(128 - length);
  if ((bits >> hostBits) << hostBits !== bits) throw Error("Set all host bits to zero to publish a masked prefix.");
  if (bits >> 125n !== 1n) throw Error("The prefix must be in global unicast space 2000::/3.");
  if (hex.startsWith("20010000")) throw Error("The prefix overlaps Teredo (2001::/32).");
  if (hex.startsWith("2002")) throw Error("The prefix overlaps 6to4 (2002::/16).");
  return { text: `${address}/${length}`, length, hex };
}

// Membership test for public Ed25519 encodings, equivalent to the success
// condition of edwards25519.Point.SetBytes. The sign bit selects a root and
// does not affect existence. SetBytes accepts unreduced y and either sign of 0.
const prime = (1n << 255n) - 19n;
const d = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;

function powerMod(base: bigint, exponent: bigint) {
  let result = 1n;
  while (exponent > 0n) {
    if (exponent & 1n) result = result * base % prime;
    base = base * base % prime;
    exponent >>= 1n;
  }
  return result;
}

export function validatePublicKey(text: string) {
  if (text.length !== 44 || !/^[A-Za-z0-9+/]{43}=$/.test(text)) {
    throw Error("Enter a 32-byte Ed25519 public key in padded base64.");
  }
  const bytes = atob(text);
  if (btoa(bytes) !== text) throw Error("The public key must use canonical base64 with zero padding bits.");
  let y = BigInt(bytes.charCodeAt(31) & 127);
  for (let i = 30; i >= 0; i--) y = (y << 8n) + BigInt(bytes.charCodeAt(i));
  const yy = y * y % prime;
  const numerator = (yy - 1n + prime) % prime;
  const denominator = (d * yy + 1n) % prime;
  // x² = numerator / denominator. Multiplying by denominator² preserves
  // squareness, so Euler's criterion suffices without computing either root.
  if (denominator === 0n || powerMod(numerator * denominator % prime, (prime - 1n) / 2n) > 1n) {
    throw Error("The public key does not encode an Ed25519 curve point.");
  }
}

// strings.TrimSpace in Go, which the CLI applies to --key and to each
// --prefix item: unicode.IsSpace, so U+0085 and U+00A0 are trimmed but
// U+FEFF is not. String.prototype.trim differs on both, and a browser form
// should accept exactly what the CLI accepts.
const goSpace = "\t\n\v\f\r \u0085                 　";
export function goTrim(text: string) {
  let start = 0;
  let end = text.length;
  while (start < end && goSpace.includes(text[start])) start++;
  while (end > start && goSpace.includes(text[end - 1])) end--;
  return text.slice(start, end);
}

// SMTP limits (RFC 5321 4.5.3.1): a local part of at most 64 octets and a
// path, angle brackets included, of at most 256. The record grammar does not
// check them, so a receiver parses such an rua and then cannot send to it.
export function ruaLengthProblem(value: string): string | undefined {
  const address = value.slice("mailto:".length);
  const at = address.lastIndexOf("@");
  if (at > 64) return `The mailbox's local part is ${at} octets; SMTP allows at most 64.`;
  if (address.length + 2 > 256) return `The address is ${address.length} octets; an SMTP path allows at most 254.`;
  return undefined;
}
