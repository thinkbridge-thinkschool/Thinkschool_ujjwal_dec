// Checks for things that break only in production, so CI runs this before deploying
// (npm run check:deploy):
// 1. The production API origin is written in three places (environment, CSP connect-src,
//    preconnect). If they disagree, CSP blocks the calls or preconnect warms the wrong host.
// 2. index.html's static app shell must show the same logged-out header links as app.html,
//    or the page visibly changes (and shifts) when Angular takes over.
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const env = read('src/environments/environment.production.ts').match(/apiBaseUrl:\s*'([^']+)'/)?.[1];
if (!env) throw new Error('apiBaseUrl not found in environment.production.ts');
const origin = new URL(env).origin;
if (origin !== env || !origin.startsWith('https://')) {
  throw new Error(`apiBaseUrl must be a bare https origin, got ${env}`);
}

const csp = JSON.parse(read('public/staticwebapp.config.json')).globalHeaders['Content-Security-Policy'];
const connectSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src')) ?? '';
const preconnect = read('src/index.html').match(/rel="preconnect" href="([^"]+)"/)?.[1];

const problems = [];
if (!connectSrc.split(/\s+/).includes(origin)) problems.push(`CSP connect-src does not allow ${origin}`);
if (preconnect !== origin) problems.push(`index.html preconnect is ${preconnect}, expected ${origin}`);
// Logged-out links in app.html: drop {{ }} and the @if (auth.isLoggedIn()) { ... } blocks.
const loggedOut = read('src/app/app.html')
  .replace(/\{\{[^}]*\}\}/g, '')
  .replace(/@if \(auth\.isLoggedIn\(\)\) \{[^{}]*\}/g, '');
const appLinks = [...loggedOut.matchAll(/routerLink="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => `${m[1]} ${m[2].trim()}`);
const shell = read('src/index.html').match(/<app-root>([\s\S]*)<\/app-root>/)?.[1] ?? '';
const shellLinks = [...shell.matchAll(/href="([^"]+)">([^<]+)<\/a>/g)].map((m) => `${m[1]} ${m[2].trim()}`);
if (appLinks.length === 0 || JSON.stringify(appLinks) !== JSON.stringify(shellLinks)) {
  problems.push(`index.html shell links ${JSON.stringify(shellLinks)} differ from app.html ${JSON.stringify(appLinks)}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`API origin consistent: ${origin}`);
console.log(`App shell matches app.html: ${shellLinks.join(', ')}`);
