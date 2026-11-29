// #51 plain data the 3D cast runs on (kept apart from three / Phaser so tests can read it)

/** Each type's own gait (falls back to 'walk'). */
export const GAIT: Record<string, string> = {
  shambler: 'stumble',
  brute: 'slow_orc_walk_inplace',
  bloater: 'slow_orc_walk_inplace',
  boomer: 'limping_walk_inplace',
  armored: 'limping_walk_1_inplace',
  spitter: 'injured_walk_inplace',
  stalker: 'sneaky_walk_inplace',
  screamer: 'unsteady_walk_inplace',
  broodmother: 'unsteady_walk_inplace',
  butcher: 'monster_walk',
  warden: 'monster_walk',
  hound: 'dog_run',
  runner: 'lean_forward_sprint_inpl',
};
