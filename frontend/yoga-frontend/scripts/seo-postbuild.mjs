#!/usr/bin/env node
/**
 * Gives each prerendered page its own <head>.
 *
 * `ng build` prerenders /, /es and /en, but all three start from the same
 * src/index.html, so they leave the build with the same <title>, the same
 * description, the same canonical and `<html lang="de">`. Three pages sharing
 * one canonical is worse than having no canonical at all: Google keeps whichever
 * it likes and drops the rest.
 *
 * So this runs after the build and rewrites, per language: lang, title,
 * description, canonical, og:*, and inLanguage/description in the JSON-LD. It
 * also fails the build when something is obviously wrong, because a broken
 * <head> is invisible in the browser and only shows up weeks later as missing
 * traffic.
 *
 * Usage: node scripts/seo-postbuild.mjs   (after `ng build`)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const DIST = 'dist/yoga-frontend/browser';
const SITE = 'https://momkari.com';

/**
 * The three pages. Titles stay under ~60 characters and descriptions around
 * 150, which is roughly what Google shows before it truncates. The German page
 * is the local one; the other two exist for the families who do not read it.
 */
const PAGES = [
  {
    lang: 'de',
    file: 'index.html',
    url: `${SITE}/`,
    ogLocale: 'de_CH',
    title: 'Kinder-Yoga & Meditation in Münchenbuchsee | Momkari',
    description:
      'Spielerisches Kinder-Yoga, Meditation und Klangbäder in Münchenbuchsee. Kleine Gruppen, ruhige Stunden und eine Probestunde zum Kennenlernen.',
    ogDescription: 'Spielerisches Kinder-Yoga, Meditation und Klangbäder in Münchenbuchsee.',
    imageAlt: 'Ein Kind spielt auf einer Pandamatte eine Klangschale im Yoga-Raum von Momkari.',
  },
  {
    lang: 'es',
    file: 'es/index.html',
    url: `${SITE}/es/`,
    ogLocale: 'es_ES',
    title: 'Yoga infantil y meditación en Münchenbuchsee | Momkari',
    description:
      'Yoga para niños, meditación y baños de sonido en Münchenbuchsee. Grupos pequeños, clases tranquilas y una clase de prueba para conocer el estudio.',
    ogDescription: 'Yoga para niños, meditación y baños de sonido en Münchenbuchsee.',
    imageAlt:
      'Un niño toca un cuenco tibetano sobre una esterilla de panda en la sala de yoga de Momkari.',
  },
  {
    lang: 'en',
    file: 'en/index.html',
    url: `${SITE}/en/`,
    ogLocale: 'en_US',
    title: "Children's yoga & meditation in Münchenbuchsee | Momkari",
    description:
      "Playful children's yoga, meditation and sound baths in Münchenbuchsee. Small groups, calm classes and a trial session to get to know the studio.",
    ogDescription: "Playful children's yoga, meditation and sound baths in Münchenbuchsee.",
    imageAlt: 'A child playing a singing bowl on a panda mat in the Momkari yoga room.',
  },
];

/**
 * A translation key that was never replaced, e.g. LANDING.HERO_TITLE. It means
 * the server had no language pack and the page is worthless to a crawler.
 */
const RAW_KEY = /\b(?:LANDING|NAV|FORM|ADMIN)\.[A-Z][A-Z0-9_]*/;

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Replaces the first tag matched by `pattern`. The replacement is a function so
 * a value containing "$&" cannot be read as a substitution pattern.
 */
function replaceTag(html, pattern, build, label) {
  const match = html.match(pattern);
  if (!match) {
    throw new Error(`seo-postbuild: no ${label} in the prerendered page`);
  }
  return html.replace(match[0], () => build(match[0]));
}

/** Sets `content="..."` on the <meta> identified by another attribute. */
function setMeta(html, attribute, key, value) {
  const pattern = new RegExp(`<meta\\b(?=[^>]*\\s${attribute}="${key}")[^>]*>`, 'i');
  return replaceTag(
    html,
    pattern,
    (tag) => {
      if (!/\bcontent="/i.test(tag)) {
        throw new Error(`seo-postbuild: <meta ${attribute}="${key}"> has no content attribute`);
      }
      return tag.replace(/\bcontent="[^"]*"/i, `content="${escapeHtml(value)}"`);
    },
    `<meta ${attribute}="${key}">`,
  );
}

/** The `'sha256-...'` tokens nginx lets run, read from the header it ships. */
function allowedInlineHashes() {
  const csp = readFileSync('security-headers.conf', 'utf8');
  const tokens = csp.match(/'sha256-[A-Za-z0-9+/=]+'/g) ?? [];
  return new Set(tokens.map((token) => token.slice(1, -1)));
}

function sha256(value) {
  return `sha256-${createHash('sha256').update(value, 'utf8').digest('base64')}`;
}

/**
 * Inline code has to be spelled out in the CSP, one hash per snippet, or the
 * browser refuses to run it: the failure only shows up in the console, on a page
 * that otherwise looks and behaves almost right.
 *
 * Angular emits two inline scripts (event replay) and one inline handler (the
 * media="print" trick that defers the stylesheet), and a new Angular version is
 * free to change either. So the hashes are recomputed here on every build and
 * compared with security-headers.conf, instead of being trusted until someone
 * notices the console.
 */
function cspProblems(html, allowed) {
  const found = new Set();

  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1];
    const body = match[2];
    // src= is a file already covered by 'self'. Data blocks (JSON-LD, the state
    // Angular serialises for hydration) are never executed, so they need no hash.
    if (/\ssrc=/i.test(attrs) || /type="application\/(?:ld\+)?json"/i.test(attrs)) {
      continue;
    }
    if (body.trim() !== '') {
      found.add(sha256(body));
    }
  }

  for (const match of html.matchAll(/\son[a-z]+="([^"]*)"/gi)) {
    found.add(sha256(unescapeHtml(match[1])));
  }

  return [...found]
    .filter((hash) => !allowed.has(hash))
    .map((hash) => `inline code ${hash} is not allowed by security-headers.conf`);
}

/** Read once: the CSP does not change between pages. */
const ALLOWED_INLINE = allowedInlineHashes();

function buildPage(page, html) {
  const problems = [];

  // <html lang>: hyphenation and screen readers depend on it, and it tells
  // Google which language the page is written in.
  html = replaceTag(
    html,
    /<html\b[^>]*>/i,
    (tag) => tag.replace(/\blang="[^"]*"/i, `lang="${page.lang}"`),
    '<html lang="...">',
  );

  html = replaceTag(
    html,
    /<title>[\s\S]*?<\/title>/i,
    () => `<title>${escapeHtml(page.title)}</title>`,
    '<title>',
  );

  html = setMeta(html, 'name', 'description', page.description);
  html = setMeta(html, 'property', 'og:title', page.title);
  html = setMeta(html, 'property', 'og:description', page.ogDescription);
  html = setMeta(html, 'property', 'og:url', page.url);
  html = setMeta(html, 'property', 'og:locale', page.ogLocale);
  html = setMeta(html, 'property', 'og:image:alt', page.imageAlt);

  // The canonical has to point at the page itself. The hreflang block is
  // already identical on all three pages, which is what "reciprocal" means.
  html = replaceTag(
    html,
    /<link\b(?=[^>]*\srel="canonical")[^>]*>/i,
    (tag) => {
      if (!/\bhref="/i.test(tag)) {
        throw new Error('seo-postbuild: the canonical link has no href');
      }
      return tag.replace(/\bhref="[^"]*"/i, `href="${escapeHtml(page.url)}"`);
    },
    'canonical link',
  );

  // Structured data: only the language and the description change, the studio
  // itself is the same entity on all three pages (hence one @id and one url).
  html = replaceTag(
    html,
    /<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i,
    (tag) => {
      const body = tag.replace(/^[\s\S]*?>/, '').replace(/<\/script>$/i, '');
      const data = JSON.parse(body);
      data.description = page.ogDescription;
      data.inLanguage = page.lang;
      return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    },
    'JSON-LD block',
  );

  const leftovers = html.match(RAW_KEY);
  if (leftovers) {
    problems.push(`untranslated key ${leftovers[0]}`);
  }

  if (!html.includes('hreflang="x-default"')) {
    problems.push('the hreflang block is missing');
  }

  problems.push(...cspProblems(html, ALLOWED_INLINE));

  return { html, problems };
}

let failures = 0;

/*
 * Files nginx answers with directly. The sitemap and robots.txt only reach dist
 * because angular.json lists them under "assets", and the admin shell only
 * exists because the builder writes it next to the prerendered page: nginx
 * answers /admin with index.csr.html, so without it the login form would 404.
 * None of that is visible in the browser until somebody opens those URLs.
 */
for (const required of ['sitemap.xml', 'robots.txt', 'index.csr.html']) {
  try {
    readFileSync(join(DIST, required));
  } catch {
    throw new Error(`seo-postbuild: ${DIST}/${required} is missing from the build`);
  }
}

for (const page of PAGES) {
  const path = join(DIST, page.file);

  let html;
  try {
    html = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`seo-postbuild: ${path} does not exist. Did "ng build" prerender it?`);
  }

  const { html: built, problems } = buildPage(page, html);
  writeFileSync(path, built);

  // The page has to contain the translated copy, not just a translated <head>.
  // This is the check that catches a prerender whose language pack was empty.
  const pack = JSON.parse(readFileSync(join('src/assets/i18n', `${page.lang}.json`), 'utf8'));
  const subtitle = unescapeHtml(pack.LANDING.HERO_SUBTITLE);
  if (!unescapeHtml(built).includes(subtitle)) {
    problems.push(`the prerendered body does not contain "${subtitle}"`);
  }

  if (problems.length > 0) {
    failures++;
    console.error(`✗ ${page.url} — ${problems.join('; ')}`);
  } else {
    console.log(`✓ ${page.url} — ${page.title}`);
  }
}

if (failures > 0) {
  throw new Error(`seo-postbuild: ${failures} page(s) are not ready to be published`);
}

console.log(`seo-postbuild: ${PAGES.length} pages with canonical, hreflang and JSON-LD`);
