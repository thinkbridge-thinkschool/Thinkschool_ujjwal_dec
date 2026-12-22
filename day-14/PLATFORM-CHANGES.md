# Platform changes to quotes-web (after the Day 14 submission)

These are improvements made to `day-14/quotes-web` **after** the Day 14 submission, which was PRs #31 (create-quote form) and #32 (Reactive Forms version and the Signal vs Reactive comparison). They are not part of the course task.

## What changed (one commit each, on branch `day-14/platform-frontend`)

1. **Routing and pages.** The Angular router with `/` (Home), `/login`, `/quotes/new` (Signal Forms), `/quotes/new/reactive` (Reactive Forms) and `/quotes/:id`. A top nav (Home, Add quote, Log in/Log out), and an auth guard that sends logged-out users to `/login` and back afterwards. The token still lives only in a signal, so a page refresh logs the user out.
2. **Responsive grid.** Home shows quotes as a CSS grid of cards: 1 column on phones, 2 on tablets, 3–4 on desktops. The search box still filters the current page.
3. **QuoteCard component.** A reusable card with clamped text, author and date. It is a real button (Enter/Space open it) with a visible focus style, and a hover lift and shimmer that are turned off under `prefers-reduced-motion`.
4. **QuotePreviewModal component.** A reusable gradient banner with the full text and the author. It closes on the X button, a backdrop click or Esc. It is an `aria-modal` dialog with focus moved in, trapped and returned to the card, body scroll locked, and an open/close animation that is turned off under reduced motion.
5. **Pagination.** Previous/Next and a 10/20/50 page-size select, kept in `?page=&size=`. Next is disabled when a page is not full (the API has no total count), and an empty page shows "No more quotes". Changing the size goes back to page 1. Requests go through `switchMap`, so old responses are dropped.
6. **Owner-only Delete.** Delete appears only when the JWT `sub` claim equals the quote's `ownerId`. It asks for confirmation in the app (no `window.confirm`) before sending `DELETE /api/quotes/{id}`, then reloads the page. 401, 403 and 404 each have a readable message. The server's owner check is still the real protection.
7. **Loading, error and empty states.** A shared component gives `aria-busy` loading, `role="alert"` errors from `describeApiError` (with Try again on Home) and empty messages on the pages that load data.

## What did not change

- The backend in `day-12/QuotesApi` was **not changed**. Only its existing endpoints are used: `GET/POST /api/quotes`, `GET/DELETE /api/quotes/{id}` and `POST /api/auth/login`.
- Nothing outside `day-14/quotes-web` changed, apart from this note. That includes `day-13/`, CI in `.github/`, and secrets.
- The Signal Forms and Reactive Forms create components, the validators, the `createdAt` UTC fix and all 110 earlier tests are kept. `QuoteListComponent` (the old single-page list) is kept with its tests but is no longer routed.
