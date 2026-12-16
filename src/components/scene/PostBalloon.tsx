import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { chunks } from '../../data/loadChunks';
import { nightFactor, useWorldStore } from '../../state/useWorldStore';
import { cameraFit } from './CameraRig';
import { boxesGeometry } from './mesher';
import { interaction, sceneTime, smoothstep01 } from './motion';
import type { DecorBox, Vec3 } from './voxel';

function airMail() {
  const boxes: DecorBox[] = [];
  const box = (p: Vec3, s: Vec3, c: number, rotZ = 0) => boxes.push({ p, s, c, rotZ });
  const red = 0xe34635, ivory = 0xffedba, gold = 0xffbc38, oak = 0x884532;
  // Each strip spans the full depth of one gore. The alternating stripes taper into the brass collar.
  const radii = [2, 3, 4, 5, 6, 7, 7, 8, 8, 8, 8, 7, 7, 6, 5, 3];
  radii.forEach((r, y) => {
    for (let x = -r; x < r; x++) {
      const z = Math.round(Math.sqrt(r * r - (x + 0.5) ** 2));
      const stripe = Math.floor(Math.acos((x + 0.5) / r) * 5 / Math.PI);
      let fabric = stripe % 2 ? ivory : red;
      if (y === 4 || y === 14) fabric = gold;
      if (y === 5 && x % 3 === 0) fabric = gold;
      box([x + 0.5, y, 0], [1, 1, z * 2], fabric);
    }
  });
  box([0, 15.9, 0], [4, 0.8, 4], red);
  box([0, 16.5, 0], [2, 0.5, 2], gold);
  box([0, -1, 0], [4, 1, 4], oak);
  box([0, -1.7, 0], [3.8, 0.5, 3.8], gold);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    box([x * 2.7, -3.5, z * 2], [0.26, 7.4, 0.26], 0x5a3840, x * 0.08);
  }
  box([0, -8.5, 0], [5.5, 3, 4.4], 0xb96b37);
  box([0, -7, 0], [6.4, 0.8, 5.2], oak);
  box([0, -9.8, 0], [5.8, 0.5, 4.6], oak);
  box([0, -8.35, 2.25], [3.6, 2, 0.2], ivory);
  for (const sign of [-1, 1]) box([sign * 0.8, -8.05, 2.4], [1.95, 0.32, 0.2], red, sign * 0.55);
  // A tiny pilot in a flying cap, looking over the edge of the basket.
  box([0, -5.6, 0.8], [2.4, 2, 2.2], 0xe69f6c);
  box([0, -4.6, 0.75], [2.8, 1, 2.6], 0x603746);
  for (const x of [-0.65, 0.65]) box([x, -5.5, 2], [0.35, 0.45, 0.25], 0x252437);
  return boxesGeometry(boxes)!;
}

const contact = chunks.find(c => c.category === 'contact');

/** A distant courier on the sky layer. It recedes out of frame on close inspection. */
export function PostBalloon() {
  const mesh = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>>(null);
  const geometry = useMemo(airMail, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const hovered = useRef(false);
  useFrame(({ camera, size }) => {
    const balloon = mesh.current;
    if (!balloon) return;
    const t = sceneTime.current;
    const ratio = camera.zoom / cameraFit.current;
    const small = size.width / size.height < 1.18;
    const x = (small ? -0.75 : -0.76) + 0.045 * Math.sin(t * 0.083) - 0.08 * camera.matrixWorld.elements[8];
    const y = (small ? 0.53 : 0.32) + 0.035 * Math.sin(t * 0.41);
    const k = 1 - smoothstep01((ratio - 1.02) / 0.4);
    balloon.visible = k > 0 && size.height > (small ? 710 : 520);
    balloon.position.set(x, y, -0.36).unproject(camera);
    balloon.quaternion.copy(camera.quaternion);
    balloon.rotateY(0.32 + Math.sin(t * 0.24) * 0.18);
    balloon.rotateX(0.13);
    balloon.rotateZ(0.048 * Math.sin(t * 0.53));
    const px = Math.min(size.width * 0.008, size.height * (small ? 0.0036 : 0.0063));
    balloon.scale.setScalar(Math.max(0.001, k * px / camera.zoom));
    balloon.material.emissiveIntensity = nightFactor.current * 0.08 + (hovered.current ? 0.12 : 0);
  });
  return <mesh ref={mesh} geometry={geometry}
    onPointerOver={() => { if (contact && !interaction.active) { hovered.current = true; document.body.style.cursor = 'pointer'; } }}
    onPointerOut={() => { hovered.current = false; document.body.style.cursor = ''; }}
    onClick={e => {
      if (!contact || e.delta > 5 || !mesh.current?.visible) return;
      e.stopPropagation();
      useWorldStore.getState().select(contact.id);
    }}>
    <meshStandardMaterial vertexColors roughness={1} emissive="#ff9940" />
  </mesh>;
}
