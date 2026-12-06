import type { ChunkLinks } from '../types/chunk';

const ABSOLUTE = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

/** Resolve a public/ asset path (e.g. "resume.pdf") against Vite's BASE_URL. */
export function resolveAsset(path: string): string {
  if (ABSOLUTE.test(path)) return path;
  return import.meta.env.BASE_URL + path.replace(/^\/+/, '');
}

export type LinkKind = keyof ChunkLinks;

export function linkHref(kind: LinkKind, value: string): string {
  if (kind === 'email') return value.startsWith('mailto:') ? value : `mailto:${value}`;
  if (kind === 'resume') return resolveAsset(value);
  return value;
}
