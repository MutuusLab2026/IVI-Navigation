import routing from "../config/routing.json";

export type RouteStep = {
  maneuverType: string;
  maneuverModifier: string | null;
  distanceMeters: number;
  durationSeconds: number;
  roadName: string;
};

export type DrivingRoute = {
  distanceMeters: number;
  durationSeconds: number;
  // [lat, lng] pairs along the whole route, in driving order.
  path: google.maps.LatLngLiteral[];
  steps: RouteStep[];
};

type OsrmStep = {
  distance: number;
  duration: number;
  name: string;
  maneuver: { type: string; modifier?: string };
};

type OsrmResponse = {
  code: string;
  message?: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: { coordinates: Array<[number, number]> };
    legs: Array<{ steps: OsrmStep[] }>;
  }>;
};

// Driving route from an OSRM server (OpenStreetMap data), used because
// Google does not provide driving directions inside South Korea.
export async function fetchDrivingRoute(
  origin: google.maps.LatLngLiteral,
  destination: google.maps.LatLngLiteral,
  signal?: AbortSignal,
): Promise<DrivingRoute> {
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
  const url =
    `${routing.osrmBaseUrl}/route/v1/${routing.profile}/${coordinates}` +
    "?overview=full&geometries=geojson&steps=true";

  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`OSRM request failed: HTTP ${response.status}`);
  }

  const body = (await response.json()) as OsrmResponse;
  const route = body.routes?.[0];
  if (body.code !== "Ok" || !route) {
    throw new Error(`OSRM returned no route: ${body.code} ${body.message ?? ""}`.trim());
  }

  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    path: route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
    steps: route.legs.flatMap((leg) =>
      leg.steps.map((step) => ({
        maneuverType: step.maneuver.type,
        maneuverModifier: step.maneuver.modifier ?? null,
        distanceMeters: step.distance,
        durationSeconds: step.duration,
        roadName: step.name,
      })),
    ),
  };
}
