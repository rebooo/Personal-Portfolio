import type { ComponentType } from 'react';
import type { Prop } from '../../../types/chunk';
import { Anvil } from './Anvil';
import { Bookshelf } from './Bookshelf';
import { Campfire } from './Campfire';
import { Lantern } from './Lantern';
import { Trophy } from './Trophy';

/** Prop registry – add a new prop by adding a component + a `Prop` union member. */
export const PROPS: Record<Prop, ComponentType> = {
  campfire: Campfire,
  anvil: Anvil,
  bookshelf: Bookshelf,
  lantern: Lantern,
  trophy: Trophy,
};
