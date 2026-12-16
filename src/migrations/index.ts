import * as secure_media from './20261215_230000_secure_media';
import * as reviewLog from "./20261215_203000_review_log";
import * as closed_fragments from "./20261215_120000_closed_fragments";
import * as migration_20261210_215200_initial from "./20261210_215200_initial";
import * as migration_20261211_230118_roles_and_stages from "./20261211_230118_roles_and_stages";

export const migrations = [
  {
    up: migration_20261210_215200_initial.up,
    down: migration_20261210_215200_initial.down,
    name: "20261210_215200_initial",
  },
  {
    up: migration_20261211_230118_roles_and_stages.up,
    down: migration_20261211_230118_roles_and_stages.down,
    name: "20261211_230118_roles_and_stages",
  },
  { ...closed_fragments, name: "20261215_120000_closed_fragments" },
  { ...reviewLog, name: "20261215_203000_review_log" },
  { ...secure_media, name: '20261215_230000_secure_media' },
];
