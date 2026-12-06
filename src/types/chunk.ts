export type Biome = 'plains' | 'workshop' | 'library' | 'beacon' | 'mountain';
export type Prop = 'campfire' | 'anvil' | 'bookshelf' | 'lantern' | 'trophy';
export type Category = 'about' | 'project' | 'experience' | 'contact' | 'milestone';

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
  biome: Biome;
  prop?: Prop;
  title: string;
  category: Category;
  /** "YYYY-MM" or "YYYY-MM-DD" */
  date?: string;
  summary: string;
  tags: string[];
  /** string = paragraphs (split on blank lines); array = bullet points */
  content: string | string[];
  links?: ChunkLinks;
  /** Optional .glb path (relative to BASE_URL). Overrides the procedural visual. */
  model?: string;
}
