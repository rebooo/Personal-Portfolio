import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { worldBox } from '../../data/loadChunks';
import { advanceDaylight, daylight } from './daylight';
import { MAX_DT } from './motion';
import { load, tiers, useQuality } from './quality';
import { skyLayers } from './skyLayers';

/**
 * Three lights, one story: a single hard key (sun or moon) that casts every shadow, a hemisphere that fills shade with
 * the colour of the sky above and the clouds below, and a faint rim from behind so silhouettes never sink into the sea.
 * There is no flat ambient light – shade is always a colour, never a grey wash.
 */
export function Lighting() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const tier = tiers[useQuality()];
  const lastShadow = useRef(-Infinity);
  const sun = useRef<THREE.DirectionalLight>(null);
  const rim = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);

  // Covers every island plus the water-line around them, so long evening shadows land on the clouds.
  const radius = useMemo(() => Math.hypot(worldBox.width, worldBox.depth) / 2 + 5, []);
  const mapSize = Math.min(tier.shadow, gl.capabilities.maxTextureSize);
  // Seen from a low sun the archipelago is a wide, shallow strip, so the map is one too.
  const mapHeight = Math.round(mapSize * 0.75);
  const layers = skyLayers();
  const centreY = (layers.top + layers.sea) / 2;
  const tall = (layers.top - layers.sea) / 2 + 2;

  useLayoutEffect(() => {
    const l = sun.current;
    if (!l) return;
    l.target.position.set(worldBox.cx, centreY, worldBox.cz);
    scene.add(l.target);
    gl.shadowMap.autoUpdate = false;
    lastShadow.current = -Infinity;
    const c = l.shadow.camera;
    c.left = -radius;
    c.right = radius;
    c.near = 1;
    c.far = radius * 4 + 60;
    c.updateProjectionMatrix();
    return () => {
      scene.remove(l.target);
      l.shadow.dispose();
      gl.shadowMap.autoUpdate = true;
    };
  }, [scene, radius, centreY, mapSize, gl]);

  // Before everything else that reads the palette this frame.
  useFrame(({ clock }, dt) => {
    const previousTime = daylight.time;
    advanceDaylight(Math.min(dt, MAX_DT));
    const d = daylight;
    // Rotating the camera has no effect on a world-space sun shadow.
    const every = 1 / (load.strained ? 8 : tier.shadowHz) - 0.004;
    if (mapSize && (previousTime !== daylight.time || clock.elapsedTime - lastShadow.current >= every)) {
      const c = sun.current?.shadow.camera;
      const reach = Math.min(radius, radius * d.dir.y + tall * Math.hypot(d.dir.x, d.dir.z));
      if (c && Math.abs(c.top - reach) > 0.01) {
        c.top = reach;
        c.bottom = -reach;
        c.updateProjectionMatrix();
      }
      gl.shadowMap.needsUpdate = true;
      lastShadow.current = clock.elapsedTime;
    }
    if (sun.current) {
      sun.current.color.copy(d.sun);
      sun.current.intensity = d.sunI;
      sun.current.position.set(worldBox.cx, centreY, worldBox.cz).addScaledVector(d.dir, radius * 2 + 20);
    }
    if (hemi.current) {
      hemi.current.color.copy(d.sky);
      hemi.current.groundColor.copy(d.ground);
      hemi.current.intensity = d.fill;
    }
    if (rim.current) {
      rim.current.color.copy(d.low).lerp(d.sky, 0.4);
      rim.current.intensity = 0.55 + 0.25 * d.night;
      rim.current.position.set(-d.dir.x * 10, 5, -Math.abs(d.dir.z) * 10 - 8);
    }
  }, -50);

  return (
    <>
      <hemisphereLight ref={hemi} />
      <directionalLight ref={rim} />
      <directionalLight
        key={mapSize}
        ref={sun}
        castShadow={mapSize > 0}
        shadow-mapSize={[mapSize, mapHeight]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.035}
        shadow-radius={2.4}
      />
    </>
  );
}
