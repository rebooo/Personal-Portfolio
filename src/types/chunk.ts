export type Biome = 'plains' | 'workshop' | 'library' | 'beacon' | 'mountain' | 'arcade';
export type Prop = 'campfire' | 'anvil' | 'bookshelf' | 'lantern' | 'trophy';
export type Category = 'about' | 'project' | 'experience' | 'contact' | 'milestone' | 'personal';

export interface ChunkLinks {
  github?: string;
  demo?: string;
  external?: string;
  resume?: string;
  linkedin?: string;
  email?: string;
}

export interface Chunk {
  id: string;
  /** Integer grid coordinates [x, z]. May be negative. */
  grid: [number, number];
  /** Independently floating island, without bridge landings on its neighbours. */
  detached?: boolean;
  /** Show the owner's voxel character wandering this island's paths (use on one chunk). */
  avatar?: boolean;
  biome: Biome;
  prop?: Prop;
  /**
   * Optional island height above the base plane, in world units (may be negative). Default per biome
   * (beacon +1.5, mountain +0.6, library +0.25, plains 0, workshop −0.5) plus a small hashed jitter (±0.2).
   */
  elevation?: number;
  title: string;
  category: Category;
  /** "YYYY-MM" or "YYYY-MM-DD" */
  date?: string;
  summary: string;
  sections?: { title: string; entries: string[] }[];
  tags: string[];
  /** string = paragraphs (split on blank lines); array = bullet points */
  content: string | string[];
  links?: ChunkLinks;
  /** Optional .glb path (relative to BASE_URL). Overrides the procedural visual. */
  model?: string;
}
