// 武器 3D 预览：独立 WebGL 场景，复用展厅同源灯光/展台与程序化枪械模型。
// 用于商店/军械库与配装页，慢速旋转查看当前武器。
import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { WEAPONS } from '../game/data';
import { buildGunModel, hasGunModel, type GunModel } from '../game/gun-models';
import { modsKey, type TuneType } from '../game/warehouse';

const PEDESTAL_TOP_Y = .72;
const PEDESTAL_TOP_HEIGHT = .32;
const DISPLAY_FLOOR = PEDESTAL_TOP_Y + PEDESTAL_TOP_HEIGHT / 2 + .16;
const EYE = new THREE.Vector3(.58, .22, .8).normalize();
const EYE_HORIZONTAL = Math.hypot(EYE.x, EYE.z);
const TRIAL_RECOIL_ROOM = .62;

interface FramedGun extends GunModel {
  center: THREE.Vector3;
  halfSize: THREE.Vector3;
  preferredDistance: number;
  quickRing?: THREE.Object3D;
}

interface PreviewState {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  pedestal: THREE.Group;
  model: FramedGun | null;
  /** 本组件生命周期内按武器和改装组合缓存模型与包围盒。 */
  models: Map<string, FramedGun>;
  frame: number;
  observer?: ResizeObserver;
  resize: () => void;
  contextLost: boolean;
}

export interface TrialMotion {
  kick: number;
  reload: number;
  muzzleX: number;
  muzzleY: number;
}

function disposeGroup(group: THREE.Object3D) {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}

function measureGun(model: GunModel, len: number): FramedGun {
  const bounds = new THREE.Box3().setFromObject(model.group, true);
  const quickRing = model.group.getObjectByName('quick-draw-ring');
  // The barrel cluster and pull ring both rotate about their local X axis.
  // Include their swept volume once, before the group receives its preview transform.
  for (const pivot of [model.spin, quickRing]) {
    if (!pivot) continue;
    const part = new THREE.Box3().setFromObject(pivot, true);
    if (part.isEmpty()) continue;
    const origin = pivot.getWorldPosition(new THREE.Vector3());
    const radius = Math.hypot(
      Math.max(Math.abs(part.min.y - origin.y), Math.abs(part.max.y - origin.y)),
      Math.max(Math.abs(part.min.z - origin.z), Math.abs(part.max.z - origin.z)),
    );
    bounds.expandByPoint(new THREE.Vector3(part.min.x, origin.y - radius, origin.z - radius));
    bounds.expandByPoint(new THREE.Vector3(part.max.x, origin.y + radius, origin.z + radius));
  }
  return {
    ...model, quickRing,
    center: bounds.getCenter(new THREE.Vector3()),
    halfSize: bounds.getSize(new THREE.Vector3()).multiplyScalar(.5),
    preferredDistance: THREE.MathUtils.clamp(len * .19, 3.5, 8.2),
  };
}

function frameGun(camera: THREE.PerspectiveCamera, model: FramedGun, rotatedCenter: THREE.Vector3, trial: boolean, recoil: number) {
  const { group, center, halfSize } = model;
  const c = Math.abs(Math.cos(group.rotation.z)), s = Math.abs(Math.sin(group.rotation.z));
  const halfHeight = c * halfSize.y + s * halfSize.x;
  const radius = Math.hypot(c * halfSize.x + s * halfSize.y, halfSize.z);
  const height = DISPLAY_FLOOR + halfHeight;
  rotatedCenter.copy(center).applyEuler(group.rotation);
  group.position.set(-rotatedCenter.x - recoil, height - rotatedCenter.y, -rotatedCenter.z);

  // A yaw-independent cylinder encloses the tilted gun, so a full spin cannot clip
  // even on resize. Fit it against the four perspective planes with a screen margin.
  const recoilRoom = trial ? TRIAL_RECOIL_ROOM : 0;
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom * .84;
  const tanX = tanY * camera.aspect;
  const horizontal = radius * Math.hypot(EYE_HORIZONTAL, 1 / tanX) + halfHeight * EYE.y + recoilRoom * (EYE.x + 1 / tanX);
  const top = Math.abs(EYE_HORIZONTAL - EYE.y / tanY) * (radius + recoilRoom) + (EYE.y + EYE_HORIZONTAL / tanY) * halfHeight;
  const bottom = (EYE_HORIZONTAL + EYE.y / tanY) * (radius + recoilRoom) + Math.abs(EYE.y - EYE_HORIZONTAL / tanY) * halfHeight;
  const distance = Math.max(model.preferredDistance, horizontal, top, bottom);
  camera.position.set(EYE.x * distance, height + EYE.y * distance, EYE.z * distance);
  camera.lookAt(0, height, 0);
  camera.updateMatrixWorld();
}

export default function GunPreview3D({ weaponId, mods, className, wideFraming = false, trialMotion, visible = true }: {
  weaponId: string; mods?: readonly TuneType[]; className?: string; wideFraming?: boolean;
  trialMotion?: RefObject<TrialMotion>;
  visible?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef<PreviewState | null>(null);
  const shown = useRef(visible);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // WebGL 不可用时保留底层 SVG 回退
    }
    // 预览与游戏大场景共用 GPU：关阴影、限 DPR、精简灯光，降低真机显存压力。
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.cssText = `display:block;width:100%;height:100%;touch-action:none;cursor:${trialMotion ? 'default' : 'grab'};`;
    // The SVG fallback sits beneath the canvas. It should only show while the
    // renderer is unavailable, including through the context-loss opacity change.
    renderer.domElement.style.background = 'radial-gradient(ellipse at 50% 65%, #304235, #16271e)';
    el.appendChild(renderer.domElement);
    let dragging = false, lastX = 0, lastY = 0, draggingAngle = 0, draggingTilt = 0;
    const onDown = (e: PointerEvent) => {
      if (trialMotion) return;
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging || !state.current?.model) return;
      draggingAngle += (e.clientX - lastX) * 0.011;
      draggingTilt = THREE.MathUtils.clamp(draggingTilt + (e.clientY - lastY) * 0.005, -0.7, 0.7);
      lastX = e.clientX; lastY = e.clientY;
      const group = state.current.model.group;
      group.userData.dragAngle = draggingAngle;
      group.userData.dragTilt = draggingTilt;
    };
    const onUp = (e: PointerEvent) => {
      if (trialMotion) return;
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointercancel', onUp);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    camera.position.set(4.6, 2.4, 6.4);

    const key = new THREE.DirectionalLight(0xfff1dd, 2.6);
    key.position.set(5, 8, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffc37a, 1.1);
    rim.position.set(-6, 3.5, -5); scene.add(rim);
    scene.add(new THREE.HemisphereLight(0xfff1dd, 0x7a5c44, 0.75));

    // 毛绒主题：展台与地面换成暖色毡布/木色，不再是近黑金属。
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(16, 48),
      new THREE.MeshStandardMaterial({ color: 0xe6cf9f, roughness: 1, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const pedestal = new THREE.Group();
    const pedTop = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.05, PEDESTAL_TOP_HEIGHT, 28),
      new THREE.MeshStandardMaterial({ color: 0xf3e2c0, roughness: 0.9, metalness: 0, flatShading: true }));
    pedTop.position.y = PEDESTAL_TOP_Y;
    const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.35, 0.58, 28),
      new THREE.MeshStandardMaterial({ color: 0xd9bd8a, roughness: 0.9, metalness: 0, flatShading: true }));
    pedBase.position.y = 0.29;
    const pedRing = new THREE.Mesh(new THREE.TorusGeometry(2.02, 0.035, 8, 48),
      new THREE.MeshStandardMaterial({ color: 0xe2a63d, roughness: 0.35, metalness: 0.8, emissive: 0x59390a }));
    pedRing.rotation.x = Math.PI / 2; pedRing.position.y = 0.885;
    pedestal.add(pedTop, pedBase, pedRing);
    scene.add(pedestal);

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.zoom = wideFraming ? THREE.MathUtils.clamp(camera.aspect / 1.85, 1, 1.5) : 1;
      camera.updateProjectionMatrix();
    };
    const st: PreviewState = { renderer, scene, camera, pedestal, model: null, models: new Map(), frame: 0, contextLost: false, resize };
    state.current = st;

    // 移动端显存紧张时可能丢失上下文；阻止默认行为并标记，恢复后继续渲染。
    // 丢失期间隐藏画布，让底层 SVG 图标顶上，避免出现黑块。
    renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      st.contextLost = true;
      renderer.domElement.style.opacity = '0';
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      st.contextLost = false;
      renderer.domElement.style.opacity = '1';
    });

    st.observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : undefined;
    st.observer?.observe(el);
    resize();

    const clock = new THREE.Clock();
    const muzzle = new THREE.Vector3();
    const rotatedCenter = new THREE.Vector3();
    const tick = () => {
      st.frame = requestAnimationFrame(tick);
      if (st.contextLost || !shown.current) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const model = st.model;
      if (model) {
        const group = model.group;
        let recoil = 0;
        if (trialMotion) {
          const motion = trialMotion.current;
          const reload = Math.sin(motion.reload * Math.PI);
          recoil = .24 * motion.kick;
          group.rotation.y = -.12 + .22 * reload;
          group.rotation.z = .13 * motion.kick - .46 * reload;
          const ring = model.quickRing;
          if (ring) ring.rotation.x = -1.45 * reload;
          if (model.spin) model.spin.rotation.x += dt * motion.kick * 18;
        } else {
          const dragAngle = Number(group.userData.dragAngle || 0);
          const dragTilt = Number(group.userData.dragTilt || 0);
          if (!dragging) group.userData.autoPhase = (Number(group.userData.autoPhase || 0) + dt * 0.42);
          // Keep an unobstructed side silhouette during idle presentation; users
          // can still drag freely when they want a full orbit of the model.
          group.rotation.y = Math.sin(Number(group.userData.autoPhase || 0)) * 0.28 + dragAngle;
          group.rotation.z = dragTilt;
          if (model.spin) model.spin.rotation.x += dt * 7;
        }
        frameGun(camera, model, rotatedCenter, !!trialMotion, recoil);
        if (trialMotion && model.muzzle) {
          model.muzzle.getWorldPosition(muzzle).project(camera);
          trialMotion.current.muzzleX = THREE.MathUtils.clamp((muzzle.x + 1) / 2, .05, .98);
          trialMotion.current.muzzleY = THREE.MathUtils.clamp((1 - muzzle.y) / 2, .05, .95);
        }
      }
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(st.frame);
      st.observer?.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointercancel', onUp);
      for (const model of st.models.values()) {
        scene.remove(model.group);
        disposeGroup(model.group);
      }
      st.models.clear();
      disposeGroup(pedestal);
      for (const part of [pedTop, pedBase, pedRing]) part.material.dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      if (state.current === st) state.current = null;
    };
  }, [trialMotion, wideFraming]);

  useEffect(() => {
    shown.current = false;
    if (!visible) return;
    const frame = requestAnimationFrame(() => {
      state.current?.resize();
      // The render loop fits the gun against the new projection before drawing.
      shown.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [visible]);

  useEffect(() => {
    const st = state.current;
    if (!st) return;
    const id = hasGunModel(weaponId) ? weaponId : 'rifle';
    const len = WEAPONS[id]?.len ?? 25;
    const key = `${id}|${modsKey(mods)}`;
    // 复用已构建的模型：只切换可见性，不销毁重建，避免拖动预算时反复分配显存。
    if (st.model && st.model === st.models.get(key)) {
      st.model.group.visible = true;
    } else {
      if (st.model) st.model.group.visible = false;
      let model = st.models.get(key);
      if (!model) {
        model = measureGun(buildGunModel(id, mods), len);
        if (st.model) {
          model.group.userData = { ...st.model.group.userData };
          model.group.rotation.copy(st.model.group.rotation);
        }
        st.models.set(key, model);
        st.scene.add(model.group);
        // 最多缓存 6 把：拖过很多预算档位时不无限占用显存。
        if (st.models.size > 6) {
          const oldest = st.models.keys().next().value as string | undefined;
          if (oldest && oldest !== key) {
            const stale = st.models.get(oldest);
            if (stale) { st.scene.remove(stale.group); disposeGroup(stale.group); }
            st.models.delete(oldest);
          }
        }
      }
      model.group.visible = true;
      st.model = model;
    }

    const pr = THREE.MathUtils.clamp(len * 0.105 * 0.55, 0.62, 1.35);
    st.pedestal.scale.set(pr, 1, pr);
  }, [weaponId, mods, trialMotion, wideFraming]);

  return <div ref={host} className={className} aria-hidden="true" />;
}
