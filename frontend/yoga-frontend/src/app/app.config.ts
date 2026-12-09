import {
  ApplicationConfig,
  DOCUMENT,
  PLATFORM_ID,
  REQUEST,
  inject,
  provideAppInitializer,
} from '@angular/core';
import { HttpClient, provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideTranslateService, TranslateLoader, TranslateService } from '@ngx-translate/core';
import { TranslateHttpLoader } from '@ngx-translate/http-loader';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { authInterceptor } from './services/auth.interceptor'; // IMPORT IT HERE
import { DEFAULT_LANG, bootLanguage, isLang, readStoredLanguage } from './i18n/language';

export function HttpLoaderFactory() {
  const http = inject(HttpClient);
  return new TranslateHttpLoader(http, '/assets/i18n/', '.json');
}

/**
 * The path this document is for.
 *
 * While prerendering there is no `window`, and the URL that matters is the one
 * the build asked for; in the browser it is simply the address bar. Both have to
 * agree, or the Spanish page would be prerendered in German and hydration would
 * then have to throw the server DOM away.
 */
function currentPath(document: Document): string {
  const request = inject(REQUEST, { optional: true });
  if (request?.url) {
    try {
      return new URL(request.url, 'http://localhost').pathname;
    } catch {
      // Not a URL after all: fall back to the document below.
    }
  }
  return document.location?.pathname || '/';
}

export const appConfig: ApplicationConfig = {
  providers: [
    // REGISTER THE INTERCEPTOR HERE
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideRouter(routes),
    provideClientHydration(withEventReplay()),

    provideTranslateService({
      defaultLanguage: DEFAULT_LANG,
      loader: {
        provide: TranslateLoader,
        useFactory: () => {
          if (isPlatformBrowser(inject(PLATFORM_ID))) {
            return HttpLoaderFactory();
          }
          // Prerendering has no network, so app.config.server.ts replaces this
          // provider with one that carries the three packs in the bundle.
          // Reaching this line means that config was not merged and every
          // prerendered page would ship raw keys such as LANDING.HERO_TITLE.
          throw new Error(
            'TranslateLoader: the server build must provide its own loader (app.config.server.ts).',
          );
        },
      },
    }),

    // Pick the language before the first render rather than after it. On the
    // landing pages the URL decides, so the prerendered HTML and the DOM the
    // browser builds say the same thing; the stored choice only counts inside
    // the admin area, which is a single URL for everybody.
    provideAppInitializer(() => {
      const translate = inject(TranslateService);
      const document = inject(DOCUMENT);
      const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

      const stored = isBrowser ? readStoredLanguage() : null;
      const browserLang = isBrowser ? translate.getBrowserLang() : undefined;
      const preferred = stored ?? (isLang(browserLang) ? browserLang : null);

      return firstValueFrom(translate.use(bootLanguage(currentPath(document), preferred)));
    }),
  ],
};
