import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';

import { parseQuoteId } from './quote-id';

/** The view-transition-name shared by a card's text and the detail page's text. */
export function quoteTextTransitionName(id: number): string {
  return `quote-text-${id}`;
}

/**
 * Which quote's card carries the shared view-transition-name. Only ONE card
 * (the one clicked, or the one whose detail page is open) ever has the name,
 * so names never clash: view-transition-name must be unique in the document.
 */
@Injectable({ providedIn: 'root' })
export class QuoteTransitionService {
  private readonly active = signal<number | null>(null);
  readonly activeId = this.active.asReadonly();

  mark(id: number | null): void {
    this.active.set(id);
  }

  /** The name for this quote's card text, or null for every card but the active one. */
  cardName(id: number): string | null {
    return this.active() === id ? quoteTextTransitionName(id) : null;
  }
}

function leaf(snapshot: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  let route = snapshot;
  while (route.firstChild) route = route.firstChild;
  return route;
}

function isList(snapshot: ActivatedRouteSnapshot): boolean {
  return leaf(snapshot).routeConfig?.path === '';
}

function detailId(snapshot: ActivatedRouteSnapshot): number | null {
  const route = leaf(snapshot);
  return route.routeConfig?.path === 'quotes/:id' ? parseQuoteId(route.paramMap.get('id')) : null;
}

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** On <html> while a transition must not animate; styles.css turns its animations off. */
export const NO_ANIMATION_CLASS = 'no-view-transition';

let silenced: ViewTransition | null = null;

/**
 * Turns this transition's animation off without skipTransition(): skipping
 * rejects transition.ready, which Angular logs as an AbortError in dev builds
 * on every such navigation. The DOM update is the same, just instant.
 */
function silence(transition: ViewTransition, root: HTMLElement): void {
  silenced = transition;
  root.classList.add(NO_ANIMATION_CLASS);
  const done = () => {
    if (silenced === transition) {
      silenced = null;
      root.classList.remove(NO_ANIMATION_CLASS);
    }
  };
  transition.finished.then(done, done);
}

/**
 * withViewTransitions({ onViewTransitionCreated }). Runs only in browsers
 * that have document.startViewTransition (otherwise the router navigates
 * normally and never calls this).
 * - Reduced motion: no animation (instant swap).
 * - Only list <-> detail animates (also the Back button, which is just a
 *   detail -> list navigation); every other navigation (pagination, login,
 *   forms) is instant, exactly as before.
 * - Marks the quote whose card should carry the shared name.
 */
export function onQuoteViewTransition({ transition, from, to }: ViewTransitionInfo): void {
  const document = inject(DOCUMENT);
  const root = document.documentElement;
  const reducedMotion = document.defaultView?.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
  const toId = detailId(to);
  const fromId = detailId(from);
  const listToDetail = isList(from) && toId !== null;
  const detailToList = fromId !== null && isList(to);

  if (reducedMotion || !(listToDetail || detailToList)) {
    silence(transition, root);
    return;
  }
  silenced = null;
  root.classList.remove(NO_ANIMATION_CLASS);
  inject(QuoteTransitionService).mark(listToDetail ? toId : fromId);
}
