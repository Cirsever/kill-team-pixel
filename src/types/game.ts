export type TeamSide = 'player' | 'enemy';

export type OrderState = 'engage' | 'conceal';

export type BaseSize = '25mm' | '28mm' | '32mm' | '40mm' | '60x35mm';

export type ArchetypeId = 'infiltration' | 'seek_destroy' | 'recon' | 'security';

export type FactionId =
  | 'space_wolves'
  | 'angels_of_death'
  | 'plague_marines'
  | 'kommandos'
  | 'hunter_clade'
  | 'pathfinders'
  | 'legion_of_the_damned'
  | 'nobz_mob';

export type RosterVariantId =
  | 'sw_wolf_scouts'
  | 'sw_strike_pack'
  | 'aod_intercession'
  | 'pm_bubonic'
  | 'ork_kommandos'
  | 'admech_clade'
  | 'tau_pathfinders'
  | 'lotd_spectral'
  | 'ork_nobz_mob';

export type WeaponType = 'ranged' | 'melee';

export type WeaponRuleKey =
  | 'piercing_1'
  | 'piercing_2'
  | 'piercing_crit_1'
  | 'lethal_5'
  | 'rending'
  | 'balanced'
  | 'ceaseless'
  | 'severe'
  | 'stun'
  | 'blast_2'
  | 'torrent_2'
  | 'silent'
  | 'seek_light'
  | 'saturate'
  | 'devastating_2'
  | 'accurate_1'
  | 'heavy'
  | 'heavy_dash'
  | 'heavy_reposition'
  | 'shock'
  | 'brutal'
  | 'punishing';

export type HeavyRuleVariant = 'heavy' | 'heavy_dash' | 'heavy_reposition';

export type TurnActionKey =
  | 'move'
  | 'dash'
  | 'charge'
  | 'fall_back'
  | 'shoot'
  | 'fight'
  | 'guard'
  | 'door'
  | 'mission'
  | 'equipment'
  | 'unique';

export interface WeaponProfile {
  id: string;
  name: string;
  nameEn: string;
  type: WeaponType;
  range?: number;
  attacks: number;
  hit: number;
  dmgNormal: number;
  dmgCrit: number;
  rules: WeaponRuleKey[];
  isPsychic?: boolean;
  isPlasma?: boolean;
}

export interface UniqueActionDef {
  id: string;
  name: string;
  nameEn: string;
  apCost: number;
  range?: number;
  oncePerTurn?: boolean;
  oncePerBattle?: boolean;
  description: string;
  tabletopNote: string;
  effectType:
    | 'move_storm'
    | 'place_mine'
    | 'heal_ally'
    | 'buff_ally'
    | 'aoe_attack'
    | 'place_contagion'
    | 'scan_enemy'
    | 'markerlight'
    | 'squig_boom';
}

export interface PassiveTrait {
  id: string;
  name: string;
  nameEn: string;
  triggerLabel: string;
  description: string;
  tabletopNote?: string;
}

export type SpriteArchetype =
  | 'sw_scout_leader'
  | 'sw_skjald'
  | 'sw_frosteye'
  | 'sw_trapmaster'
  | 'sw_fangbearer'
  | 'fenrisian_wolf'
  | 'cyber_wolf'
  | 'sw_wg_leader'
  | 'sw_rune_priest'
  | 'sw_headtaker'
  | 'sw_grey_hunter'
  | 'sw_blood_claw'
  | 'sm_captain'
  | 'sm_grenadier'
  | 'sm_sniper'
  | 'sm_heavy'
  | 'sm_gunner'
  | 'sm_warrior'
  | 'pm_champion'
  | 'pm_caster'
  | 'pm_fighter'
  | 'pm_gunner'
  | 'pm_icon'
  | 'pm_warrior'
  | 'ork_nob'
  | 'ork_breacha'
  | 'ork_snipa'
  | 'ork_burna'
  | 'ork_rokkit'
  | 'ork_dakka'
  | 'ork_boy'
  | 'ork_squig'
  | 'adm_alpha'
  | 'adm_ruststalker'
  | 'adm_infiltrator'
  | 'adm_plasma'
  | 'adm_arquebus'
  | 'adm_surveyor'
  | 'adm_vanguard'
  | 'tau_leader'
  | 'tau_rail'
  | 'tau_ion'
  | 'tau_stealth'
  | 'tau_medic'
  | 'tau_recon_drone'
  | 'tau_shield_drone'
  | 'lotd_sergeant'
  | 'lotd_ancient'
  | 'lotd_plasma'
  | 'lotd_melta'
  | 'lotd_incinerator'
  | 'lotd_legionnaire'
  | 'nob_killa_boss'
  | 'nob_dakka_boss'
  | 'nob_hacka_boss'
  | 'nob_klobber_boss'
  | 'nob_skorcha_boss'
  | 'nob_bomb_grot'
  | 'nob_gun_grot'
  | 'nob_knife_grot';

export interface OperativeTemplate {
  templateId: string;
  name: string;
  shortName: string;
  nameEn: string;
  roleTag: string;
  apl: number;
  move: number;
  save: number;
  invulnSave?: number;
  wounds: number;
  baseSize: BaseSize;
  sprite: SpriteArchetype;
  primaryColor: string;
  secondaryColor: string;
  trimColor: string;
  weapons: WeaponProfile[];
  passives: PassiveTrait[];
  uniqueActions: UniqueActionDef[];
  canBreachWalls?: boolean;
  isBeastOrDrone?: boolean;
  doubleShootOrFight?: boolean;
  concealChargeAlways?: boolean;
}

export interface PloyCard {
  id: string;
  name: string;
  nameEn: string;
  type: 'strategy' | 'firefight';
  cpCost: number;
  description: string;
  tabletopNote: string;
}

export interface FactionSubOption {
  id: string;
  name: string;
  description: string;
}

export interface RosterDefinition {
  id: RosterVariantId;
  factionId: FactionId;
  name: string;
  subTitle: string;
  nameEn: string;
  badgeIcon: string;
  themeColor: string;
  accentColor: string;
  archetypes: ArchetypeId[];
  summary: string;
  factionRuleTitle: string;
  factionRuleDesc: string;
  tabletopIntro: string;
  subOptionsTitle?: string;
  subOptions?: FactionSubOption[];
  operatives: OperativeTemplate[];
  ploys: PloyCard[];
}

export interface FactionGroup {
  id: FactionId;
  name: string;
  nameEn: string;
  tagline: string;
  emblemType: 'wolf' | 'aquila' | 'nurgle' | 'mechanicus' | 'ork' | 'tau' | 'damned' | 'nobz';
  bannerColor: string;
  rosters: RosterDefinition[];
}

// Equipment Cards (Approved Ops Universal Equipment)
export type EquipmentId =
  | 'eq_smoke_grenade'
  | 'eq_climbing_rope'
  | 'eq_frag_pack'
  | 'eq_purity_talisman'
  | 'eq_med_stimms'
  | 'eq_barricade';

export interface EquipmentCard {
  id: EquipmentId;
  name: string;
  nameEn: string;
  icon: string;
  summary: string;
  tabletopNote: string;
}

// Battlefield & Killzone
export type KillzoneId =
  | 'volkus'
  | 'gallowdark'
  | 'fenris_rig'
  | 'armageddon'
  | 'armageddon_2'
  | 'armageddon_3'
  | 'armageddon_4'
  | 'armageddon_5'
  | 'armageddon_6';

export type FloorLevel = 1 | 2;
export type FloorViewMode = 'all_25d' | 'floor_1' | 'floor_2' | 'layer_debug';

export type TerrainTrait = 'light' | 'heavy' | 'vantage' | 'wall' | 'door' | 'obscuring' | 'hazardous';

export interface TerrainFeature {
  id: string;
  name: string;
  trait: TerrainTrait;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  isOpen?: boolean;
  twoStory?: boolean; // True when building has both 1F interior ground space & 2F upper vantage deck
  floor1Name?: string;
  floor2Name?: string;
  ladderSide?: 'left' | 'right' | 'south' | 'north';
  visualStyle:
    | 'ruin_l_wall'
    | 'vantage_deck'
    | 'barricade'
    | 'ammo_crate'
    | 'vox_mast'
    | 'bulkhead_wall'
    | 'hatch_door'
    | 'plasma_pillar'
    | 'rig_gantry'
    | 'steam_vent'
    | 'ice_fissure'
    | 'fuel_drums'
    | 'bunker'
    | 'tank_wreck';
}

export interface ObjectiveMarker {
  id: 'A' | 'B' | 'C';
  label: string;
  x: number;
  y: number;
  securedBy?: TeamSide | null;
  lootedThisTurnPlayer?: boolean;
  lootedThisTurnEnemy?: boolean;
  transmittedThisTurnPlayer?: boolean;
  transmittedThisTurnEnemy?: boolean;
}

export interface KillzoneMap {
  id: KillzoneId;
  series?: 'volkus' | 'gallowdark' | 'fenris_rig' | 'armageddon';
  mapNumber?: number;
  name: string;
  nameEn: string;
  subtitle: string;
  boardWidth: number;
  boardHeight: number;
  groundPalette: {
    bg: string;
    mid: string;
    road: string;
    accent: string;
  };
  specialRuleSummary: string;
  tabletopNote: string;
  terrains: TerrainFeature[];
  objectives: ObjectiveMarker[];
}

// Approved Ops Cards
export type CritOpId =
  | 'secure'
  | 'transmission'
  | 'loot'
  | 'extraction'
  | 'signal_pulse'
  | 'sequence_code';

export interface CritOpCard {
  id: CritOpId;
  name: string;
  nameEn: string;
  missionActionName?: string;
  missionActionAp?: number;
  shortRule: string;
  scoringRule: string;
  tabletopNote: string;
}

export type TacOpId =
  | 'stalk_target'
  | 'implant'
  | 'champion'
  | 'rout'
  | 'flank'
  | 'surge_forward'
  | 'central_control'
  | 'contain'
  | 'blood_ritual'
  | 'flare_signal';

export interface TacOpCard {
  id: TacOpId;
  archetype: ArchetypeId;
  archetypeName: string;
  name: string;
  nameEn: string;
  revealCondition: string;
  scoringDesc: string;
  maxVp: number;
}

export type PrimaryOpChoice = 'crit' | 'tac' | 'kill';

// Per-Operative Weapon & Personal Wargear Customization
export interface OperativeCustomization {
  weaponOptionId?: string;
  personalGearIds?: string[];
  initialOrder?: OrderState;
}

export type SquadCustomConfig = Record<string, OperativeCustomization>;

// Live Operative Instance in Battle
export interface OperativeInstance {
  uid: string;
  side: TeamSide;
  template: OperativeTemplate;
  x: number;
  y: number;
  elevation?: FloorLevel; // 1 = 1F Ground / Lower Interior (default), 2 = 2F Upper Vantage Deck
  hp: number;
  maxHp: number;
  ap: number;
  maxAp: number;
  aplModifier: number;
  order: OrderState;
  orderDeclaredThisActivation?: boolean;
  activatedThisTurn: boolean;
  counteractedThisTurn: boolean;
  isCounteracting?: boolean; // True when acting in 1AP Counteract window (Move capped at 2")
  hasMovedThisActivation: boolean;
  hasDashedThisActivation: boolean;
  hasChargedThisTurn: boolean;
  hasShotHeavyThisActivation?: boolean;
  heavyShotRuleThisActivation?: HeavyRuleVariant | null;
  actionsPerformedThisTurn?: TurnActionKey[];
  shootCountThisActivation: number;
  fightCountThisActivation: number;
  ironHaloUsed: boolean;
  fangSaveUsed: boolean;
  onGuard: boolean;
  obscuredBuff: boolean;
  omnispexScanned: boolean;
  markerlights: number;
  implanted: boolean;
  isChampionTarget?: boolean;
  inReserve?: boolean; // Legion of the Damned Arrive in Time of Need
  pyromortisBoost?: number; // Temporary +1 Pyromortis from Vexilla Mortis
  riledTokens?: number; // Nobz Mob Riled token (0..1)
  chargeRemainingInches?: number; // Remaining charge move distance for 'Ere We Go!
  stunUntilNextActivation?: boolean; // KT3E Stun (-1 APL) persists until next activation ends
  usedOnceBattleActions: string[];
  usedOnceTurnActions: string[];
  personalGearIds?: string[];
  damageDealt?: number;
  killsCount?: number;
  facing: 'left' | 'right';
  hitFlashUntil?: number;
}

export interface BattlefieldZoneToken {
  id: string;
  type: 'storm' | 'contagion' | 'haywire_mine' | 'smoke' | 'manifestation';
  owner: TeamSide;
  x: number;
  y: number;
  radius: number;
  label: string;
}

export interface TargetingPreview {
  valid: boolean;
  distanceInches: number;
  inCover: boolean;
  coverType: 'none' | 'light' | 'heavy';
  obscured: boolean;
  vantageBonus: boolean;
  vantageBreaksConceal: boolean;
  vantageRevealedConceal?: boolean;
  bunkerProtected?: boolean;
  blockedReason?: string;
  coachTip: string;
}

export interface MovePreview {
  valid: boolean;
  destX: number;
  destY: number;
  destElevation?: FloorLevel;
  isTwoStoryBuildingAtDest?: boolean;
  buildingNameAtDest?: string;
  waypoints: Array<{ x: number; y: number }>;
  totalInches: number;
  climbPenaltyInches: number;
  maxInches: number;
  inCoverFromEnemies: number;
  onVantage: boolean;
  inStorm: boolean;
  contestedObjectives: string[];
  reasonIfInvalid?: string;
  autoClamped?: boolean;
}

export interface RolledDie {
  id: string;
  value: number;
  status: 'crit' | 'normal' | 'fail' | 'auto_cover' | 'auto_cover_crit' | 'discarded';
  rerolled?: boolean;
}

export type ShootingStage =
  | 'confirm_target'
  | 'roll_attack'
  | 'roll_defense'
  | 'settled';

export interface ShootingResolutionState {
  stage: ShootingStage;
  apCost: number;
  attackerId: string;
  defenderId: string;
  weapon: WeaponProfile;
  targeting: TargetingPreview;
  expectedAttackDice: number;
  expectedHit: number;
  expectedCrit: number;
  expectedDefenseDice: number;
  expectedSave: number;
  expectedAutoCover: number;
  expectedAutoCoverCrit?: boolean;
  previewModifiers: string[];
  attackDice: RolledDie[];
  defenseDice: RolledDie[];
  piercingApplied: number;
  attackerRerolled: boolean;
  defenderRerolled: boolean;
  phase: 'rolling' | 'resolved';
  finalNormalHits: number;
  finalCritHits: number;
  totalDamage: number;
  drSavedDamage: number;
  drRolls?: Array<{ val: number; saved: boolean }>;
  ironHaloSaved: number;
  accurateRetainedCount?: number;
  rerolledAttackCount?: number;
  punishingRetainedCount?: number;
  riledAvailableAtStart?: boolean;
  riledSpentInAction?: boolean;
  riledIgnoreRoll?: number;
  riledIgnoredDamage?: number;
  riledGainedInAction?: boolean;
  riledEligibleNormalDamage?: number;
  luckyGrotUsedAtk?: boolean;
  luckyGrotUsedDef?: boolean;
  upForAScrapUsed?: boolean;
  isGuardOverwatch?: boolean;
  isBlastSecondary?: boolean;
  resumeAiActorId?: string;
  summaryLines: string[];
}

export type MeleeStage =
  | 'confirm_target'
  | 'roll_attacker'
  | 'roll_defender'
  | 'duel';

export interface MeleeDuelState {
  stage: MeleeStage;
  attackerId: string;
  defenderId: string;
  attackerWeapon: WeaponProfile;
  defenderWeapon: WeaponProfile;
  atkExpectedDice: number;
  atkExpectedHit: number;
  atkExpectedCrit: number;
  defExpectedDice: number;
  defExpectedHit: number;
  defExpectedCrit: number;
  previewModifiers: string[];
  attackerPool: RolledDie[];
  defenderPool: RolledDie[];
  attackerRawRolls: RolledDie[];
  defenderRawRolls: RolledDie[];
  activeTurn: 'attacker' | 'defender';
  attackerHp: number;
  defenderHp: number;
  shockUsedByAtk?: boolean;
  shockUsedByDef?: boolean;
  stunAppliedToDef?: boolean;
  stunAppliedToAtk?: boolean;
  attackerStartedWithRiled?: boolean;
  defenderStartedWithRiled?: boolean;
  attackerSpentRiled?: boolean;
  defenderSpentRiled?: boolean;
  attackerRiledIgnoreEnabled?: boolean;
  defenderRiledIgnoreEnabled?: boolean;
  attackerRiledStrikeArmed?: boolean;
  defenderRiledStrikeArmed?: boolean;
  duffUpActive?: boolean;
  luckyGrotUsedAtk?: boolean;
  luckyGrotUsedDef?: boolean;
  log: string[];
  finished: boolean;
  resumeAiActorId?: string;
  coachRecommendation?: {
    action: 'strike' | 'parry';
    dieId: string;
    reason: string;
  };
}

export type ActiveActionMode =
  | 'idle'
  | 'move'
  | 'dash'
  | 'fall_back'
  | 'charge'
  | 'shoot'
  | 'fight'
  | 'unique_action'
  | 'throw_smoke'
  | 'throw_eq_frag'
  | 'place_eq_barricade'
  | 'strategy_place_storm';

export interface FloatingEffect {
  id: string;
  type: 'damage' | 'heal' | 'beam' | 'slash' | 'explosion' | 'callout';
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  text?: string;
  color: string;
  createdAt: number;
}

export interface ScoreBreakdown {
  critVp: number;
  tacVp: number;
  killVp: number;
  primaryBonusVp: number;
}

export type GameMode = 'pve' | 'pvp' | 'online_pvp';
export type AiDifficulty = 'recruit' | 'veteran';

export interface TeamRuntimeState {
  side: TeamSide;
  roster: RosterDefinition;
  cp: number;
  lastCpGain?: number;
  lastCpGainReason?: string;
  activePloys: string[];
  selectedSubOptionId: string;
  equipment: EquipmentId[];
  usedEquipmentIds: EquipmentId[];
  tacOp: TacOpCard;
  tacOpRevealed: boolean;
  tacOpProgress: number;
  primaryOp: PrimaryOpChoice;
  startingOperatives: number;
  score: ScoreBreakdown;
  freeRerollAvailable: boolean;
  usedWolfteethThisTurn: boolean;
  materialisedThisTurn?: number;
  signalPulsedThisTurn?: boolean;
  sequenceCodedObjectives?: Array<'A' | 'B' | 'C'>;
  sssshhhhPreMoveCoords?: Record<string, { x: number; y: number }>;
}

export interface StrategyPhaseInfo {
  rolled: boolean;
  decided: boolean;
  playerRoll: number;
  enemyRoll: number;
  winnerSide: TeamSide | null;
  rerollUsed: boolean;
  tieBreakNote?: string;
  prevInitiativeSide?: TeamSide | null;
  stormRepositionedPlayer: boolean;
  stormRepositionedEnemy: boolean;
  cpAwardedForTp?: boolean;
}

export interface TutorialState {
  active: boolean;
  step: number; // 1..4
  completedSteps: number[];
}

export interface LastMoveTrace {
  side: TeamSide;
  opUid?: string;
  opName: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromFloor?: FloorLevel;
  toFloor?: FloorLevel;
  actionLabel: string;
  movedAt?: number;
}

export interface PuzzleMeta {
  id: string;
  title: string;
  difficultyLabel: string;
  goalDesc: string;
  hintText: string;
  targetEnemyTemplateId?: string;
  targetObjectiveId?: 'A' | 'B' | 'C';
  requireAllEnemiesSlain?: boolean;
}

export interface ChatBubbleState {
  side: TeamSide;
  speakerName: string;
  text: string;
  createdAt: number;
}

export interface MatchClockConfig {
  enabled: boolean;
  stepSeconds: number; // e.g. 60s (1m) or 90s (1m30s)
  reserveSeconds: number; // e.g. 180s (3m) or 300s (5m)
  blitzSeconds: number; // 10s per move once reserveSeconds === 0
}

export type GameOverReason =
  | 'wipeout_enemy'
  | 'wipeout_player'
  | 'mutual_wipeout'
  | 'turns_completed'
  | 'resign_player'
  | 'resign_enemy'
  | 'agreed_draw'
  | 'puzzle_solved'
  | 'puzzle_failed';

export interface GameState {
  screen: 'setup' | 'battle' | 'gameover';
  mode: GameMode;
  onlineRole?: TeamSide; // 'player' (Host Blue) or 'enemy' (Guest Red) when mode === 'online_pvp'
  roomCode?: string;
  isRankedMatch?: boolean;
  turnClockSeconds?: number; // legacy step clock compat
  clockConfig?: MatchClockConfig;
  playerReserveSeconds?: number;
  enemyReserveSeconds?: number;
  targetMoveFloor?: FloorLevel;
  floorViewMode?: FloorViewMode;
  fastDiceMode?: boolean;
  puzzleMeta?: PuzzleMeta;
  lastMoveTrace?: LastMoveTrace | null;
  chatBubble?: ChatBubbleState | null;
  stateVersion: number;
  aiDifficulty: AiDifficulty;
  coachMode: boolean;
  tutorial?: TutorialState;
  turningPoint: number;
  phase: 'deployment' | 'strategy' | 'firefight' | 'battle_end';
  deployingSide?: TeamSide;
  deploymentPresetIndex?: number;
  gameOverReason?: GameOverReason;
  winner?: TeamSide | 'draw';
  gameOverSummary?: string;
  strategyInfo: StrategyPhaseInfo;
  initiativeSide: TeamSide;
  activeTurnSide: TeamSide;
  isCounteractWindow: boolean;
  selectedOperativeId: string | null;
  actionMode: ActiveActionMode;
  selectedWeaponId: string | null;
  selectedUniqueActionId: string | null;
  killzone: KillzoneMap;
  critOp: CritOpCard;
  player: TeamRuntimeState;
  enemy: TeamRuntimeState;
  operatives: OperativeInstance[];
  zoneTokens: BattlefieldZoneToken[];
  shootingModal: ShootingResolutionState | null;
  pendingShootingQueue?: Array<{
    attackerId: string;
    defenderId: string;
    weaponId: string;
    isBlastSecondary?: boolean;
    resumeAiActorId?: string;
  }>;
  meleeModal: MeleeDuelState | null;
  inspectOperativeId: string | null;
  battleLog: string[];
  aiBanner: string | null;
  effects: FloatingEffect[];
  cosmetics?: MatchCosmeticsLoadout;
  bootcampStageId?: string;
}

export interface MatchCosmeticsLoadout {
  playerSkinId?: string;
  enemySkinId?: string;
  playerPedestalId?: string;
  enemyPedestalId?: string;
  playerVfxId?: string;
  enemyVfxId?: string;
  mapThemeId?: string;
}

