/**
 * paste-recipe.js: a copied ingredient list, a copied method, or both, sorted
 * into the recipe editor's sections, ingredients and steps (cooktrace#128).
 * No AI and no server, so it works offline and in the Android app.
 *
 * What a line is comes from how it's written (bullets, numbers, blank lines,
 * bold) more than from its words, so it reads any language. Only the big
 * headings ("Ingredients", "Zubereitung") and "Step 1" are known by name.
 */
import { parseIngredientLine } from './ingredient-line.js';

const words = (s) => new Set(s.split('|'));
const HEADINGS = {
  ingredients: words("ingredients|ingredient list|what you need|what you'll need|you will need|zutaten|ingredientes|ingrédients|ingredienti|ingrediënten|ingredienten|składniki|ingrediente|ingredienser|ingredience|hozzávalók|ainekset|malzemeler|υλικά|ингредиенты|інгредієнти|المكونات|מצרכים|材料|재료"),
  steps: words("instructions|directions|method|steps|step by step|preparation steps|preparation method|method of preparation|cooking instructions|cooking directions|cooking method|cooking steps|baking instructions|recipe instructions|preparación paso a paso|elaboración paso a paso|paso a paso|zubereitungsschritte|so geht's|étapes de préparation|preparazione passo passo|preparation|procedure|how to make it|how to make|zubereitung|anleitung|preparación|elaboración|instrucciones|pasos|préparation|étapes|instructions de cuisson|preparazione|procedimento|istruzioni|preparo|modo de preparo|modo de preparação|preparação|instruções|bereiding|bereidingswijze|werkwijze|przygotowanie|sposób przygotowania|mod de preparare|preparare|instrucțiuni|tillagning|gör så här|fremgangsmåte|fremgangsmåde|postup|elkészítés|valmistus|yapılışı|hazırlanışı|εκτέλεση|приготовление|способ приготовления|приготування|спосіб приготування|طريقة التحضير|אופן ההכנה|作り方|手順|做法|만드는 법"),
  other: words("tools|equipment|kitchen gear|special equipment|notes|recipe notes|tips|chef's notes|cook's notes|tips and tricks|nutrition|nutrition facts|nutritional information|storage|variations|substitutions|video|utensilien|notizen|tipps|nährwerte|utensilios|notas|consejos|ustensiles|matériel|conseils|utensili|attrezzatura|note|consigli|utensílios|dicas|benodigdheden|keukengerei|tips en trucs|notatki|wskazówki|ustensile|observații|примечания|советы|примітки|поради"),
};
// Facts about the recipe that sites print in or above the list.
const FACT_RX = /^(?:serves|servings?|yields?|makes|(?:prep(?:aration)?|cook(?:ing)?|bake|total|rest(?:ing)?|chill(?:ing)?|active)\s*time)\b\s*:?\s*\d/i;
const SCALE_RX = /^(?:\d+(?:\/\d+)?\s*x\s*)+$/i; // the "1x 2x 3x" buttons of recipe sites
const STEP_RX = /^(?:step|schritt|paso|étape|etape|passo|passaggio|stap|krok|pasul|steg|trin|lépés|adım|βήμα|шаг|крок)\s*(\d{1,2})(?!\d)\s*(?:[:.)-]|\u2013|\u2014)?\s*(.*)$/i;
// A dash or star needs a space or a clear start after it ("-2 eggs", not "*soft*").
const BULLET_RX = /^(?:[•·‣◦▪▫●○■□☐☑✓✔➤►]\s*|[-*+](?:\s+|$)|[\u2013\u2014]\s+|-(?=[\p{L}\d]))/u;
const BOX_RX = /^(?:\[[ xX]?\]|[□☐☑▢◻])\s*/;
const NUMBER_RX = /^(\d{1,2})(?:[.)](?:\s+|$|(?=\p{L}))|\uFE0F?\u20E3\s*)/u;
const AMOUNT_RX = /^(?:~|ca\.?\s|about\s)?\s*[\d½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/i;
const END_RX = /[.!?…。！？]["')\]]?$/;
const BOLD_RX = /^(\*\*|__)(.+?)\1\s*:?$/;

const plain = (s) => s.replace(/\*\*|__/g, '').replace(/\[([^\][]{1,200})\]\([^()]{0,500}\)/g, '$1').trim();
// "🛒 Ingredients (serves 4):" and "Zutaten für 4 Personen" are the bare word.
const heading = (s) => plain(s).replace(/^#+\s*/, '').replace(/\s*[:：]\s*$/, '').replace(/\s*\([^)]*\)\s*$/, '')
  .replace(/^[^\p{L}\d]+/u, '').replace(/[^\p{L}\d]+$/u, '').replace(/\u2019/g, "'").toLowerCase()
  .replace(/[\s,]+(?:for|serves|für|per|pour|para|voor|för|til|dla|pentru|на|для)\s+(?:ca\.?\s*)?\d.*$/, '');

/** 'ingredients', 'steps', 'other', or null for a line that isn't a big heading. */
function bigHeading(line) {
  if (line.bullet || line.number || line.text.length > 60) return null;
  const h = heading(line.text);
  if (/^how to (?:make|prepare)\b/.test(h)) return 'steps';
  return Object.keys(HEADINGS).find((k) => HEADINGS[k].has(h)) || null;
}

function readLines(text) {
  const out = [];
  let gap = false, held = null;
  String(text || '').replace(/\uFEFF|\u200B/g, '').replace(/\u00A0/g, ' ').split(/\r\n|\r|\n/).forEach((raw, n) => {
    let s = raw.trim();
    if (!s || /^(?:[-*_=]\s*){3,}$/.test(s)) { gap = true; return; }
    const line = { n, gap, bullet: false, number: null, strong: false };
    gap = false;
    const md = /^#{1,6}\s+/.exec(s);
    if (md) { s = s.slice(md[0].length); line.strong = true; }
    else {
      const b = BULLET_RX.exec(s);
      if (b) { s = s.slice(b[0].length); line.bullet = true; }
      const box = BOX_RX.exec(s);
      if (box) { s = s.slice(box[0].length); line.bullet = true; }
      const num = !line.bullet && NUMBER_RX.exec(s);
      if (num) { s = s.slice(num[0].length); line.number = num[1]; }
    }
    line.text = s.trim();
    // A PDF puts the bullet or the number on a line of its own.
    if (!line.text) { held = line; return; }
    if (held && !line.bullet && !line.number) Object.assign(line, { bullet: held.bullet, number: held.number, gap: held.gap });
    held = null;
    if (BOLD_RX.test(line.text)) line.strong = true;
    out.push(line);
  });
  return out;
}

// A line that ends in one of these goes on in the next.
const OPEN_RX = /(?:[,(]|(?:^|\s)(?:and|or|the|a|an|of|to|with|for|from|und|oder|der|die|das|den|dem|ein|eine|einen|mit|für|et|ou|de|du|des|la|le|les|un|une|avec|pour|e|o|di|del|della|il|lo|gli|con|per|y|el|los|las|para|en|het|een|van|met))$/i;
const openEnded = (t) => OPEN_RX.test(t) || t.lastIndexOf('(') > t.lastIndexOf(')');

/** Lines a PDF or a narrow window broke in two, put back together. */
function unwrap(lines, steps) {
  const width = Math.max(0, ...lines.map((l) => l.text.length));
  const lower = (t) => /^\p{Ll}/u.test(t);
  // Someone who writes every line in lower case says nothing with it.
  const cased = lines.filter((l) => lower(l.text)).length < lines.length / 2;
  const out = [];
  for (const l of lines) {
    const p = out[out.length - 1];
    const own = l.gap || l.bullet || l.number || l.strong || /[:：]$/.test(l.text) || (steps && STEP_RX.test(plain(l.text)));
    const broke = p && !own && !p.strong && !(steps && STEP_RX.test(plain(p.text))) && !END_RX.test(p.text) && !/[:：]$/.test(p.text)
      && (openEnded(p.text) || (cased && lower(l.text) && (steps || p.bullet || p.number))
        || (steps && width >= 45 && p.last >= width * 0.75));
    if (broke) { p.text += ` ${l.text}`; p.last = l.text.length; } else out.push({ ...l, last: l.text.length });
  }
  return out;
}

/** Which ingredient lines name a section ("Ragù", "For the sauce:"). */
function markSections(lines) {
  const listed = lines.some((l) => l.bullet || l.number);
  // Copied with a blank line after every line, a gap says nothing.
  const spaced = lines.length > 2 && lines.slice(1).filter((l) => l.gap).length > (lines.length - 1) / 2;
  const named = (l) => !l.bullet && !l.number && !AMOUNT_RX.test(plain(l.text)) && (l.strong || /[:：]$/.test(plain(l.text)));
  const marked = lines.some(named);
  return lines.map((l, i) => {
    const t = plain(l.text);
    if (l.bullet || l.number || AMOUNT_RX.test(t) || t.length > 60) return false;
    if (named(l)) return true;
    if (i === lines.length - 1) return false;
    if (/^for (?:the )?\S/i.test(t) && t.length < 40) return true;
    if (marked) return false; // sections are written another way here
    if (listed) return lines[i + 1].bullet || !!lines[i + 1].number;
    const p = parseIngredientLine(t);
    return !spaced && (i === 0 || l.gap) && t.length <= 40 && !/,/.test(t) && !p.note;
  });
}

function readIngredients(read, flips) {
  const lines = unwrap(read);
  const marks = markSections(lines);
  return lines.map((l, i) => {
    const key = `${l.n}|${l.text}`;
    const isSection = marks[i] !== flips.has(key);
    const t = plain(l.text);
    if (isSection) return { key, section: true, name: t.replace(/\s*[:：]$/, '') };
    return { key, section: false, ...parseIngredientLine(t) };
  }).filter((r) => r.name);
}

const isTitle = (t) => t.length <= 80 && !END_RX.test(t);

function readSteps(read) {
  // "1", "2", "3" on lines of their own number the steps; any other lone number is text.
  const lone = read.filter((l) => /^\d{1,2}$/.test(l.text) && !l.bullet && !l.number);
  const counted = lone.length > 0 && lone.every((l, i) => Number(l.text) === i + 1) && !read.some((l) => STEP_RX.test(plain(l.text)));
  const isCount = (l) => counted && lone.includes(l);
  const lines = counted ? read : unwrap(read, true);
  const steps = [];
  let cur = null, waiting = '';
  const open = (title, text) => { cur = { title: title || waiting, text }; waiting = ''; steps.push(cur); };
  // "**Brown the pork:** Heat a pan..." names the step in bold; in "**Heat** a
  // pan" the bold is only part of the sentence.
  const split = (t) => {
    const m = /^(\*\*|__)(.+?)\1(\s*[:.])?\s*(.*)$/.exec(t);
    return m && m[2].length <= 80 && (m[3] || !m[4] || /[:.]\s*$/.test(m[2])) ? [m[2].replace(/\s*[:.]\s*$/, ''), m[4]] : ['', t];
  };
  const add = (l) => {
    if (!cur.text) cur.text = l.bullet ? `- ${l.text}` : l.text;
    else cur.text += (l.bullet ? (l.gap && !/(^|\n)- [^\n]*$/.test(cur.text) ? '\n\n- ' : '\n- ') : l.gap ? '\n\n' : ' ') + l.text;
  };
  const named = lines.some((l) => STEP_RX.test(plain(l.text)) || isCount(l));
  const numbered = lines.some((l) => l.number);

  if (named || numbered) {
    lines.forEach((l, i) => {
      const t = plain(l.text);
      const m = STEP_RX.exec(t) || (isCount(l) ? [t, t, ''] : null);
      if (m) {
        const next = lines[i + 1];
        const body = next && !STEP_RX.test(plain(next.text));
        if (m[2] && body && isTitle(m[2])) open(m[2].replace(/\s*[:：]$/, ''), '');
        else open('', m[2]);
      } else if (l.number && !named) open(...split(l.text));
      else if ((l.strong || (/[:：]$/.test(t) && l.gap)) && !l.bullet && isTitle(t)) waiting = t.replace(/\s*[:：]$/, '');
      else if (!cur || waiting) open(...split(l.text));
      else add(l.number ? { ...l, bullet: true } : l);
    });
  } else if (lines.some((l) => l.bullet)) {
    lines.forEach((l) => {
      const t = plain(l.text);
      if (l.bullet || !cur) (!l.bullet && isTitle(t)) ? waiting = t.replace(/\s*[:：]$/, '') : open(...split(l.text));
      else if (l.strong || (l.gap && isTitle(t))) waiting = t.replace(/\s*[:：]$/, '');
      else add(l);
    });
  } else {
    // Plain text. A line is a step; a line without a full stop above one or
    // more with it is their title, when the text does that more than once.
    const name = (l) => plain(l.text).replace(/\s*[:：]$/, '');
    const blocks = [];
    lines.forEach((l) => { if (blocks.length && !l.gap && !l.strong) blocks[blocks.length - 1].push(l); else blocks.push([l]); });
    const ends = (l) => END_RX.test(l.text);
    const titled = (b) => b.length > 1 && isTitle(plain(b[0].text)) && b.slice(1).every(ends);
    const above = (i) => blocks[i].length === 1 && isTitle(plain(blocks[i][0].text)) && blocks[i][0].text.length <= 60 && !!blocks[i + 1] && blocks[i + 1].every(ends);
    const inBlock = blocks.filter(titled).length > 1;
    const overBlock = blocks.length > 3 && above(0) && blocks.filter((_b, i) => above(i)).length > 1;
    blocks.forEach((b, i) => {
      const strong = b[0].strong && isTitle(plain(b[0].text));
      if (b.length === 1 && ((overBlock && above(i)) || (strong && blocks[i + 1]))) { waiting = name(b[0]); return; }
      if (b.length > 1 && (strong || (inBlock && titled(b)))) {
        waiting = name(b[0]); open('', ''); b.slice(1).forEach(add); return;
      }
      b.forEach((l) => open(...split(l.text)));
    });
  }
  if (waiting) open('', waiting);
  return steps.map((s) => ({ title: plain(s.title), text: s.text.trim() }))
    .map((s) => (s.text ? s : { title: '', text: s.title })).filter((s) => s.text);
}

/**
 * Sort pasted text.
 *   start  what text without a heading is: 'ingredients' or 'steps'
 *   flips  keys of ingredient rows the person switched between ingredient and section
 * Returns { rows, steps, skipped }: rows are ingredients and section names in
 * order, skipped the names of parts that have no place here (Tools, Notes).
 */
export function parsePastedRecipe(text, { start = 'ingredients', flips = new Set() } = {}) {
  const parts = { ingredients: [], steps: [] };
  const skipped = [];
  const name = (l) => plain(l.text).replace(/^[^\p{L}\d]+/u, '').replace(/\s*[:：]$/, '');
  const lines = readLines(text);
  const kinds = lines.map(bigHeading);
  // Above its own heading is the recipe's title and introduction.
  const first = kinds.findIndex((k) => k === 'steps' || k === 'ingredients');
  let part = start;
  if (kinds.includes('ingredients')) part = null;
  // No heading for the ingredients, but amounts above the method: that's them.
  else if (start === 'steps' && first >= 0) part = lines.slice(0, first).some((l) => AMOUNT_RX.test(plain(l.text))) ? 'ingredients' : null;
  if (part === null && first > 0) skipped.push(name(lines[0]) + (first > 1 ? '\u2026' : ''));
  lines.forEach((l, i) => {
    if (kinds[i]) {
      part = kinds[i];
      if (part === 'other') skipped.push(name(l));
      return;
    }
    if (part === 'ingredients' && STEP_RX.test(plain(l.text))) part = 'steps';
    if (part === 'ingredients' && (FACT_RX.test(plain(l.text)) || SCALE_RX.test(l.text))) return;
    if (parts[part]) parts[part].push(l);
  });
  return { rows: readIngredients(parts.ingredients, flips), steps: readSteps(parts.steps), skipped };
}

/** Rows as the editor's groups: [{ name, items }], a section with nothing in it left out. */
export function groupRows(rows) {
  const groups = [];
  for (const r of rows) {
    if (r.section) groups.push({ name: r.name, items: [] });
    else {
      if (!groups.length) groups.push({ name: '', items: [] });
      groups[groups.length - 1].items.push({ qty: r.qty, unit: r.unit, name: r.name, note: r.note });
    }
  }
  return groups.filter((g) => g.items.length);
}

/**
 * Copied from a web page, a list loses its bullets as plain text, and "Salt"
 * then looks like a section name. The page's HTML still has them: this writes
 * it as text with them, or returns null when there's no list to keep.
 * `doc` is a parsed, inert document (DOMParser), so nothing in it runs.
 */
export function listTextFromHtml(doc) {
  if (!doc?.body?.querySelector('li')) return null;
  const BLOCK = /^(?:P|DIV|SECTION|ARTICLE|HEADER|UL|OL|DL|DT|DD|TABLE|TR|BLOCKQUOTE|H[1-6]|HR|FIGURE|MAIN|ASIDE)$/;
  let done = [], cur = '', edge = false;
  const line = (blank) => {
    if (cur.trim()) done.push(cur.trim());
    cur = '';
    if (blank && done.length && done[done.length - 1] !== '') done.push('');
  };
  // What's inside one element, on its own.
  const inner = (el) => {
    const kept = [done, cur];
    done = []; cur = '';
    walk(el); line(false);
    const got = done.join('\n').trim();
    [done, cur] = kept;
    return got;
  };
  const put = (t) => {
    // "<b>2</b><span>cups" touch on the page's side only.
    if (edge && /\d$/.test(cur.slice(-1)) && /^\p{L}/u.test(t)) cur += ' ';
    if (t) edge = false;
    cur += !cur || cur.endsWith(' ') ? t.trimStart() : t;
  };
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { put(c.nodeValue.replace(/\s+/g, ' ')); continue; }
      if (c.nodeType !== 1 || /^(?:SCRIPT|STYLE|SVG|BUTTON|TEMPLATE|NOSCRIPT)$/i.test(c.tagName)) continue;
      const tag = c.tagName.toUpperCase();
      edge = true;
      if (tag === 'BR') line(false);
      else if (tag === 'LI') {
        line(false);
        let n = 0;
        if (c.parentElement?.tagName === 'OL') for (let x = c; x; x = x.previousElementSibling) if (x.tagName === 'LI') n++;
        const t = inner(c);
        if (t) cur = (n ? `${n}. ` : '- ') + t;
        line(false);
      } else if (/^(?:B|STRONG)$/.test(tag) && c.textContent.trim()) {
        const t = inner(c);
        if (/^\s/.test(c.textContent)) put(' ');
        put(/\n/.test(t) || /^[\d\s/.,]+$/.test(t) ? t : `**${t}**`);
        if (/\s$/.test(c.textContent)) put(' ');
      } else if (/^H[1-6]$/.test(tag)) {
        line(true);
        const t = inner(c).replace(/\*\*/g, '').replace(/\s+/g, ' ');
        if (t) cur = `## ${t}`;
        line(true);
      } else if (/^T[DH]$/.test(tag)) { put(' '); walk(c); put(' '); }
      else if (BLOCK.test(tag)) {
        const inItem = !!c.parentElement?.closest('li') || tag === 'TR';
        line(!inItem); walk(c); line(!inItem);
      } else walk(c);
      edge = true;
    }
  };
  walk(doc.body);
  line(false);
  return done.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
