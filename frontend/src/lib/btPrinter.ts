// Prints to a Bluetooth (BLE) thermal printer from the browser (Chrome on Android). The phone asks
// the person to pick the printer the first time; the connection is reused while the app is open.
// Classic-Bluetooth-only printers can't be reached from a web page.

// Write services used by common 58mm printers (Xprinter, GOOJPRT, MTP-II and their clones).
const SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
];

// Minimal Web Bluetooth types (not in TypeScript's DOM types).
type Characteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
};
type Service = { getCharacteristics: () => Promise<Characteristic[]> };
type Server = { connected: boolean; connect: () => Promise<Server>; getPrimaryServices: () => Promise<Service[]> };
type Device = { name?: string; gatt?: Server };
type BluetoothApi = { requestDevice: (opts: { filters?: unknown[]; acceptAllDevices?: boolean; optionalServices: string[] }) => Promise<Device> };

const bluetooth = () => (typeof navigator !== "undefined" ? (navigator as unknown as { bluetooth?: BluetoothApi }).bluetooth : undefined);

export const bluetoothPrintingSupported = () => Boolean(bluetooth());

let device: Device | null = null;
let writer: Characteristic | null = null;

const findWriter = async (server: Server) => {
  for (const service of await server.getPrimaryServices()) {
    for (const c of await service.getCharacteristics()) {
      if (c.properties.writeWithoutResponse || c.properties.write) return c;
    }
  }
  throw new Error("That device doesn't look like a printer");
};

const connect = async (pickNew: boolean) => {
  const api = bluetooth();
  if (!api) throw new Error("This browser can't use Bluetooth printers. Use Chrome on Android.");
  if (pickNew || !device) {
    device = await api.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
    writer = null;
  }
  const server = device.gatt!.connected ? device.gatt! : await device.gatt!.connect();
  writer ??= await findWriter(server);
  return writer;
};

export async function printBytes(bytes: Uint8Array, { pickNew = false } = {}) {
  let c: Characteristic;
  try {
    c = await connect(pickNew);
  } catch (err) {
    device = null;
    writer = null;
    throw err;
  }
  // Small chunks: many cheap printers drop anything over ~180 bytes per write.
  const CHUNK = 180;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const part = bytes.slice(i, i + CHUNK);
    if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) {
      await c.writeValueWithoutResponse(part);
      await new Promise((r) => setTimeout(r, 20));
    } else {
      await c.writeValue(part);
    }
  }
  return device?.name ?? "printer";
}
