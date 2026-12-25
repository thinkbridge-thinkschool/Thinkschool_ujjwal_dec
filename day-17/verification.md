# Day 17 Task 1 — Verification log

## What is live
| | URL |
|---|---|
| Frontend (Azure Static Web Apps, Free plan) | https://ashy-smoke-0a3217000.6.azurestaticapps.net |
| API (Azure Container Apps, `quotes-api`, built from day-12) | https://quotes-api.lemonhill-89eb54ab.eastasia.azurecontainerapps.io |

Custom domain: not done. I don't own a domain, so the site uses the default `*.azurestaticapps.net` address.

## Auth model: Managed Identity, no stored secret
```
Browser (Angular on SWA) ── user's JWT (login) ──► Container App: QuotesApi
QuotesApi ── user-assigned managed identity id-quotesApi-bwn2mzjrfjuga ──► Azure SQL (sql-quotes-ujjwal / quotes)
QuotesApi ── same managed identity ──► Key Vault kv-quotes-ujjwal
GitHub Actions ── OIDC federated credential (id-github-swa-deploy) ──► SWA deploy
```
- A browser can't hold a managed identity, so MI is used where an Azure resource talks to another Azure resource: the API to SQL and to Key Vault, and CI to Azure.
- SQL server is Entra-only (`azureADOnlyAuthentication: true`): no SQL password login is possible at all.
- Container App app settings hold no key or connection string (APPLICATIONINSIGHTS_CONNECTION_STRING removed; the app reads it from Key Vault).
- Connection string (Key Vault `ConnectionStrings--Quotes`): `Authentication=Active Directory Managed Identity;User Id=<MI client id>`. Checked: contains MI auth = YES, contains `Password=` / `Pwd=` = NO. The old version with the password is disabled.
- The MI is a database user: `CREATE USER [id-quotesApi-bwn2mzjrfjuga] FROM EXTERNAL PROVIDER` with db_datareader, db_datawriter and db_ddladmin (the app runs migrations at startup).
- Container log after deploy: "No migrations were applied. The database is already up to date.", with no login failures, so EF connected over MI.
- CI: `.github/workflows/swa-day17.yml` uses `azure/login` with OIDC and `vars.AZURE_*` (identifiers, not secrets). No `secrets.*` reference. The SWA deployment token is fetched at run time and masked.
- Grep of all changed files and the tracked repo: no Password=, AccountKey=, SharedAccessSignature or tokens (older docker-compose files only have `<placeholder>` comments).

## Real Week-1 API endpoints the live site hits
GET /api/quotes?page&size (array of {id, author, text, createdAt, isDeleted, ownerId}), GET /api/quotes/{id:int}, GET /api/quotes/count, POST/DELETE /api/quotes, POST /api/auth/login | refresh | logout, GET /api/authors/stats, /api/collections (list, create, {id}, {id}/quotes, {id}/view, {id}/view-dapper, items).
- Contract test against the live API (`QUOTES_API_URL=<API URL> npm run test:contract`): 27/27.
- CORS: only the SWA origin is allowed (`Cors__AllowedOrigins`). A fetch from https://example.com in a real browser is blocked.

## Lighthouse (live URL, 5 runs per form factor, median saved in day-17/lighthouse/)
| | Performance | Accessibility | Best Practices | SEO |
|---|---|---|---|---|
| Mobile | 97 | 100 | 100 | 100 |
| Desktop | 97 | 100 | 100 | 100 |

Before the fixes the medians were 93 (mobile) and 94 (desktop). The main fix is a static app shell in index.html (the header paints before the JS runs), plus a meta description, a real title, preconnect to the API and robots.txt. The API was warmed first: it scales to zero, and a cold start took about 58 s.

## States I exercised on the live site
| State | How | Result | Evidence |
|---|---|---|---|
| Loaded | open the site | quotes from GET /api/quotes, 200 with the SWA origin in Access-Control-Allow-Origin | live-home.png |
| Deep link | open /quotes/6 directly | quote 6 loads (navigationFallback to index.html) | live-deep-link.png |
| Missing quote (404) | /quotes/7 | "This quote no longer exists." | live-404.png |
| Failed login (401) | wrong password on the live site | POST /api/auth/login 401 → "Wrong email or password." | live-401.png |
| Logged in | log in with the Azure seed user | nav shows Collections; cards show Add to collection and owner-only Delete | live-home.png, live-modal.png |
| Collections | log in → Collections | GET /api/collections 200 with my Bearer token across origins; "Smoke test" collection listed | live-collections.png |
| Cold start / slow | first visit after the API was idle | slow first load (~1 min) while the API and serverless DB wake up | — |
| Blocked origin | fetch from https://example.com | blocked by CORS | agent-output.md |

## Bug caught: the SQL server still accepted the old password
- The agent removed the password from Key Vault and switched the app to Managed Identity, but `sql-quotes-ujjwal` still had SQL authentication enabled, so the old SQL admin password could still be used to connect.
- I had it enable Entra-only authentication (`az sql server ad-only-auth enable`), so only Entra identities (the API's managed identity and me as Entra admin) can sign in. I also had it remove the plain `APPLICATIONINSIGHTS_CONNECTION_STRING` from the Container App settings, because the app already reads it from Key Vault (agent-fix.md).
- Proof after the fix: `az sql server ad-only-auth get` → `azureADOnlyAuthentication: true`; after a stop/start of the Container App, GET /api/quotes/count 200, login + GET /api/collections 200, 0 SQL login failures in the logs. Container App env var names are now `AZURE_CLIENT_ID, PORT, KeyVault__Uri, Cors__AllowedOrigins, Serilog__...Migrations` (no key). App Insights `appi-quotes` still receives requests. The env entry was also removed from day-12/infra/resources.bicep so `azd provision` won't add it back.

## What breaks if the API's auth or a key endpoint changes
- The managed identity is removed, or its database user is dropped → the API can't open SQL; every data endpoint returns 500, and the site shows "Something went wrong on our side".
- The API URL changes (a new Container App or environment) → the production build, the CSP connect-src and the preconnect all point at the old host; CSP blocks the calls (check:deploy catches a mismatch between the three).
- The SWA URL changes → Cors__AllowedOrigins no longer matches and the browser blocks every API call.
- The list stops being an array, or a route moves (for example /api/quotes/{id}) → the contract test fails and the matching screen breaks.

Tests: day-12 unit 62 → 67, integration 74 → 82 (CorsTests); day-17 npm test 397 → 413; contract 27/27 live.