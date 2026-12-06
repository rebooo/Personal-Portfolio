import { Block } from './shared';

const BOOKS = ['#c0392b', '#2e86c1', '#27ae60', '#f1c40f', '#8e44ad', '#ecf0f1', '#e67e22'];
const SHELVES = [0.04, 0.36, 0.68];

export function Bookshelf() {
  return (
    // Rotate so the open face points toward the iso camera (+x, +z).
    <group rotation={[0, Math.PI / 4, 0]}>
      <Block p={[0, 0.5, -0.1]} s={[1, 1, 0.08]} c="#5a3d27" />
      <Block p={[-0.5, 0.5, 0]} s={[0.08, 1, 0.28]} c="#6b4a2f" />
      <Block p={[0.5, 0.5, 0]} s={[0.08, 1, 0.28]} c="#6b4a2f" />
      <Block p={[0, 1.02, 0]} s={[1.08, 0.08, 0.3]} c="#7a5535" />
      {SHELVES.map((y, r) => (
        <group key={y}>
          <Block p={[0, y, 0]} s={[1, 0.06, 0.28]} c="#7a5535" />
          {Array.from({ length: 6 }, (_, i) => {
            const h = 0.17 + ((i * 7 + r * 3) % 4) * 0.025;
            return (
              <Block
                key={i}
                p={[-0.36 + i * 0.145, y + 0.03 + h / 2, 0.02]}
                s={[0.11, h, 0.2]}
                c={BOOKS[(i + r * 2) % BOOKS.length]}
              />
            );
          })}
        </group>
      ))}
    </group>
  );
}
