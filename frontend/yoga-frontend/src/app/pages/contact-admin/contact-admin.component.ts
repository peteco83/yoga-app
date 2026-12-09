import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { ContactMessage, ContactService } from '../../services/contact.service';
import { LocalDatePipe } from '../../shared/local-date.pipe';

@Component({
  selector: 'app-contact-admin',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, LocalDatePipe],
  templateUrl: './contact-admin.component.html',
  styleUrls: ['./contact-admin.component.css'],
})
export class ContactAdminComponent implements OnInit {
  private contactService = inject(ContactService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  contactMessages = signal<ContactMessage[]>([]);
  loading = signal(false);
  // Holds a translation key, or the sentence the API answered with. The template
  // pipes it through `translate`, which hands back anything it has no key for,
  // so a visitor who switches language while the message is on screen reads it
  // in the new language instead of the one captured when the request failed.
  error = signal<string | null>(null);

  assignee = signal('');

  get messageList() {
    return this.contactMessages() ?? [];
  }

  ngOnInit() {
    if (!this.auth.isLoggedIn()) {
      this.router.navigate(['/login']);
      return;
    }
    this.loadMessages();
  }

  loadMessages() {
    this.loading.set(true);
    this.error.set(null);
    this.contactService.list().subscribe({
      next: (messages) => this.contactMessages.set(messages ?? []),
      error: (err) => this.error.set(err?.error?.error || 'ADMIN.MESSAGES.ERROR_LOAD'),
      complete: () => this.loading.set(false),
    });
  }

  /** The badge and the toggle button read `read`/`unread` from the API; show them translated. */
  statusKey(status: string): string {
    return status === 'read' ? 'ADMIN.MESSAGES.STATUS_READ' : 'ADMIN.MESSAGES.STATUS_UNREAD';
  }

  markRead(msg: ContactMessage) {
    this.contactService.markRead(msg.id).subscribe({
      next: () => this.loadMessages(),
      error: () => this.error.set('ADMIN.MESSAGES.ERROR_UPDATE'),
    });
  }

  markUnread(msg: ContactMessage) {
    this.contactService.markUnread(msg.id).subscribe({
      next: () => this.loadMessages(),
      error: () => this.error.set('ADMIN.MESSAGES.ERROR_UPDATE'),
    });
  }

  assign(msg: ContactMessage) {
    // `prompt()` prints the browser's own buttons, which follow the browser
    // language and are not ours to translate; only the question is.
    const assignee = window.prompt(
      this.translate.instant('ADMIN.MESSAGES.PROMPT_ASSIGN'),
      msg.assignee || '',
    );
    if (!assignee) {
      return;
    }

    this.contactService.assign(msg.id, assignee).subscribe({
      next: () => this.loadMessages(),
      error: () => this.error.set('ADMIN.MESSAGES.ERROR_UPDATE'),
    });
  }

  delete(msg: ContactMessage) {
    const question = this.translate.instant('ADMIN.MESSAGES.CONFIRM_DELETE', { name: msg.name });
    if (!confirm(question)) return;
    this.contactService.delete(msg.id).subscribe({
      next: () => this.loadMessages(),
      error: () => this.error.set('ADMIN.MESSAGES.ERROR_UPDATE'),
    });
  }

  mailtoLink(email: string, name: string, message: string): string {
    const subject = encodeURIComponent(this.translate.instant('ADMIN.MESSAGES.MAIL_SUBJECT'));
    const body = encodeURIComponent(
      this.translate.instant('ADMIN.MESSAGES.MAIL_BODY', { name, message }),
    );
    return `mailto:${email}?subject=${subject}&body=${body}`;
  }
}
