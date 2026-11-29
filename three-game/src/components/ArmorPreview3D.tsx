import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { ARMORS, RARITY_COLORS } from '../game/data';

const FABRIC = ['#444b49', '#374737', '#384952', '#453d50', '#4b3857', '#4e4733'];
const PLATE = ['#677271', '#567657', '#52768e', '#685782', '#816594', '#94773e'];

function buildArmor(index: number) {
  const vest = new THREE.Group();
  const level = index + 1;
  const fabric = new THREE.MeshStandardMaterial({ color: FABRIC[index], roughness: .87, flatShading: true });
  const plate = new THREE.MeshStandardMaterial({ color: PLATE[index], roughness: .57, metalness: .28, flatShading: true });
  const edge = new THREE.MeshStandardMaterial({ color: RARITY_COLORS[ARMORS[index].rarity], roughness: .55, metalness: .36 });
  const clasp = new THREE.MeshStandardMaterial({ color: '#222a26', roughness: .65, metalness: .28 });
  const unit = new THREE.BoxGeometry();
  const thick = .07 + level * .025;
  const block = (material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) => {
    const mesh = new THREE.Mesh(unit, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.rotation.z = tilt;
    vest.add(mesh);
  };

  const shape = new THREE.Shape();
  shape.moveTo(-.70, -.72);
  shape.lineTo(-.81, -.52);
  shape.lineTo(-.78, .23);
  shape.lineTo(-.53, .65);
  shape.lineTo(-.32, .65);
  shape.lineTo(-.22, .44);
  shape.lineTo(.22, .44);
  shape.lineTo(.32, .65);
  shape.lineTo(.53, .65);
  shape.lineTo(.78, .23);
  shape.lineTo(.81, -.52);
  shape.lineTo(.70, -.72);
  shape.closePath();
  const shell = new THREE.ExtrudeGeometry(shape, {
    depth: .36 + thick, bevelEnabled: true, bevelSize: .043, bevelThickness: .035, bevelSegments: 1, steps: 1,
  });
  shell.translate(0, 0, -(.36 + thick) / 2);
  vest.add(new THREE.Mesh(shell, fabric));

  for (const side of [-1, 1]) {
    block(fabric, side * .46, .73, -.015, .22, .29, .57, side * .14);
    block(clasp, side * .44, .59, .30, .23, .13, .09, side * .14);
    block(fabric, side * .75, -.39, -.04, .23, .32, .48);
    if (level >= 3) block(plate, side * .69, -.31, .31, .23, .42, thick);
    if (level >= 4) block(plate, side * .59, .73, .02, .34, .16, .66, side * -.24);
    if (level >= 5) block(plate, side * .80, -.54, .02, .21, .31, .57, side * -.16);
    if (level >= 6) block(edge, side * .33, .64, .25, .13, .23, .11, side * .22);
  }
  block(plate, 0, .02, .25 + thick / 2, .86, .72, thick);
  block(plate, 0, -.03, -.26 - thick / 2, .89, .83, thick * .87);
  block(edge, 0, .27, .264 + thick, .39, .046, .018);
  for (let row = 0; row < (level >= 2 ? 3 : 2); row++) {
    const y = -.28 - row * .13;
    block(level >= 2 ? plate : fabric, 0, y, .30 + thick / 2, .82 - row * .062, .089, thick * .8);
    block(clasp, 0, y + .041, .319 + thick, .59 - row * .048, .019, .017);
  }
  for (let i = 0; i < level; i++) block(edge, (i - index / 2) * .069, .184, .264 + thick, .037, .032, .022);
  return vest;
}

export default function ArmorPreview3D({ armorId, className }: { armorId: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const sceneState = useRef<{ scene: THREE.Scene; armor: THREE.Group | null; redraw: () => void } | null>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return;
    }
    const canvas = renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.13;
    renderer.shadowMap.enabled = false;
    element.appendChild(canvas);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, .1, 50);
    scene.add(new THREE.HemisphereLight('#e7f4fb', '#343629', 1.43));
    const key = new THREE.DirectionalLight('#fff1d7', 2.12);
    key.position.set(3, 7, 5);
    const rim = new THREE.DirectionalLight('#ffd897', .85);
    rim.position.set(-5, 4, -3);
    scene.add(key, rim);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.27, .30, 22),
      new THREE.MeshStandardMaterial({ color: '#292c28', roughness: .73, metalness: .21 }));
    top.position.y = -.94;
    const trim = new THREE.Mesh(new THREE.TorusGeometry(1.16, .017, 5, 32),
      new THREE.MeshStandardMaterial({ color: '#c88a32', roughness: .48, metalness: .5, emissive: '#351d05' }));
    trim.rotation.x = Math.PI / 2;
    trim.position.y = -.79;
    scene.add(top, trim);
    let frame = 0, yaw = -.32, last: number | null = null, lost = false;
    let pointer: { id: number; x: number } | null = null;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => {
      cancelAnimationFrame(frame); frame = 0; last = null;
    };
    const draw = () => {
      if (lost || document.hidden || !state.armor) return;
      state.armor.rotation.y = yaw;
      renderer.render(scene, camera);
    };
    const tick = (now: number) => {
      frame = 0;
      if (last !== null && !pointer) yaw += Math.min(.05, (now - last) / 1000) * .4;
      last = now;
      draw();
      if (!lost && !document.hidden && !media.matches) frame = requestAnimationFrame(tick);
    };
    const redraw = () => {
      stop();
      draw();
      if (!lost && !document.hidden && !media.matches) frame = requestAnimationFrame(tick);
    };
    const state = { scene, armor: null as THREE.Group | null, redraw };
    sceneState.current = state;
    const resizeCanvas = () => {
      const width = Math.max(1, element.clientWidth), height = Math.max(1, element.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      const distance = .9 + Math.max(1.02, 1.04 / camera.aspect) / Math.tan(THREE.MathUtils.degToRad(15));
      camera.position.set(distance * .37, distance * .21, distance * .90);
      camera.lookAt(0, -.08, 0);
      camera.updateProjectionMatrix();
      draw();
    };
    const resize = new ResizeObserver(resizeCanvas);
    resize.observe(element);
    resizeCanvas();
    const down = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      pointer = { id: event.pointerId, x: event.clientX };
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const move = (event: PointerEvent) => {
      if (pointer?.id !== event.pointerId) return;
      yaw += (event.clientX - pointer.x) * .013;
      pointer.x = event.clientX;
      draw();
    };
    const up = (event: PointerEvent) => {
      if (pointer?.id !== event.pointerId) return;
      pointer = null;
      canvas.style.cursor = 'grab';
    };
    const contextLost = (event: Event) => {
      event.preventDefault();
      lost = true;
      canvas.style.opacity = '0';
      stop();
    };
    const contextRestored = () => {
      lost = false;
      canvas.style.opacity = '1';
      redraw();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('webglcontextlost', contextLost);
    canvas.addEventListener('webglcontextrestored', contextRestored);
    media.addEventListener('change', redraw);
    document.addEventListener('visibilitychange', redraw);
    return () => {
      stop();
      resize.disconnect();
      media.removeEventListener('change', redraw);
      document.removeEventListener('visibilitychange', redraw);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('lostpointercapture', up);
      canvas.removeEventListener('webglcontextlost', contextLost);
      canvas.removeEventListener('webglcontextrestored', contextRestored);
      for (const part of [top, trim]) {
        part.geometry.dispose();
        part.material.dispose();
      }
      renderer.dispose();
      canvas.remove();
      sceneState.current = null;
    };
  }, []);

  useEffect(() => {
    const state = sceneState.current;
    const index = ARMORS.findIndex((armor) => armor.id === armorId);
    if (!state || index < 0) return;
    const armor = buildArmor(index);
    state.armor = armor;
    state.scene.add(armor);
    state.redraw();
    return () => {
      state.armor = null;
      armor.removeFromParent();
      const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
      armor.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        geometries.add(part.geometry);
        materials.add(part.material);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    };
  }, [armorId]);

  return <div ref={host} className={className} aria-hidden="true" />;
}
