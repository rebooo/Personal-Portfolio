import { Block } from './shared';

const GOLD = '#e6b422';

export function Trophy() {
  return (
    <group rotation={[0, Math.PI / 4, 0]}>
      <Block p={[0, 0.1, 0]} s={[0.5, 0.2, 0.5]} c="#5a5d66" />
      <Block p={[0, 0.25, 0]} s={[0.32, 0.1, 0.32]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
      <Block p={[0, 0.4, 0]} s={[0.1, 0.2, 0.1]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
      <Block p={[0, 0.65, 0]} s={[0.36, 0.3, 0.36]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
      <Block p={[0.24, 0.68, 0]} s={[0.1, 0.16, 0.08]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
      <Block p={[-0.24, 0.68, 0]} s={[0.1, 0.16, 0.08]} c={GOLD} metal={0.5} rough={0.4} emissive="#4a3500" />
    </group>
  );
}
