// Distance in metres between two points on the earth.
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Where most of the places are: the point with the most others within `radius` metres, and those
// others. Ties go to the group closest to `near` (the buyer), if known. When no two places are
// close together, every place is returned, so the map shows them all.
export function densestGroup<T extends { lat: number; lng: number }>(points: T[], radius = 1500, near?: { lat: number; lng: number } | null): T[] {
  if (points.length <= 1) return points;
  let best: T[] = [];
  let bestDistance = Infinity;
  for (const centre of points) {
    const group = points.filter((p) => metresBetween(centre, p) <= radius);
    const distance = near ? metresBetween(centre, near) : 0;
    if (group.length > best.length || (group.length === best.length && distance < bestDistance)) {
      best = group;
      bestDistance = distance;
    }
  }
  return best.length > 1 ? best : points;
}
