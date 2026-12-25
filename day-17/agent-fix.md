# Day 17 Task 1: agent fix (Claude Code)

## What I caught while reviewing the agent's work

### 1. The SQL server still accepted the old password (main finding)

The agent removed the password from the Key Vault secret `ConnectionStrings--Quotes` and disabled the old secret version. The API now connects with:

```
Server=tcp:sql-quotes-ujjwal.database.windows.net,1433;Database=quotes;Authentication=Active Directory Managed Identity;User Id=<client id of id-quotesApi-bwn2mzjrfjuga>;Encrypt=True;
```

But `sql-quotes-ujjwal` still had **SQL authentication enabled**. Anyone holding the old SQL admin password could still connect. So "Managed Identity only, no secret" was true for the app's config but not for the server. The fix is to make the server **Entra-only**, so only Entra identities (the API's managed identity and me as Entra admin) can sign in.

### 2. A key was still stored in the Container App app settings

`APPLICATIONINSIGHTS_CONNECTION_STRING` (it contains the InstrumentationKey) sat on the Container App as a plain env value, set by the original azd bicep. The app already reads the same value from Key Vault (`ApplicationInsights--ConnectionString`) through its managed identity, so the env var was not needed. The agent noticed it but left it in place and asked me.

## What I asked the agent to do

```text
TWO FIXES FOUND DURING MY REVIEW (print every Azure command + reason before running it; never print secret values; do not commit):

1. SQL still accepts the old password. Key Vault no longer holds it, but sql-quotes-ujjwal still has SQL authentication enabled, so anyone with the old SQL admin password can still connect. Make the server Entra-only:
   - az sql server ad-only-auth enable -g rg-quotes -n sql-quotes-ujjwal
   - Prove it: show ad-only-auth is enabled, restart/refresh the Container App revision, then GET /api/quotes/count and /api/collections (with a login) still work over Managed Identity, and the logs have no login failures.

2. A key is still stored in the Container App app settings: APPLICATIONINSIGHTS_CONNECTION_STRING is a plain env var (it contains the InstrumentationKey). The app already reads ApplicationInsights:ConnectionString from Key Vault (secret ApplicationInsights--ConnectionString) via the managed identity.
   - Remove that env var from the Container App (az containerapp update --remove-env-vars APPLICATIONINSIGHTS_CONNECTION_STRING).
   - Also remove it from day-12/infra/resources.bicep (and explain), so a future azd provision doesn't add it back.
   - Prove telemetry still flows: after a few requests, show a requests row for quotes-api in App Insights, printing only name/resultCode/timestamp.
   - Show the final list of Container App env var NAMES (no values): it must contain no key or connection string.

Report: commands run, proof outputs, and git status --short.
```

## Agent's report after the fix

Both fixes are done and proven. The SQL server is now Entra-only, so the old password no longer works. The Container App's settings hold no key or connection string, and telemetry still reaches App Insights. Nothing is committed.

### Fix 1: Entra-only SQL
Commands run, each printed with its reason first:

1. `az sql server ad-only-auth enable -g rg-quotes -n sql-quotes-ujjwal` turns off SQL logins, so the old admin password stops working.
2. `az containerapp revision restart ...` was refused: "Express environments do not support revision restart, use app Start and Stop instead". This CLI version has no `containerapp stop`/`start` commands either.
3. Instead I ran `az rest --method post --url https://management.azure.com/<quotes-api id>/stop?api-version=2024-03-01`, then the same URL with `/start`. Status went Stopped, then Running, with fresh replicas and fresh SQL connections.

Proof:
* `az sql server ad-only-auth get` returns `azureADOnlyAuthentication: true`.
* The startup log at 12:08:58 says "No migrations were applied. The database is already up to date." followed by "Application started".
* `GET /api/quotes/count` returned 200 and `{"count":6}`.
* Login returned 200 and `GET /api/collections` with the token returned 200 (1 collection, keys `id, name, quoteCount`). Logout returned 204. The login details and token stayed in shell variables and were never printed.
* The logs show 0 login failures, 18456 errors, SqlExceptions or AADSTS errors, both after the restart and after the new revision from Fix 2.

### Fix 2: the instrumentation key in app settings
Something I checked first: the env var and the Key Vault secret point at different App Insights resources:
* Env var: `appi-bwn2mzjrfjuga`, created by azd in rg-quotes-prod.
* Key Vault secret: `appi-quotes`, in rg-quotes.

Before removing anything, I queried both. `appi-quotes` had 73 requests from the app in the last 30 minutes, and `appi-bwn2mzjrfjuga` had none. So the app already used only the Key Vault value, and removing the env var changed nothing about where telemetry goes.

Commands and edit:
* `az containerapp update -g rg-quotes-prod -n quotes-api --remove-env-vars APPLICATIONINSIGHTS_CONNECTION_STRING` removed it from the live app. Provisioning succeeded and the app is running.
* day-12/infra/resources.bicep: I removed that env entry and left a comment saying the app reads the value from Key Vault with its managed identity. Without this, a future `azd provision` would add the key back. The `monitoring` module stays, because the Container Apps environment still uses its Log Analytics workspace. `az bicep build` succeeds.

Proof: I sent 5 requests after the removal, then queried `appi-quotes` with `requests | where timestamp > ago(15m) | take 5`. Only name, result code and timestamp are shown:

```
GET /health               200  2026-12-25T12:11:28Z
GET /api/quotes/{id:int}  200  2026-12-25T12:11:28Z
GET /api/authors/stats    200  2026-12-25T12:11:27Z
GET /api/quotes/          200  2026-12-25T12:11:27Z
GET /api/quotes/count     200  2026-12-25T12:11:26Z
```

The Container App's env var names now are: `AZURE_CLIENT_ID`, `PORT`, `KeyVault__Uri`, `Cors__AllowedOrigins`, `Serilog__MinimumLevel__Override__Microsoft.EntityFrameworkCore.Migrations`. None of these holds a key or connection string. `AZURE_CLIENT_ID` is an identifier, not a secret. The app stores 0 secrets.

A gap that remains: the bicep doesn't include `Cors__AllowedOrigins` or the EF log setting, both of which I set on the live app. A future `azd provision` would drop them, and the site would lose CORS access.

```
 M day-12/QuotesApi/Program.cs
 M day-12/infra/resources.bicep
?? .github/workflows/swa-day17.yml
?? day-12/Quotes.Tests.Integration/CorsTests.cs
?? day-12/Quotes.Tests.Unit/CorsSetupTests.cs
?? day-12/QuotesApi/CorsSetup.cs
?? day-17/
```

## My check after the fix

- SQL is Entra-only: `azureADOnlyAuthentication: true`. The old SQL admin password can no longer sign in; the app still works over its managed identity (count 200, login + collections 200, 0 login failures in the logs).
- Container App env var names: `AZURE_CLIENT_ID, PORT, KeyVault__Uri, Cors__AllowedOrigins, Serilog__...Migrations`. No key or connection string left in app settings.
- Telemetry still reaches App Insights (`appi-quotes`) through the Key Vault value.
- Follow-up: I asked the agent to add `Cors__AllowedOrigins` to day-12/infra/resources.bicep, so a future `azd provision` keeps CORS.