import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { TranslateLoader, TranslationObject } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import de from '../assets/i18n/de.json';
import en from '../assets/i18n/en.json';
import es from '../assets/i18n/es.json';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { DEFAULT_LANG } from './i18n/language';

/**
 * The three language packs, straight from the bundle.
 *
 * Prerendering happens during the build, with no server to ask for
 * /assets/i18n/*.json, so the packs have to be imported rather than fetched.
 * They live here and not in app.config.ts on purpose: this file only ends up in
 * the server bundle, so the browser does not download every translation.
 */
const PACKS: Record<string, TranslationObject> = { de, es, en };

class BundledTranslateLoader implements TranslateLoader {
  getTranslation(lang: string): Observable<TranslationObject> {
    return of(PACKS[lang] ?? PACKS[DEFAULT_LANG]);
  }
}

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    // Overrides the loader from app.config.ts, whose server branch throws on
    // purpose: a missing override should fail the build, not ship the raw keys.
    { provide: TranslateLoader, useClass: BundledTranslateLoader },
  ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
