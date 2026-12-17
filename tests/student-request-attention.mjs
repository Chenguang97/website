import assert from 'node:assert/strict';
import { coachSideActivityTime, markStudentRequestsSeen, summarizeStudentRequestAttention } from '../js/student/request-attention.mjs';

const now = Date.parse('2035-01-01T15:00:00Z');
const at = minutes => new Date(now - minutes * 60000).toISOString();
const expiresAt = new Date(now + 86400000).toISOString();
const request = (id, { status = 'negotiating', waitingFor = 'coach', events = [] } = {}) => ({ id, status, waitingFor, expiresAt, events });

const ownOnly = request('own', { events: [{ type: 'proposal-created', actorRole: 'student', at: at(30) }] });
const coachReplied = request('replied', { waitingFor: 'student', events: [{ type: 'proposal-created', actorRole: 'student', at: at(30) }, { type: 'message', actorRole: 'coach', at: at(10) }] });
const finished = request('done', { status: 'ended', events: [{ type: 'request-ended', actorRole: 'coach', at: at(5) }] });
const lapsed = { ...request('lapsed', { events: [{ type: 'message', actorRole: 'coach', at: at(50) }] }), expiresAt: at(1) };

assert.equal(coachSideActivityTime(coachReplied), Date.parse(at(10)));
assert.equal(coachSideActivityTime(ownOnly), 0, 'The student\'s own activity is never "unread"');

// Never viewed: every open negotiation counts; finished and lapsed ones do not.
let summary = summarizeStudentRequestAttention([ownOnly, coachReplied, finished, lapsed], {}, now);
assert.deepEqual(summary, { open: 2, awaitingStudent: 1, unread: 2 });

// Viewing clears the count and only keeps marks for open requests.
const seen = markStudentRequestsSeen([ownOnly, coachReplied, finished, lapsed], now);
assert.deepEqual(Object.keys(seen).sort(), ['own', 'replied']);
assert.equal(summarizeStudentRequestAttention([ownOnly, coachReplied, finished], seen, now).unread, 0);

// A later coach-side action (reply, new proposal, system event) makes it unread again; the student's own reply does not.
const coachAgain = { ...coachReplied, events: [...coachReplied.events, { type: 'proposal', actorRole: 'coach', at: at(1) }] };
const studentAgain = { ...ownOnly, events: [...ownOnly.events, { type: 'message', actorRole: 'student', at: at(1) }] };
summary = summarizeStudentRequestAttention([studentAgain, coachAgain], seen, now);
assert.deepEqual(summary, { open: 2, awaitingStudent: 1, unread: 1 });

// A new negotiation (not yet viewed) counts even without coach activity.
assert.equal(summarizeStudentRequestAttention([ownOnly, coachReplied, request('new')], seen, now).unread, 1);

// Once a counted negotiation finishes it leaves the badge.
assert.equal(summarizeStudentRequestAttention([{ ...coachAgain, status: 'agreed' }], seen, now).unread, 0);
console.log('Student request attention PASS: unviewed open negotiations and later coach-side activity count; viewing clears; own replies and finished requests never count.');
