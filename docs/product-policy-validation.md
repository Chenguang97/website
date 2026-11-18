# Cancellation override types and published block reason

Cancellation overrides share js/domain/booking-policy.mjs:

- parseCancellationLeadMinutes(value) returns a finite nonnegative number or null for invalid input. Numbers and nonempty numeric strings are accepted, including actual zero, string zero and fractional legacy minutes. No rounding or new upper bound is applied.
- isValidCancellationLeadMinutes(value) uses that parser for new profile validation.
- resolveCancellationLeadMinutes(value) uses the parsed value or the existing default 24 * 60 minutes. Missing/null/bool/blank/array/object/nonfinite/negative values are not zero overrides.

Pure eligibility, core saved-profile binding and server cutoff use this shared implementation. T's explicit instant resolver, product clock, exact inclusive cutoff and millisecond behavior remain intact. Runtime resolution does not rewrite stored raw profile fields or bookings.

Profile updates explicitly introducing or changing to invalid cancellation data return422 atomically. An existing identical invalid legacy value may round-trip for an unrelated profile edit; omission also preserves it. Equality is value/type aware and does not confuse null with NaN or different container values. Invalid legacy data continues to resolve to24h; null does not mean clearing or a zero policy.

publish-availability.payload.blockedExceptions[] additionally accepts optional reason: a string of at most2000 UTF-16 code units, including empty string. Nonstring or oversized input returns422 without partial publication. Omitting it keeps an existing same-ID reason. Same-ID note and unknown fields remain preserved. This transports the existing local block explanation/label, not a new scheduling rule.

The current coach service-payload adapter includes reason when publishing. Selective owner acknowledgement counts only sent or unchanged saved values; unsent reason edits remain local. Actual HTTP/headless validation remains distinct from pure/dispatch tests.
