import * as migration_20261210_215200_initial from './20261210_215200_initial';
import * as migration_20261211_230118_roles_and_stages from './20261211_230118_roles_and_stages';

export const migrations = [
  {
    up: migration_20261210_215200_initial.up,
    down: migration_20261210_215200_initial.down,
    name: '20261210_215200_initial',
  },
  {
    up: migration_20261211_230118_roles_and_stages.up,
    down: migration_20261211_230118_roles_and_stages.down,
    name: '20261211_230118_roles_and_stages'
  },
];
