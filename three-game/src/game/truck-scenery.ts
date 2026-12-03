// Static American truck geometry shared by the overhead Canvas art, 3D stamps and cover.
// Parts are centered in local coordinates, with the front along negative y.
type TruckPart = readonly [x: number, y: number, z: number, w: number, h: number, d: number,
  color: string, shape?: 'truckTire' | 'drum'];
// The map applies this once before both visual and collision footprints are evaluated.
export const AMERICAN_TRUCK_SCALE = 1.4;

type TruckKind = 'delivery_truck' | 'pickup_truck' | 'dump_truck' | 'container_truck' | 'flatbed';

const FRAME = '#373d3b', TIRE = '#272a28', CHROME = '#bfc6c2', GLASS = '#36515b';
const AMBER = '#efbc65', TAIL = '#be4638';
const SIDES = [-1, 1];

function axle(y: number, track: number, radius: number, dual = false): TruckPart[] {
  const wheels: TruckPart[] = [];
  for (const side of SIDES) {
    if (dual) wheels.push([side * (track - 6.5), y, radius, 6, radius * 2, radius * 2, TIRE, 'truckTire']);
    wheels.push([side * track, y, radius, 6.6, radius * 2, radius * 2, TIRE, 'truckTire'],
      [side * (track + 3.5), y, radius, 1.1, radius * .95, radius * .95, CHROME, 'truckTire']);
  }
  return wheels;
}

function longNose(y: number, paint: string, roof: string, sleeper: boolean): TruckPart[] {
  const parts: TruckPart[] = [
    [0, y + 52, 13, 27, 8, 104, FRAME],
    ...axle(y + 22, 20, 10.5), ...axle(y + 75, 20, 10, true), ...axle(y + 95, 20, 10, true),
    [0, y + 1.5, 14, 45, 5, 3, CHROME],
    [0, y + 17, 25, 26, 16, 28, paint],
    [0, y + 18, 33, 23, 1.4, 27, roof],
    [0, y + 3, 25, 22, 16, 2.2, CHROME],
    [0, y + 1.8, 25, 18, 12, 1.2, FRAME],
    [0, y + 46, 32, 36, 29, 28, paint],
    [0, y + 46, 47, 35, 3, 27, roof],
    [0, y + 32, 39, 31, 10, 1.8, GLASS],
    [0, y + 34, 44, 32, 1.5, 4, GLASS],
    [0, y + 31, 40, 1.6, 10, 1.5, CHROME],
    [0, y + 96, 19, 22, 4, 17, FRAME],
  ];
  for (const height of [21, 25, 29]) parts.push([0, y + 1.1, height, 17, 1, 1, CHROME]);
  for (const side of SIDES) {
    parts.push([side * 17, y + 17, 19, 11, 9, 26, paint],
      [side * 17, y + 4.5, 20, 7, 4, 3, '#f4de9a'],
      [side * 18.3, y + 41, 39, 1.2, 9, 14, GLASS],
      [side * 21, y + 33, 37, 7, 3.5, 3.5, CHROME],
      [side * 20, y + 48, 18, 9, 4, 18, CHROME],
      [side * 16, y + 39, 49, 3, 1.4, 2.5, AMBER]);
    if (sleeper) parts.push([side * 19, y + 71, 16, 8, 8, 20, CHROME],
      [side * 20, y + 59, 35, 3.4, 35, 3.4, CHROME, 'drum'],
      [side * 20, y + 58, 53, 4, 3, 5, FRAME]);
  }
  if (sleeper) parts.push([0, y + 69, 35, 36, 35, 22, paint],
    [0, y + 69, 53, 34, 2.5, 20, roof], [0, y + 80, 43, 17, 6, 1.6, GLASS]);
  return parts;
}

function vanTrailer(container: boolean): TruckPart[] {
  const color = container ? '#93543b' : '#b9bcaf';
  const roof = container ? '#ac6950' : '#d5d4c5';
  const channel = container ? '#783d2e' : '#969d94';
  const frame = container ? '#493e36' : '#9da8a2';
  const parts: TruckPart[] = [
    ...axle(84, 19, 10, true), ...axle(104, 19, 10, true),
    [0, 48, 17, 41, 6, 149, FRAME],
    [0, 49, 40, 45, 43, 152, color],
    [0, 49, 62, 44, 2, 151, roof],
    [0, 125, 33, 46, 55, 3, frame],
    [0, 125.8, 21, 44, 5, 2, CHROME],
    [0, 127, 43, 43, 37, 1.8, color],
    [0, 128, 43, 1.2, 36, 1.3, channel],
    [0, 123, 9, 42, 4, 7, FRAME],
  ];
  for (const side of SIDES) {
    for (let y = -22; y <= 120; y += 7) {
      parts.push([side * 22.7, y, 41, 1.3, 38, 1.5, channel]);
      if (container) parts.push([side * 11, y, 63.4, 21, 1.2, 2.2, channel]);
    }
    parts.push([side * 22.6, 49, 59, 1.5, 3, 152, frame],
      [side * 22.7, 49, 21, 1.8, 4, 153, frame],
      [side * 15, -3, 9, 3.5, 17, 4, CHROME],
      [side * 15, -3, 1.5, 7, 3, 8, FRAME],
      [side * 7, 128.5, 42, 1.8, 31, 1.8, CHROME],
      [side * 9, 129.2, 32, 5, 1.5, 1.1, CHROME],
      [side * 17, 127.3, 19, 5, 3.5, 2, TAIL]);
    for (const y of [4, 43, 82, 116]) parts.push([side * 23.8, y, 21.5, 1.4, 2, 6, y === 116 ? TAIL : AMBER]);
  }
  return parts;
}

function pickup(): TruckPart[] {
  const paint = '#44748a', roof = '#6193a5';
  const parts: TruckPart[] = [
    ...axle(-36, 21, 10), ...axle(36, 21, 10),
    [0, 0, 12, 28, 8, 105, FRAME],
    [0, 0, 20, 42, 13, 106, paint],
    [0, -38, 28, 39, 6, 30, roof],
    [0, -6, 34, 38, 18, 37, paint],
    [0, -6, 44, 36, 2.8, 29, roof],
    [0, -23, 38, 32, 9, 2, GLASS],
    [0, -21, 43, 32, 1.3, 3.4, GLASS],
    [0, 12.5, 38, 31, 8, 2, GLASS],
    [0, 33, 28, 36, 2, 34, '#4d5958'],
    [0, 51, 30, 42, 9, 3.6, paint],
    [0, -54, 17, 46, 4, 4, CHROME],
    [0, -53, 24, 25, 7, 2, FRAME],
    [0, 54, 17, 44, 4, 4, CHROME],
  ];
  for (const side of SIDES) {
    parts.push([side * 20, 32, 32, 4, 9, 40, paint],
      [side * 19.3, -6, 37, 1.2, 7, 28, GLASS],
      [side * 20, -7, 36, 1.5, 12, 2.3, paint],
      [side * 23.4, -21, 34, 5.3, 3, 4, FRAME],
      [side * 21.1, -7, 16, 5.2, 3, 38, FRAME],
      [side * 16.5, -53.5, 26, 7.5, 4, 3, '#ead9ae'],
      [side * 18.5, 52.5, 29, 5, 7, 2, TAIL]);
    for (const y of [-12, 4]) parts.push([side * 19.9, y, 30, 1.6, 1.3, 4, CHROME]);
  }
  for (const x of [-12, -4, 4, 12]) parts.push([x, 32, 29.3, 1.2, .8, 29, '#697570']);
  return parts;
}

function dumpTruck(): TruckPart[] {
  const parts = longNose(-73, '#9b5834', '#ca8650', false);
  parts.push([0, 34, 20, 48, 5, 78, FRAME],
    [0, 33, 28, 45, 10, 74, '#847049'],
    [0, -4, 43, 47, 37, 3, '#c08d47'],
    [0, 70, 39, 48, 27, 4, '#b88749'],
    [0, 73, 16, 46, 4, 4, FRAME]);
  for (const side of SIDES) {
    parts.push([side * 22, 34, 42, 4.8, 25, 74, '#b88749'],
      [side * 22, 34, 55, 5, 2, 75, '#d5a668'],
      [side * 19, 72.5, 44, 4.8, 4.5, 2.5, CHROME],
      [side * 18, 74, 24, 5, 3, 2, TAIL]);
    for (const y of [6, 20, 34, 48, 62]) parts.push([side * 25, y, 41, 2.4, 22, 3, '#977244']);
  }
  return parts;
}

/** Compact American tow tractor for the gooseneck flatbed; keeps the original footprint tight. */
function towTractor(): TruckPart[] {
  const paint = '#4d5a52', roof = '#6b7a70';
  const parts: TruckPart[] = [
    ...axle(-78, 20, 10), ...axle(-36, 20, 10, true),
    [0, -52, 12, 26, 7, 80, FRAME],
    [0, -79, 21, 35, 15, 29, paint],
    [0, -80, 29, 33, 2, 27, roof],
    [0, -92, 22, 30, 5, 2, CHROME],
    [0, -94, 14, 36, 4, 4, CHROME],
    [0, -64, 30, 30, 9, 2, GLASS],
    [0, -52, 26, 38, 27, 30, paint],
    [0, -52, 40, 36, 2, 29, roof],
    [0, -37, 31, 34, 10, 2, GLASS],
  ];
  for (const side of SIDES) {
    parts.push([side * 18, -79, 18, 9, 8, 27, paint],
      [side * 19.5, -92, 24, 7, 4, 3, '#ead9ae'],
      [side * 20, -65, 34, 6, 3, 4, CHROME],
      [side * 19, -52, 36, 2, 8, 26, GLASS],
      [side * 20, -50, 21, 10, 4, 20, CHROME]);
  }
  return parts;
}

function flatbed(): TruckPart[] {
  const parts: TruckPart[] = [
    ...towTractor(),
    ...axle(29, 23, 9.5), ...axle(48, 23, 9.5),
    [0, 18, 13, 35, 9, 100, FRAME],
    [0, 18, 19, 49, 4, 99, '#645b50'],
    [0, -27, 25, 34, 9, 16, FRAME],
    [0, -31, 30, 12, 7, 6, CHROME],
    [0, 67, 12, 47, 5, 4, FRAME],
  ];
  for (let x = -18; x <= 18; x += 6) parts.push([x, 18, 21.5, 5.5, 1.5, 98, x % 4 ? '#a4855e' : '#b39a75']);
  for (const side of SIDES) {
    parts.push([side * 24, 18, 21, 3, 5, 102, FRAME],
      [side * 12, -35, 10, 3, 19, 4, CHROME],
      [side * 12, -35, 1.2, 6, 2.4, 7, FRAME],
      [side * 18, 68, 14, 6, 3, 3, TAIL]);
    for (const y of [-23, -8, 7, 22, 37, 52, 63])
      parts.push([side * 25.8, y, 22, 2.2, 2.3, 5, y === 63 ? TAIL : CHROME]);
  }
  return parts;
}

const rigs: Record<TruckKind, readonly TruckPart[]> = {
  delivery_truck: [...longNose(-129, '#984938', '#bc6650', true), ...vanTrailer(false)],
  container_truck: [...longNose(-129, '#46625a', '#698779', true), ...vanTrailer(true)],
  pickup_truck: pickup(),
  dump_truck: dumpTruck(),
  flatbed: flatbed(),
};
const truckScenery = new Map(Object.entries(rigs).map(([kind, parts]) => {
  const top = ([,, z,, h]: TruckPart) => z + h / 2;
  const footprint: [number, number] = [
    Math.max(...parts.map(([x,,, w]) => Math.abs(x) + w / 2)),
    Math.max(...parts.map(([, y,,,, d]) => Math.abs(y) + d / 2)),
  ];
  return [kind, { parts: [...parts].sort((a, b) => top(a) - top(b)), footprint }] as const;
}));

export function americanTruck(kind: string) {
  return truckScenery.get(kind);
}
