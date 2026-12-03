import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { RAID_MAPS, buildTrainingMap, exteriorDoors, roadObstructions } = await server.ssrLoadModule('/src/game/map.ts');
  for (const { id, build } of [...RAID_MAPS, { id: 'training', build: buildTrainingMap }]) {
    const map = build();
    const { solids, props } = roadObstructions(map);
    const trucks = map.props.filter(p => p.americanRig && p.kind !== 'pickup_truck').length;
    const buildings = map.floors.filter(floor => floor.roofed && exteriorDoors(floor).length > 0);
    const paving = map.doorPaving ?? [];
    const firstApproach = map.roads.length - paving.length;
    let connected = 0;
    for (const [index, apron] of paving.entries()) {
      const floor = buildings.find(f => f.name === apron.floor);
      const road = map.roads[firstApproach + index];
      const width = (map.roadWidths?.[firstApproach + index] ?? 0) - 8;
      const [x, y, nx, ny] = road;
      const door = floor && exteriorDoors(floor).find(({ door, side, face }) => width >= door.width && (door.horizontal
        ? Math.abs(x - door.x) < .001 && Math.abs(nx - x) < .001 && (y - face) * side === 8 && (ny - y) * side > 0
        : Math.abs(y - door.y) < .001 && Math.abs(ny - y) < .001 && (x - face) * side === 8 && (nx - x) * side > 0));
      const [ex, ey] = road.slice(-2);
      const joinsCenter = map.roads.slice(0, firstApproach).some(main => {
        for (let i = 0; i + 3 < main.length; i += 2) {
          const [ax, ay, bx, by] = main.slice(i, i + 4);
          const dx = bx - ax, dy = by - ay;
          const length = Math.hypot(dx, dy);
          if (length < .001) continue;
          const t = ((ex - ax) * dx + (ey - ay) * dy) / (length * length);
          if (t >= -.00001 && t <= 1.00001 && Math.hypot(ex - ax - t * dx, ey - ay - t * dy) < .001) return true;
        }
        return false;
      });
      const orthogonal = road.every((point, i) => i % 2 || i + 3 >= road.length || point === road[i + 2] || road[i + 1] === road[i + 3]);
      if (door && joinsCenter && orthogonal) connected++;
      else console.error(id, 'invalid entrance', apron.floor);
    }
    console.log(`${id}: solids=${solids.length} props=${props.length} trucks=${trucks} entrances=${connected}/${buildings.length}`);
    if (solids.length || props.length || connected !== buildings.length) {
      console.log(JSON.stringify({ solids, props }));
      process.exitCode = 1;
    }
  }
} finally {
  await server.close();
}
