// Scheduling historically compares case without trimming; transaction policy trims.
// Keep both explicit until a product decision reconciles stored malformed statuses.
export const isScheduledBooking = (item) => item.booked && String(item.status || "").toLowerCase() !== "cancelled";
export const isCancelledBooking = (slot) => String(slot?.status || "").trim().toLocaleLowerCase() === "cancelled";
export const isActiveBooking = (slot) => Boolean(slot?.booked) && !isCancelledBooking(slot);
