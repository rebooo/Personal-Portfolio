import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { nightFactor } from '../../../state/useWorldStore';
import { motionScale, sceneTime } from '../motion';
import { load } from '../quality';
import { BEE_SCALE, flyBee, planFlight } from './beeFlight';
import type { ChunkData, Vec3 } from '../voxel';
import { b, Part, useParts } from './Figure';

/** The little passenger from the arrival balloon, gathering pollen. Forward is +Z. */
export function CrownBee({ data, patches }: { data: ChunkData; patches: Vec3[] }) {
  const flight = useMemo(() => planFlight(data, patches), [data, patches]);
  const bee = useRef<Group>(null);
  const left = useRef<Group>(null);
  const right = useRef<Group>(null);
  const ink = 0x442635;
  const gold = 0xffbd27;
  const parts = useParts(() => ({
    body: [
      b([0, 0, 0], [8, 7, 11], gold),
      b([0, -2.5, 0], [8.1, 2.1, 11.1], 0xffdf83),
      b([0, 0, -3.4], [8.2, 7.2, 1.9], ink),
      b([0, 0, 0.6], [8.2, 7.2, 1.7], ink),
      b([0, 4, 3], [5, 1, 3], 0xff9523),
      b([0, 5.5, 3], [1, 2, 1], 0xffed67),
      ...[-1, 1].flatMap(s => [
        b([s * 2.5, 0.4, 5.6], [1.3, 2, 0.5], ink),
        b([s * 3, -1.3, 5.6], [1.6, 0.8, 0.4], 0xf57b52),
        b([s * 2, 5, 3], 1.2, 0xffed67),
      ]),
    ],
    wing: [b([2.6, 0, 0], [5.4, 0.55, 3.2], 0xd6faff), b([5.7, 0, 0], [1, 0.55, 2], 0xffffff)],
  }));

  useFrame(() => {
    const g = bee.current!;
    g.visible = !load.strained && nightFactor.current < 0.98;
    if (!g.visible) return;
    const t = sceneTime.current + flight.patch[0];
    const fly = motionScale.current * (1 - nightFactor.current);
    const a = flyBee(flight, sceneTime.current, fly, g.position);
    g.rotation.set(0.2 + 0.18 * Math.sin(2 * a), -a, 0.1 * Math.cos(a), 'YXZ');
    g.scale.setScalar(BEE_SCALE * Math.min(1, (1 - nightFactor.current) * 4));
    left.current!.rotation.z = 0.62 + 0.56 * Math.sin(t * 31) * fly;
    right.current!.rotation.z = Math.PI - left.current!.rotation.z;
  });
  return (
    <group ref={bee} name="Crown bee">
      <Part geometry={parts.body} shadow={false} />
      <group ref={left} position={[2, 3, -1]}><Part geometry={parts.wing} shadow={false} /></group>
      <group ref={right} position={[-2, 3, -1]}><Part geometry={parts.wing} shadow={false} /></group>
    </group>
  );
}
