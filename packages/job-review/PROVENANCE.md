The unmodified `job-sections.ts` was ported from the owner’s Jevsume
project at commit `a98a947bce6434d65fffa39d2b7aeb1ea198ecba`:
[packages/jev/job-sections.ts](https://github.com/unownone/jevsume/blob/a98a947bce6434d65fffa39d2b7aeb1ea198ecba/packages/jev/job-sections.ts).
The browser adapter is new and never calls the Jevsume service.

Review distribution licensing for the upstream source before making Resume AI public.

`local-criteria.ts` is a Resume AI-specific, conservative, section-aware
literal matcher. It evolves only the browser-local evidence check; the
ported evaluator and hosted review engine are unchanged. Criteria are
owner-confirmed suggestions, not scored competency or ATS predictions.
