import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { F_SIGHT, type GameMap, type RaidMapDef, type RaidMapId } from '../game/map';
import { drawMapThumbnail } from '../game/render';
import { motionReduced } from '../utils/motion';

export const MAP_MARKER_COLORS = {
  enemy: '#658fb6',
  boss: '#ec454e',
  royal: '#ff293d',
  exit: '#83f5ab',
} as const;

type MarkerKind = keyof typeof MAP_MARKER_COLORS;
type Marker = { x: number; y: number; kind: MarkerKind };

function mapMarkers(map: GameMap, level: RaidMapDef): Marker[] {
  const bosses = level.bosses ?? [level.boss];
  return [
    ...map.enemySpots.map(({ x, y, type }): Marker => ({
      x, y,
      kind: level.id === 'mausoleum' && (type === 'duckKing' || type === 'broodQueen')
        ? 'royal' : bosses.includes(type) ? 'boss' : 'enemy',
    })),
    ...map.extractions.map(({ x, y }): Marker => ({ x, y, kind: 'exit' })),
  ];
}

const PALETTES: Record<RaidMapId, [string, string, string]> = {
  island: ['#344f3b', '#b9ac88', '#657461'],
  harbor: ['#323d41', '#959e99', '#687378'],
  foundry: ['#523d31', '#a3917b', '#806153'],
  hatchery: ['#3b4b2f', '#a7a779', '#686851'],
  outpost: ['#4b6669', '#bccbc2', '#8c9ca2'],
  airbase: ['#43494a', '#a5a8a1', '#737f80'],
  mausoleum: ['#4e4b3c', '#c1a67a', '#8d7863'],
  vehicleRange: ['#3c5043', '#adba97', '#758274'],
};

const WIDTH = 10;
// 30° 左右时，地图投影的长宽比刚好贴近横屏卡片（约 2.3:1），能把卡片填满；
// 再抬角就会变成「上下留白」的小图。
const ELEVATION = THREE.MathUtils.degToRad(31);
const START_YAW = THREE.MathUtils.degToRad(10);
const ORBIT_SPEED = Math.PI * 2 / 48;
const MARKER_SIZE: Record<MarkerKind, number> = { enemy: .106, boss: .135, royal: .18, exit: .145 };

function disposeModel(model: THREE.Group) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

type Part = { x: number; z: number; w: number; d: number; height: number; y: number; angle?: number };

function buildModel(map: GameMap, level: RaidMapDef, points: Marker[]) {
  const group = new THREE.Group();
  const markers = new THREE.Group();
  group.add(markers);
  const [ground, roof, solid] = PALETTES[level.id];
  const unit = WIDTH / Math.max(map.w, map.h);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cylinder = new THREE.CylinderGeometry(.5, .5, 1, 12);
  const matrix = new THREE.Object3D();
  const xOf = (x: number) => (x - map.w / 2) * unit;
  const zOf = (z: number) => (z - map.h / 2) * unit;
  const part = (x: number, z: number, w: number, d: number, height: number, y: number, angle = 0): Part =>
    ({ x: xOf(x), z: zOf(z), w: w * unit, d: d * unit, height, y, angle });

  function batch(parts: Part[], color: string, geometry: THREE.BufferGeometry = box) {
    if (!parts.length) return;
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ color }), parts.length);
    parts.forEach((item, i) => {
      matrix.position.set(item.x, item.y, item.z);
      matrix.scale.set(item.w, item.height, item.d);
      matrix.rotation.set(0, item.angle ?? 0, 0);
      matrix.updateMatrix();
      mesh.setMatrixAt(i, matrix.matrix);
    });
    group.add(mesh);
  }

  batch([part(map.w / 2, map.h / 2, map.w + 30, map.h + 30, .46, -.25)], '#253e37');
  batch([part(map.w / 2, map.h / 2, map.w, map.h, .06, 0)], ground);
  batch(map.pads.map(({ x, y, w, h }) => part(x + w / 2, y + h / 2, w, h, .018, .038)), '#75796a');
  const roads = map.roads.flatMap((line) => {
    const segments: Part[] = [];
    for (let i = 2; i < line.length; i += 2) {
      const dx = line[i] - line[i - 2], dy = line[i + 1] - line[i - 1];
      segments.push(part((line[i - 2] + line[i]) / 2, (line[i - 1] + line[i + 1]) / 2,
        Math.hypot(dx, dy) + 24, 59, .018, .055, -Math.atan2(dy, dx)));
    }
    return segments;
  });
  batch(roads, '#9f9375');
  batch(map.tracks.flatMap((z) => [
    part(map.w / 2, z - 8, map.w, 4, .028, .071),
    part(map.w / 2, z + 8, map.w, 4, .028, .071),
  ]), '#434a48');
  batch(map.water.filter((w) => w.w && w.h).map((w) => part(w.x, w.y, w.w!, w.h!, .018, .076)), '#427d87');
  batch(map.water.filter((w) => !w.w || !w.h).map((w) => part(w.x, w.y, w.r * 2, w.r * 2, .018, .076)), '#427d87', cylinder);

  batch(map.floors.map((f) => part(f.x + f.w / 2, f.y + f.h / 2, f.w, f.h,
    f.roofed ? .12 : .02, f.roofed ? .12 : .085)), roof);
  const scenery = map.solids.filter((s) => !s.dead && s.kind !== 'bound' && (s.f & F_SIGHT));
  batch(scenery.filter((s) => s.t === 0).map((s) => {
    const tall = Math.min(s.w, s.h) > 35;
    return part(s.x + s.w / 2, s.y + s.h / 2, s.w, s.h, tall ? .38 : .21, tall ? .255 : .17);
  }), solid);
  batch(scenery.filter((s) => s.t === 1).map((s) => part(s.x, s.y, s.r * 2, s.r * 2, .29, .19)), solid, cylinder);
  batch(map.trees.filter((t) => t.x >= 0 && t.x <= map.w && t.y >= 0 && t.y <= map.h)
    .map((t) => part(t.x, t.y, t.r * 1.65, t.r * 1.65, .19, .14)), '#447056', cylinder);
  batch((map.vehicleSpots ?? []).map((v) => part(v.x, v.y, 55, 29, .11, .125, -v.heading)), '#ad925e');

  // Markers share a small number of draw calls and remain legible above buildings.
  const circle = new THREE.CircleGeometry(1, 18);
  for (const kind of Object.keys(MAP_MARKER_COLORS) as MarkerKind[]) {
    const matching = points.filter((point) => point.kind === kind);
    if (!matching.length) continue;
    const size = MARKER_SIZE[kind];
    const color = MAP_MARKER_COLORS[kind];
    for (const halo of [true, false]) {
      const mesh = new THREE.InstancedMesh(circle, new THREE.MeshBasicMaterial({
        color, transparent: halo, opacity: halo ? kind === 'royal' ? .35 : .17 : 1,
        depthTest: false, depthWrite: false, toneMapped: false,
      }), matching.length);
      mesh.renderOrder = halo ? 3 : 4;
      matching.forEach((point, index) => {
        matrix.position.set(xOf(point.x), .5, zOf(point.y));
        matrix.rotation.set(-Math.PI / 2, 0, 0);
        matrix.scale.setScalar(size * (halo ? 2.2 : 1));
        matrix.updateMatrix();
        mesh.setMatrixAt(index, matrix.matrix);
      });
      markers.add(mesh);
    }
  }
  for (const geometry of [box, cylinder, circle]) {
    if (!group.getObjectsByProperty('geometry', geometry).length) geometry.dispose();
  }
  const bounds = new THREE.Box3().setFromObject(group);
  return {
    group, markers,
    halfX: Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)),
    halfZ: Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z)),
    halfY: (bounds.max.y - bounds.min.y) / 2,
    centerY: (bounds.min.y + bounds.max.y) / 2,
  };
}

interface Preview {
  scene: THREE.Scene;
  model: ReturnType<typeof buildModel> | null;
  refresh: () => void;
  resize: () => void;
}

export default function MapPreview3D({ map, level, showMarkers, visible = true }: {
  map: GameMap; level: RaidMapDef; showMarkers: boolean; visible?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fallback = useRef<HTMLCanvasElement>(null);
  const preview = useRef<Preview | null>(null);
  const shown = useRef(visible);
  const [ready, setReady] = useState(false);
  const points = useMemo(() => mapMarkers(map, level), [map, level]);

  useEffect(() => {
    const element = canvas.current, container = host.current;
    if (!element || !container) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: element, antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#f0fff9', '#6f857f', 1.8));
    const key = new THREE.DirectionalLight('#f6dfb6', 1.7);
    key.position.set(-5, 9, 4);
    scene.add(key);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 50);
    const distance = 17;
    const groundDistance = distance * Math.cos(ELEVATION);
    const eyeHeight = distance * Math.sin(ELEVATION);
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = motionReduced();
    let yaw = START_YAW, frame = 0, last: number | null = null, aspect = 1;
    let lost = false, presented = false;
    const setPresented = (value: boolean) => {
      if (value !== presented) { presented = value; setReady(value); }
    };
    const draw = () => {
      const model = state.model;
      if (!model || !shown.current || lost || document.hidden) return false;
      camera.position.set(groundDistance * Math.sin(yaw), model.centerY + eyeHeight, groundDistance * Math.cos(yaw));
      camera.lookAt(0, model.centerY, 0);
      try {
        renderer.render(scene, camera);
        const visible = !renderer.getContext().isContextLost();
        setPresented(visible);
        return visible;
      } catch {
        setPresented(false);
        return false;
      }
    };
    const stop = () => {
      cancelAnimationFrame(frame); frame = 0; last = null;
    };
    const tick = (now: number) => {
      frame = 0;
      if (last !== null) yaw = (yaw + (now - last) / 1000 * ORBIT_SPEED) % (Math.PI * 2);
      last = now;
      settle();
      if (draw() && !reduced) frame = requestAnimationFrame(tick);
    };
    const resume = () => {
      stop();
      if (draw() && !reduced) frame = requestAnimationFrame(tick);
    };
    // 正交投影下地图在屏幕上的外接矩形随偏航角变化。按当前角度实时取景（而不是取整个
    // 旋转周期的并集），地图才会始终贴着卡片边缘，不会白留一大圈。
    const fitAt = (angle: number) => {
      const model = state.model;
      if (!model) return null;
      const sinY = Math.abs(Math.sin(angle)), cosY = Math.abs(Math.cos(angle));
      const sinE = Math.sin(ELEVATION), cosE = Math.cos(ELEVATION);
      const extentX = model.halfX * cosY + model.halfZ * sinY;
      const extentY = sinE * (model.halfX * sinY + model.halfZ * cosY) + cosE * model.halfY;
      return Math.max(extentY, extentX / aspect) * 1.03;
    };
    let zoom = 0;
    const applyFit = (fit: number) => {
      camera.left = -fit * aspect; camera.right = fit * aspect;
      camera.top = fit; camera.bottom = -fit;
      camera.updateProjectionMatrix();
    };
    const fitCamera = () => {
      const model = state.model;
      if (!model) return;
      // 取整圈里最紧的一帧作为起点，避免首帧先放大再缩回。
      let tightest = Infinity;
      for (let step = 0; step < 24; step++) {
        const fit = fitAt(step / 24 * Math.PI * 2);
        if (fit) tightest = Math.min(tightest, fit);
      }
      zoom = Number.isFinite(tightest) ? tightest : 1;
      applyFit(zoom);
    };
    const settle = () => {
      // 平滑跟随当前角度的最佳取景，避免旋转时画面抖动。
      const target = fitAt(yaw);
      if (target === null) return;
      if (!Number.isFinite(zoom) || Math.abs(target - zoom) > .5) { zoom = target; applyFit(zoom); return; }
      if (Math.abs(target - zoom) < .0005) return;
      zoom += (target - zoom) * .16;
      applyFit(zoom);
    };
    const refresh = () => {
      fitCamera();
      if (!state.model) setPresented(false);
      resume();
    };
    const resizeCanvas = () => {
      const width = container.clientWidth, height = container.clientHeight;
      if (!width || !height) {
        stop();
        return;
      }
      aspect = width / height;
      renderer.setSize(width, height, false);
      refresh();
    };
    const state: Preview = { scene, model: null, refresh, resize: resizeCanvas };
    preview.current = state;
    const resize = new ResizeObserver(resizeCanvas);
    resize.observe(container);
    resizeCanvas();
    const contextLost = (event: Event) => { event.preventDefault(); lost = true; stop(); setPresented(false); };
    const contextRestored = () => { lost = false; resume(); };
    const updateMotion = () => {
      reduced = motionReduced();
      if (reduced) yaw = START_YAW;
      resume();
    };
    element.addEventListener('webglcontextlost', contextLost);
    element.addEventListener('webglcontextrestored', contextRestored);
    media.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', resume);
    return () => {
      stop();
      resize.disconnect();
      element.removeEventListener('webglcontextlost', contextLost);
      element.removeEventListener('webglcontextrestored', contextRestored);
      media.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', resume);
      if (state.model) disposeModel(state.model.group);
      renderer.dispose();
      preview.current = null;
    };
  }, []);

  useEffect(() => {
    const state = preview.current;
    if (!state) return;
    if (state.model) {
      state.scene.remove(state.model.group);
      disposeModel(state.model.group);
      state.model = null;
    }
    try {
      state.model = buildModel(map, level, points);
      state.scene.add(state.model.group);
    } catch {
      setReady(false);
    }
  }, [map, level, points]);

  useEffect(() => {
    const state = preview.current;
    if (!state) return;
    if (state.model) state.model.markers.visible = showMarkers;
    state.refresh();
  }, [map, level, points, showMarkers]);

  useEffect(() => {
    shown.current = visible;
    const frame = requestAnimationFrame(() => preview.current?.resize());
    return () => cancelAnimationFrame(frame);
  }, [visible, map]);

  useEffect(() => {
    const element = fallback.current;
    if (!element || ready) return;
    element.width = 480;
    element.height = Math.round(480 * map.h / map.w);
    drawMapThumbnail(element, map, false);
    const context = element.getContext('2d');
    if (!context || !showMarkers) return;
    for (const { x, y, kind } of points) {
      context.fillStyle = MAP_MARKER_COLORS[kind];
      context.beginPath();
      context.arc(x / map.w * element.width, y / map.h * element.height, MARKER_SIZE[kind] * 45, 0, Math.PI * 2);
      context.fill();
    }
  }, [map, points, ready, showMarkers]);

  return (
    <div ref={host} className="zone-map-preview" data-preview={ready ? '3d' : '2d'} data-markers={showMarkers}
      data-enemies={points.filter((p) => p.kind === 'enemy').length}
      data-bosses={points.filter((p) => p.kind === 'boss').length}
      data-royals={points.filter((p) => p.kind === 'royal').length} aria-hidden="true">
      <canvas ref={fallback} className="zone-map-fallback" hidden={ready} />
      <canvas ref={canvas} className="zone-map-webgl" hidden={!ready} />
    </div>
  );
}
