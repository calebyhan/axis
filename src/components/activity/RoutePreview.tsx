import { decodePolyline, polylineToSvgPath } from "@/lib/polyline";

const WIDTH = 400;
const HEIGHT = 220;

/** The route's shape alone. Drawing it here saves downloading the map until someone opens it. */
export function RoutePreview({ polyline }: { polyline: string }) {
  const path = polylineToSvgPath(decodePolyline(polyline), WIDTH, HEIGHT, 28);
  if (!path) return null;

  const [startX, startY] = path.slice(1, path.indexOf("L")).split(",");
  const [endX, endY] = path.slice(path.lastIndexOf("L") + 1).split(",");

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={startX} cy={startY} r="5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.5" />
      <circle cx={endX} cy={endY} r="5" fill="var(--accent)" />
    </svg>
  );
}
