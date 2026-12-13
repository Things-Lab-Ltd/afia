// One reading of the phone's location, for clock in/out. Never watches or tracks.
// Resolves to {} when the person refuses or the phone can't tell, so clocking still works
// (the owner sees "no location").
export type Fix = { lat?: number; lng?: number; accuracyM?: number };

export const currentFix = (): Promise<Fix> =>
  new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve({});
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) }),
      () => resolve({}),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
    );
  });
