// Nigeria's 36 states and the FCT, each with its capital (or main city) as [lng, lat], the order
// MapLibre uses. Same list as the backend's utils/states.js.
export const STATES: Record<string, [number, number]> = {
  Abia: [7.4943, 5.525],
  Adamawa: [12.4954, 9.2035],
  "Akwa Ibom": [7.9128, 5.0377],
  Anambra: [7.0741, 6.212],
  Bauchi: [9.8442, 10.3158],
  Bayelsa: [6.2676, 4.9267],
  Benue: [8.5391, 7.7322],
  Borno: [13.151, 11.8311],
  "Cross River": [8.3417, 4.9757],
  Delta: [6.7319, 6.198],
  Ebonyi: [8.1137, 6.3249],
  Edo: [5.6037, 6.335],
  Ekiti: [5.221, 7.621],
  Enugu: [7.4988, 6.4413],
  FCT: [7.3986, 9.0765],
  Gombe: [11.1673, 10.2897],
  Imo: [7.0351, 5.484],
  Jigawa: [9.3389, 11.7562],
  Kaduna: [7.4165, 10.5105],
  Kano: [8.592, 12.0022],
  Katsina: [7.6018, 12.9908],
  Kebbi: [4.1975, 12.4539],
  Kogi: [6.7406, 7.7969],
  Kwara: [4.5421, 8.4966],
  Lagos: [3.3792, 6.5244],
  Nasarawa: [8.5153, 8.4939],
  Niger: [6.5569, 9.6139],
  Ogun: [3.3619, 7.1475],
  Ondo: [5.2058, 7.2571],
  Osun: [4.5418, 7.7827],
  Oyo: [3.947, 7.3775],
  Plateau: [8.8583, 9.8965],
  Rivers: [7.0498, 4.8156],
  Sokoto: [5.2476, 13.0059],
  Taraba: [11.3596, 8.8937],
  Yobe: [11.9608, 11.747],
  Zamfara: [6.6614, 12.1628],
};

export const STATE_NAMES = Object.keys(STATES);

// How a state is written after a place: "Wuse, Abuja", "Ikeja, Lagos".
export const stateLabel = (state: string | null | undefined) => (state === "FCT" ? "Abuja" : state ?? null);

// The state whose capital is closest to a pin. Only a guess near borders; the seller confirms it.
export function guessState(lat: number, lng: number) {
  let best = STATE_NAMES[0];
  let bestD = Infinity;
  for (const [name, [cLng, cLat]] of Object.entries(STATES)) {
    const d = (cLat - lat) ** 2 + ((cLng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}
