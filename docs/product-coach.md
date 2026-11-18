# Coach service UI

Coach role code consumes the shared service startup and named operations after the existing entry gate. It does not implement authentication, store business data in the transport cache, or modify the backend/core owner. Static demo keeps its original local publishers and storage format. No HTTP error falls back to local success.

## Calls and boundaries

| UI caller | Service operation | Boundary |
| --- | --- | --- |
| profile/save-controller.saveCoachProfile | saveCoachProfile(candidate.profile) | Existing native collection/validation/checkpoint, then synchronous shared payload/capture followed by awaited receipt. Do not rebuild the form on acknowledgement. |
| availability/actions.saveAvailabilityChanges | publishCoachAvailability(payload) | Existing safety check/confirmation, pure future transport projection, explicit Save only. Later draft edits remain owned by core. |
| bookings/details-actions.removeCoachBookingFromDetails | executeServiceCommand('cancel-booking', {bookingId}) | Local saved-policy hint plus server authority. No client actor/name authority. |
| bookings/service-commands.undoRemoteCoachBooking | executeServiceCommand('undo-booking', {token}) | Last confirmed actor token, retained on failure, never a global snapshot replacement. |
| bookings/request-actions | message/extend/end/propose/accept-request | Capture request id and proposal.version; preserve later reply/proposal inputs. Await typed receipts. |
| app focus/visibility and Refresh | refreshServiceState() | Explicit network lifecycle, owner rebase, then DOM-only projections. Service request-sync does not run local expiry/conflict writers. |
| Retry last operation | retryServiceOperation(receipt) | Keep immutable original command/id/revision/submission, including lost-response uncertainty. No replacement command while unresolved. |
| planner-actions.generateScheduleDraft | refreshServiceState(), then existing local scheduling binder/kernel | Current draft/settings are inputs. Generate and Apply do not publish. Save is revalidated by backend. |

No existing coach contact-edit, ordinary rebooking or create-request form exists in this baseline; this change does not invent one. Existing ordinary cancellation and all existing negotiation buttons are connected. Coach-created negotiation is not accepted by the current server contract.

## Publication payload

`availability/service-payload.js` projects full own future unbooked supply, not just visible-week or dirty rows. Keep stable IDs and send only B's accepted slot/block fields. Exclude booked/cancelled history, past and already-started rows; the server retains these facts. Resolve today/cutoff using the supplied product clock, without guessing timezone. Missing metadata is a visible error. A boundary may pass while a request travels; a server rejection preserves the draft for explicit refresh/review.

Send config separately; planning contains only locks/blocks/templates/dateOverrides. Preserve metadata and special optimization-basis/lunch-policy rows and undated template bounds. Do not send configs/fingerprints/suggestions as planning. Explicit empty arrays mean replacement/deletion. Blocked rows explicitly transmit both note and reason when present; neither substitutes for the other. The server merges existing slot/block unknown metadata by ID and keeps all established booking snapshots. Publication acknowledgement uses the integrated C owner fix, without role-level clearing of dirty/history.

Block dialog is still a local availability draft, with its existing one-or-twelve-week behavior; only explicit Save publishes it. There is no immediate create-unavailable substitution and no new recurring policy.

## UI state and lifecycle

`service-controller.js` owns only in-flight operation receipts, busy/retry presentation and explicit refresh lifecycle. Core owns drafts/history/confirmed facts; shared operations own capture/ack/rebase. A confirmed commit with a failed local ack displays synchronization pending and keeps the original operation; another click cannot allocate a replacement mutation. Refresh does not acknowledge an unsent draft.

An old mounted owner's response cannot execute its DOM callbacks. Teardown releases busy presentation and listeners; an unresolved receipt remains available for same-key confirmation after same-DOM rebuild. Actor/status changes require reload/login through C's identity transition result. Pending coach navigation is restricted to the profile pane; server authorization remains authoritative.

Profile response rendering preserves later native input, focus, photo and catalog changes. Explicit refresh can update a pristine form only when its last projected input signature still matches, otherwise retains inputs. Dynamic rink labels use DOM text and show actual grant state; new availability choices use active approved served rinks. Existing unavailable locations can still be displayed for editing/deletion and are checked by the server on publication.

The ordinary booking undo button is separate from local profile/availability undo. Keyboard undo still follows the active panel and does not intercept native input undo.

## IDs and parent browser checks

New IDs: coachServiceControls, coachServiceRefresh, coachServiceRetry, coachServiceMessage, coachServiceReload, coachRemoteUndo. The existing range/datepicker/week/worktime IDs are unchanged. coachWorkTimeDialog and bookingDetailsDialog now reference their visible titles.

Parent should use an isolated real server/DB/browser to verify actual files/canvas, delayed save with later edits, lost response + same-key retry, 409 preservation, reload persistence, cancellation/undo/negotiated price/version, pending approval then reload, explicit product timezone and 390px navigation/dialog geometry. Worker tests use actual role/client/owner/backend business code with test memory store/transport, not real HTTP/SQLite/browser evidence.

OJO large layouts, drag entry/exit/persistence/floating toolbar, one-time/recurring choice, temporary venue flow and infinite repeat policy remain pending. No deployment, real outbound notification, payment or map service is claimed.

The readonly profile identity name (`coachProfileName`) is projected by the profile renderer using the current effective profile, then actual session name if absent. It uses textContent, never a demo-name HTML placeholder. Explicit service refresh updates this readonly text even while later editable fields remain dirty and focused. Static demo retains its configured Maya identity when its legacy saved profile has no name.

Scheduling settings parsing owns a detached mutable JSON candidate. `readSchedulingSettings` clones the readonly travel-enriched owner projection before assigning form values; service `withTravelPresets` remains a readonly no-demo projection. Nested unknown JSON fields are copied, without thawing owner state or manufacturing routes.
