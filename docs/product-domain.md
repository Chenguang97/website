# Product business service

This implements server-owned business commands, projections and preview/query rules on the synchronous transactional store. The current three-role product composes `createProductServer({databasePath,businessHandler:createProductApi({timeZone:'America/Phoenix'})})`; authentication, HTTP/Origin/CSRF and SQLite remain separate foundation responsibilities. No demo fallback, external mail/notification, paid route or billing call occurs in the business service.

The implementation lives in `server/product/`: `domain-service` is the atomic command owner; `product-api` is the injected HTTP adapter; `projections` is the privacy boundary; booking/request/coach/management/import modules own distinct business rules. `schedule-authority` supplies explicit server snapshots to existing pure domain functions, with no frontend/core/DOM imports. The shared scheduling algorithm is not copied. Time/date/JSON validation and independent rink authorization have small dedicated helpers.

## Integration and validation boundaries

- Node24 runtime as foundation contract. `WEBSITE_TIME_ZONE` or explicit API option selects product timezone; default America/Phoenix. No process-global TZ mutation. Ambiguous/missing DST instants reject, 24:00 is next civil midnight, dates remain date-only labels.
- Factory `createDomainService({store,timeZone,idFactory})` additionally exposes `availability(user,input,now)` for authoritative student queries. Fresh actor is re-read inside every protected transaction. Store methods and parsed req.productBody are consumed exactly; the handler never re-reads the body stream.
- Canonical source of data is the current server aggregate. Mutation -> revision CAS -> actor receipt -> audit is one transaction. Same actor/key/body replays original response including original revision; changed key contents409. Latest workspace required for every write, so unrelated concurrent writes may require a refresh in this initial aggregate model.
- Undo stores bounded30 actor-scoped row differences, not client snapshots. Undo checks current rows still match the committed after-state, actor authority unchanged, future time and current conflicts/rules. Failure retains the token and facts. Supply recovery comes from booking.consumedAvailabilitySlots independent of undo depth. Changed permissions/closure may prohibit restoring a cancelled booking; it never overwrites a later valid booking.
- Tests distinguish in-memory transaction fixtures, actual SQLite/domain and actual HTTP/listener dispatch. Default transport, permission failures and independent headless evidence must be recorded; a mock or no-socket pass is not real HTTP/browser acceptance.
- Backend legacy import and browser consumers directly use the canonical pure `js/domain/schedule-codec.mjs`; no core re-export, duplicate field table or runtime shim remains.
- Synthetic seed data must explicitly contain rinkPermissions approved rows; neither existing profile.servedRinks nor registration grants access. This is a deliberate no-implicit-permission authority boundary. Admin must separately approve each real coach/rink combination.
- Initial aggregate commits serialize the workspace and use SQLite BEGIN IMMEDIATE. HTTP request size is bounded at the HTTP boundary (currently2MiB); oversized publication fails honestly without changing draft/server facts. No chunked whole-workspace overwrite workaround is supplied. This is a local product foundation, not a scaling/deployment guarantee.

## Exact behavior

Cancellation uses saved profile.cancellationLeadMinutes when finite>=0, otherwise domain default1440min. Exact cutoff accepted; +1ms rejected, same for student/coach. Ordinary booking takes saved lesson price, duration and real actor identity and enforces >=120min (previous UI promise lacked command enforcement). Ordinary modification preserves historical price for unchanged lesson. Negotiation accepts validated explicit prices as versioned offers, resets old acceptances on each counter-proposal, and books exactly the jointly accepted version/price atomically; no hold is created. Expiry is min(now+3days, product-zone lesson start). Original booking remains unchanged until agreement.

New physical teaching supply and bookings require independent approved coach-rink permission. Suspension/removal/closure does not cancel, reprice or move an existing lesson, and does not affect other granted rinks. Zoom has no physical route or rink grant. The existing pure kernel carries physical context across Zoom, reserves continuous real trips outside class/prep/rest, shares prep/class-gap by max, and accepts only complete already-reserved dedicated preparation as past evidence. Preview is read-only; publication revalidates latest facts and cannot accept client booked rows.

Anonymous bootstrap has only bounded3h availability/status, no identifiable appointments or profiles. Student DTO includes public valid catalogs, safe open facts, opaque foreign busy IDs and only own booking/request data. Coach DTO includes own facts; admin management projections omit auth hashes/tokens and server undo history. Errors do not leak foreign booking IDs to students. Bootstrap student/anonymous offers are checked by the same authoritative query as /api/availability. Student bootstrap has an explicit initial31day window; query later windows as needed. Offer-view open rows carry sourceSlotId and offeredLessonIds; book with the real sourceSlotId and selected start, not the virtual view ID.

Registration/approval with no profile returns a derived private shell from the real account name/coachId, with empty photo/catalog/locations/rate. GET never saves it; no Maya/demo records are invented. Valid save-profile is required before public offers. Coach and explicit admin profile commands preserve existing unknown fields and booked prices. Editable travelsToOtherRinks is typed boolean; safe site assets photos are accepted. Same-ID blocked update retains reason/unknown metadata.

Legacy import uses shared decodeSchedule for old arrays, compact v2 envelope or JSON string; object source also supported. Default dryrun leaves business data unchanged. Admin explicit coach mapping is mandatory, student mapping is per record to real student account; absent mapping is unclaimed even if contact email matches registration. Unknown row/profile/planning data remains; unknown envelope extras are quarantined in server-only legacyImports and can never grant role/rink authority. Existing-data collisions reject instead of clearing. Unclaimed records cannot be claimed by email registration; there is no automatic post-import reassignment command.

## API and payload contract

The wire contract below and the named detailed sections describe implemented commands; role controllers submit through the shared owner-aware service operations.

## Product business API v1


Exports: `createDomainService({store,timeZone='America/Phoenix',idFactory?})` returns synchronous `bootstrap(user,now)`, `publicCoach(coachId)`, `preview(user,input,now)`, `execute(user,command,now)`; `createProductApi({timeZone?,idFactory?}={})` returns async businessHandler({req,res,url,user,session,store,now}). No dependency on the HTTP/auth factory; HTTP passes parsed authenticated actor and store. Service re-reads actor from store on commands; no client role authority.

HTTP GET /api/bootstrap => {service:true,user,revision,data,capabilities}; GET /api/coaches/:id/public => {service:true,profile}; POST /api/schedule/preview => {ok:true,revision,basis,config,days}; POST /api/commands requires Idempotency-Key===body.id and body {id,expectedRevision,type,payload}. Success {ok:true,revision,result,data}; failure {ok:false,code,message,details?} with actual status. Error details never raw workspace. Idempotent replay same canonical command returns same original response; changed command key409. Stale workspace409. Auth/CSRF/Origin/body limits by A HTTP; B also checks auth/role/ownership. B never trusts actor/userId/price/student contact ownership in command body.

Payloads (JSON objects; unsupported security/control fields rejected; arbitrary unknown stored fields retained):
- publish-availability {coachId?,openSlots:[{id?,date,start,end,location,note?}],config?,planning?:{locks?,blocks?,templates?,dateOverrides?},blockedExceptions?}. Replaces ONLY coach's future unbooked supply; accepted booking/cancelled history always server-owned, no booked rows accepted. IDs not allowed to collide with foreign/booking facts. Partial planning keys retain other keys. Validate full latest scheduling with shared pure Zoom/review kernel; rules changes never rewrite bookings. Use preview then publish explicit candidate; no automatic optimize-on-book locations.
- save-profile {coachId?,profile:{...public editable profile fields}}. Merge with existing unknown fields; validate lessonOptions, prices, servedRinks. Existing lesson snapshots never repriced. No permission fields accepted.
- book {slotId,lessonId,location?,start?,attendeeName?,note?}. Slot authoritative; selected lesson saved price/duration, student identity actor. start optional inside covered availability; 120min advance exact boundary (server consistency enforcement; previous ordinary command did not enforce this UI promise). No spoofable studentId/email/price.
- cancel-booking {bookingId}; modify-booking {bookingId,slotId?,lessonId?,location?,start?,attendeeName?,note?}. Students only own, coach own coach records; no admin blanket cancel. Time changes require normal open/policy checks; outside-open negotiation via request. Contact-only edit preserves email. Default24h cancel cutoff (profile cancellationLeadMinutes if configured); exact cutoff accepted.
- undo-booking {token}; result from book/cancel/modify includes undoToken. Actor scoped, last30 tokens, record/version preconditions and conflict revalidation. Cannot overwrite other records or restore into occupied/unavailable time.
- create-request {coachId,bookingId?,proposal:{date,start,end,location,lessonId?,price?},message?}; message-request {requestId,message}; propose-request {requestId,proposal}; accept-request {requestId,proposalVersion}; end-request {requestId}; extend-request {requestId}. Actor must be student party/own coach; original booking retained until atomic agreement. Ordinary book uses saved lesson price only. Negotiated proposal price may be explicitly offered by either party: validated finite nonnegative at most two decimal places, bound to the new proposalVersion; changing proposal invalidates previous acceptance. Agreement uses exactly the jointly accepted proposal price, never reprices unilaterally. Proposal duration is the valid offered interval; lesson identity/name uses saved catalog or original historical lesson. Three-day expiry capped lesson start; no hold, conflict at acceptance. Negotiating messages/versions persist. Expiry projected immediately, commands enforce it. No fake external notification.
- create-unavailable {coachId?,date,start,end,note?}; delete-unavailable {id}. Reject overlap existing active bookings; protects against subsequent reservations.
- admin-update-user {userId,changes:{name?,status?,role?,coachId?}}; admin-update-rink {rink:{id?,name,address?,active?,closures?:[{date,start,end}]}}; admin-import-sessions {sessions:[{id?,rinkId,date,start,end,...supported display fields}]}. No deleting established bookings, no privilege self-demotion/last-active-admin removal. Foreign user ownership cannot be reassigned silently.
- waitlist-subscribe {coachId,date,start,end,location?}; waitlist-unsubscribe {id}. Stored subscriber identity actor; no external notification capability.
- legacy-import {dryRun?:true,source:{coachProfiles?,slots?,scheduling?,blockedExceptions?,bookingRequests?,rinks?,freestyleSessions?},coachMapping?:{legacyCoachId:approvedCoachId},studentMapping?:{legacyBookingOrRequestId:existingStudentUserId}}. Admin only; defaultdryRun; explicit coach mapping required for each source coach; explicit per-record student mapping or mark unclaimed. Never claim via email. Append-only collision validation; unknown row/profile/planning fields retained, no clearing current state. Dryrun returns validation counts/issues and makes no workspace write (receipt/audit may commit).

Data DTO shape remains canonical `{schemaVersion,coachProfiles,slots,scheduling,blockedExceptions,bookingRequests,rinks,freestyleSessions,...}` with allowlisted fields, not a global raw JSON. Coach only own profile/schedule/requests; students public profiles/safe open + opaque busy rows and own full bookings/requests; anonymous only3h availability/status (no identifiable appointments). Admin receives management userDTOs plus permitted operational data. Unknown private data never crosses anonymous/student allowlists. Own student schedule excludes other students' identity/contact/note/consumedAvailability/prices. Server-only undo/audit/ownership metadata omitted.

Capabilities explicitly report notifications/email/maps/backend billing integrations not configured. Timezone explicit runtime config, defaultPhoenix seed. Ambiguous/nonexistent DST wall times reject rather than guess. No production demo injection or localStorage import. Tests separately identify memory fixtures, actual SQLite and authenticated HTTP/dispatch; real browser and transport acceptance require their own evidence.


New account private coach bootstrap: if no stored profile, returns derived non-demo shell under coachProfiles[actualCoachId] (actual account name, empty photo/rate/servedRinks/lessonOptions and editable text/arrays). GET never persists it. Pending/approved coaches can complete save-profile; student/public profile and supply DTO omit coaches lacking a valid saved catalog/location profile. configFor/book fail until configured. No invented paid lesson/default Maya/demo seed.

## Additional confirmed admin capabilities (not global user status)

`admin-set-rink-permission {coachId,rinkId,status:'approved'|'suspended'|'removed'}` persists independent rinkPermissions records {id,coachId,rinkId,status,updatedAt,updatedBy}, audit same transaction. No permission row means no authorization. No new coach/rink auto-grant. Zoom has no physical rink permission requirement; Any served rink requires at least one granted served rink; chosen concrete book location is checked. New physical publish/book, anonymous and student availability only use valid granted active rinks. Pausing/removing a permission leaves every established booking intact and other rinks unaffected. Admin bootstrap receives all records, coach own records, student/public only approved location names in public profiles (no approver identity). Synthetic seeds MUST explicitly include grants.

`admin-save-coach-profile {coachId,profile}` uses validated same profile save operation for specified real coach, requires admin, creates audit under this command name, may manage photo/catalog/price. Booked prices remain unchanged. Admin cannot self-assign a coach identity via ordinary save-profile. Profile payload may round-trip unchanged pre-existing unknown fields; unsupported new/changed fields rejected while existing unknown values remain stored.

Authoritative student query: GET `/api/availability?coachId=...&date=YYYY-MM-DD&lessonId=...&location=...` (or start/end inclusive max31days, duration optional). Student auth only. Returns `{ok:true,revision,slots:[{id:sourceSlotId,coachId,date,start,end,location,lessonId,lessonName,duration,price}]}`. Send returned start in ordinary book payload if different from source start. It checks current actor,120min lead, cross-student bookings, physical rink permission/closure, full covered supply and same pure Zoom/travel/prep/rest kernel; no write. Explicit source-minute start is retained; extra candidates use original15min query grid. Bootstrap open rows are sanitized supply facts, not a guarantee a selected duration is feasible; use this query for offered starts.

Legacy source now accepts JSON string, old object-array or original `{version:2,slots:compactRows,scheduling,...}` envelope AND documented object source. Uses the single pure `js/domain/schedule-codec.mjs` export decodeSchedule. Unknown envelope extras are retained in server-only legacyImports[].envelopeExtras, not merged into permission/auth authority. Rink grants from untrusted source never applied; admin must explicitly approve through named command. Corrupt compact rows/unknown version clearly reject. No duplicate field table/second codec. The actual deployed module is shared directly; it imports no core/runtime/storage dependency.

Confirmed profile compatibility: editable `travelsToOtherRinks` is boolean. photoUrl accepts http(s), PNG/JPEG/WebP data or safe `/assets/...` / `assets/...` relative path; rejects protocol-relative/javascript/path traversal. Same-ID blockedExceptions updates merge existing reason/unknown fields. Ordinary profile updates may preserve but not arbitrarily modify unknown pre-existing fields. Student failed-command details retain typed reason/requiredMinutes but remove foreign booking identifiers.


## Final bootstrap consistency / new-coach identity clarification

Profile full candidates may include `id` and/or `coachId` only when strictly equal to the authenticated/explicit-admin outer coachId; these fields never grant authority. Wrong identity403. New real private shell includes both identities. Pending→approve→complete full shell→first save tested without any existing DB profile or GET write.

Anonymous `data.availability` remains strictly `[{date,start,end,hasOpenSlot}]` within3h, no teacher/slot/lesson identity. It now runs the same current-rule query as ordinary booking (including120min lead), deducting unavailable, closed rink/permission, required rest, continuous real travel and Zoom prep. It is not a raw supply flag.

Student bootstrap has `data.availabilityWindow:{start:today,end:today+30days}` and detailed `data.availability` containing executable offers from the same GET query. `data.slots` includes own bookings, opaque foreign busy facts, and unique offer-view open rows `{id:'offer-...',sourceSlotId:<real open id>,coachId,date,start,end,location,availabilityLocation,booked:false,offeredLessonIds:[...]}`. These view IDs are not persisted source IDs. **Student book must send `slotId: row.sourceSlotId` and selected `start/location/lessonId`**, not its virtual view id. GET `/api/availability` offer rows keep id=real source id and also include sourceSlotId for a uniform client reference. Request any later calendar date/window through that API (max31days); bootstrap does not silently return demo beyond its explicit initial window. Coach/admin continue to receive canonical own/management facts and no virtual edit IDs.

The student role consumes data.availability / offeredLessonIds for offers and uses sourceSlotId for book. No frontend-invented teacher ID is added to anonymous flags. Query caches per-day source slices and per-coach config within one read operation; no query creates revision or DB writes.

## Coach draft preview responsibility

Frontend coach Generate retains the existing shared pure kernel on its unsaved draft after service refresh/rebase. This is not server approval. `/api/schedule/preview` is only a read-only published-workspace-plus-config calculation; no draft payload or raw optimization input is returned. Save revalidates latest server facts with the same kernel and expectedRevision. Do not send all-workspace input/bookings through this API. Imported owner profile DTO normalizes real authenticated identity; durable import mapping/source identity traces remain private.

## Existing booking identity and contact snapshots

Only a new ordinary book derives studentUserId/email from the authenticated student. Existing modify-booking preserves original studentUserId exactly, including null or missing unclaimed values, original email and all unknown contact fields. Only explicitly supplied attendeeName/note are edited. Moving an unchanged historical lesson retains its original occupied duration, name and price after a catalog edit. Client owner/email assignment fields are rejected. A coach moving unclaimed legacy data never implicitly claims it.


## Freestyle admission boundary correctness (6e4ca0f follow-up)

The existing admin/student promise is enforced on the server: each physical
lesson must fit completely inside one active same-rink/date session. Adjacent
windows never combine; overlapping windows can each match independently. Zoom
needs no rink admission. The pure `freestyle-sessions.mjs` kernel provides
containment and non-merged intersection fragments. Actual query candidates and
book/modify/agreement/undo restoration use the same `bookingAllowed` authority.
Missing sessions are unavailable, with `freestyle-session` 409 on attempted
writes; there is no synthetic session fallback. Existing explicit supply is
not rewritten when admission changes, and existing confirmed appointments are
never moved, cancelled or repriced. Publishing broad supply remains allowed;
authoritative student offers intersect it with current admission windows.
Remote scheduling preview is still a published-snapshot scheduling preview,
not a booking approval, and its basis includes current session/rink facts.

Each detailed per-lesson offer and student's own booked DTO adds
`matchingSessions:[{sessionId,name,start,end,rinkId,ticketPrice}]`,
`iceTicketRequired` (false for Zoom), and `iceTicketIncluded:false`.
An unknown ticket price is null. `price`/`lessonPrice` remains the lesson fee;
no ticket purchase, automatic session selection or private-lesson capacity is
implied. Empty current matches on an existing offline booking do not cancel it.
The common session catalogue DTO remains unchanged. The grouped canonical open
slot view can cover different lesson lengths; use the per-lesson offer list for
session matches. Anonymous bootstrap still exposes no session or coach identity.

`admin-import-sessions` keeps its existing upsert payload, accepts boolean
`active`, and reports `existingBookingsPreserved:true`,
`affectedBookingCount`/`affectedBookingIds` for confirmed bookings that lose their
last matching admission after this update. It does not delete booking facts.
There is no newly invented delete/purchase/capacity API; if a session fact is
absent/deleted upstream, new admissions fail while existing bookings remain.

Tests use explicit bounded synthetic admission records, independent of supply.
The shared fixture declares Jan1/6/7/8 2035 08:00–20:00 at A/B plus Jan9 A
12:00–13:00 for the existing student negotiation scenario. No production data,
static browser rules, existing business assertions or frozen fixtures change.
`product-domain-freestyle.mjs` uses actual temporary SQLite and API dispatch,
not TCP/auth/browser verification. Parent verifies the real HTTP/headless path.

## Publishing potential supply versus accepting a class

Publication validates actual appointments and occupancies, rather than converting
every open wire row into a simultaneously booked lesson. Adjacent15minute rows
can represent one continuous source; a gap setting is between actual lessons,
not between serialization fragments. The server retains each source row and
never joins different places or fills missing minutes. New classes still pass
`bookingAllowed` in query/book/modify/agreement/undo, including Freestyle, actual
gap, continuous physical travel, online preparation and lunch constraints.

`publication-validation.mjs` reuses `planBookingConnections` for real appointments
and physical location commitments, `inspectExistingPreparation` for dedicated
Zoom preparation provenance, and `getTravelRequirement` for reserved commute
length. It checks source/occupancy geometry separately. Open locks carry
location boundary commitments, not fictional class durations; distinct-place
locks require a valid route. Explicit retained lunch/rest blocks are not counted
again when their exact interval also appears in policy. Static preview semantics
and all pure algorithms remain unchanged.

The optional `openSlots[].planningSource` field accepts only `generated` or
`manual`; absent fields remain compatible. It is metadata, never authorization
or booking approval. Same-ID existing unknown fields and omitted provenance are
retained. Invalid supplied provenance rejects the entire transaction with422.

## Effective dated lunch policy

Server `configForDay` applies existing pure `daySchedulingConfig` precedence to
one coach/date, then validates the resolved config without normalizing an
invalid dated lunch into defaults. Query/candidate booking (also move, agreement,
undo), settlement, published-snapshot preview and publication share this
boundary. The saved global config is unchanged. A dated none/alternative can
replace global lunch for that date; a dated fixed lunch also applies when the
global mode is none. Actual existing reservation blocks remain occupied facts.

Publish accepts a lunch-policy only in its owner's `planning.dateOverrides`;
malformed or ambiguous duplicate per-date policies fail atomically. No general
patch/permission bypass or new recurrence semantics are added. Published failure
messages now include actual date and de-duplicated computed issue messages;
`schedule` code and full typed details remain available, without foreign booking
identity/contact data.

The original publication date set already includes future booked-only dates.
Global gap/preparation edits are revalidated there even with no incoming supply.
Completed prior dates remain untouched. On the current date, historical anchors
still constrain connections to future courses; newly applied policy diagnostics
between exclusively already-started historical lessons do not retroactively
block future supply. Preserved already-started supply is not treated as an edit.

## Explicit supply metadata inheritance

A new split supply ID can request `openSlots[].metadataSourceId` in
`publish-availability`. It refers only to a persisted original supply row at the
start of the atomic command: same coach/date/exact location, unbooked and not
Cancelled, still editable under the existing product clock, and containing the
new interval. It cannot reference a row just created in the same payload,
consumed history, someone else's supply, or a widened/moved interval. Bad types
are422, invalid/unavailable sources409 metadata-source; failure is atomic.

The source's stored unknown annotations, note, planningSource and legacy lesson
display snapshots are copied. Known student identity/contact, booking status,
cancellation, booking timestamps/version/request/history/consumption facts are
excluded. A same-ID destination's safe existing metadata takes precedence, and
validated supported request fields plus authoritative target geometry/owner/
booked:false take precedence over both. Client-supplied arbitrary unknown fields
remain rejected. Legacy calls omitting the field retain their same-ID behavior.

`metadataSourceId` is command-only: it is removed from canonical output, parent
inheritance and any old destination pointer. No permanent lineage graph or
permission is created. Same idempotency key replay returns the original result;
a new save normally uses canonical row IDs without an inheritance field. If a
new request explicitly references an already-replaced parent, it must refresh or
use a current existing source, rather than silently following old lineage.
Owner acknowledgement checks actual inherited values, not acceptance of a request.
Actual bookings still derive price/lesson from saved profiles and owner from
authenticated actor; inherited display snapshots grant no authority.

## Shared request expiry rule

Create-request uses pure calculateRequestExpiry; propose/extend pass ctx.time.instant to the existing pure request helpers instead of computing in machine timezone and then overwriting. Expiry remains min(now +72 elapsed hours, proposal lesson start in configured product zone). DST ambiguity/nonexistence rejects with existing422; version, negotiated price, acceptedBy/waitingFor and extend eligibility are unchanged. Tests run the actual SQLite service under three independent process timezones; no global TZ mutation or service clock policy change is introduced.
