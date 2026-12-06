import { useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { MapControls, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { getChunk, gridToWorld, worldBox } from '../../data/loadChunks';
import { useWorldStore } from '../../state/useWorldStore';
import { useReducedMotion } from '../../hooks/useReducedMotion';

// Fixed (true-isometric-ish) viewing direction from the target to the camera.
const DIR = new THREE.Vector3(1, 0.9, 1).normalize();
const DIST = 60;
const OFFSET = DIR.clone().multiplyScalar(DIST);
const FORWARD = DIR.clone().negate();
const RIGHT = new THREE.Vector3().crossVectors(FORWARD, new THREE.Vector3(0, 1, 0)).normalize();
const UP = new THREE.Vector3().crossVectors(RIGHT, FORWARD).normalize();
// Horizontal screen-right (x/z only) used to shift the focus target for the side drawer.
const RIGHT_XZ = new THREE.Vector2(RIGHT.x, RIGHT.z).normalize();

// Vertical extent of the "world" we want visible: island tops down to the hanging columns.
const Y_TOP = 4;
const Y_BOTTOM = -7;
const TARGET_Y = (Y_TOP + Y_BOTTOM) / 2;

const HUD_PAD = 130; // px reserved for HUD / breathing room when fitting vertically
const NARROW = 768;
const GLIDE_LAMBDA = 6.5; // ≈ 700 ms to settle
const MIN_FACTOR = 0.6;
const MAX_FACTOR = 3;

interface View {
  x: number;
  z: number;
  zoom: number;
}

/** Zoom (px per world unit) at which the whole archipelago fits with margin. */
function computeFit(w: number, h: number): number {
  let minR = Infinity;
  let maxR = -Infinity;
  let minU = Infinity;
  let maxU = -Infinity;
  const p = new THREE.Vector3();
  for (const x of [worldBox.minX, worldBox.maxX]) {
    for (const z of [worldBox.minZ, worldBox.maxZ]) {
      for (const y of [Y_BOTTOM, Y_TOP]) {
        p.set(x, y, z);
        const r = p.dot(RIGHT);
        const u = p.dot(UP);
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
      }
    }
  }
  const margin = 1.15;
  const zx = w / ((maxR - minR) * margin);
  const zy = Math.max(100, h - HUD_PAD) / ((maxU - minU) * margin);
  return Math.max(4, Math.min(zx, zy));
}

function viewFor(id: string | null, w: number, h: number, fit: number): View {
  const chunk = getChunk(id);
  if (!chunk) return { x: worldBox.cx, z: worldBox.cz, zoom: fit };
  const [gx, , gz] = gridToWorld(chunk.grid);
  const drawerW = w < NARROW ? 0 : Math.min(w * 0.46, 560);
  const freeW = Math.max(200, w - drawerW);
  const wanted = Math.min((freeW * 0.6) / 6.5, (Math.max(100, h - HUD_PAD) * 0.62) / 6.5);
  const zoom = THREE.MathUtils.clamp(wanted, fit, fit * MAX_FACTOR);
  // Put the camera target to the right of the chunk so the chunk lands mid-way through the free (left) area.
  const off = drawerW / 2 / zoom;
  return { x: gx + RIGHT_XZ.x * off, z: gz + RIGHT_XZ.y * off, zoom };
}

/** Orthographic iso camera + pan/zoom-only controls with focus gliding and world clamps. */
export function CameraRig() {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const camRef = useRef<THREE.OrthographicCamera>(null);
  const controlsRef = useRef<ComponentRef<typeof MapControls>>(null);
  const defaultCamera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const selectedId = useWorldStore((s) => s.selectedId);

  const goal = useRef<View | null>(null);
  const prev = useRef<{ sel: string | null } | null>(null);

  const fit = useMemo(() => computeFit(size.width, size.height), [size.width, size.height]);

  // Initial props only – later camera changes are imperative so React never fights the controls.
  const initial = useMemo(() => {
    const f = computeFit(size.width || window.innerWidth, size.height || window.innerHeight);
    return {
      position: [worldBox.cx + OFFSET.x, TARGET_Y + OFFSET.y, worldBox.cz + OFFSET.z] as [number, number, number],
      zoom: f,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const cam = camRef.current;
    const controls = controlsRef.current;
    // Wait until our camera is R3F's default and the controls are bound to it.
    if (!cam || !controls || defaultCamera !== cam || size.width === 0) return;

    controls.minZoom = fit * MIN_FACTOR;
    controls.maxZoom = fit * MAX_FACTOR;

    const view = viewFor(selectedId, size.width, size.height, fit);
    const selectionChanged = prev.current !== null && prev.current.sel !== selectedId;
    prev.current = { sel: selectedId };

    if (selectionChanged && !reducedRef.current) {
      goal.current = view;
      controls.enabled = false; // no user panning while gliding
    } else {
      goal.current = null;
      controls.enabled = true;
      controls.target.set(view.x, TARGET_Y, view.z);
      cam.position.set(view.x + OFFSET.x, TARGET_Y + OFFSET.y, view.z + OFFSET.z);
      cam.zoom = view.zoom;
      cam.updateProjectionMatrix();
      cam.lookAt(controls.target);
      controls.update();
    }
  }, [selectedId, size.width, size.height, fit, defaultCamera]);

  useFrame((_, rawDt) => {
    const cam = camRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls || defaultCamera !== cam) return;
    const dt = Math.min(rawDt, 0.1);
    const t = controls.target;

    const g = goal.current;
    if (g) {
      const nx = THREE.MathUtils.damp(t.x, g.x, GLIDE_LAMBDA, dt);
      const nz = THREE.MathUtils.damp(t.z, g.z, GLIDE_LAMBDA, dt);
      cam.position.x += nx - t.x;
      cam.position.z += nz - t.z;
      t.x = nx;
      t.z = nz;
      cam.zoom = THREE.MathUtils.damp(cam.zoom, g.zoom, GLIDE_LAMBDA, dt);
      cam.updateProjectionMatrix();
      const done =
        Math.abs(t.x - g.x) < 0.004 && Math.abs(t.z - g.z) < 0.004 && Math.abs(cam.zoom - g.zoom) < g.zoom * 0.002;
      if (done) {
        cam.position.x += g.x - t.x;
        cam.position.z += g.z - t.z;
        t.x = g.x;
        t.z = g.z;
        cam.zoom = g.zoom;
        cam.updateProjectionMatrix();
        goal.current = null;
        controls.enabled = true;
      }
      return;
    }

    // Keep the target inside the world box (+ margin) and at a fixed height; move the camera by the same delta.
    const m = 3 + 320 / cam.zoom;
    const cx = THREE.MathUtils.clamp(t.x, worldBox.minX - m, worldBox.maxX + m);
    const cz = THREE.MathUtils.clamp(t.z, worldBox.minZ - m, worldBox.maxZ + m);
    const dx = cx - t.x;
    const dy = TARGET_Y - t.y;
    const dz = cz - t.z;
    if (dx !== 0 || dy !== 0 || dz !== 0) {
      t.set(cx, TARGET_Y, cz);
      cam.position.x += dx;
      cam.position.y += dy;
      cam.position.z += dz;
    }
  });

  return (
    <>
      <OrthographicCamera
        ref={camRef}
        makeDefault
        position={initial.position}
        zoom={initial.zoom}
        near={0.1}
        far={400}
      />
      <MapControls
        ref={controlsRef}
        makeDefault
        enableRotate={false}
        enableDamping
        dampingFactor={0.12}
        screenSpacePanning={false}
        zoomSpeed={0.8}
        mouseButtons={{ LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
        touches={{ ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }}
      />
    </>
  );
}
