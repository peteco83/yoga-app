import { RenderMode, ServerRoute } from '@angular/ssr';

/**
 * What the build turns into HTML.
 *
 * The three landing pages are prerendered: a crawler has to receive the copy,
 * the hreflang block and the JSON-LD without running any JavaScript, and a
 * visitor gets the text before three.js has even been downloaded.
 *
 * The admin area is the opposite case. It needs a token, it talks to the Go
 * service, and prerendering it during the build would fire those calls from the
 * build machine and freeze a logged-out shell on disk, so it stays client-side.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'es', renderMode: RenderMode.Prerender },
  { path: 'en', renderMode: RenderMode.Prerender },
  { path: '**', renderMode: RenderMode.Client },
];
