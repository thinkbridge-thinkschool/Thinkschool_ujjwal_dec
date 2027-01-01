# Quotes capstone

The Quotes app is being rebuilt here as a **modular monolith** (clean architecture, one host, one database, one schema per module). It lives next to `day-12/`, which stays the live app until features move over. [DESIGN.md](DESIGN.md) has the one-page design: contexts, the Collection aggregate, events and trade-offs.

Status: **scaffold**. The real code so far:

- the `Collection` aggregate and its invariants
- the integration event records in each `*.Contracts` project
- the building blocks (`Entity`, `AggregateRoot`, `IDomainEvent`, `Result`; `IIntegrationEvent` and the outbox/inbox interfaces)

Everything else is a placeholder that says what goes there.

## Build and test

Requires the .NET 10 SDK. No database, Docker or secrets needed.

```bash
cd ~/thinkschool/capstone
dotnet build Quotes.Capstone.slnx
dotnet test Quotes.Capstone.slnx
```

- `tests/Collections.UnitTests`: every Collection invariant (owner only, no duplicates, max 50, no deleted or unknown quotes, name 3–80 characters) plus the idempotent `RemoveDeletedQuote`.
- `tests/Architecture.Tests`: the module rules. Domain depends only on SharedKernel. No module uses another module's Domain, Application or Infrastructure (Contracts only). The Host references only each module's Infrastructure. Each module exposes one `AddXxxModule(IServiceCollection, IConfiguration)`. These are checked on both the `.csproj` references and the compiled assembly references.

Run the host (it only maps `/health` so far):

```bash
dotnet run --project src/Host/Quotes.Host
curl http://localhost:5001/health
```

Warnings are errors in every capstone project (`Directory.Build.props`, scoped to `capstone/`).

## Dependency rules

```
Host ─▶ <Module>.Infrastructure ─▶ <Module>.Application ─▶ <Module>.Domain ─▶ SharedKernel
                                          │
                                          ├─▶ <Module>.Contracts ─▶ Messaging
                                          └─▶ <OtherModule>.Contracts        (the only cross-module reference)
```

Cross-module references today: `Collections.Application → Quotes.Contracts` (the `QuoteDeleted` handler and `IQuoteLookup`) and `Notifications.Application → Identity.Contracts` (the `UserRegistered` handler).

## Solution tree

Without `bin/` and `obj/`:

```
capstone/
    DESIGN.md
    Directory.Build.props
    Quotes.Capstone.slnx
    README.md
    src/
        BuildingBlocks/
            Messaging/
                IIntegrationEvent.cs
                Messaging.csproj
                Outbox.cs
            SharedKernel/
                AggregateRoot.cs
                Entity.cs
                IDomainEvent.cs
                Result.cs
                SharedKernel.csproj
        Host/
            Quotes.Host/
                Program.cs
                Properties/
                    launchSettings.json
                Quotes.Host.csproj
                appsettings.Development.json
                appsettings.json
        Modules/
            Collections/
                Collections.Application/
                    Collections.Application.csproj
                    Placeholder.cs
                Collections.Contracts/
                    Collections.Contracts.csproj
                    CollectionsIntegrationEvents.cs
                Collections.Domain/
                    Collection.cs
                    CollectionErrors.cs
                    CollectionEvents.cs
                    CollectionItem.cs
                    Collections.Domain.csproj
                    QuoteAvailability.cs
                Collections.Infrastructure/
                    Collections.Infrastructure.csproj
                    CollectionsModule.cs
            Identity/
                Identity.Application/
                    Identity.Application.csproj
                    Placeholder.cs
                Identity.Contracts/
                    Identity.Contracts.csproj
                    IdentityIntegrationEvents.cs
                Identity.Domain/
                    Identity.Domain.csproj
                    Placeholder.cs
                Identity.Infrastructure/
                    Identity.Infrastructure.csproj
                    IdentityModule.cs
            Notifications/
                Notifications.Application/
                    Notifications.Application.csproj
                    Placeholder.cs
                Notifications.Contracts/
                    Notifications.Contracts.csproj
                    NotificationsIntegrationEvents.cs
                Notifications.Domain/
                    Notifications.Domain.csproj
                    Placeholder.cs
                Notifications.Infrastructure/
                    Notifications.Infrastructure.csproj
                    NotificationsModule.cs
            Quotes/
                Quotes.Application/
                    Placeholder.cs
                    Quotes.Application.csproj
                Quotes.Contracts/
                    IQuoteLookup.cs
                    Quotes.Contracts.csproj
                    QuotesIntegrationEvents.cs
                Quotes.Domain/
                    Placeholder.cs
                    Quotes.Domain.csproj
                Quotes.Infrastructure/
                    Quotes.Infrastructure.csproj
                    QuotesModule.cs
    tests/
        Architecture.Tests/
            Architecture.Tests.csproj
            ArchitectureTests.cs
        Collections.UnitTests/
            CollectionTests.cs
            Collections.UnitTests.csproj
```
