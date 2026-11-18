const result = (status, data) => ({ status, data });

export async function estimateGoogleRoute(route, { mapsApiKey, fetchImpl }) {
  const response = await fetchImpl("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST", signal: AbortSignal.timeout(12_000),
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": mapsApiKey, "X-Goog-FieldMask": "routes.duration" },
    body: JSON.stringify(route),
  });
  if (!response.ok) return result(502, { error: "暂时无法获得可靠路线估算，请稍后重试或填写总通勤时间。" });
  const data = await response.json();
  const match = /^(\d+(?:\.\d+)?)s$/.exec(data.routes?.[0]?.duration || "");
  if (!match || Number(match[1]) <= 0) return result(422, { error: "未找到有效驾车路线，请核对冰场地址。" });
  return result(200, { drivingMinutes: Math.ceil(Number(match[1]) / 60), departureTime: route.departureTime, estimatedAt: new Date().toISOString(), source: "google" });
}
