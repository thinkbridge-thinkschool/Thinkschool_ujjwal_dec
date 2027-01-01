# Quotes capstone: design (modular monolith)

**Product slice.** Users register, write and browse quotes, and curate personal collections of up to 50 quotes. Deleting a quote removes it from every collection, and new users get a welcome message. These are day-12's features, rebuilt as modules in one ASP.NET Core 10 host on one SQL Server database.

## Bounded contexts

| Context | Responsibility | Owns (schema) | Public contract | Must NOT |
|---|---|---|---|---|
| Identity | register, login, refresh; issues JWTs | `identity`: Users, RefreshTokens | `UserRegistered`; JWT `sub` = user id | know quotes or collections; send messages |
| Quotes | write, soft-delete, list (cached), author stats | `quotes`: Quotes | `QuoteCreated`, `QuoteDeleted`, `IQuoteLookup` | know collections; touch other schemas |
| Collections | users' curated quote lists | `collections`: Collections, CollectionItems | `QuoteDroppedFromCollection` | read `quotes.*`; copy quote text |
| Notifications | send messages (welcome) | `notifications`: Notifications | `WelcomeNotificationSent` | call modules synchronously; keep user data |

Each schema also holds its module's Outbox and ProcessedMessages tables. Author stats are a read model of quotes, so they stay in Quotes.

## Core aggregate: Collection → CollectionItem

| Invariant | Enforced in | Error |
|---|---|---|
| Only the owner changes it | `Rename`, `AddItem`, `RemoveItem` | `not_owner` (API: 404) |
| No duplicate quote | `AddItem` | `duplicate_quote` |
| At most 50 items | `AddItem` | `full` |
| No deleted or unknown quote | `AddItem` | `quote_deleted`, `quote_not_found` |
| Name 3–80 characters, trimmed | `Create`, `Rename` | `invalid_name` |

Commands return `Result`, raise a domain event and bump `Version`, which is the optimistic-concurrency token. `RemoveDeletedQuote` is the system command for `QuoteDeleted`: it is idempotent and skips the owner check.

**Why this is the aggregate:** "no duplicates" and "max 50" are rules over the whole set of items, so the root and its items must change in one transaction.

**Why Quote stays outside:** a quote has its own owner and lifecycle in another module, and many collections point at it. Embedding it would make every quote edit lock collections. So a collection stores only the `QuoteId`. The Application layer asks `IQuoteLookup` and passes the answer to the domain as `QuoteAvailability`. After that, `QuoteDeleted` keeps "not deleted" true, eventually.

## Async flows (outbox)

Each event is written to the publisher's Outbox in the same transaction as the change. A relay then publishes it: in-process now, Service Bus later. Consumers claim `(MessageId, consumer)` in their ProcessedMessages table in the same transaction as their own changes, so a redelivered event is skipped. This is the day-20 pattern, applied per schema.

| Event | Publisher → consumers | Idempotency key | On failure |
|---|---|---|---|
| `QuoteCreated` | Quotes → none yet | `quotes.quote-created.{id}` | stays in the outbox; the relay retries with backoff |
| `QuoteDeleted` | Quotes → Collections: `RemoveDeletedQuote` in each collection, then `QuoteDroppedFromCollection` | `quotes.quote-deleted.{id}.v{version}` (delete → restore → delete stays distinct) | rolled back, claim included, then redelivered; version conflicts retried; dead-lettered with an alert after N tries |
| `UserRegistered` | Identity → Notifications: welcome | `identity.user-registered.{userId}` | claim and a Pending row committed; sending retried (Polly), dead-lettered after N; the `MessageId` as the provider's key prevents a double email |

```mermaid
sequenceDiagram
    participant Q as Quotes
    participant R as Outbox relay
    participant C as Collections
    Q->>Q: one transaction: soft-delete quote + Outbox(QuoteDeleted)
    R->>Q: read unsent rows
    R->>C: QuoteDeleted (quotes.quote-deleted.{id}.v{n})
    alt already in ProcessedMessages
        C->>C: skip (duplicate)
    else first delivery
        C->>C: one transaction: claim + RemoveDeletedQuote per collection + Outbox(QuoteDroppedFromCollection)
    end
    R->>Q: mark row sent
```

## Module rules

- Modules talk only through `*.Contracts` (integration events and a few query interfaces such as `IQuoteLookup`). A module never uses another module's Domain, Application or Infrastructure, or its tables.
- Onion: Domain → SharedKernel only. Application → its own Domain and Contracts, plus other modules' Contracts. Infrastructure → its own Application. Host → each Infrastructure through one `AddXxxModule(IServiceCollection, IConfiguration)`.
- One host, one database, one schema per module. Each module has its own DbContext and migrations, so no transaction spans two modules. `Architecture.Tests` enforces these rules on both project and compiled references.

## Key decisions and trade-offs

- **Modular monolith, not microservices.** One team, modest load. Microservices would add network failures, distributed tracing, separate deployments and eventual consistency everywhere. A modular monolith gives us the boundaries with in-process calls and one deployment. The cost: a shared process and scaling unit, and boundaries that hold only while the architecture tests do.
- **New `capstone/` folder, strangler style.** day-12 stays live. Features move over one at a time behind the same routes, traffic switches module by module, then the old code is deleted. Refactoring the live app in place would freeze features and put production at risk.
- **Guid ids** (`Guid.CreateVersion7()`), created in the application, so an event's `MessageId` exists before the insert. Migrating day-12's int ids will need a mapping.
- **Splitting a module out later:** give it its own host and database (its schema already is one) and use Service Bus topics as the transport. `IQuoteLookup` becomes an HTTP call behind Polly, or a local read model fed by the quote events. The module validates the JWTs Identity issues, and Contracts become a versioned package. Domain code does not change.
