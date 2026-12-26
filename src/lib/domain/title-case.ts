/**
 * The OS wording rule for headings, menus, tabs, buttons and field labels: every word starts with a capital (Dan, 26/12/2026).
 * It only ever raises a first letter, so acronyms (RFI, VAT), brand names (Xero, iOS), references and anything a person typed are
 * never altered. Sentences, file names, email addresses and unit letters (h, p) are left as they are.
 */
const UNITS = new Set(["h", "p", "x", "d", "m", "hrs", "km", "mm", "kg", "px", "vs"]);

function capWord(tok: string): string {
  if (/^['’]/.test(tok)) return tok; // a possessive after a name: {name}'s
  if (/[@\\_]/.test(tok) || tok.includes("://") || /\.[A-Za-z]/.test(tok)) return tok; // emails, addresses, file names, e.g.
  let out = "", start = true;
  for (let i = 0; i < tok.length; i++) {
    const c = tok.charAt(i);
    if (start && /[a-z]/.test(c)) {
      const word = tok.slice(i).match(/^[A-Za-z']+/)?.[0] ?? "";
      const unit = UNITS.has(word) && (i > 0 || tok.length === word.length);
      out += unit || /[A-Z]/.test(word.slice(1)) ? c : c.toUpperCase(); // units and names such as iOS keep their own capitals
      start = false;
    } else {
      out += c;
      if (/[A-Za-z0-9]/.test(c)) start = false;
      else if ("/([“‘\"".includes(c)) start = true;
    }
  }
  return out;
}

/** True for text that reads as a sentence or a long instruction rather than a label; such text is never title-cased. */
export function isProse(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return true;
  return t.split(" ").length > 6 || (/[.?!]$/.test(t) && !t.endsWith("…")) || /[.?!:;,] /.test(t);
}

/** Title Case for a label. Spacing is kept exactly; prose is returned unchanged. */
export function titleCase(text: string): string {
  if (isProse(text)) return text;
  return text.split(/(\s+)/).map((part) => (/^\s+$/.test(part) ? part : capWord(part))).join("");
}
