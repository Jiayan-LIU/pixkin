// Pixkin vector pets — the smooth desktop style of the analogg characters.
// Each pet is a function that returns an SVG (viewBox 0 0 100 100, feet on y≈96)
// for a pose: { eyes: "open" | "closed" | "happy", step: 0 | 1 | 2 }.
// step 1 / 2 are the two walking frames.

const INK = "#2B2622"; // outline
const C = {
  cream: "#F7F3EA",
  creamShade: "#E4DDD0",
  grey: "#A19D94",
  greyDark: "#86827A",
  char: "#55524C",
  charDark: "#423F3A",
  orange: "#E87D4D",
  orangeLight: "#F4A77D",
  orangeDark: "#C9622F",
  red: "#E5484D",
  skin: "#F7D6BC",
  blush: "#F29C8A",
  wood: "#9A6741",
  woodDark: "#7A4F30",
  pink: "#F2B3B0",
};
const S = (w = 3) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;

function eye(cx, cy, mode, rx = 3.6, ry = 4.6) {
  if (mode === "closed")
    return `<path d="M${cx - 4.5} ${cy + 1} Q${cx} ${cy + 4.5} ${cx + 4.5} ${cy + 1}" fill="none" ${S()}/>`;
  if (mode === "happy")
    return `<path d="M${cx - 4.5} ${cy + 2} Q${cx} ${cy - 4} ${cx + 4.5} ${cy + 2}" fill="none" ${S()}/>`;
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${INK}"/>
    <circle cx="${cx - 1.2}" cy="${cy - 1.8}" r="1.5" fill="#fff"/>`;
}
const blush = (cx, cy) => `<ellipse cx="${cx}" cy="${cy}" rx="5" ry="2.8" fill="${C.blush}" opacity="0.75"/>`;
const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="200" height="200">${body}</svg>`;

// ---------------- penguin ----------------
function penguin({ eyes = "open", step = 0 } = {}) {
  const fl = step === 1 ? -12 : step === 2 ? 12 : 0;
  const lf = step === 1 ? -4 : 0;
  const rf = step === 2 ? -4 : 0;
  return svg(`
    <ellipse cx="38" cy="${92 + lf}" rx="9" ry="4.5" fill="${C.orange}" ${S()}/>
    <ellipse cx="62" cy="${92 + rf}" rx="9" ry="4.5" fill="${C.orange}" ${S()}/>
    <ellipse cx="18" cy="60" rx="7" ry="16" fill="${C.char}" ${S()} transform="rotate(${20 + fl} 22 48)"/>
    <ellipse cx="82" cy="60" rx="7" ry="16" fill="${C.char}" ${S()} transform="rotate(${-20 + fl} 78 48)"/>
    <ellipse cx="50" cy="56" rx="33" ry="36" fill="${C.char}" ${S()}/>
    <path d="M70 30 Q82 50 76 78 Q66 88 56 90 Q76 70 70 30Z" fill="${C.charDark}" opacity="0.6"/>
    <ellipse cx="50" cy="66" rx="22" ry="24" fill="${C.cream}"/>
    <circle cx="40" cy="46" r="12" fill="${C.cream}"/>
    <circle cx="60" cy="46" r="12" fill="${C.cream}"/>
    <path d="M60 84 Q70 76 71 62 Q72 80 58 88Z" fill="${C.creamShade}"/>
    <ellipse cx="38" cy="30" rx="8" ry="4" fill="#fff" opacity="0.18" transform="rotate(-20 38 30)"/>
    ${eye(40, 46, eyes)} ${eye(60, 46, eyes)}
    ${blush(31, 55)} ${blush(69, 55)}
    <path d="M44 53 Q50 49 56 53 Q50 60 44 53Z" fill="${C.orange}" ${S(2.4)}/>
  `);
}

// ---------------- bat ----------------
function bat({ eyes = "open", step = 0 } = {}) {
  const flap = step === 1 ? -28 : step === 2 ? 10 : 0;
  const wing = `M38 60 C26 40 10 40 3 48 C8 54 8 60 6 67 C12 64 17 66 19 73 C24 68 30 69 34 75 Z`;
  const bones = `M36 60 L8 50 M34 64 L13 66 M35 68 L24 72`;
  return svg(`
    <g transform="rotate(${flap} 38 62)">
      <path d="${wing}" fill="${C.grey}" ${S()}/>
      <path d="${bones}" fill="none" stroke="${C.greyDark}" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <g transform="translate(100 0) scale(-1 1) rotate(${flap} 38 62)">
      <path d="${wing}" fill="${C.grey}" ${S()}/>
      <path d="${bones}" fill="none" stroke="${C.greyDark}" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <ellipse cx="42" cy="91" rx="4.5" ry="3.5" fill="${C.charDark}" ${S()}/>
    <ellipse cx="58" cy="91" rx="4.5" ry="3.5" fill="${C.charDark}" ${S()}/>
    <path d="M30 50 L27 22 L46 38 Z" fill="${C.char}" ${S()}/>
    <path d="M70 50 L73 22 L54 38 Z" fill="${C.char}" ${S()}/>
    <path d="M31 44 L30 29 L40 38 Z" fill="${C.pink}"/>
    <path d="M69 44 L70 29 L60 38 Z" fill="${C.pink}"/>
    <circle cx="50" cy="64" r="25" fill="${C.char}" ${S()}/>
    <path d="M66 46 Q78 64 66 82 Q58 88 50 89 Q70 74 66 46Z" fill="${C.charDark}" opacity="0.6"/>
    <ellipse cx="50" cy="75" rx="13" ry="10" fill="${C.creamShade}"/>
    ${
      eyes === "open"
        ? `<ellipse cx="41" cy="58" rx="7" ry="8" fill="${C.cream}" ${S(2)}/>
           <ellipse cx="59" cy="58" rx="7" ry="8" fill="${C.cream}" ${S(2)}/>
           ${eye(42.5, 59.5, "open", 3.4, 4.4)} ${eye(57.5, 59.5, "open", 3.4, 4.4)}`
        : `<path d="M35 ${eyes === "happy" ? 61 : 58} Q41 ${eyes === "happy" ? 53 : 64} 47 ${eyes === "happy" ? 61 : 58}" fill="none" stroke="${C.cream}" stroke-width="3" stroke-linecap="round"/>
           <path d="M53 ${eyes === "happy" ? 61 : 58} Q59 ${eyes === "happy" ? 53 : 64} 65 ${eyes === "happy" ? 61 : 58}" fill="none" stroke="${C.cream}" stroke-width="3" stroke-linecap="round"/>`
    }
    ${blush(34, 68)} ${blush(66, 68)}
    <path d="M45 68 Q50 72 55 68" fill="none" stroke="${C.cream}" stroke-width="2" stroke-linecap="round"/>
    <path d="M46 69 L47.5 73 L49 69.6Z M51 69.6 L52.5 73 L54 69Z" fill="#fff"/>
  `);
}

// ---------------- pirate ----------------
function pirate({ eyes = "open", step = 0 } = {}) {
  const ll = step === 1 ? -4 : 0;
  const rl = step === 2 ? -4 : 0;
  const swing = step === 1 ? 10 : step === 2 ? -10 : 0;
  return svg(`
    <defs><clipPath id="shirt"><rect x="29" y="58" width="42" height="26" rx="10"/></clipPath></defs>
    <rect x="35" y="${76 + ll}" width="12" height="16" rx="3" fill="${C.char}" ${S()}/>
    <ellipse cx="40" cy="${93 + ll}" rx="8" ry="4" fill="${C.charDark}" ${S()}/>
    <rect x="55" y="${76 + rl}" width="7" height="19" rx="3.5" fill="${C.wood}" ${S()}/>
    <g transform="rotate(${swing} 31 62)">
      <rect x="20" y="60" width="11" height="20" rx="5.5" fill="${C.cream}" ${S()}/>
      <path d="M21 66 H30 M21 72 H30" stroke="${C.red}" stroke-width="3.2"/>
      <circle cx="25.5" cy="82" r="5" fill="${C.skin}" ${S()}/>
    </g>
    <g transform="rotate(${-swing} 69 62)">
      <rect x="69" y="60" width="11" height="17" rx="5.5" fill="${C.cream}" ${S()}/>
      <path d="M70 66 H79 M70 72 H79" stroke="${C.red}" stroke-width="3.2"/>
      <rect x="70" y="76" width="9" height="4" rx="1.5" fill="${C.greyDark}" ${S(2)}/>
      <path d="M74.5 80 V86 Q74.5 92 80 91 Q85 90 84 85" fill="none" stroke="${C.grey}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M74.5 80 V86 Q74.5 92 80 91 Q85 90 84 85" fill="none" stroke="${INK}" stroke-width="1" stroke-linecap="round" opacity="0.4"/>
    </g>
    <rect x="29" y="58" width="42" height="26" rx="10" fill="${C.cream}" ${S()}/>
    <g clip-path="url(#shirt)">
      <path d="M29 63 H71 M29 71 H71" stroke="${C.red}" stroke-width="4"/>
    </g>
    <rect x="29" y="58" width="42" height="26" rx="10" fill="none" ${S()}/>
    <rect x="30" y="76" width="40" height="5" fill="${C.woodDark}"/>
    <rect x="47" y="75" width="6" height="7" rx="1.5" fill="${C.orange}" ${S(1.6)}/>
    <rect x="31" y="24" width="38" height="36" rx="14" fill="${C.skin}" ${S()}/>
    <path d="M62 28 Q68 40 64 56 Q60 58 56 58 Q66 44 62 28Z" fill="#E8BE9C" opacity="0.7"/>
    <path d="M32 36 L68 44" stroke="${INK}" stroke-width="2.2"/>
    <ellipse cx="59" cy="44" rx="6.5" ry="6" fill="${INK}"/>
    ${eye(42, 44, eyes)}
    ${blush(37, 52)}
    ${
      eyes === "happy"
        ? `<path d="M44 52 Q50 58 56 52 Z" fill="${INK}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>`
        : `<path d="M45 53 Q50 56 55 52" fill="none" ${S(2.4)}/>`
    }
    <path d="M10 30 Q30 30 33 22 Q40 4 50 4 Q60 4 67 22 Q70 30 90 30 Q80 38 50 36 Q20 38 10 30Z" fill="${C.char}" ${S()}/>
    <path d="M24 31 Q50 36 76 31" fill="none" stroke="${C.orange}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="50" cy="17" r="4.2" fill="${C.cream}"/>
    <path d="M44 24 L56 28 M56 24 L44 28" stroke="${C.cream}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="48.5" cy="16.5" r="1" fill="${INK}"/><circle cx="51.5" cy="16.5" r="1" fill="${INK}"/>
  `);
}

// ---------------- fish (goldfish, faces left, swims) ----------------
function fish({ eyes = "open", step = 0 } = {}) {
  const t = step === 1 ? -10 : step === 2 ? 10 : 0;
  return svg(`
    <g transform="rotate(${t} 70 60)">
      <path d="M68 60 C78 42 92 38 97 42 C91 52 91 66 97 76 C92 80 78 76 68 62Z" fill="${C.orangeLight}" ${S()}/>
      <path d="M74 58 L92 46 M74 61 L93 61 M74 64 L92 74" stroke="${C.orange}" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <path d="M30 42 C36 26 56 26 62 42Z" fill="${C.orangeDark}" ${S()}/>
    <ellipse cx="44" cy="60" rx="30" ry="21" fill="${C.orange}" ${S()}/>
    <path d="M24 72 Q44 84 66 70 Q60 80 44 81 Q30 80 24 72Z" fill="${C.orangeLight}" opacity="0.9"/>
    <path d="M64 48 Q74 60 66 72 Q72 60 64 48Z" fill="${C.orangeDark}" opacity="0.5"/>
    <path d="M46 52 q4 4 0 8 M54 54 q4 4 0 8 M50 62 q4 4 0 8" fill="none" stroke="${C.orangeDark}" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>
    <path d="M38 80 Q44 92 52 82" fill="${C.orangeDark}" ${S(2.4)}/>
    <path d="M48 64 Q56 62 60 70 Q54 72 48 64Z" fill="${C.orangeLight}" ${S(2)} transform="rotate(${t / 2} 48 64)"/>
    <circle cx="28" cy="55" r="7.5" fill="${C.cream}" ${S(2.4)}/>
    ${eye(27, 55.5, eyes, 3.4, 4.2)}
    ${blush(31, 66)}
    <ellipse cx="15.5" cy="64" rx="2.6" ry="2.2" fill="none" ${S(2)}/>
  `);
}

export const VECTOR_PETS = [
  { id: "bat", name: "蝙蝠", draw: bat },
  { id: "penguin", name: "企鹅", draw: penguin },
  { id: "pirate", name: "海盗", draw: pirate },
  { id: "fish", name: "鱼", draw: fish, floats: true, facesLeft: true },
];
