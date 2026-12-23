export async function deleteAxisCaches() {
  if (!("caches" in window)) return 0;

  const keys = await caches.keys();
  const axisKeys = keys.filter((key) => key.startsWith("axis-pwa-"));
  await Promise.all(axisKeys.map((key) => caches.delete(key)));
  navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_AXIS_CACHE" });
  return axisKeys.length;
}
