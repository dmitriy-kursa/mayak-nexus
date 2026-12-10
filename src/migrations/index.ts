import * as migration_20261210_215200_initial from './20261210_215200_initial';

export const migrations = [
  {
    up: migration_20261210_215200_initial.up,
    down: migration_20261210_215200_initial.down,
    name: '20261210_215200_initial'
  },
];
