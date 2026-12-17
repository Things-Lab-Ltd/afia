// Nigeria's 36 states and the FCT, each with its capital (or main city) as [lat, lng].
// The capital is only used to guess a shop's state from its map pin; the seller confirms it.
const STATES = {
  Abia: [5.525, 7.4943],
  Adamawa: [9.2035, 12.4954],
  "Akwa Ibom": [5.0377, 7.9128],
  Anambra: [6.212, 7.0741],
  Bauchi: [10.3158, 9.8442],
  Bayelsa: [4.9267, 6.2676],
  Benue: [7.7322, 8.5391],
  Borno: [11.8311, 13.151],
  "Cross River": [4.9757, 8.3417],
  Delta: [6.198, 6.7319],
  Ebonyi: [6.3249, 8.1137],
  Edo: [6.335, 5.6037],
  Ekiti: [7.621, 5.221],
  Enugu: [6.4413, 7.4988],
  FCT: [9.0765, 7.3986],
  Gombe: [10.2897, 11.1673],
  Imo: [5.484, 7.0351],
  Jigawa: [11.7562, 9.3389],
  Kaduna: [10.5105, 7.4165],
  Kano: [12.0022, 8.592],
  Katsina: [12.9908, 7.6018],
  Kebbi: [12.4539, 4.1975],
  Kogi: [7.7969, 6.7406],
  Kwara: [8.4966, 4.5421],
  Lagos: [6.5244, 3.3792],
  Nasarawa: [8.4939, 8.5153],
  Niger: [9.6139, 6.5569],
  Ogun: [7.1475, 3.3619],
  Ondo: [7.2571, 5.2058],
  Osun: [7.7827, 4.5418],
  Oyo: [7.3775, 3.947],
  Plateau: [9.8965, 8.8583],
  Rivers: [4.8156, 7.0498],
  Sokoto: [13.0059, 5.2476],
  Taraba: [8.8937, 11.3596],
  Yobe: [11.747, 11.9608],
  Zamfara: [12.1628, 6.6614],
};

const STATE_NAMES = Object.keys(STATES);

// The state whose capital is closest to the point. A guess: near a border it can be the neighbour.
const guessState = (lat, lng) => {
  let best = null;
  let bestD = Infinity;
  for (const [name, [cLat, cLng]] of Object.entries(STATES)) {
    const d = (cLat - lat) ** 2 + ((cLng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
};

module.exports = { STATES, STATE_NAMES, guessState };
