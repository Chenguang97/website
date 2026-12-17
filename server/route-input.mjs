// Origin filtering is a browser access restriction, not authentication.
export function allowsOrigin(headers) {
  if (!headers.origin) return true;
  try { return new URL(headers.origin).host === headers.host; }
  catch { return false; } // e.g. "null" from sandboxed or file:// documents
}
export async function readRouteInput(req) {
  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 4096) return { status: 413, data: { error: "请求内容过大。" } }; }
  try { return { input: JSON.parse(raw) }; }
  catch { return { status: 400, data: { error: "请求格式无效。" } }; }
}
export function parseRouteInput(input) {
  const address = (value) => typeof value === "string" && value.trim().length > 3 && value.length <= 300;
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const departure = new Date(input.departureTime);
  if (!address(input.from) || !address(input.to) || !Number.isFinite(departure.getTime()) || departure < new Date(Date.now() - 60_000)) return null;
  const waypoint = (value) => value.startsWith("place_id:") ? { placeId: value.slice(9).trim() } : { address: value.trim() };
  return { origin: waypoint(input.from), destination: waypoint(input.to), travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE", departureTime: departure.toISOString() };
}
