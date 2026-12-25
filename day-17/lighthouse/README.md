# Lighthouse: https://ashy-smoke-0a3217000.6.azurestaticapps.net/

Lighthouse 12.8.2, headless Chrome 'Google Chrome' on macOS, default simulated throttling (mobile: Moto G Power, slow 4G; desktop: --preset=desktop).
The API (Container App, scales to zero) was warmed first. 5 runs per form factor because the Free SWA edge's time-to-first-byte varies run to run;
the median run by Performance is saved as mobile.report.{html,json} and desktop.report.{html,json}. Runs that Lighthouse itself failed to record are listed, not counted.

| Form factor | Run | Performance | Accessibility | Best Practices | SEO | FCP | LCP | TBT | CLS | HTML TTFB |
|---|---|---|---|---|---|---|---|---|---|---|
| mobile | 1 | 97 | 100 | 100 | 100 | 1.4 s | 2.4 s | 100 ms | 0 | 160 ms |
| mobile | 2 | 98 | 100 | 100 | 100 | 1.3 s | 2.3 s | 40 ms | 0 | 310 ms |
| mobile | 3 | 86 | 100 | 100 | 100 | 2.8 s | 3.4 s | 60 ms | 0.002 | 230 ms |
| mobile | 4 | 98 | 100 | 100 | 100 | 1.2 s | 2.2 s | 30 ms | 0 | 150 ms |
| mobile | 5 | 97 | 100 | 100 | 100 | 1.3 s | 2.3 s | 20 ms | 0.054 | 160 ms |
| **mobile median** | run 5 | **97** | | | | | | | | |
| desktop | 1 | 98 | 100 | 100 | 100 | 0.6 s | 1.1 s | 0 ms | 0.001 | 150 ms |
| desktop | 2 | 97 | 100 | 100 | 100 | 0.7 s | 1.2 s | 0 ms | 0.001 | 140 ms |
| desktop | 3 | 98 | 100 | 100 | 100 | 0.7 s | 1.1 s | 0 ms | 0.002 | 170 ms |
| desktop | 4 | 93 | 100 | 100 | 100 | 1.1 s | 1.5 s | 0 ms | 0.002 | 210 ms |
| desktop | 5 | 95 | 100 | 100 | 100 | 1.1 s | 1.3 s | 0 ms | 0.001 | 150 ms |
| **desktop median** | run 2 | **97** | | | | | | | | |
