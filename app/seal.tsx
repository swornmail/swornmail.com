/* The seal: a notary-style embossed seal, drawn the way security printing
   is, so a casual copy loses detail. From the rim inwards:
   - a scalloped edge;
   - a ring of microtext, too small to read without zooming;
   - the ring lettering;
   - a guilloche rosette (interlaced wavy circles) whose fine,
     interfering lines blur when redrawn or rescanned by hand;
   - SWORN across the middle between two rules, with the brand mark above.
   It is drawn in one colour (currentColor) so the stylesheet decides how
   loud it is: faint behind the opening, solid in the footer. Purely
   decorative, so it is hidden from assistive technology; the words on it
   are all said elsewhere on the page. */

const RING_TEXT = "ONE ACCOUNTABLE UNIT · CHECKED BEFORE MESSAGE DATA · ";
const MICRO_TEXT = "SWORNMAIL·V=SWORN1·".repeat(9);

const p = (r: number, a: number) =>
  `${(200 + r * Math.cos(a)).toFixed(2)} ${(200 + r * Math.sin(a)).toFixed(2)}`;

// A scalloped rim: `lobes` quadratic curves bulging outwards between
// points on the inner radius.
function scallop(lobes: number, inner: number, outer: number) {
  const step = (2 * Math.PI) / lobes;
  let d = `M${p(inner, 0)}`;
  for (let i = 0; i < lobes; i++) {
    d += `Q${p(outer, i * step + step / 2)} ${p(inner, (i + 1) * step)}`;
  }
  return d + "Z";
}

// The rosette: phase-shifted copies of one wavy circle, r(θ) = base +
// amp·sin(waves·θ + shift). Overlaid, they interlace into the woven band
// of security printing; moiré appears if any copy is redrawn even
// slightly off.
function wave(base: number, amp: number, waves: number, shift: number) {
  const steps = 360;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    d += `${i ? "L" : "M"}${p(base + amp * Math.sin(waves * a + shift), a)}`;
  }
  return d + "Z";
}

// Computed once at module load; the page is statically exported, so this
// costs nothing at view time.
const RIM = scallop(60, 186, 196);
const ROSETTE = Array.from({ length: 12 }, (_, k) =>
  wave(84, 20, 14, (k * Math.PI) / 6),
);
// Fine radial hatching between the inner rings.
const HATCH = Array.from({ length: 180 }, (_, i) => {
  const a = (i * 2 * Math.PI) / 180;
  return `M${p(115, a)}L${p(122, a)}`;
}).join("");

export function Seal({
  id,
  className,
  detail = true,
}: {
  id: string;
  className?: string;
  /** Rosette, hatching and microtext; too fine to see at footer size. */
  detail?: boolean;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 400 400"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {/* Lettering runs clockwise from the left, so it starts across the top. */}
        <path id={`${id}-ring`} d="M54 200a146 146 0 1 1 292 0a146 146 0 1 1 -292 0" />
        <path id={`${id}-micro`} d="M21 200a179 179 0 1 1 358 0a179 179 0 1 1 -358 0" />
        {/* The rosette is cut away behind the name band and the mark, so
            both stay legible. */}
        <mask id={`${id}-clear`}>
          <rect width="400" height="400" fill="#fff" />
          <rect x="70" y="166" width="260" height="76" fill="#000" />
          <ellipse cx="200" cy="127" rx="38" ry="34" fill="#000" />
          <rect x="136" y="250" width="128" height="32" rx="16" fill="#000" />
        </mask>
      </defs>

      <path d={RIM} stroke="currentColor" strokeWidth="2.5" />
      {detail && (
        <text className="seal-micro" fill="currentColor">
          <textPath href={`#${id}-micro`} textLength="1120" lengthAdjust="spacing">
            {MICRO_TEXT}
          </textPath>
        </text>
      )}
      <circle cx="200" cy="200" r="172" stroke="currentColor" strokeWidth="1.5" />

      <text className="seal-ring" fill="currentColor">
        <textPath href={`#${id}-ring`} textLength="905" lengthAdjust="spacing">
          {RING_TEXT}
        </textPath>
      </text>

      <circle cx="200" cy="200" r="124" stroke="currentColor" strokeWidth="2" />
      {detail && <path d={HATCH} stroke="currentColor" strokeWidth="0.6" />}
      <circle cx="200" cy="200" r="113" stroke="currentColor" strokeWidth="1" />

      {detail && (
        <g mask={`url(#${id}-clear)`} stroke="currentColor" strokeWidth="0.5">
          {ROSETTE.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      )}

      {/* The brand mark, small, above the name. */}
      <g transform="translate(176 104) scale(1.27)">
        <path d="M6 4v30M32 4v30" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2.5" />
        <path d="M6 14h21" stroke="currentColor" strokeWidth="2.4" />
        <path d="M25 10l6 4-6 4z" fill="currentColor" />
        <circle cx="6" cy="14" r="2.6" fill="currentColor" />
        <path d="M32 25H11" stroke="currentColor" strokeWidth="2.4" strokeDasharray="3.5 2.5" />
        <path d="M13 21l-6 4 6 4z" fill="currentColor" />
      </g>

      {/* The name between two rules, kept inside the inner ring: at y 172
          and 236 the 113-radius circle is about 220 wide, and the text is
          held to 168. */}
      <path d="M104 172h192M104 236h192" stroke="currentColor" strokeWidth="2" />
      <text
        className="seal-name"
        x="200"
        y="218"
        textAnchor="middle"
        textLength="168"
        lengthAdjust="spacingAndGlyphs"
        fill="currentColor"
      >
        SWORN
      </text>
      <text className="seal-small" x="200" y="272" textAnchor="middle" fill="currentColor">
        v=SWORN1
      </text>
    </svg>
  );
}
