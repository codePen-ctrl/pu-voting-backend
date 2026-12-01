import type { Migration } from "./types.js";

import migration001 from "./001_initial.js";
import migration002 from "./002_voting_rooms.js";
import migration003 from "./003_candidates.js";
import migration004 from "./004_candidate_photo.js";
import migration005 from "./005_candidate_photos.js";
import migration006 from "./006_votes.js";
import migration007 from "./007_results_publication.js";

export const migrations: Migration[] = [
    migration001,
    migration002,
    migration003,
    migration004,
    migration005,
    migration006,
    migration007
];