import type { Feature } from '../voxel';
import { BeaconBeam } from './BeaconBeam';
import { LavaEmbers } from '../LavaEmbers';
import { Critters } from './Critters';
import { FloatingBook } from './FloatingBook';
import { GlowSprites } from './Glows';
import { AnvilGlow, BrazierFlames, CampfireFlames, FurnaceGlow, LanternGlow, TrophyCup } from './Props';
import { Mill, Spillway } from './Skyworks';
import { LavaFall } from './LavaFall';
import { Smoke } from './Smoke';

/**
 * Feature registry: biomes (and props) emit typed `Feature` records; this maps each kind to the small component that
 * renders it. To add a feature: add a member to the `Feature` union (`voxel.ts`), write a component here, add a case.
 */
function FeatureView({ feature, seed }: { feature: Feature; seed: string }) {
  switch (feature.kind) {
    case 'mill':
      return <Mill pos={feature.pos} />;
    case 'lavaFall':
      return <LavaFall pos={feature.pos} yaw={feature.yaw} />;
    case 'spillway':
      return <Spillway pos={feature.pos} />;
    case 'smoke':
      return <Smoke pos={feature.pos} scale={feature.scale} />;
    case 'beam':
      return <BeaconBeam position={feature.pos} />;
    case 'floatingBook':
      return <FloatingBook pos={feature.pos} />;
    case 'furnaceGlow':
      return <FurnaceGlow pos={feature.pos} rotY={feature.rotY} />;
    case 'lantern':
      return <LanternGlow pos={feature.pos} />;
    case 'campfire':
      return <CampfireFlames pos={feature.pos} />;
    case 'anvilGlow':
      return <AnvilGlow pos={feature.pos} />;
    case 'trophy':
      return <TrophyCup pos={feature.pos} />;
    case 'critters':
      return <Critters butterflies={feature.butterflies} fireflies={feature.fireflies} seed={seed} />;
    case 'glows':
      return <GlowSprites items={feature.items} />;
    case 'flames':
      return <BrazierFlames sites={feature.sites} />;
    case 'embers':
      return <LavaEmbers sources={feature.sources} seed={`${seed}|forge`} />;
  }
}

export function Features({ features, seed }: { features: Feature[]; seed: string }) {
  return (
    <>
      {features.map((f, i) => (
        <FeatureView key={i} feature={f} seed={seed} />
      ))}
    </>
  );
}
