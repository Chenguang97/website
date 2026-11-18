# Real student service integration

The student page is `/student/index.html`. Enter through the normal service startup gate and a real student account. The `access=full` query is only a legacy demo affordance; it grants no service rights. A usable service booking needs an approved/configured coach, published supply and the required active rink grants (Zoom has its own existing rules). Empty real data stays empty. This feature does not create accounts, seed data, import localStorage, send external notifications, or deploy a service.

## Ownership and boundaries

- `service-data.js`: a bounded partial availability view, keyed by actor, full-owner revision/sequence and date window. `readView` and `find` only read; they never request, notify or mutate the cache. `loadWindow` is an explicit asynchronous effect. It checks document mount generation, client session identity, latest query serial and matching owner revision/sequence before accepting results. Mismatched revisions require explicit full refresh; a partial packet never becomes full owner state.
- `calendar-controller.js`: initialization, date/view navigation, filter Apply/chip removal, duration change and refresh explicitly drive window loading. Renderers only read prepared results. A response rerenders with `preserveDraft`, without applying unconfirmed filters or discarding a newly edited date. Unloaded/error states are distinct from an empty confirmed result.
- Service calendars and booking options use `data.availability` and authoritative `getAvailability` results. The initial bootstrap window is 31 days; later weeks are queried explicitly. No service offer is rechecked using missing private config or a default demo lesson. Anonymous rendering uses server flags directly and creates no coach or slot identity.
- View rows group `(source,date,start,location)` and retain their explicit offered lessons. UI view IDs never go to the server. Book/move commands send the real source ID and chosen start/location/lesson; prices and ownership are authoritative on the server. Both calendars add actual minute starts, including 15-minute and off-grid times. Heat counts use distinct coaches.
- `remote-actions.js`: serializes student mutations, retains unresolved immutable operation receipts, and owns actor-bound undo tokens. This is transient operation/UI state; confirmed business facts stay in C's shared owner. Every mutation uses the existing awaited C operations. No role writes raw state or local service business data.
- Account drafts live in `account.js`; request/dialog intent in `workflows.js`; DOM references remain student-scoped. All subscriptions and the existing time-picker controller are disposed by the role control scope. Native date inputs remain native. No new navigation mode or shared control implementation is introduced.

Static/local mode retains the existing booking rules, storage keys and legacy persistence. New service effects are gated. Saved student preferences initialize supported booking filters once; an explicit public coach URL context still wins. Real directory text is escaped or inserted via DOM text APIs. The old age/language/style/specialty controls have no corresponding structured service qualification data; they are explicitly disabled in service mode instead of pretending to filter or inferring qualifications from biographies. No OJO rearrangement is implemented.

## Receipts, retry, conflict and lifecycle

One operation is captured synchronously before the first await. Later edits are separate input. Double submits cannot create another command while busy/unresolved.

- Confirmed `ok/committed:true/applied:true` updates the current view and retains any undo token. The last confirmed receipt, including its operation/key, remains inspectable in the private feature model.
- `committed:true/applied:false` blocks another mutation until explicit sync. It is displayed as committed but not synchronized, never as a failed booking to recreate.
- Network/timeout/HTTP5xx/protocol uncertainty retains the exact original operation. “Retry original request” calls C's `retryServiceOperation` with the same key/body/revision. A full refresh does not claim to resolve an ambiguous commit.
- A definite conflict/rejection keeps inputs and operation. Explicit refresh rebases full owner facts; no silent revision rewrite or automatic new-key replay occurs. A new submit is a deliberate user action after checking the retained draft.
- Commands have a mount epoch separate from actor/session identity. If a promise resolves after destroy/reinit, confirmed facts and undo survive, but the prior mount's DOM continuation cannot run. Both resolution orderings are regression-tested. Refresh rejection releases busy in `finally`.
- On live session/scope invalidation, old private panes become hidden/inert, dialogs close, and login/reload is available. Drafts and unresolved receipts are not treated as cancelled server operations. The shared client handles authentication; the role never downgrades to demo.

The common toolbar is outside tab panes, and retry/sync controls are mirrored inside open modals. Undo is available as a button and the existing keyboard shortcut, using the server token, never a whole-workspace snapshot. Failed undo keeps its token and explains the conflict. Existing server cancellation policy and advance-time rules remain authoritative.

## Booking and collaboration

The booking dialog supports create and attendee/note modification. Identity email is readonly in service mode; contact edits cannot change login identity or booking ownership. A saved contact name may fill the explicit attendee default. Health, guardian and long-term notes are never copied into booking or waitlist payloads.

Own booking cards expose ordinary reschedule and negotiation separately. Ordinary reschedule queries the same coach/date, then submits the selected real source/start/location/lesson through `modify-booking`; it leaves the original intact until confirmation. Changing query date invalidates old choices immediately. With the current backend query, the existing booking's occupied interval is not itself offered as an overlapping move target; other real offers remain usable, and special conditions can use negotiation. The role does not invent availability to work around this server boundary.

The request workspace uses create/message/propose/accept-with-version/extend/end commands and displays current proposal price, version, parties, expiry and event history. Expiry is projected/enforced by B; there is no fabricated expire endpoint. Proposed prices remain proposals until both parties agree; original bookings remain until atomic acceptance. No holds are created. Unsaved message drafts survive projection refresh and remain visible as unsent text when a request ends/expires.

Multi-coach proposals choose a real course, location and quote for each party, with common explicit date/time. Every party has its own command and displayed result. Partial failure stops the sequence; successful parties are not silently resent when the user refreshes and continues. In-flight receipts stay in the same operation lane. Already-sent changes are managed in each saved request, not disguised as an atomic batch.

Waitlists require explicit coach/date/start/end and optional location. Subscription/unsubscription are stored commands, not button text changes. The UI says that external delivery is not connected. Native time inputs support an explicit end-of-day `24:00` control; no cross-midnight rule is added.

## Private student profile command

`server/product/student-profile.mjs` owns validation/patch application and the self-only projection helper. The domain dispatcher routes `save-student-profile`; projection includes only the actor’s own `data.studentProfile`. The shared workspace preserves extra fields without a student-specific store schema.

Command envelope remains C/B's `{id,expectedRevision,type,payload}` with matching Idempotency-Key, authorization, CSRF, transaction, receipt and audit. Payload:

```
{ profileVersion: 0, patch: {
  contact?: {name?, phone?, preferredChannel?: ''|'sms'|'email'},
  participantKind?: ''|'adult'|'minor',
  skating?: {level?: ''|'beginner'|'basic'|'freestyle'|'competition',
             goal?: ''|'basics'|'jumps'|'spins'|'dance'|'competition', longTermNote?},
  preferences?: {durationMinutes?: positiveInteger|null, rinkId?, coachId?, acceptOtherCoaches?: boolean|null},
  guardian?: {name?,phone?}, emergencyContact?: {name?,relationship?},
  safetyNote?, notifications?: {bookingReminder?,bookingChanges?,waitlist?,marketing?}
}}
```

All notification fields are booleans. Omitted sections/fields preserve existing values and unknown metadata. String `null`/empty explicitly clears to empty; duration and accept-other preferences can clear to null; notifications clear with false. Unknown incoming fields, auth identity fields and user/role assignments are rejected. Strings are bounded (notes 2000, phone 80, other text 200), duration is an integer 1..1440. New coach/rink preferences reference actual active entities; unchanged saved unavailable references remain explicit rather than silently erased. A chosen minor requires guardian name/phone, reflecting the current form; no age threshold is inferred.

The row is stored at private `studentProfiles[authenticatedActor.id]`, with incrementing version and server timestamp. No account name/email/role update, booking edit, notification or public sharing occurs. Invalid/stale patches rollback all workspace/receipt/audit changes. Audit contains command metadata, not health/contact prose. Only the owning student receives this row; anonymous, other students, coaches and admin projections do not receive the profile map or its sensitive contents. Sharing of health/guardian/long-term data remains an explicit future product decision.

Account inputs have stable identifiers and a separate dirty draft. Response reception rebases field-by-field; editing after submit or during destroy/reinit survives. Real empty profiles do not inherit Demo Student/example email/prechecked notification consent. Login email is readonly; password change uses C's real endpoint, with actual success requiring session reload. There is no contact-email verification feature or fake recovery email. No active terms version exists, so no consent record is manufactured. Account deletion remains visibly unavailable pending established-booking/data-retention rules; no data is deleted and no booking is cancelled by that button.

## Verification and remaining gates

`tests/product-student-profile.mjs` includes actual SQLite save/restart/idempotent replay without TCP and domain transaction/privacy/version/unknown-field checks. `product-student-async.mjs` uses injected ports for query ordering, pure reads, sequence invalidation, mutation uncertainty, mount epochs and retry. `product-student-ui.mjs` executes real B/C modules in jsdom with injected transport and the test memory store: this is not actual HTTP/cookie or browser evidence.

Original tests remain intact. Parent owns real HTTP/CSRF/cookie/concurrency and three-role isolated headless, keyboard/focus/geometry/BFCache acceptance. The role uses the shared runtime clock and binder; service projections remain authoritative for availability. No production timezone or new recurring/drag/OJO policy is selected here. External mail/SMS/payment/recovery and account deletion remain unavailable.
