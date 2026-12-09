import { Routes } from '@angular/router';
import { LandingComponent } from './pages/landing/landing.component';
import { LoginComponent } from './pages/login/login.component';
import { MembersComponent } from './pages/members/members.component';
import { ContactAdminComponent } from './pages/contact-admin/contact-admin.component';
import { authGuard } from './auth.guard';

/**
 * "/" is the German landing page, "/es" and "/en" the same page in the other
 * two languages. They are separate routes (and separate prerendered files, see
 * `prerender` in angular.json) so that Google indexes three pages instead of
 * one; the language itself is read from the URL in app.config.ts.
 */
export const routes: Routes = [
  { path: '', pathMatch: 'full', component: LandingComponent },
  { path: 'es', component: LandingComponent },
  { path: 'en', component: LandingComponent },
  { path: 'login', component: LoginComponent },
  { path: 'admin', component: MembersComponent, canActivate: [authGuard] },
  { path: 'admin/messages', component: ContactAdminComponent, canActivate: [authGuard] },
  { path: '**', redirectTo: '' },
];
