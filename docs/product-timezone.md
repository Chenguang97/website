# Product wall time and runtime binding

This correctness change uses the configured service timezone. It does not choose a production timezone or change scheduling, cancellation, booking, recurring, display-format or storage policy. Static/demo retains its historical UTC/local behavior. Persisted booking date/start/end, prices, IDs and unknown fields are not rewritten.

## Pure conversion and backend contract

`js/domain/zoned-wall-time.mjs` exports `createZonedWallTime(timeZone)` and `ZonedWallTimeError`. The factory requires an explicit nonempty valid zone, and returns:

- `timeZone`: supplied zone.
- `wall(instant: Date)`: `{date: 'YYYY-MM-DD', time: 'HH:mm', second: number}`.
- `instant(date, time): Date`: interprets wall labels in that zone, including `24:00` as next-day midnight. Nonexistent and ambiguous DST times are rejected.
- `currentMinute(instant)`: wall minute, rounded up when seconds are nonzero, preserving the backend's existing algorithm.

The conversion algorithm was moved from the backend's `productTime`; it has one implementation. It uses only existing pure calendar primitives and Intl. It imports no Node, storage, DOM, application state or core module. `server/product/business-values.mjs` retains `productTime` as a thin error adapter: `timezone` maps to HTTP500, `invalid-range`/`ambiguous-time` to HTTP422, with the original Chinese messages and BusinessError type. Existing backend conversion, error and Intl argument boundaries are unchanged: the B wrapper preserves its original Intl zone argument normalization before calling the pure factory. The new pure factory and browser metadata require an explicit valid zone. The service factory's existing explicit/default configuration is unchanged; browser code never imports the backend compatibility wrapper.

## Core snapshot contract

`captureProductClock(now = new Date())` in `js/core/product-clock.js` returns `{service, at, now, today, instant, timeZone?}`:

- `at` is a detached real-instant Date for cutoff/elapsed comparisons.
- In service mode, `today` is the configured wall date; `now` exposes `getTime/getHours/getMinutes/getSeconds` for the existing pure scheduling context; `instant(date,time)` is the shared pure resolver.
- In static mode, `now` is the detached Date, `today` retains UTC slicing, and `instant` is undefined. Existing optional-resolver defaults therefore remain local.
- Each call reads the existing read-only `readServiceContext/readServiceBootstrap` port. No service, transport, owner or mutable state imports are introduced. There is no actor/zone/clock cache. Missing/invalid zone, missing bootstrap, actor mismatch, reloadRequired or nonready service mode throws an Error with `code: 'service-timezone-unavailable'`. Callers must show loading/error/reload rather than silently choosing Phoenix or local time.
- A captured operation deliberately keeps its original instant and directory snapshot; new operations observe current service metadata and current rink directory. An actor change still requires the state owner's normal reload lifecycle.

`todayIso(offset, now?)`, `nextWeekdayIso(offset, now?)`, `isPastCalendarCell(date, minutes, now?)` accept optional explicit instants for deterministic tests; old call signatures remain valid. Service date offsets use the existing pure calendar-day arithmetic. Static offsets and expiration comparisons retain their previous semantics.

`scheduling-rules.js` is still the sole scheduling-to-state binder. It captures the clock once, uses current `rinks.slice()` per operation, and passes `context.now` into optimization/review/preview instead of overwriting it with the original local Date. Configuration caches distinguish static enrichment from service facts. The core clock contains no scheduling rules or state ownership.

## Optional resolver interfaces

The following pure functions accept one additional final optional argument `resolveInstant(date, time): Date`; omitted means the original browser-local Date interpretation:

- `getBookingStart(slot, resolveInstant?)`.
- `getCancellationEligibility(slot, now?, leadMinutes?, resolveInstant?)`.
- `isPastBooking(slot, now?, resolveInstant?)` and `canCancelBooking(slot, now?, leadMinutes?, resolveInstant?)`.
- `getProposalStart(proposal, resolveInstant?)`, `calculateRequestExpiry(from, proposal, resolveInstant?)`.
- `extendBookingRequest(request, role, now?, resolveInstant?)`, `proposeBookingRequestVersion(request, proposal, role, now?, resolveInstant?)`.

Core `isPastStudentBooking` and `getBookingCancellationEligibility` supply the captured real instant and resolver. Absolute `expiresAt` reading is unchanged. Service request create/extend/propose remains server-authoritative: the legacy coach expiry synchronizer performs no local service commit, and legacy extend/counter return a service-command-required failure. They are not a substitute for the async service operations.

## Narrow real-service guards

`rink-catalog.withTravelPresets` returns the supplied config unchanged in service mode, preserving all explicitly stored rules and provenance, including historical `platform-preset` rows. It neither generates missing routes nor silently removes/relabels saved values. `travelPresetsFor` returns no demo-generated service routes. Existing `state.getSchedulingConfig`, the scheduling binder, and `plannerTravelConfig(config, additionalLocations)` all inherit this behavior through the same helper. Manual routes remain usable; no external maps verification is implied. Static generation/order/replacement is unchanged.

`core/bookings.getBookingLessonOptions` returns a frozen empty list for an actual empty service course catalog; it retains static default paid lessons. No booking mutation was edited. The scheduling context captures the latest admin rink directory at each operation rather than freezing it at module load.

## Current role integration

- `js/coach/bookings/render.js` uses `isPastStudentBooking` from the service-aware scheduling binder (aliased locally as `isPastBooking`). Locale-only date labels keep their existing display format.
- `js/coach/bookings/request-actions.js` captures `captureProductClock()` for proposal start/end and compares the real instant. Actual mutations still use awaited service commands and server validation.
- `js/student/queries.js` branches on the confirmed source: service availability and anonymous3h flags come from authoritative projections; `availability-query.mjs` retains local-only wall-time projection. The pure local query is not rerun as service authority.
- `js/coach/availability/planner-travel.js` uses the guarded shared helper. Missing external map service is not filled with a demo route in service mode.
- `server/product/request-commands.mjs` passes `ctx.time.instant` explicitly to the shared request create/propose/extend expiry rule. It no longer calculates then overwrites an independent expiry. Version, price, waiting party, elapsed72h and lesson-start caps remain unchanged.

No serverNow or absolute booking DTO was added. Equal supplied instants produce equal service rules; client clock skew remains a separate clock-metadata concern. Nonready metadata errors require role loading/error handling. Node tests do not imply actual browser-context verification or user acceptance.

## Verification

Run `node tests/product-timezone.mjs` for three process timezones (Phoenix/NY/Tokyo), fixed instants, service Friday/Saturday midnight, year/leap-day boundaries, DST missing/ambiguous cases, Lord Howe half-hour/24:00, exact cancellation and actual backend120minute command boundaries ±1ms, three elapsed days across DST, legacy output compatibility, current directory/empty lessons/routes, and metadata/session changes. The test uses no Git oracle, network, server or Date replacement. Existing full test/check results and limits are recorded in the task evidence REPORT.
