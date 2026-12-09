import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Member, MemberService } from '../../services/member.service';
import { AuthService } from '../../services/auth.service';
import { ContactMessage, ContactService } from '../../services/contact.service';
import { LocalDatePipe } from '../../shared/local-date.pipe';

@Component({
  selector: 'app-members',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, LocalDatePipe],
  templateUrl: './members.component.html',
  styleUrls: ['./members.component.css'],
})
export class MembersComponent implements OnInit {
  private fb = inject(FormBuilder);
  private service = inject(MemberService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  members = signal<Member[]>([]);
  loading = signal(false);
  // Holds a translation key, or the sentence the API answered with. The template
  // pipes it through `translate`, which hands back anything it has no key for,
  // so a visitor who switches language while the message is on screen reads it
  // in the new language instead of the one captured when the request failed.
  error = signal<string | null>(null);
  editing = signal<Member | null>(null);

  get memberList() {
    return this.members() ?? [];
  }

  private contactValidator(control: AbstractControl): ValidationErrors | null {
    const email = String(control.get('email')?.value ?? '').trim();
    const phone = String(control.get('phone')?.value ?? '').trim();
    return email || phone ? null : { contactRequired: true };
  }

  form = this.fb.group(
    {
      name: ['', Validators.required],
      email: ['', Validators.email],
      phone: ['', Validators.pattern(/^[\d\s\-\+\(\)]*$/)],
      notes: [''],
      join_date: ['', Validators.required],
    },
    { validators: (control) => this.contactValidator(control) },
  );

  ngOnInit() {
    if (!this.auth.isLoggedIn()) {
      this.router.navigate(['/login']);
      return;
    }
    this.refresh();
  }

  refresh() {
    this.loading.set(true);
    this.error.set(null);

    this.service.list().subscribe({
      next: (list) => this.members.set(list ?? []),
      error: (err) => this.error.set(err?.error?.error || 'ADMIN.MEMBERS.ERROR_LOAD'),
      complete: () => this.loading.set(false),
    });
  }

  startEdit(member: Member) {
    this.editing.set(member);
    this.form.setValue({
      name: member.name,
      email: member.email,
      phone: member.phone || '',
      notes: member.notes || '',
      join_date: member.join_date?.slice(0, 10) ?? '',
    });
  }

  clearForm() {
    this.editing.set(null);
    this.form.reset({ name: '', email: '', phone: '', notes: '', join_date: '' });
    this.error.set(null);
  }

  save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('ADMIN.MEMBERS.ERROR_INCOMPLETE');
      return;
    }

    const payload: Partial<Member> = {
      name: this.form.value.name ?? '',
      email: this.form.value.email ?? '',
      phone: this.form.value.phone ?? '',
      notes: this.form.value.notes ?? '',
      join_date: this.form.value.join_date ?? '',
    };

    const request = this.editing()
      ? this.service.update(this.editing()!.id, payload)
      : this.service.create(payload);

    request.subscribe({
      next: () => {
        this.clearForm();
        this.refresh();
      },
      error: (err) => {
        this.error.set(err?.error?.error || 'ADMIN.MEMBERS.ERROR_SAVE');
      },
    });
  }

  delete(member: Member) {
    // `confirm()` and `prompt()` print the browser's own buttons, which follow
    // the browser language and are not ours to translate; only the question is.
    const question = this.translate.instant('ADMIN.MEMBERS.CONFIRM_DELETE', { name: member.name });
    if (!confirm(question)) return;
    this.service.delete(member.id).subscribe({
      next: () => this.refresh(),
      error: (err) => this.error.set(err?.error?.error || 'ADMIN.MEMBERS.ERROR_DELETE'),
    });
  }

  mailtoLink(email: string, name: string, message: string): string {
    const subject = encodeURIComponent(this.translate.instant('ADMIN.MEMBERS.MAIL_SUBJECT'));
    const body = encodeURIComponent(
      this.translate.instant('ADMIN.MEMBERS.MAIL_BODY', { name, message }),
    );
    return `mailto:${email}?subject=${subject}&body=${body}`;
  }

  logout() {
    this.auth.logout();
    this.router.navigate(['/']);
  }
}
