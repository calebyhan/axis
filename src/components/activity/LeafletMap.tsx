"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { decodePolyline } from "@/lib/polyline";

const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
// OpenFreeMap and OpenStreetMap require visible credit on every map.
const MAP_ATTRIBUTION = [
  '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>',
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>',
].join(" ");

async function loadMapLibraries() {
  const [L, maplibre, plugin] = await Promise.all([
    import("leaflet"),
    import("maplibre-gl"),
    import("@maplibre/maplibre-gl-leaflet"),
  ]);
  maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
  return { L, maplibreGL: plugin.maplibreGL };
}

interface Props {
  polyline: string;
  className?: string;
  fitPadding?: number;
}

export function LeafletMap({
  polyline,
  className = "",
  fitPadding = 24,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Track map instance to clean up on unmount
  const mapRef = useRef<import("leaflet").Map | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let cancelled = false;

    loadMapLibraries().then(({ L, maplibreGL }) => {
      if (cancelled || !containerRef.current || mapRef.current) return;

      const points = decodePolyline(polyline);
      if (points.length < 2) return;

      const map = L.map(containerRef.current, {
        attributionControl: false,
        maxZoom: 19,
      });
      mapRef.current = map;

      L.control.attribution({ prefix: false }).addTo(map);
      maplibreGL({
        style: MAP_STYLE_URL,
        attributionControl: { customAttribution: MAP_ATTRIBUTION },
      }).addTo(map);

      // Read accent color from CSS custom property
      const accent =
        getComputedStyle(document.documentElement)
          .getPropertyValue("--accent")
          .trim() || "#3b82f6";

      const latlngs = points as [number, number][];
      const route = L.polyline(latlngs, {
        color: accent,
        weight: 3,
        opacity: 0.9,
        lineCap: "round",
        lineJoin: "round",
      });
      route.addTo(map);

      // Start marker
      L.circleMarker(latlngs[0], {
        radius: 5,
        color: accent,
        fillColor: "#000000",
        fillOpacity: 1,
        weight: 2,
      }).addTo(map);

      // End marker
      L.circleMarker(latlngs[latlngs.length - 1], {
        radius: 5,
        color: accent,
        fillColor: accent,
        fillOpacity: 1,
        weight: 2,
      }).addTo(map);

      map.fitBounds(route.getBounds(), { padding: [fitPadding, fitPadding] });

      // Leaflet can mis-measure maps that mount into animated or freshly opened containers.
      requestAnimationFrame(() => {
        map.invalidateSize();
        map.fitBounds(route.getBounds(), { padding: [fitPadding, fitPadding] });
      });
    }).catch((error) => console.error("[map] Could not load the route map", error));

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [fitPadding, polyline]);

  return <div ref={containerRef} className={`w-full h-full ${className}`} />;
}
