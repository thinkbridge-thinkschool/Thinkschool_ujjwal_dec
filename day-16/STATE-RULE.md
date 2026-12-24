# When I move from signals to a store (my rule)

## Where this app is today

Signals plus a service are enough for this app right now:

- There is one list feature (the Home quotes list) with one store, `QuotesListStore`.
- Only three places share quote data: Home, the detail page and the create page. They share it through `QuoteService` and its cache.
- The tricky parts (newer load wins, delete during a load, one delete per id, 404 cleaning the cache) fit in one file, and each one has a test.

A bigger library would add setup and new concepts without fixing any problem I actually have.

## When I move to @ngrx/signals (signal-store)

- A second list feature, for example collections, needs the same loading, race and delete rules, so I would be copying this store.
- Or this store grows past about 250 lines or 6 actions and becomes hard to read and review.

## When I move to full NgRx

- One action has to update 3 or more features at once. For example, deleting a quote should update the list, the detail page and a collections page together.
- Or the team needs Redux DevTools and time-travel to debug state bugs that tests don't catch.

## What would not make me switch

- Just having more components, if they still read one store.
- Wanting less code: a store library usually adds code at this size.
