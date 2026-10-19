import { setOptions } from "@googlemaps/js-api-loader";

// The Maps JS loader can only be configured once per page. Both the 2D map
// layer and the 3D driving layer call this; the first call wins.
let loaderConfigured = false;

export function configureGoogleMaps(apiKey: string, mapIds: Array<string | undefined>) {
  if (loaderConfigured) {
    return;
  }

  const ids = [...new Set(mapIds.filter((id): id is string => Boolean(id)))];
  setOptions({
    key: apiKey,
    v: "weekly",
    language: "ko",
    region: "KR",
    authReferrerPolicy: "origin",
    mapIds: ids.length ? ids : undefined,
  });
  loaderConfigured = true;
}

export const googleMapsApiKey = (): string | undefined =>
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || undefined;

export const googleMapId = (): string | undefined =>
  import.meta.env.VITE_GOOGLE_MAP_ID?.trim() || undefined;

// Optional separate Map ID for the 3D driving view (e.g. a style without road
// labels and POIs). Falls back to the regular Map ID.
export const googleMapId3d = (): string | undefined =>
  import.meta.env.VITE_GOOGLE_MAP_ID_3D?.trim() || googleMapId();
