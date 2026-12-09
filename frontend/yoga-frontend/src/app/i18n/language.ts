/**
 * The language of the site, and how the URL says which one it is.
 *
 * German lives at "/", Spanish at "/es" and English at "/en". Three URLs, not
 * one URL with a language the JavaScript picks: a single URL can only be
 * indexed once, so the Spanish translation would be invisible to Google and a
 * Spanish-speaking family searching in Spanish would never find the studio.
 * The three pages declare each other through the hreflang block in index.html.
 *
 * The admin area is outside this scheme: it is one URL for everybody, marked
 * `Disallow` in robots.txt, and there the language is a preference, not a page.
 */
export type Lang = 'de' | 'es' | 'en';

/**
 * The order of the buttons in the header, English first, as it has been since
 * the site shipped. Not alphabetical on purpose: it is a fixed, familiar row.
 */
export const LANGS: readonly Lang[] = ['en', 'de', 'es'];

/** "/" is German: the studio sits in Münchenbuchsee. */
export const DEFAULT_LANG: Lang = 'de';

/** Key of the stored preference, which only decides the admin area. */
export const LANG_STORAGE_KEY = 'userLang';

export function isLang(value: string | null | undefined): value is Lang {
  return value === 'de' || value === 'es' || value === 'en';
}

/** "/es" and "/es/algo" give "es"; anything else gives the default language. */
export function langFromPath(path: string): Lang {
  const [first] = path.split(/[?#]/)[0].split('/').filter(Boolean);
  return isLang(first) ? first : DEFAULT_LANG;
}

/**
 * "/" for German, "/es" and "/en" for the other two.
 *
 * No trailing slash: Angular's router strips it from the href it renders, and a
 * link that disagrees with the canonical tag is exactly the kind of small
 * mismatch that makes a crawler treat the two URLs as separate pages. nginx
 * answers "/es" with a permanent redirect to "/es/", which is where the
 * prerendered file lives and what the canonical tag names.
 */
export function homePathFor(lang: Lang): string {
  return lang === DEFAULT_LANG ? '/' : `/${lang}`;
}

/**
 * The pages that exist once per language. Everything else (the admin area, the
 * login form) is a single URL and has no translations to index.
 */
export function isPublicPath(path: string): boolean {
  const clean = path.split(/[?#]/)[0];
  return clean === '' || clean === '/' || /^\/(es|en)(\/|$)/.test(clean);
}

/**
 * The language a document boots with.
 *
 * On a prerendered page the URL always wins: the HTML that arrives is German at
 * "/" and Spanish at "/es", so the client has to start in that same language or
 * the two versions disagree and hydration has to throw away the server DOM. The
 * stored preference only decides inside the admin area.
 */
export function bootLanguage(path: string, stored: string | null): Lang {
  if (isPublicPath(path)) {
    return langFromPath(path);
  }
  return isLang(stored) ? stored : DEFAULT_LANG;
}

/** Reading localStorage throws in some privacy modes, and that is not fatal. */
export function readStoredLanguage(): string | null {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeLanguage(lang: Lang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Storage unavailable: the choice still holds for this visit.
  }
}
