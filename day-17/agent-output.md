# Day 17 Task 1: agent output (Claude Code)

The agent's final report after deploying the frontend to Azure Static Web Apps, wiring Managed Identity to Azure SQL and redeploying the API, pasted as given.

---

Day 17: final report
Written for: you, as the brief's final report. Nothing is committed or pushed.

Day 17 is done:

The frontend is live on Azure Static Web Apps and calls the redeployed API.
The API signs in to SQL with its managed identity, with no password anywhere.
Lighthouse medians are 97 on mobile and 97 on desktop.
Every test passes.
Before your first push to main, set three repository variables (not secrets), or the new workflow's Azure login will fail:


gh variable set AZURE_CLIENT_ID       --body 6bbfd0f8-555f-41e4-ad4c-ab9b37bdf290
gh variable set AZURE_TENANT_ID       --body 7b4dd865-3ae7-4578-a442-8a7b26ba7224
gh variable set AZURE_SUBSCRIPTION_ID --body 9cb53321-b682-47de-b396-eb1620286c8f
1. URLs
Site: https://ashy-smoke-0a3217000.6.azurestaticapps.net. This is the default *.azurestaticapps.net address, because you don't own a domain.
API: https://quotes-api.lemonhill-89eb54ab.eastasia.azurecontainerapps.io
2. Azure changes (each command was printed with its reason before it ran)
#	Command	Reason
1	az sql server ad-admin create -g rg-quotes -s sql-quotes-ujjwal --object-id 5a78a7a8-… --display-name "Ujjwal Srivastava"	You become the server's Entra admin, which is needed before any Entra user can exist
2	az sql server firewall-rule create … -n tmp-day17-local --start/end 106.192.138.88	Temporary access from this machine
3	sqlcmd --authentication-method ActiveDirectoryAzCli: CREATE USER [id-quotesApi-bwn2mzjrfjuga] FROM EXTERNAL PROVIDER plus db_datareader, db_datawriter, db_ddladmin	The app's identity becomes a database user
4	az sql server firewall-rule delete … -n tmp-day17-local	Removes the temporary rule; only AllowAzureServices remains
5	az keyvault secret set … ConnectionStrings--Quotes (Authentication=Active Directory Managed Identity;User Id=d2ce4293-…)	The connection string no longer holds a password
6	az keyvault secret set-attributes --id …/3e2eeb41… --enabled false	Disables the old version that held the password; nothing deleted
7	cp -R day-5/.azure day-12/.azure then azd deploy quotes-api	New day-12 image to the same ACR and Container App, using the existing azd environment; no provisioning
8	az provider register --namespace Microsoft.Web	The subscription wasn't registered for SWA; free
9	az staticwebapp create -n swa-quotes-ujjwal -g rg-quotes-prod -l eastasia --sku Free	The site, on the Free plan
10	az containerapp update … --set-env-vars Cors__AllowedOrigins=<SWA URL> and Serilog__…EntityFrameworkCore.Migrations=Information	CORS for the SWA only, plus a one-line EF log at startup
11	az identity create -n id-github-swa-deploy	A separate identity for CI, so CI can't read Key Vault the way the app's identity can; free
12	az identity federated-credential create … --subject "repo:thinkbridge-thinkschool@285446293/Thinkschool_ujjwal_dec@1487896734:ref:refs/heads/main"	GitHub OIDC trust, main only
13	az role assignment create --role Contributor --scope <the SWA's resource id>	Lets CI read the deployment token for this one SWA
14	SWA CLI deploy, twice, with the token read into an env var	First deploy, then the app-shell update
Notes on these changes:

db_ddladmin: I kept it, because the app runs Database.Migrate() at startup. With less, any future migration would crash startup.
OIDC subject: this repo uses GitHub's immutable subject format, with owner and repo IDs. The usual repo:org/name:… form would never have matched. For the same reason the workflow has no environment: line, because that would change the subject again.
Install: I installed sqlcmd with Homebrew. day-12/.azure is gitignored.
Proof that it works:

After the deploy: /health 200 and /api/quotes/count 200 ({"count":6}).
The container log shows "No migrations were applied. The database is already up to date.", with no login failures or SqlException. The managed-identity string is now the only connection string, so EF is connected through MI.
3. No secrets
Connection string: contains "Authentication=Active Directory Managed Identity": YES. Contains "Password=" or "Pwd=": NO.
Grep of the 133 changed or new files: no Password=, AccountKey=, SharedAccessSignature, instrumentation key or stored token.
Grep of the whole tracked repo: matches only in older docker-compose.yml comments and the day-10 demo, and every one is a <placeholder> or an env-var read.
Workflow: permissions: id-token: write. azure/login uses vars.AZURE_* only, with no secrets.* reference. The deployment token is fetched at run time with az staticwebapp secrets list and masked with ::add-mask::.
Pre-existing issue I left alone: APPLICATIONINSIGHTS_CONNECTION_STRING sits on the Container App as a plain env value. It was set by the original azd bicep, and the app already reads the same value from Key Vault. Want me to remove that env var from the Container App?
4. Config, workflow and frontend changes
staticwebapp.config.json:

navigationFallback rewrites to /index.html, except for /media/* and static file extensions. A missing .js file still gets a real 404.
Caching: *.js, *.css and /media/* get public, max-age=31536000, immutable; everything else gets no-cache.
Headers:
CSP: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://quotes-api…; object-src 'none'; frame-ancestors 'none'; …
nosniff, Referrer-Policy: strict-origin-when-cross-origin, X-Frame-Options: DENY, HSTS, Permissions-Policy and COOP.
'unsafe-inline' in style-src is needed for Angular's runtime component styles.
I turned off the build's critical-CSS inlining. It adds an inline onload handler, which script-src 'self' would block.
.github/workflows/swa-day17.yml:

Runs on push to main when day-17/** or the workflow changes, and on manual dispatch.
Steps: npm ci, unit tests, npm run check:deploy, production build, OIDC login, fetch and mask the token, then static-web-apps-deploy with skip_app_build.
ci.yml is unchanged.
Frontend:

http/api-url.ts adds API_BASE_URL. It is empty in dev and tests, so the proxy still works; the production build gets the Container App URL from environment.production.ts.
Every service builds its URLs through it.
authInterceptor and refreshInterceptor now use apiPathOf(). In production it parses the URL and requires the exact API origin, so the Bearer token never goes to:
a relative /api URL;
another host or a look-alike host;
user@host tricks;
plain http, or another port.
The retry interceptor never filtered by URL, so it already applied to the absolute URL.
scripts/check-deploy-config.mjs fails CI in two cases:
the API origin differs between the environment file, the CSP and the preconnect tag;
the app shell's links differ from app.html.
5. Lighthouse
I ran 5 runs per form factor against the live URL, because the Free SWA's response time varies a lot from run to run. All runs are in day-17/lighthouse/README.md.

	Performance (median)	Accessibility	Best Practices	SEO
Mobile	97 (runs: 97, 98, 86, 98, 97)	100	100	100
Desktop	97 (runs: 98, 97, 98, 93, 95)	100	100	100
Reports: day-17/lighthouse/mobile.report.{html,json} and desktop.report.{html,json}; each is the median run.
Before the fixes, the medians were mobile 93 and desktop 94.
The main fix is an app shell: index.html contains the logged-out header, so it paints before the JS runs. Mobile FCP went from about 2.4 s to about 1.3 s.
Other fixes: a meta description, a real title, preconnect to the API, and robots.txt. Fonts already used font-display: swap.
Cold starts: the API scales to zero, and a cold start took 58 s. I warmed it before measuring, so a first visit after idle will be slower than these numbers.
6. Tests, builds, git
	Before	After
day-12 unit	62	67 ✓
day-12 integration	74	82 ✓, including the new CorsTests
day-17 npm test	397	413 ✓ (32 files)
Contract against the live API (QUOTES_API_URL=…)		27/27 ✓
Builds: dotnet build has 0 warnings. npx ng build succeeds, with an initial bundle of 348 kB (98 kB transferred).
CORS test fix: on its first run, one of my CORS tests had a wrong assumption. For an allowed origin, ASP.NET Core still echoes the origin on a PUT preflight; it just leaves PUT out of Allow-Methods. I fixed the test, not the code.
Live checks in headless Chrome:
The site loads, and /quotes/7 deep-links to "This quote no longer exists". Quotes 1–6 exist.
Login works, and /collections loads with an authenticated cross-origin call.
Every API response carries the SWA origin.
A fetch from https://example.com is blocked by CORS.
git status --short (all of day-17/ is untracked, including the lighthouse reports and brief.md; dist and node_modules are ignored):


 M day-12/QuotesApi/Program.cs
?? .github/workflows/swa-day17.yml
?? day-12/Quotes.Tests.Integration/CorsTests.cs
?? day-12/Quotes.Tests.Unit/CorsSetupTests.cs
?? day-12/QuotesApi/CorsSetup.cs
?? day-17/