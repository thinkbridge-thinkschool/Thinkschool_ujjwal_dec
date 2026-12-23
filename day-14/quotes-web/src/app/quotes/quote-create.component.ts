import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, output, signal } from '@angular/core';
import {
  FieldTree,
  FormField,
  TreeValidationResult,
  ValidationError,
  form,
  submit,
  validate,
} from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { describeApiError, readProblemDetails } from './api-error';
import { NewQuote, Quote } from './quote';
import { TEXT_MAX, authorError, textError } from './quote-validators';
import { QuoteService } from './quote.service';

export const LOGIN_REQUIRED_MESSAGE = 'Please log in to add a quote.';
export const NOT_ALLOWED_MESSAGE = 'Your account is not allowed to add quotes.';

const EMPTY: NewQuote = { author: '', text: '' };

@Component({
  selector: 'app-quote-create',
  imports: [FormField],
  templateUrl: './quote-create.component.html',
  styleUrl: './quote-create.component.css',
})
export class QuoteCreateComponent {
  private readonly quoteService = inject(QuoteService);
  private readonly auth = inject(AuthService);

  /** Emits the quote the server created. */
  readonly created = output<Quote>();

  readonly textMax = TEXT_MAX;

  private readonly model = signal<NewQuote>({ ...EMPTY });
  readonly quoteForm = form(this.model, (p) => {
    validate(p.author, ({ value }) => {
      const message = authorError(value());
      return message === null ? undefined : { kind: 'author', message };
    });
    validate(p.text, ({ value }) => {
      const message = textError(value());
      return message === null ? undefined : { kind: 'text', message };
    });
  });

  /** Form-level problem: not logged in, API down, or an error with no field to attach to. */
  readonly formError = signal<string | null>(null);
  /** The last quote created, for the success message. */
  readonly lastCreated = signal<Quote | null>(null);
  /** Live quotes after the last create, for "Quote #N". Null while loading or if the count call failed. */
  readonly quoteCount = signal<number | null>(null);
  /** Bumped on every submit and count call, so a late count reply for an older quote is ignored. */
  private countRequest = 0;

  textLength(): number {
    return this.quoteForm.text().value().trim().length;
  }

  /** Errors show only after the field was blurred or the form submitted. */
  showError(field: FieldTree<string>): boolean {
    return field().touched() && field().invalid();
  }

  firstError(field: FieldTree<string>): string {
    return field().errors()[0]?.message ?? '';
  }

  async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.formError.set(null);
    this.lastCreated.set(null);
    this.quoteCount.set(null);
    this.countRequest++;

    const ok = await submit(this.quoteForm, {
      action: async (f) => this.send(f),
      onInvalid: () => this.focusFirstInvalid(),
    });

    if (!ok) {
      // Server-side field errors (400) are attached by now: focus the field.
      this.focusFirstInvalid();
    }
  }

  private async send(f: FieldTree<NewQuote>): Promise<TreeValidationResult> {
    const { author, text } = f().value();
    try {
      const quote = await firstValueFrom(
        this.quoteService.createQuote({ author: author.trim(), text: text.trim() }),
      );
      f().reset({ ...EMPTY });
      this.lastCreated.set(quote);
      this.created.emit(quote);
      void this.loadQuoteCount();
      return undefined;
    } catch (err: unknown) {
      return this.mapError(err, f);
    }
  }

  private mapError(err: unknown, f: FieldTree<NewQuote>): TreeValidationResult {
    if (!(err instanceof HttpErrorResponse)) {
      console.error(err);
      this.formError.set('Something went wrong while saving the quote.');
      return undefined;
    }
    if (err.status === 401) {
      this.auth.logout(); // token missing, invalid or expired
      this.formError.set(LOGIN_REQUIRED_MESSAGE);
      return undefined;
    }
    if (err.status === 403) {
      // Logged in, but the token lacks the quotes.write scope: keep the token.
      this.formError.set(NOT_ALLOWED_MESSAGE);
      return undefined;
    }
    if (err.status === 400) {
      const problem = readProblemDetails(err.error);
      const fieldErrors: ValidationError.WithOptionalFieldTree[] = [];
      const authorMessage = problem?.errors?.['author']?.[0];
      const textMessage = problem?.errors?.['text']?.[0];
      if (authorMessage) {
        fieldErrors.push({ fieldTree: f.author, kind: 'server', message: authorMessage });
      }
      if (textMessage) {
        fieldErrors.push({ fieldTree: f.text, kind: 'server', message: textMessage });
      }
      if (fieldErrors.length > 0) {
        return fieldErrors;
      }
    }
    this.formError.set(describeApiError(err));
    return undefined;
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
    const firstInvalid = [this.quoteForm.author, this.quoteForm.text].find((field) =>
      field().invalid(),
    );
    firstInvalid?.().focusBoundControl();
  }
}
