import * as migration_20261210_215200_initial from './20261210_215200_initial';
import * as migration_20261211_230118_roles_and_stages from './20261211_230118_roles_and_stages';
import * as migration_20261215_120000_closed_fragments from './20261215_120000_closed_fragments';
import * as migration_20261215_203000_review_log from './20261215_203000_review_log';
import * as migration_20261215_230000_secure_media from './20261215_230000_secure_media';
import * as migration_20261216_093544_media_entity_link from './20261216_093544_media_entity_link';
import * as migration_20261216_175557_quick_report from './20261216_175557_quick_report';
import * as migration_20261217_141219_v0_4_0_openings from './20261217_141219_v0_4_0_openings';
import * as migration_20261218_120000_v0_5_0_chronicle from './20261218_120000_v0_5_0_chronicle';
import * as migration_20261219_120000_v0_5_1_applications from './20261219_120000_v0_5_1_applications';
import * as migration_20261219_142637_20261219_150000_v0_6_0_approvals from './20261219_142637_20261219_150000_v0_6_0_approvals';
import * as migration_20261221_120000_v0_6_5_search from './20261221_120000_v0_6_5_search';
import * as migration_20261222_120000_v0_6_6_proposals from './20261222_120000_v0_6_6_proposals';
import * as migration_20261225_120000_v0_6_16_favorites from './20261225_120000_v0_6_16_favorites';

export const migrations = [
  {
    up: migration_20261210_215200_initial.up,
    down: migration_20261210_215200_initial.down,
    name: '20261210_215200_initial',
  },
  {
    up: migration_20261211_230118_roles_and_stages.up,
    down: migration_20261211_230118_roles_and_stages.down,
    name: '20261211_230118_roles_and_stages',
  },
  {
    up: migration_20261215_120000_closed_fragments.up,
    down: migration_20261215_120000_closed_fragments.down,
    name: '20261215_120000_closed_fragments',
  },
  {
    up: migration_20261215_203000_review_log.up,
    down: migration_20261215_203000_review_log.down,
    name: '20261215_203000_review_log',
  },
  {
    up: migration_20261215_230000_secure_media.up,
    down: migration_20261215_230000_secure_media.down,
    name: '20261215_230000_secure_media',
  },
  {
    up: migration_20261216_093544_media_entity_link.up,
    down: migration_20261216_093544_media_entity_link.down,
    name: '20261216_093544_media_entity_link',
  },
  {
    up: migration_20261216_175557_quick_report.up,
    down: migration_20261216_175557_quick_report.down,
    name: '20261216_175557_quick_report',
  },
  {
    up: migration_20261217_141219_v0_4_0_openings.up,
    down: migration_20261217_141219_v0_4_0_openings.down,
    name: '20261217_141219_v0_4_0_openings',
  },
  {
    up: migration_20261218_120000_v0_5_0_chronicle.up,
    down: migration_20261218_120000_v0_5_0_chronicle.down,
    name: '20261218_120000_v0_5_0_chronicle',
  },
  {
    up: migration_20261219_120000_v0_5_1_applications.up,
    down: migration_20261219_120000_v0_5_1_applications.down,
    name: '20261219_120000_v0_5_1_applications',
  },
  {
    up: migration_20261219_142637_20261219_150000_v0_6_0_approvals.up,
    down: migration_20261219_142637_20261219_150000_v0_6_0_approvals.down,
    name: '20261219_142637_20261219_150000_v0_6_0_approvals'
  },
  {
    up: migration_20261221_120000_v0_6_5_search.up,
    down: migration_20261221_120000_v0_6_5_search.down,
    name: '20261221_120000_v0_6_5_search',
  },
  {
    up: migration_20261222_120000_v0_6_6_proposals.up,
    down: migration_20261222_120000_v0_6_6_proposals.down,
    name: '20261222_120000_v0_6_6_proposals',
  },
  {
    up: migration_20261225_120000_v0_6_16_favorites.up,
    down: migration_20261225_120000_v0_6_16_favorites.down,
    name: '20261225_120000_v0_6_16_favorites',
  },
];
