# Product client, authentication and service owner boundary

The coach, student and admin controllers use the shared client/auth/bootstrap/receipt boundary with actual SQLite/auth/HTTP and authoritative business projections. Mock-transport/jsdom tests verify their named boundaries; they are not evidence of actual TCP or browser acceptance.

## Startup and sources

Role entries export `ready`, a Promise. They await session detection and the appropriate full bootstrap, then initialize the service operations owner port, then dynamically load the existing role app. There is no entry top-level await, production global bridge, or static client→state import. The IIFE test build remains supported.

`js/service/runtime.js` exports the document's `productClient` plus readonly `readServiceContext`/`requireServiceProjection`. Core config connects a single readonly source port to that client; core imports only core/domain. Cached server snapshots are not editing state. `coaches`, `rinks`, current coach identity and student full access derive from the confirmed service source. Static lists are used only by legacy mode.

Detection admits local demo only for literal `file:` or an initial verified static absence: the exact existing Node `{error:"接口不存在。"}` JSON404, static HTML404, or known plain-text Not Found. Once service is confirmed, it cannot downgrade. Network/timeout/401/403/500/invalid JSON and incomplete success remain errors. Service role data never falls back to browser records, demo bookings, sample courses or migration writeback. Existing browser business keys remain untouched. Synchronous local persistence returns `persisted:false, reason:'remote-required'` in service mode; callers must migrate to awaited operations rather than using a Promise as boolean success.

Missing service coach profiles do not become Maya/default courses: unknown lookups are explicitly unavailable/empty, `getAvailabilityLesson` returns null, local source creation with no real catalog is rejected, and demo reset is unavailable. B's real account-derived empty shell is retained. A service owner initialized before the gate cannot later silently switch from local facts; it requires reload.

Pending coaches load their own real bootstrap and enter the app with a concise review marker. The coach role integration must restrict them to profile editing; only `save-profile` is permitted by operations and backend. This is not approval or permission to publish. Active coach/admin require real matching roles. Anonymous student bootstrap remains anonymous, with `access=full` ignored.

Successful startup removes its temporary gate; there is no persistent implementation/tutorial banner. Logout uses the existing header/nav host. Explicit local demo has a small label. Restored service BFCache documents hide the old main and reload to reauthenticate; actual browser behavior remains a parent verification gate.

## Client API

`createProductClient({fetchImpl,origin,createId,timeoutMs,staticFile,onChange})` is available for isolated tests. Normal pages use the one runtime instance.

- `getSession()`, `login({email,password,remember})`, `register({name,email,password,role})`, `logout()`, `changePassword({currentPassword,newPassword})` are async. Change password uses `/api/auth/change-password`. Register establishes a real session; a coach remains pending. No admin self registration.
- `getBootstrap()` fetches a complete role-scoped projection. `readSession`, `readBootstrap`, `readContext`, `readPublicCoachProfile`, `readPublicCoachProfiles` expose readonly snapshots. CSRF stays in memory; session token is only the server's HttpOnly cookie. Fetch uses same-origin credentials, JSON, no-store and current `X-CSRF-Token` on unsafe calls.
- `getPublicCoachProfile(id)` validates the requested identity against `profile.id`/`coachId`. Public `id` and map keys are normalized into an additional coachId for the existing owner interface; no unknown stored fields or booking sourceSlotId fields are discarded.
- `getAvailability({coachId,date?,start?,end?,lessonId?,location?,duration?})` returns the real query receipt/revision/slots unchanged. It shares transport and actor/epoch guards but does not replace bootstrap, advance owner revision, or promote partial data into full facts. Student owns query/view caching. Use `sourceSlotId` when booking a virtual bootstrap offer row; do not submit `offer-*` as a persisted source id. Bootstrap `data.availability` and `data.availabilityWindow` remain intact, including anonymous flags without invented identities. Bootstrap's initial window is not unlimited availability.
- `getPreview(payload)` is a readonly server query; it is not approval of an unsaved draft. Coach keeps the existing pure local preview after refresh/rebase under the backend contract.
- `createCommand(type,payload,{expectedRevision,id?})` and `executeCommand(command)` support immutable same-id replay: transport-level callers explicitly pass the original command again. Role mutations and their retries use the owner-aware operations below; the ownerless `retryCommand` convenience has been removed.
- `destroy()` disposes an isolated client/document transport. It aborts pending owned requests; it is not a per-widget logout operation.

Receipts are `{ok:true,status,data,...}` or `{ok:false,status,code,message,retryable,details?,command?}`. HTTP errors, conflict, protocol, network, timeout and abort differ. No mutating request automatically retries. A failed command retains the exact immutable body/id/revision; explicit retry uses identical body.id and Idempotency-Key.

Bootstrap caches are same-actor and revision-monotonic. A local `sequence` identifies accepted COMPLETE projections, since time-derived views can change at the same DB revision. Out-of-order older reads at that revision are rejected; new rolling views may be accepted. Receipt replay at an equal or older revision confirms the operation but never replaces a newer existing cache, even if its stored time view is old. `stale:true` means use the latest confirmed cache, not that the durable operation failed. Partial availability queries never change this sequence or full cache.

## Awaited role operations and the synchronous capture boundary

Import from `js/service/operations.js`:

```js
await initializeServiceOperations(); // already performed by the normal role entry gate
const receipt = await saveCoachProfile(validatedProfile);
if (!receipt.ok) {
  // Keep draft/history. Offer an explicit same-operation retry as appropriate.
} else if (!receipt.applied) {
  // Server committed; refresh/reload rather than fabricating an owner success.
}
```

Exports: `initializeServiceOperations`, `refreshServiceState`, `saveCoachProfile`, `saveAdminCoachProfile({coachId,profile})`, `publishCoachAvailability(payload)`, `executeServiceCommand(type,payload)`, `retryServiceOperation(receipt)` and injectable `createServiceOperations({client,loadOwner})`.

Initialization is explicitly awaited after a full bootstrap. Before that, mutations return `owner-not-ready` without loading state or sending a command. Once initialized, command creation, payload detachment and owner submission capture occur synchronously BEFORE the first await. A user edit immediately after calling the operation cannot accidentally become part of the submitted checkpoint. Candidate mismatches/partial fields are also retained as unsubmitted work.

Profile helpers remove only top-level derived id/coachId/unavailable from the editable DTO, preserving other existing unknown fields and lesson ids. The backend merges stored metadata and validates changes. Availability uses the backend's `{coachId?,openSlots,config?,planning?,blockedExceptions?}` and never sends booked facts as editable supply. Omitted config/planning/blocked changes remain local. Generic commands cover booking, requests, admin and explicit legacy import; role controllers must construct the accepted command payloads, never a raw workspace replacement.

Operation receipts add:

- `committed:true, applied:boolean, ownerResult` on a confirmed server success. `applied:false` requires refresh/reload; UI must not manually clear drafts.
- `committed:false` on a definite initial rejection/preflight failure.
- `committed:'unknown'` for network/timeout/abort, HTTP5xx, invalid/incomplete success/protocol responses and superseded outcomes. These may have happened AFTER DB commit. Keep the original `operation` and retry with the SAME id. A later rejected retry does not disprove the earlier unknown commit; uncertainty stays until a confirmed receipt. Never show “original data unchanged” for this case or generate a replacement id blindly.

`retryServiceOperation` keeps command, actor and opaque submission handle. Account/scope changes forbid replay. A409 is not silently rebased and replayed with a new key; refresh/reconcile the owner's draft and let a new deliberate action create a new command. No role clears a draft/history merely because a fetch resolved or a Promise exists.

## Named state receiver APIs

These live in `js/core/state.js`, the same immutable owner as the existing app. No raw setters/globals/second history were added.

- `readServiceOwnerState()` → `{service,actorId,revision,identityCurrent}`. Server revision differs from local `readScheduleRevision`. Role/status/coachId changes invalidate this owner scope and require reload.
- `readConfirmedServiceProjection()` → immutable `{actorId,revision,sequence,data}` for management facts such as users/rinks/freestyle/availabilityWindow.
- `receiveServiceProjection({actorId,revision,sequence?,data})` receives complete confirmed facts; it rebases local open/planning/blocked drafts and updates saved profiles while preserving local edits. Booking rows come from confirmed facts unchanged. Lower revision, stale same-version sequence, conflicting same-version data without a new sequence, or a different actor/scope are rejected before business commit. Failure does not discard drafts/history.
- `captureServiceProfilePublication({coachId,commandId,candidate?})` / `captureServiceAvailabilityPublication(...)` → `{ok,submission}`. `candidate` is the actual command payload. The shared operations ALWAYS pass it at the synchronous capture boundary. Direct omission means the caller intends the captured entire current resource; it must not be used for partial/mismatching payloads. The opaque handle holds no writable alias and must remain the same object across retries.
- `confirmServiceProfilePublication(submission,{ok:true,commandId,actorId,ackRevision,revision,sequence?,data})` and availability counterpart acknowledge only that matched successful submission. `ackRevision` is the original command receipt version; revision/sequence/data are the latest confirmed complete projection. Newer local profile edits, raw-invalid editing intent, unsent config/rows and history added while awaiting survive. Only genuinely submitted history is retired; retained undo snapshots rebase onto the accepted baseline, preserving real booked rows/prices. Repeated successful ack cannot clear edits made after the first ack.

Transport/runtime never statically import state. Operations dynamically imports and retains its explicit owner port after bootstrap. Full refresh has no implicit draft acknowledgement. Cache changes are not a substitute for these owner receivers.

## Authentication pages and navigation

Existing student/coach themes are retained; admin/login is added. Forms have named email/password, real POST fallback (no credentials in GET URL), Enter-compatible submit, native validation, errors/loading, remember, accessible visibility button, student registration/coach pending flow, continue/logout. Registration follows the backend's 12..128 password rule. Forgot password explains unavailable mail and sends nothing.

Safe-next allows only same-origin, same mounted role paths, strips access and rejects schemes, protocol-relative paths, backslashes/control chars, cross-role/auth loops. Existing `/website/...` IDE mounting and file paths retain their prefix; demo HTML links remain relative. Public booking context supports real generated coach ids, survives login/register and never becomes an authentication grant.

## Pure schedule codec

`js/domain/schedule-codec.mjs` exports `serializeSlots`, `deserializeSlots`, `decodeSchedule` without config/demo/storage/DOM dependencies. All production and test wire consumers import that domain leaf directly; the core re-export bridge is retired. Core storage-codecs retains pure profile/legacy-array/scheduling conversions with explicit application defaults, and local-initialization-plans produces readonly startup candidates/writeBack. V2 compact field order, legacy arrays/corrupt filtering, missing availabilityLocation recovery, Confirmed→Booked, prices and unknown row/envelope/planning data remain compatible. Extra objects use safe own-data construction rather than dispatching `__proto__` through Object.assign. The backend legacy importer also consumes this leaf directly, without browser core imports.

## Source ownership and verification

Role buttons already use awaited operations; pending coaches are limited to profile, real empty catalogs do not receive paid defaults, and student/admin text is safely rendered. Password-change controls use actual auth transport. Browser legacy import is explicit and administrator-mapped. External recovery/email/payment and queued navigation changes remain outside current implementation.

`initializeApplicationData` dispatches initial confirmed service facts versus explicit local initialization. `readLocalScheduleSnapshot` / `refreshLocalScheduleFacts` are local-only and refuse service before reading local records or client cache. The old local `receivePublishedSchedule` rejects service use before mutation. A cache at revision2 cannot install slots while owner revision remains1; complete typed refresh must advance both. Known service failure never falls back to local records.

State owns actor/revision/sequence, private WeakMap capture handles and one atomic commit. Pure `domain/service-receipt.mjs`, `profile-rebase.mjs` and `availability-publication.mjs` calculate rebase/ACK candidates and histories without commit/network authority. Full refresh does not acknowledge an unsubmitted draft. Partial/current/failed/duplicate receipt semantics below remain part of the current contract.

Tests use explicit source fixtures and awaited entry.ready; actual TCP/headless and BFCache/layout verification must be reported separately from mocks/dispatch. See [architecture](architecture.md) and [foundation](product-foundation.md) for mode/transport/DB boundaries.

## Expected identity transitions

A pending coach can be approved while a cookie remains valid. A cached active session can also expire or be suspended while B legitimately returns an anonymous200 bootstrap. These are not generic protocol errors.

On a valid bootstrap user/scope mismatch, the client immediately quarantines the old cached session/projection, marks `readContext().reloadRequired`, and calls REAL `/api/auth/session` to refresh/verify. It does NOT install the mismatched projection into the old owner. Receipts are explicit:

- `identity-changed`, `reload:true`, `requiresAuth:false`, `sessionRefreshed:true`: fresh auth user/scope is known; reload to create the correct new owner.
- `session-expired`, `reload:true`, `requiresAuth:true`, `sessionRefreshed:true`: auth confirmed usernull; navigate to the correct mounted login path.
- `session-check-required`, `reload:true`, `retryable:true`, `sessionRefreshed:false`: verification could not complete; old cache/owner stay quarantined, never demo.

The client session contains the actual refreshed DTO (including approved active status). Old owner identityCurrent remains false until full reload, and further old-scope command/preview/availability/bootstrap use returns the explicit transition reason rather than a permanent pending/protocol loop. Startup consumes reload/login reasons; live role followups MUST do so too. Auth form navigation creates a fresh document/client. HTTP401 mutation rejection remains a definite rejection of that request; it cannot retroactively disprove an earlier ambiguous request's commit.


## Availability selective acknowledgement correction (2026-11-18)

The public capture/confirm API is unchanged. `captureServiceAvailabilityPublication` uses the actual immutable wire payload synchronously; its private basis contains the submitted portion, not an unconditional raw snapshot. Raw-at-capture is separately retained only to identify acknowledged paths in pre-submit Undo history. It is never a fallback acknowledgement basis.

Open/blocked rows map sparse transport identities back to the owner shape. Existing saved metadata is the server merge basis; unsent new or changed `reason`, `note`, unknown row fields, new rows and partial config/planning keys remain local. A block reason is acknowledged only when actually sent (or unchanged from its saved server value). `coachId`, `Unavailable`, open `availabilityLocation` and exactly matching defaults from the existing `createAvailabilitySlot` factory are derived presentation/identity values. They are not booking price snapshots and are not an excuse to acknowledge arbitrary unsent fields. Booked rows always come from confirmed server facts unchanged.

The known availability-source config projection sets old optimizer participation to true and windows to an empty list. The submission basis maps just those known equivalences to their raw counterparts. Effective defaults missing in stored config qualify only when the payload exactly sends those existing normalized defaults. Real policy differences and omitted unknown config/location keys remain draft edits. Generated fingerprints are acknowledged only for the submitting coach and only when matching the actual submitted config fingerprint; another coach's markers are not swept in.

Future-only payload omission does not manufacture edits to unchanged past/started/foreign facts. This basis construction does not introduce a client clock or decide server future eligibility; the server remains authoritative. The owner merely retains the matching saved portion for omitted facts and reconciles with the complete confirmed projection.

Fully matched pre-submit availability history is retired. For partial submissions, retained pre-submit Undo entries are projected onto accepted submitted paths, preserving their unsubmitted portions; Undo cannot delete an already accepted row just because its original entry predated the row. Entries created after submission continue to use normal three-way rebase and preserve later edits/deletions. Failed, stale, wrong-actor and duplicate receipts retain the established guards. Recurring markers clear only for a matched submission without a newer marker version; this is receipt bookkeeping, not a new repetition/product rule.

The backend accepts `blockedExceptions[].reason` as a string up to2000 characters, and the current coach service-payload adapter includes reason as well as note. Only actually submitted or unchanged saved values qualify for acknowledgement; an unsent changed reason remains dirty.


### Generated display acknowledgement (2026-11-18 follow-up)

The receiver also recognizes the actual optimizer Apply display shape: positive pieces of at most15 minutes, planningSource generated/manual, no lessonId or student property, and exact display values from the first SAVED catalog lesson. Ordinary open-range records still use getAvailabilityLesson's preferred30-minute factory values. These variants are selected separately; mixed fields from the two lessons or arbitrary unsent prices do not qualify. The existing createAvailabilitySlot factory supplies the expected field values; no domain factory or generation algorithm is changed. Confirmed booked records and their historical price/unknown fields always come from the server unchanged.

planningSource is real provenance data, not a disposable display default: the backend accepts only manual/generated and the current coach adapter sends it. An omitted new planningSource remains dirty, just like an unknown unsent field. Absent and empty-string open note are equivalent view defaults in either direction; a nonempty unsent note is retained. Success follows the sparse confirmed supply without manufacturing saved lesson snapshots.

Confirmed safe compilation uses the current shared operation and role contract. `publishCoachAvailability(payload, {acceptedSafety: prepared})` and `executeServiceCommand(type, payload, options?)` accept an optional second/third argument. One-argument callers are unchanged. The role passes this option only after its existing safety confirmation succeeds. `captureServiceAvailabilityPublication({coachId,commandId,candidate,acceptedSafety?})` synchronously detaches/freezes the optional context into the opaque submission. The context never enters the command body, Idempotency-Key payload, storage or globals; same-key retry retains the original handle.

`prepareAvailabilityPublication` returns actorId/coachId and metadataSources (safe fragment ID to raw source ID) plus its existing ok, closedMinutes, safe and local owner basis. Capture requires a matching actor/coach, exact current local basis, positive closure equal to raw-minus-safe minutes, preserved booking/foreign facts, source-contained safe parts with unchanged source metadata and unique IDs, and actual wire fields matching those parts. Invalid/stale contexts fail before network or state mutation. This is a client intent check, never a substitute for backend authority.

Only accepted source geometry actually represented by the wire (or fully closed source geometry explicitly confirmed) maps to a raw comparison mask. Any retained safe part omitted from the wire stays unsubmitted. Compiled replacement IDs do not automatically inherit raw/saved metadata: unknown fields remain dirty when absent from confirmed parts. An unchanged saved source field can be acknowledged only when every actual confirmed retained part contains the identical value; new or edited unsent fields never qualify. Entirely closed rows provide no inheritance proof. Derived display values and absent/empty note use the narrow rules above. Failed saves keep raw/history; submitted geometry cannot be revived by pre-submit Undo, while later editing/history survives.

Global config compilation is separate from receipt acknowledgement. Prepare compares effective current/published rule fingerprints. Only when the actual global policy changes does it also check that coach's existing future supply dates (with real appointments retained as safety inputs), even if only one date was optimized. It reuses the existing safety filter, updates the exact total confirmation minutes and never changes raw before confirmation. Same-policy saves retain the existing changed-date selection. Past, foreign, booked and already-started supply facts remain unchanged; no lesson/venue optimization, appointment move, repetition or pending scope rule is introduced.


The approved optional wire field is `openSlots[].metadataSourceId` (not book/offer sourceSlotId). `compileServiceAvailabilityPublication({coachId,candidate,acceptedSafety})` is a readonly owner operation called synchronously by service operations BEFORE createCommand freezes the actual body. It validates the descriptor, then only injects lineage for a changed-ID safe piece with an already-published own future, noncancelled unbooked source, same date/exact location and containing interval. New unsaved sources never qualify. Prepare alone adapts the existing safe compiler's ID convention into metadataSources; owner/operations consume that explicit map and original records without parsing opaque IDs for authority.

metadataSourceId is command-only. It is stripped from business comparison and is not required in canonical rows. Backend uses the atomic INITIAL original source, copies allowed existing metadata, lets explicit supported target fields override it, excludes booking/cancellation/customer facts and removes the pointer. Replays retain the same frozen body/id after a parent has been consumed; a new command cannot point at a vanished historical parent. The state owner confirms inherited fields only from actual canonical values in all retained parts, with original saved value and unchanged captured value matching. New/edited unsubmitted unknown metadata stays local. The private acceptedSafety descriptor still never goes to HTTP/storage/globals. The backend contract is in [product-domain.md](product-domain.md#explicit-supply-metadata-inheritance); the owner compilation grants no backend authority.


## Coach view lifetime and command receipts

The coach operation journal is actor-scoped and independent from the mounted view. A successful or definite rejected receipt settles pending bookkeeping even after the initiating view is destroyed. Retired success/failure/busy callbacks and DOM references are released; a current mount receives facts through its own refresh boundary. Booking receipt recorders retain only actor/type/submitted undo facts and preserve the actor's token across same-page remount. Unknown and committed-but-unapplied operations retain the original immutable operation for explicit reconciliation; neither remount nor refresh manufactures a new mutation/key. This does not add full-page-reload undo persistence.

Request selection/reset is an explicit editor operation. Background service facts do not redraw and restore input snapshots: same-request native inputs, raw values and focus survive. Planning controls reset only through named explicit reset actions; route rows reconcile by direction.


## Role entrances and public reads

The entrance supplies `entryRole` to login. A typed role-mismatch is not success and never auto-routes; only the validated role drives a student/coach entrance link, while administrator mismatch notices contain no URL. An existing signed identity cannot be overwritten by login/register: the account switch must complete real logout first, then navigate to a fresh document at the current entrance. Failed logout retains the mounted editor/cache; successful logout invalidates cache, generation and owned in-flight results. Coach dirty confirmation happens before the request without discarding drafts. BFCache retirement removes private DOM and forces fresh authentication before reuse. Ordinary workspace header placement is retained.

Only the explicit strict student timetable URL with one `view=public` enables `publicView`. Its single page client omits credentials for all reads, rejects nonanonymous projections and blocks all auth/mutation methods. The existing browser cookie is preserved, and the owner is constructed from actual anonymous facts. The existing anonymous3h allowlist is unchanged; public browsing is separate from role-only booking and administration.
