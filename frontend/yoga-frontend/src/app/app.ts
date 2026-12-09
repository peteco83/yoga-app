import {
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
  PLATFORM_ID,
} from '@angular/core';
import { isPlatformBrowser, UpperCasePipe } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from './services/auth.service';
import { prefersReducedMotion } from './shared/motion';
import { fromEvent } from 'rxjs';
import { filter, map, startWith, take } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  DEFAULT_LANG,
  LANGS,
  Lang,
  bootLanguage,
  homePathFor,
  isLang,
  isPublicPath,
  readStoredLanguage,
  storeLanguage,
} from './i18n/language';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslateModule, UpperCasePipe],
  templateUrl: './app.html',
  styleUrls: ['./app.css'],
})
export class App implements OnInit {
  private router = inject(Router);
  private translate = inject(TranslateService);
  private platformId = inject(PLATFORM_ID);
  private destroyRef = inject(DestroyRef);
  private document = inject(DOCUMENT);
  public auth = inject(AuthService);

  readonly langs = LANGS;
  /** Exposed for the language links in the header, which point at other pages. */
  readonly homePathFor = homePathFor;

  scrolled = signal(false);
  /**
   * The language of the page on screen. It is not a preference: on the landing
   * pages it comes from the URL (/ is German, /es Spanish, /en English), and
   * app.config.ts resolves it before the first render, so this signal only
   * mirrors what the template needs to highlight and to link to.
   */
  currentLang = signal<Lang>(
    isLang(this.translate.currentLang) ? this.translate.currentLang : DEFAULT_LANG,
  );
  /** Where the brand and "Home" point to in the current language. */
  homePath = computed(() => homePathFor(this.currentLang()));
  /**
   * True on the prerendered pages, which exist once per language and can link
   * to each other. The admin area is a single URL, so there the language picker
   * stays a set of buttons.
   */
  publicPage = signal(isPublicPath(this.document.location?.pathname || this.router.url));
  /**
   * On a phone the bar cannot hold the brand, three links, the language picker
   * and Logout at once, so the links live in a panel behind a hamburger button.
   * The signal only matters below the 768px breakpoint: above it the panel is
   * always visible and the button is hidden by CSS.
   */
  menuOpen = signal(false);

  private readonly burgerRef = viewChild<ElementRef<HTMLButtonElement>>('burger');

  ngOnInit() {
    if (isPlatformBrowser(this.platformId)) {
      // The language of the first paint was already resolved before bootstrap
      // (see app.config.ts), so there is nothing to decide here: this
      // subscription only follows what happens later, meaning the visitor
      // switching language or walking into the admin area.
      this.router.events
        .pipe(
          filter((event) => event instanceof NavigationEnd),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => {
          // The open panel has to disappear as soon as it is no longer the thing
          // being looked at: a link was tapped (route change), Escape was
          // pressed, or the visitor tapped anywhere outside the header.
          this.menuOpen.set(false);
          this.syncLanguageWithUrl();
        });

      fromEvent(window, 'scroll')
        .pipe(
          startWith(null),
          map(() => window.scrollY > 50),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((isScrolled) => this.scrolled.set(isScrolled));

      fromEvent<KeyboardEvent>(document, 'keydown')
        .pipe(
          filter((event) => event.key === 'Escape' && this.menuOpen()),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => {
          this.menuOpen.set(false);
          // Give the focus back to the button that opened the panel, otherwise
          // the keyboard user is dropped at the top of the document.
          this.burgerRef()?.nativeElement.focus();
        });

      fromEvent<PointerEvent>(document, 'pointerdown')
        .pipe(
          filter(() => this.menuOpen()),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((event) => {
          // A tap on the button itself is inside the header, so this does not
          // fight with the click that closes it.
          if (!(event.target as Element | null)?.closest('.app__header')) {
            this.menuOpen.set(false);
          }
        });
    }
  }

  toggleMenu() {
    this.menuOpen.update((open) => !open);
  }

  closeMenu() {
    this.menuOpen.set(false);
  }

  /**
   * The brand points at the landing page of the current language, and that is
   * the only entry point, so a click on it should leave the visitor at the very
   * top of the page. From another route the routerLink navigation runs first,
   * hence the wait for NavigationEnd: the landing page rebuilds its ScrollTrigger
   * pins while it renders and its height is only final afterwards.
   */
  scrollToTop() {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    // `scroll-behavior: smooth` is global, so ask for `instant` when the
    // visitor prefers reduced motion instead of jumping through the whole page.
    const toTop = () =>
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });

    if (this.router.url === this.homePath()) {
      toTop();
      return;
    }

    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => toTop());
  }

  /**
   * On a landing page the picker is a set of links, so a crawler can follow them
   * from one language to the next and the browser does the navigating; all this
   * has to do is close the mobile panel. The admin area has no per-language
   * URLs, so there the button switches in place and remembers the choice.
   */
  selectLanguage(lang: Lang) {
    this.closeMenu();

    if (this.publicPage()) {
      void this.router.navigateByUrl(homePathFor(lang));
      return;
    }

    this.applyLanguage(lang, true);
  }

  logout() {
    this.auth.logout();
    this.router.navigate([this.homePath()]);
  }

  /** Keeps the translations in step with the URL, which decides the language. */
  private syncLanguageWithUrl() {
    const path = this.router.url;
    const publicPage = isPublicPath(path);
    this.publicPage.set(publicPage);

    const stored = readStoredLanguage();
    const browserLang = this.translate.getBrowserLang();
    const preferred = stored ?? (isLang(browserLang) ? browserLang : null);
    const target = bootLanguage(path, preferred);

    if (target === this.translate.currentLang) {
      // Same language, different page: nothing to load.
      this.currentLang.set(target);
      return;
    }

    // Reading a page in German or Spanish is a better hint for the admin area
    // than what the visitor picked months ago, so a visited page updates it.
    this.applyLanguage(target, publicPage);
  }

  private applyLanguage(lang: Lang, remember: boolean) {
    this.translate.use(lang);
    this.currentLang.set(lang);

    if (isPlatformBrowser(this.platformId)) {
      // `hyphens: auto` and screen readers both read the document language, so
      // it has to follow the page and not stay at the value in index.html.
      this.document.documentElement.lang = lang;

      if (remember) {
        storeLanguage(lang);
      }
    }
  }
}
