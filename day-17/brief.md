Context: Repo ~/thinkschool, branch day-17/swa-deploy (already created, clean). Goal: Day 17 — the Angular 21 frontend live on Azure Static Web Apps, calling my real API, with Managed Identity and ZERO stored secrets, Lighthouse >= 95. No custom domain (I don't own one): use the default *.azurestaticapps.net URL and say so in the report.

What exists (do NOT create duplicates):
- Frontend: day-17/quotes-web (copied from day-16; Angular 21, standalone, zoneless, signals, interceptors, lazy routes). Today it calls relative /api/... through a dev proxy.
- Backend source: day-12/QuotesApi (ASP.NET Core 10, EF Core, JWT, Key Vault via DefaultAzureCredential when KeyVault:Uri is set).
- Azure subscription "Azure for Students" ($100 credit — keep costs minimal, Free tiers only, no new paid resources without asking me):
  - rg-quotes-prod (eastasia): Container App "quotes-api" at https://quotes-api.lemonhill-89eb54ab.eastasia.azurecontainerapps.io, user-assigned managed identity "id-quotesApi-bwn2mzjrfjuga", ACR "crbwn2mzjrfjuga", env "cae-bwn2mzjrfjuga". Deployed with azd from day-5 (azure.yaml + infra/ in day-5 and day-12; the azd environment folder .azure/ may only exist under day-5).
  - rg-quotes (centralindia): Azure SQL server "sql-quotes-ujjwal", database "quotes"; Key Vault "kv-quotes-ujjwal" with secrets ConnectionStrings--Quotes, Jwt--Key, SeedUser--Email, SeedUser--Password, ApplicationInsights--ConnectionString.
- Live API today: /health 200, /api/quotes 200, /api/quotes/count 404 (it is an OLD build; day-12 has newer endpoints).
- The current ConnectionStrings--Quotes uses SQL authentication (User ID + Password). The SQL server has NO Entra admin.

Real API endpoints the frontend must hit (confirm in day-12): GET /api/quotes?page&size (array of {id, author, text, createdAt, isDeleted, ownerId}), GET /api/quotes/{id:int}, GET /api/quotes/count, POST /api/quotes, DELETE /api/quotes/{id}, POST /api/auth/login | refresh | logout, GET /api/authors/stats, /api/collections (list, create, {id}, {id}/quotes, {id}/view, {id}/view-dapper, {id}/items POST/DELETE).

HARD RULES
- Never print, echo, log, commit or paste any secret value (passwords, connection-string passwords, JWT key, tokens). Read secrets only into shell variables when unavoidable. Don't put secrets in app settings, GitHub secrets, or the repo.
- Change code only in day-17/ and, where truly needed, day-12/QuotesApi (+ its tests). Don't touch other day-N folders. Explain any change to .github/workflows (CI must stay green; the existing ci.yml tests day-12).
- Before every Azure command that creates, changes or deletes something, print the command and a one-line reason. Do not delete any resource.
- Do NOT commit or push; I will.

TASKS (in order, stop and report if a step fails)
1. Managed Identity to Azure SQL (no password):
   a. Make me (the signed-in az user) the Entra admin of sql-quotes-ujjwal.
   b. Allow my current IP in the SQL firewall temporarily, connect with Entra auth (e.g. sqlcmd with ActiveDirectoryAzCli/Default), and in database "quotes" run: CREATE USER [id-quotesApi-bwn2mzjrfjuga] FROM EXTERNAL PROVIDER; grant db_datareader, db_datawriter and db_ddladmin (the app runs EF migrations on start — explain if you choose less). Remove my temporary firewall rule afterwards.
   c. Replace the Key Vault secret ConnectionStrings--Quotes with a password-less one: Server=tcp:sql-quotes-ujjwal.database.windows.net,1433;Database=quotes;Authentication=Active Directory Managed Identity;User Id=<client id of id-quotesApi-bwn2mzjrfjuga>;Encrypt=True;  (the client id is not a secret). Disable the old secret versions that contain the password.
   d. Prove it: show the secret contains "Authentication=Active Directory Managed Identity" and no "Password=" (print only those words, never the value).
2. CORS in day-12/QuotesApi: allow only origins from configuration (e.g. Cors:AllowedOrigins, a comma list; empty in tests/local). Allow the Authorization header and the methods the app uses. Add an integration test. Not a secret, so it may live in the Container App env vars.
3. Redeploy day-12/QuotesApi to the SAME Container App (reuse the existing azd environment / resources; do not provision new ones). After deploy: /health 200, /api/quotes/count 200, and a container log line showing EF connected (no login failures). Set Cors__AllowedOrigins to the SWA URL once known.
4. Static Web App:
   a. Create one SWA on the Free plan (region eastasia or the closest allowed), name e.g. swa-quotes-ujjwal, in rg-quotes-prod.
   b. Frontend config: a production API base URL = the Container App URL (environment file / build-time config, not a secret). Update QuoteService/AuthService/other services AND every interceptor that checks url.startsWith('/api') so the auth header, refresh-on-401 and retry still apply to the absolute API URL — and never send the Bearer token to any other origin. Dev keeps using the proxy.
   c. staticwebapp.config.json: navigationFallback to index.html (deep links like /quotes/7 and /collections/3 must work), exclude static assets, sensible cache headers for hashed files, security headers (CSP allowing only self + the API origin, X-Content-Type-Options, Referrer-Policy).
   d. CI/CD: a NEW workflow (e.g. .github/workflows/swa-day17.yml) that builds day-17/quotes-web and deploys to the SWA on push to main for day-17/** changes. NO stored deployment token: use azure/login with OpenID Connect (federated credential on an app registration or the managed identity; AZURE_CLIENT_ID/TENANT_ID/SUBSCRIPTION_ID are identifiers, not secrets — use repository variables, not secrets), then fetch the SWA deployment token at run time with az and mask it. Show me the az commands for the federated credential and run them only after printing them.
   e. For today's first deploy, you may deploy from my machine with the SWA CLI using my az login (token fetched at run time, never printed).
5. Lighthouse >= 95 (mobile and desktop, Performance/Accessibility/Best Practices/SEO on the live URL): fix what it flags (meta description, preconnect to the API, font-display, image sizes, contrast, robots.txt). Save the Lighthouse JSON/HTML reports in day-17/.

TESTS / CHECKS
- day-12: dotnet build && dotnet test (Docker running).
- day-17/quotes-web: npm test -- --watch=false, npx ng build (production), npm run test:contract against the LIVE API URL (make the base URL configurable via an env var).
- Live checks: SWA URL loads; deep link /quotes/7 loads; login works; GET /api/quotes from the SWA origin succeeds (CORS); a request from another origin is blocked by CORS.

FINAL REPORT (print, do not commit)
1. Live SWA URL and API URL.
2. Every Azure change made (command + reason), including the SQL user grants and firewall add/remove.
3. Proof of no secrets: the connection string words check, grep of the repo for Password=/AccountKey=/SharedAccessSignature/deployment tokens, the workflow using OIDC + variables only.
4. staticwebapp.config.json, the workflow file, and the frontend API-URL/interceptor changes.
5. Lighthouse scores (mobile + desktop) and report file names.
6. Test counts, build results, git status --short.