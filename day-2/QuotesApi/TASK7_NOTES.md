# Task 7: Collection aggregate

## What the aggregate enforces

`Collection` is the only way to change a collection. Its setters are private, and its items live in a
private `List<CollectionItem>` that is exposed as a read-only view. `AddItem` and `RemoveItem` are the
only methods that change items. A broken rule throws a `DomainException` that names the field, and an
endpoint filter turns it into a 400 `ValidationProblem`.

- The name is 3-80 characters after trimming. Blank names are rejected.
- `ownerId` is required.
- A collection holds at most 50 quotes.
- A quote can appear only once in a collection.
- Every change increments `Version`, which is a concurrency token. EF writes
  `UPDATE "Collections" ... WHERE "Id" = @id AND "Version" = @old`. Two requests that both load
  version 49 and add the 50th item can't both succeed: the second update matches no row, EF throws
  `DbUpdateConcurrencyException`, and the filter returns 409.

The unique index on `(CollectionId, QuoteId)` repeats the no-duplicates rule in the database, as a
safety net.

## Why CollectionItem is a value object

A `CollectionItem` is fully described by which quote was added and when. It has no identity or
lifecycle of its own, and nothing outside the collection ever refers to one. It is an immutable
`record`: to "change" an item you remove it and add a new one, and two items with the same values are
equal. Its `Id` and `CollectionId` columns exist only as EF shadow properties, so the domain type
carries no persistence details.

## Why there is no DbSet<CollectionItem>

With a `DbSet`, any code could run `db.CollectionItems.Add(...)` and skip every rule above: the 50-item
limit, the duplicate check, and the `Version` bump that guards against races. Mapping the items with
`OwnsMany` means they can only be loaded and saved through their `Collection`. The aggregate boundary
is then enforced by the model, not by convention.

## What can still break

**A quote can be deleted while it is still in a collection.** `Quote` is a separate aggregate
referenced only by ID, with no foreign key from `CollectionItems.QuoteId` to `Quotes`. The existence
check happens once, when the quote is added. After that, `DELETE /api/quotes/{id}` succeeds and
leaves dangling `quoteId`s that `GET /api/collections/{id}` still returns. Possible fixes are a domain
event on quote deletion that removes it from collections, a soft delete for quotes, or having readers
skip missing quotes.

There is also a smaller gap. Two concurrent adds of the *same* quote may hit the unique index before
the version check. That raises a plain `DbUpdateException`, which the filter doesn't map, so the
client gets a 500 instead of a 409.
