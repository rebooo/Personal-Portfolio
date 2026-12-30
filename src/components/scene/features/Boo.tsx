import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { booPins, nightFactor, useWorldStore } from '../../../state/useWorldStore';
import { motionScale, sceneDt, sceneTime, smoothstep01 } from '../motion';
import { hash01 } from '../../../data/hash';
import type { Vec3 } from '../voxel';
import { b, litMaterial, useParts } from './Figure';
import { PieceMesh } from '../FigureBatches';

const cloth = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xa9b4ff, emissiveIntensity: 0.2 });

/**
 * Boo, the ghost in Reboo. One hides on every island: tucked out of sight, up for a careful look every few seconds,
 * gone again if you come too close. Spot it (a real button in `BooLayer` follows it around, so it works by touch and
 * keyboard too) and it stops hiding, takes up a little lantern and floats about its island from then on.
 */
export function Boo({ id, pos, peek, yaw, bath = false }: { id: string; pos: Vec3; peek: Vec3; yaw: number; bath?: boolean }) {
  const parts = useParts(() => {
    const sheet = 0xffffff;
    const fold = 0xe4e6fb;
    const ink = 0x2a2438;
    return {
      body: [
        b([0, 0.36, 0], [0.26, 0.1, 0.24], sheet), b([0, 0.22, 0], [0.34, 0.24, 0.3], sheet), b([0, 0.08, 0], [0.36, 0.08, 0.32], fold),
        ...(bath ? [b([0, 0.43, 0], [0.24, 0.05, 0.2], 0xff8a78), b([0.05, 0.47, 0], [0.13, 0.04, 0.17], 0xffb0a0)] : []),
      ],
      hem: [b([-0.13, 0, 0.09], [0.09, 0.1, 0.09], fold), b([0, -0.015, 0.1], [0.09, 0.12, 0.09], sheet), b([0.13, 0, 0.09], [0.09, 0.1, 0.09], fold), b([-0.11, 0, -0.08], [0.1, 0.1, 0.1], sheet), b([0.11, 0, -0.08], [0.1, 0.1, 0.1], sheet)],
      face: [b([0.075, 0.27, 0.153], [0.05, 0.085, 0.01], ink), b([-0.075, 0.27, 0.153], [0.05, 0.085, 0.01], ink), b([0.088, 0.295, 0.16], [0.018, 0.022, 0.006], 0xffffff), b([-0.062, 0.295, 0.16], [0.018, 0.022, 0.006], 0xffffff), b([0.13, 0.205, 0.152], [0.05, 0.028, 0.008], 0xffa9b8), b([-0.13, 0.205, 0.152], [0.05, 0.028, 0.008], 0xffa9b8), b([0, 0.205, 0.153], [0.03, 0.03, 0.01], ink)],
      arm: [b([0.02, 0, 0.03], [0.08, 0.07, 0.1], sheet)],
      flame: [b([0, 0, 0], [0.09, 0.11, 0.09], 0xffd27a)],
      lantern: [b([0, 0.11, 0], [0.012, 0.1, 0.012], 0x5a4a55), b([0, 0.06, 0], [0.12, 0.02, 0.12], 0x5a4a55), b([0, -0.07, 0], [0.12, 0.02, 0.12], 0x5a4a55)],
    };
  });
  const root = useRef<THREE.Group>(null);
  const hem = useRef<THREE.Group>(null);
  const lamp = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const found = useWorldStore((s) => s.found.includes(id));
  const seed = hash01(`${id}|boo`);
  const s = useRef({ out: 0, vel: 0, timer: 1.5 + seed * 5, up: false, fright: 0, joy: -1, wasFound: found, world: new THREE.Vector3(), x: NaN, y: NaN, px: 0, node: null as HTMLButtonElement | null });

  useFrame(({ camera, size }) => {
    const g = root.current;
    if (!g || !hem.current || !lamp.current || !armL.current || !armR.current) return;
    const st = s.current;
    const ms = motionScale.current;
    const dt = sceneDt.current;
    const t = sceneTime.current + seed * 20;
    const pin = booPins.get(id);

    if (found && !st.wasFound) st.joy = 0;
    st.wasFound = found;
    if (st.joy >= 0) st.joy += dt;

    // Shy: long hides, short looks. A pointer that lingers scares it back down.
    st.timer -= dt;
    st.fright = Math.max(0, st.fright - dt);
    if (st.timer <= 0) {
      st.up = !st.up;
      const again = Math.abs(Math.sin(t * 12.9)); // uneven, but repeatable enough to feel deliberate
      st.timer = st.up ? 3.6 + again * 2 : 2.6 + again * 4;
    }
    const goal = found || bath || ms === 0 ? 1 : st.up && st.fright === 0 ? 1 : 0;
    // Underdamped spring: pops up with a wobble, ducks quickly.
    const k = goal > st.out ? 70 : 150;
    const steps = Math.max(1, Math.ceil(dt / 0.033));
    const h = dt / steps;
    for (let n = 0; n < steps; n++) {
      st.vel += ((goal - st.out) * k - st.vel * 9.5) * h;
      st.out = ms === 0 ? goal : THREE.MathUtils.clamp(st.out + st.vel * h, -0.05, 1.25);
    }

    const free = found ? (st.joy < 0 ? 1 : smoothstep01((st.joy - 0.7) / 1.4)) : 0;
    const roam = free * (bath ? 0 : 1);
    const bob = ms * 0.05 * Math.sin(t * 2.1);
    g.position.set(
      pos[0] + peek[0] * st.out + roam * (0.45 * Math.sin(t * 0.55) + 0.2),
      pos[1] + peek[1] * st.out + bob * (0.4 + roam) + roam * (0.5 + 0.12 * Math.sin(t * 0.9)),
      pos[2] + peek[2] * st.out + roam * (0.45 * Math.cos(t * 0.47) + 0.35),
    );
    const spin = st.joy >= 0 && st.joy < 1.1 ? smoothstep01(st.joy / 1.1) * Math.PI * 4 : 0;
    g.rotation.y = yaw + spin + ms * (0.35 * Math.sin(t * 0.8) + roam * 0.5 * Math.sin(t * 0.31));
    g.rotation.z = ms * 0.09 * Math.sin(t * 1.3);
    // Squash and stretch, and a hop of delight when found.
    const stretch = THREE.MathUtils.clamp(st.vel * 0.05, -0.22, 0.28);
    const hop = st.joy >= 0 && st.joy < 0.9 ? Math.sin((st.joy / 0.9) * Math.PI) : 0;
    g.position.y += hop * 0.5;
    const shown = st.out > 0.04 || found;
    g.visible = shown;
    g.scale.set(1.12 * (1 - stretch * 0.5), 1.12 * (1 + stretch), 1.12 * (1 - stretch * 0.5));
    hem.current.scale.y = 1 + 0.4 * ms * Math.sin(t * 4.2);
    const wave = Math.max(hop, 0.35 * (0.5 + 0.5 * Math.sin(t * 1.7)));
    armL.current.rotation.z = 0.2 + wave * 1.1;
    armR.current.rotation.z = -0.2 - wave * 1.1;
    lamp.current.visible = free > 0.05;
    lamp.current.scale.setScalar(Math.max(0.001, free));
    lamp.current.rotation.z = ms * 0.2 * Math.sin(t * 2.3);
    cloth.emissiveIntensity = 0.16 + 0.42 * nightFactor.current;

    if (pin) {
      const visible = !found && st.out > 0.3;
      if (visible) {
        g.getWorldPosition(st.world);
        st.world.y += 0.25;
        st.world.project(camera);
        const dpr = window.devicePixelRatio;
        const x = Math.round(((1 + st.world.x) * size.width * dpr) / 2) / dpr;
        const y = Math.round(((1 - st.world.y) * size.height * dpr) / 2) / dpr;
        if (st.node !== pin.node || st.x !== x || st.y !== y) {
          pin.node.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
          st.x = x;
          st.y = y;
        }
        const px = Math.max(34, Math.round(0.7 * camera.zoom));
        if (st.node !== pin.node || st.px !== px) {
          pin.node.style.width = pin.node.style.height = `${px}px`;
          st.px = px;
        }
        st.node = pin.node;
        // Linger too long without saying hello and it ducks.
        if (pin.hoverSince && performance.now() - pin.hoverSince > 2600 && !bath) {
          st.fright = 1.6;
          pin.hoverSince = 0;
        }
      }
      const visibility = visible ? 'visible' : 'hidden';
      if (pin.node.style.visibility !== visibility) pin.node.style.visibility = visibility;
    }
  });

  const cast = (geometry: THREE.BufferGeometry, material: THREE.Material = cloth) => <PieceMesh geometry={geometry} material={material} shadow />;
  return (
    <group ref={root}>
      {cast(parts.body)}
      <group ref={hem}>{cast(parts.hem)}</group>
      <PieceMesh geometry={parts.face} material={litMaterial} />
      <group ref={armL} position={[0.17, 0.2, 0.05]}>{cast(parts.arm)}</group>
      <group ref={armR} position={[-0.21, 0.2, 0.05]}>
        {cast(parts.arm)}
        <group ref={lamp} position={[-0.02, -0.13, 0.12]}>
          {cast(parts.lantern)}
          <PieceMesh geometry={parts.flame} material={litMaterial} />
        </group>
      </group>
    </group>
  );
}
