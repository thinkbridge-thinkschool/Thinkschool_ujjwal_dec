import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
} from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { describeApiError, readProblemDetails } from './api-error';
import { Quote } from './quote';
import { LOGIN_REQUIRED_MESSAGE, NOT_ALLOWED_MESSAGE } from './quote-create.component';
import { TEXT_MAX, authorError, textError } from './quote-validators';
import { QuoteService } from './quote.service';

/** Wraps a shared "message or null" rule as a Reactive Forms validator: { [kind]: message }. */
function serverRule(kind: string, rule: (value: string) => string | null): ValidatorFn {
  return (control: AbstractControl<string>): ValidationErrors | null => {
    const message = rule(control.value);
    return message === null ? null : { [kind]: message };
  };
}

@Component({
  selector: 'app-quote-create-reactive',
  imports: [ReactiveFormsModule],
  templateUrl: './quote-create-reactive.component.html',
  // Same look as the Signal Forms version.
  styleUrl: './quote-create.component.css',
})
export class QuoteCreateReactiveComponent {
  private readonly quoteService = inject(QuoteService);
  private readonly auth = inject(AuthService);

  /** Emits the quote the server created. */
  readonly created = output<Quote>();

  readonly textMax = TEXT_MAX;

  readonly quoteForm = new FormGroup({
    author: new FormControl('', { nonNullable: true, validators: serverRule('author', authorError) }),
    text: new FormControl('', { nonNullable: true, validators: serverRule('text', textError) }),
  });

  private readonly authorInput = viewChild.required<ElementRef<HTMLInputElement>>('authorInput');
  private readonly textInput = viewChild.required<ElementRef<HTMLTextAreaElement>>('textInput');

  /** Reactive Forms has no submitting flag, so the component keeps its own. */
  readonly submitting = signal(false);
  /** Form-level problem: not logged in, API down, or an error with no field to attach to. */
  readonly formError = signal<string | null>(null);
  /** The last quote created, for the success message. */
  readonly lastCreated = signal<Quote | null>(null);
  /** Live quotes after the last create, for "Quote #N". Null while loading or if the count call failed. */
  readonly quoteCount = signal<number | null>(null);
  /** Bumped on every submit and count call, so a late count reply for an older quote is ignored. */
  private countRequest = 0;

  textLength(): number {
    return this.quoteForm.controls.text.value.trim().length;
  }

  /** Errors show only after the field was blurred or the form submitted. */
  showError(control: FormControl<string>): boolean {
    return control.touched && control.invalid;
  }

  firstError(control: FormControl<string>): string {
    // ValidationErrors is typed { [key: string]: any }: read the value as unknown and check it.
    const first: unknown = Object.values(control.errors ?? {})[0];
    return typeof first === 'string' ? first : '';
  }

  /** (ngSubmit): FormGroupDirective already calls preventDefault on the native submit. */
  async onSubmit(): Promise<void> {
    if (this.submitting()) {
      return; // no double submit
    }
    this.formError.set(null);
    this.lastCreated.set(null);
    this.quoteCount.set(null);
    this.countRequest++;
    this.quoteForm.markAllAsTouched();

    if (this.quoteForm.invalid) {
      this.focusFirstInvalid();
      return;
    }

    const { author, text } = this.quoteForm.getRawValue();
    this.submitting.set(true);
    try {
      const quote = await firstValueFrom(
        this.quoteService.createQuote({ author: author.trim(), text: text.trim() }),
      );
      this.quoteForm.reset();
      this.lastCreated.set(quote);
      this.created.emit(quote);
      void this.loadQuoteCount();
    } catch (err: unknown) {
      this.mapError(err);
    } finally {
      this.submitting.set(false);
    }
  }

  private mapError(err: unknown): void {
    if (!(err instanceof HttpErrorResponse)) {
      console.error(err);
      this.formError.set('Something went wrong while saving the quote.');
      return;
    }
    if (err.status === 401) {
      this.auth.logout(); // token missing, invalid or expired
      this.formError.set(LOGIN_REQUIRED_MESSAGE);
      return;
    }
    if (err.status === 403) {
      // Logged in, but the token lacks the quotes.write scope: keep the token.
      this.formError.set(NOT_ALLOWED_MESSAGE);
      return;
    }
    if (err.status === 400) {
      const problem = readProblemDetails(err.error);
      const authorMessage = problem?.errors?.['author']?.[0];
      const textMessage = problem?.errors?.['text']?.[0];
      // setErrors() lasts until the control's value changes and the validators run again.
      if (authorMessage) {
        this.quoteForm.controls.author.setErrors({ server: authorMessage });
      }
      if (textMessage) {
        this.quoteForm.controls.text.setErrors({ server: textMessage });
      }
      if (authorMessage || textMessage) {
        this.focusFirstInvalid();
        return;
      }
    }
    this.formError.set(describeApiError(err));
  }

  /** Fetches the live-quote count. On failure the plain "Quote added by" message stays: the quote was still saved. */
  private async loadQuoteCount(): Promise<void> {
    const request = ++this.countRequest;
    try {
      const count = await firstValueFrom(this.quoteService.getQuoteCount());
      if (request === this.countRequest) {
        this.quoteCount.set(count);
      }
    } catch {
      // Keep quoteCount null.
    }
  }

  private focusFirstInvalid(): void {
    const { author, text } = this.quoteForm.controls;
    if (author.invalid) {
      this.authorInput().nativeElement.focus();
    } else if (text.invalid) {
      this.textInput().nativeElement.focus();
    }
  }
}
