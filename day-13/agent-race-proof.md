# Agent output for the race proof, verbatim

I asked Claude Code to swap `switchMap` for `mergeMap`, run the tests, put `switchMap` back, run them again, and confirm the file was restored. Full logs: `race-mergemap.txt`, `race-switchmap.txt`.

---

The race tests do catch a stale response: with `mergeMap` the 3 race tests failed, and with `switchMap` restored all 36 pass. The file is back exactly as it was.
One slip in step 1: my first replace changed every `switchMap` in the file, including the comment on line 36. I set the comment back before running any tests. A diff against my saved copy confirmed only the import (line 5) and the `.pipe(...)` call (line 41) differed during the `mergeMap` run.
Step 2: tests that failed with `mergeMap` (from `race-mergemap.txt`, colour codes removed)

```
 ❯  quotes-web  src/app/quotes/quote-detail.component.spec.ts (8 tests | 3 failed) 117ms
     × select A, select B, answer B, then answer A late: B is still shown 15ms
     × select A, select B, answer A first: still loading B, then shows B 7ms
     × a late error for A does not replace B 9ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯

 FAIL   quotes-web  src/app/quotes/quote-detail.component.spec.ts > QuoteDetailComponent stale responses > select A, select B, answer B, then answer A late: B is still shown
AssertionError: expected 1 to be 2 // Object.is equality

- Expected
+ Received

- 2
+ 1

 ❯ src/app/quotes/quote-detail.component.spec.ts:138:51
    136|     await fixture.whenStable();
    137|
    138|     expect(fixture.componentInstance.quote()?.id).toBe(2);
       |                                                   ^
    139|     expect(text(fixture)).toContain('Author B');
    140|     expect(text(fixture)).not.toContain('Author A');

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/3]⎯

 FAIL   quotes-web  src/app/quotes/quote-detail.component.spec.ts > QuoteDetailComponent stale responses > select A, select B, answer A first: still loading B, then shows B
AssertionError: expected true to be false // Object.is equality

- Expected
+ Received

- false
+ true

 ❯ src/app/quotes/quote-detail.component.spec.ts:146:46
    144|     await select(fixture, 1);
    145|     await select(fixture, 2);
    146|     expect(service.pending.get(1)?.observed).toBe(false);
       |                                              ^
    147|
    148|     service.answer(quote(1, 'Author A'));

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/3]⎯

 FAIL   quotes-web  src/app/quotes/quote-detail.component.spec.ts > QuoteDetailComponent stale responses > a late error for A does not replace B
AssertionError: expected 'This quote no longer exists.' to be null

- Expected:
null

+ Received:
"This quote no longer exists."

 ❯ src/app/quotes/quote-detail.component.spec.ts:166:47
    164|     await fixture.whenStable();
    165|
    166|     expect(fixture.componentInstance.error()).toBeNull();
       |                                               ^
    167|     expect(text(fixture)).toContain('Author B');
    168|   });

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[3/3]⎯


 Test Files  1 failed | 4 passed (5)
      Tests  3 failed | 33 passed (36)
```

What each failure shows:

* Answer B, then A late: A's late answer replaced B, so the panel showed quote 1.
* Answer A first: with `mergeMap`, the request for A was still being listened to after B was selected. This test stops at its first check.
* Late error for A: A's late 404 replaced B with "This quote no longer exists."

Step 4: summary line of `race-switchmap.txt`

```
      Tests  36 passed (36)
```

Step 5: is the file identical?
`git diff` can't show this: the file is marked with `git add -N` but has never been committed, so it prints the whole file as new. Instead I compared it byte for byte (`cmp`) with the copy I saved before step 1, and it reported `IDENTICAL_TO_SNAPSHOT`.
`grep -n "Map" src/app/quotes/quote-detail.component.ts`

```
5:import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
36:    // switchMap unsubscribes from the previous id's request as soon as a new id
41:        switchMap((id) => (id === null ? of<DetailState>({ kind: 'idle' }) : this.fetch(id))),
```

Both full logs are saved as `day-13/race-mergemap.txt` and `day-13/race-switchmap.txt`.
