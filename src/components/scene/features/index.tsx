import { useQuality } from '../quality';
import type { ChunkData, Feature } from '../voxel';
import { Boo } from './Boo';
import { LavaEmbers } from '../LavaEmbers';
import { Critters } from './Critters';
import { CrownBee } from './CrownBee';
import { FloatingBook } from './FloatingBook';
import { GlowSprites } from './Glows';
import { AnvilGlow, BrazierFlames, CampfireFlames, FurnaceGlow, LanternGlow, TrophyCup } from './Props';
import { Keeper } from './Keepers';
import { Lamp } from './Lamp';
import { Mill, Spillway } from './Skyworks';
import { LavaFall } from './LavaFall';
import { Smoke } from './Smoke';
import { ArcadeScreen, Pennant, seaFrom } from './Weatherwork';

/**
 * Feature registry: biomes (and props) emit typed `Feature` records; this maps each kind to the small component that
 * renders it. To add a feature: add a member to the `Feature` union (`voxel.ts`), write a component here, add a case.
 */
function FeatureView({ data, feature, seed }: { data: ChunkData; feature: Feature; seed: string }) {
  const level = useQuality();
  if (level === 0 && ['critters', 'smoke', 'embers'].includes(feature.kind)) return null;
  switch (feature.kind) {
    case 'mill':
      return <Mill pos={feature.pos} />;
    case 'lavaFall':
      return <LavaFall pos={feature.pos} yaw={feature.yaw} fall={feature.pos[1] - seaFrom(seed)} />;
    case 'spillway':
      return <Spillway pos={feature.pos} fall={feature.pos[1] - seaFrom(seed)} />;
    case 'smoke':
      return <Smoke pos={feature.pos} scale={feature.scale} />;
    case 'lamp':
      return <Lamp pos={feature.pos} />;
    case 'keeper':
      return <Keeper who={feature.who} pos={feature.pos} yaw={feature.yaw} range={feature.range} />;
    case 'boo':
      return <Boo id={seed} pos={feature.pos} peek={feature.peek} yaw={feature.yaw} bath={feature.bath} />;
    case 'screen':
      return <ArcadeScreen pos={feature.pos} />;
    case 'pennant':
      return <Pennant pos={feature.pos} />;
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
      return <>
        <Critters butterflies={feature.butterflies} fireflies={feature.fireflies} seed={seed} />
        {feature.butterflies.length > 0 && (level >= 3 || seed === 'spawn') &&
          <CrownBee data={data} patches={feature.butterflies} />}
      </>;
    case 'glows':
      return <GlowSprites items={feature.items} />;
    case 'flames':
      return <BrazierFlames sites={feature.sites} />;
    case 'embers':
      return <LavaEmbers sources={feature.sources} seed={`${seed}|forge`} />;
  }
}

export function Features({ data, seed }: { data: ChunkData; seed: string }) {
  return (
    <>
      {data.features.map((f, i) => (
        <FeatureView data={data} key={i} feature={f} seed={seed} />
      ))}
    </>
  );
}
