import type { Feature } from '../voxel';
import { BeaconBeam } from './BeaconBeam';
import { Critters } from './Critters';
import { FloatingBook } from './FloatingBook';
import { AnvilGlow, CampfireFlames, FurnaceGlow, LanternGlow, TrophyCup } from './Props';
import { Smoke } from './Smoke';

/**
 * Feature registry: biomes (and props) emit typed `Feature` records; this maps each kind to the small component that
 * renders it. To add a feature: add a member to the `Feature` union (`voxel.ts`), write a component here, add a case.
 */
function FeatureView({ feature, seed }: { feature: Feature; seed: string }) {
  switch (feature.kind) {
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
