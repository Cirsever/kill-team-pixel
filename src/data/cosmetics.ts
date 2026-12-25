import type {
  FactionId,
  KillzoneMap,
  RosterVariantId,
  SpriteArchetype,
} from '../types/game';

/**
 * Kill Team: Chibi Ops — Zero Pay-to-Win Unlock Catalog & Cosmetic Definitions.
 *
 * Pure TypeScript module with zero DOM / browser / WeChat runtime globals (WX-08).
 * Strictly isolated from combat/geometry/gameLogic simulation rules (INV-10).
 */

export const DEFAULT_SKIN_ID = 'skin_default' as const;
export const DEFAULT_PEDESTAL_ID = 'pedestal_tactical_glass' as const;
export const DEFAULT_VFX_ID = 'vfx_standard' as const;
export const DEFAULT_MAP_THEME_ID = 'map_theme_classic' as const;
export const DEFAULT_AVATAR_ID = 'avatar_sw_scout' as const;

export const STARTER_FREE_ROSTER_IDS: readonly RosterVariantId[] = [
  'aod_intercession',
  'sw_wolf_scouts',
  'ork_kommandos',
] as const;

export const DEFAULT_OWNED_COSMETIC_IDS: readonly string[] = [
  DEFAULT_SKIN_ID,
  DEFAULT_PEDESTAL_ID,
  DEFAULT_VFX_ID,
  DEFAULT_MAP_THEME_ID,
] as const;

export type GroundPalette = KillzoneMap['groundPalette'];

export interface RosterUnlockMeta {
  rosterId: RosterVariantId;
  factionId: FactionId;
  name: string;
  nameEn: string;
  tier: 'starter' | 't1' | 't2' | 't3';
  tierLabel: string;
  priceGold: number;
  isStarterFree: boolean;
  archetypeSummary: string;
}

export interface TeamSkinDef {
  id: string;
  factionId: FactionId | 'all';
  name: string;
  nameEn: string;
  description: string;
  priceGold: number;
  isDefault?: boolean;
  tintHex: string;
  additiveHex?: string;
  badgeAccent: string;
  hueShiftDeg: number;
  satScale: number;
  lightnessOffset?: number;
  tintStrength: number;
}

export type PedestalPatternKind =
  | 'tactical_glass'
  | 'aquila_gold'
  | 'warp_balefire'
  | 'ork_scrap_saw'
  | 'fenris_rune'
  | 'mechanicus_cog';

export interface PedestalStyleDef {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  priceGold: number;
  isDefault?: boolean;
  unlockHint?: string;
  /** Strictly <= 0.22 per INV-11 so terrain & objectives beneath miniatures remain crystal clear. */
  centerAlpha: number;
  rimPrimaryHex: string;
  rimAccentHex: string;
  pattern: PedestalPatternKind;
}

export type DiceSkinClassName =
  | 'dice-skin-standard'
  | 'dice-skin-plasma'
  | 'dice-skin-ork'
  | 'dice-skin-gold'
  | 'dice-skin-bone';

export type VfxSfxPreset = 'standard' | 'plasma' | 'waaagh' | 'imperial' | 'soulfire';

export interface CombatVfxStyleDef {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  priceGold: number;
  isDefault?: boolean;
  diceSkinClass: DiceSkinClassName;
  dicePreviewLabel: string;
  sfxPreset: VfxSfxPreset;
  particlePrimaryHex: string;
  particleSecondaryHex: string;
  particleEndHex: string;
  additive: boolean;
  shockwaveRing?: boolean;
}

export type AmbientParticleKind = 'none' | 'ash_embers' | 'polar_snow' | 'acid_rain';

export interface MapThemeDef {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  priceGold: number;
  isDefault?: boolean;
  blendHex: string;
  bgBlend: number;
  midBlend: number;
  roadBlend: number;
  accentHex: string;
  accentBlend: number;
  ambientParticleKind: AmbientParticleKind;
  /** Capped <= 24 for low-end & Mini-Game 60fps/10fps frame budget. */
  ambientMaxParticles: number;
  ambientColorA: string;
  ambientColorB: string;
  previewGradient: string;
}

export interface CommanderAvatarDef {
  id: string;
  name: string;
  factionId: FactionId;
  sprite: SpriteArchetype;
  templateId: string;
  borderColor: string;
  titleTag: string;
}

export type CosmeticCategory = 'team_skin' | 'pedestal' | 'combat_vfx' | 'map_theme';

// ============================================================================
// 1. All 9 Official Roster Unlock Entries (3 Free Starters + 6 Gold Tiers)
// ============================================================================
export const ROSTER_UNLOCK_CATALOG: readonly RosterUnlockMeta[] = [
  {
    rosterId: 'aod_intercession',
    factionId: 'angels_of_death',
    name: '死亡天使 · 星际战士',
    nameEn: 'Angels of Death',
    tier: 'starter',
    tierLabel: '免费首发',
    priceGold: 0,
    isStarterFree: true,
    archetypeSummary: '6 人全能精英标杆：阿斯塔特双射/双砍、铁光环连长、战团战术灵活切换',
  },
  {
    rosterId: 'sw_wolf_scouts',
    factionId: 'space_wolves',
    name: '太空野狼 · 狼群侦察兵',
    nameEn: 'Wolf Scouts',
    tier: 'starter',
    tierLabel: '免费首发',
    priceGold: 0,
    isStarterFree: true,
    archetypeSummary: '6 人风暴潜行突袭：召唤 6" 元素风暴遮蔽火线、携芬里斯巨狼猎杀',
  },
  {
    rosterId: 'ork_kommandos',
    factionId: 'kommandos',
    name: '兽人特战兵 · 绿皮突击队',
    nameEn: 'Ork Kommandos',
    tier: 'starter',
    tierLabel: '免费首发',
    priceGold: 0,
    isStarterFree: true,
    archetypeSummary: '8 人花式诡计奇袭：隐蔽态直接冲锋、破墙锤穿实心墙、炸弹史奎格自爆',
  },
  {
    rosterId: 'sw_strike_pack',
    factionId: 'space_wolves',
    name: '太空野狼 · 动力甲猎杀群',
    nameEn: 'Space Wolves Strike Pack',
    tier: 't1',
    tierLabel: 'T1 入门扩展',
    priceGold: 600,
    isStarterFree: false,
    archetypeSummary: '6 人重甲狂野冲锋：鲁斯之子冲锋狂怒加成 + 风暴盾硬撼（野狼第二编制）',
  },
  {
    rosterId: 'pm_bubonic',
    factionId: 'plague_marines',
    name: '死亡守卫 · 瘟疫战帮',
    nameEn: 'Plague Marines',
    tier: 't1',
    tierLabel: 'T1 入门扩展',
    priceGold: 800,
    isStarterFree: false,
    archetypeSummary: '6 人高容错铁桶推进：5+ 恶心顽强免伤、施毒减伤、腐蝇毒雾守点',
  },
  {
    rosterId: 'admech_clade',
    factionId: 'hunter_clade',
    name: '机械神教 · 猎杀支队',
    nameEn: 'Hunter Clade',
    tier: 't2',
    tierLabel: 'T2 进阶协同',
    priceGold: 1000,
    isStarterFree: false,
    archetypeSummary: '7 人教条切换刺杀：每轮切换万机指令、全知测绘破掩体、跨音速双剑收割',
  },
  {
    rosterId: 'tau_pathfinders',
    factionId: 'pathfinders',
    name: '钛帝国 · 探路者与潜行队',
    nameEn: "T'au Pathfinders",
    tier: 't2',
    tierLabel: 'T2 进阶协同',
    priceGold: 1200,
    isStarterFree: false,
    archetypeSummary: '7 人超远火力协同：标记光束叠层增伤、磁轨步枪恐怖穿甲、无人机护主',
  },
  {
    rosterId: 'lotd_spectral',
    factionId: 'legion_of_the_damned',
    name: '咒缚军团',
    nameEn: 'Legion of the Damned',
    tier: 't3',
    tierLabel: 'T3 哈米吉多顿传奇',
    priceGold: 1500,
    isStarterFree: false,
    archetypeSummary: '8 人(2场上+6预备)幽魂降临：每轮具现 2 名亡火军团、亡火升腾、免受伤减速',
  },
  {
    rosterId: 'ork_nobz_mob',
    factionId: 'nobz_mob',
    name: '兽人老大队',
    nameEn: 'Ork Nobz Mob',
    tier: 't3',
    tierLabel: 'T3 哈米吉多顿传奇',
    priceGold: 1500,
    isStarterFree: false,
    archetypeSummary: '8 人(5老大+3屁精)重型暴徒：暴躁指示物 1D6/+1D3 抉择、屁精双射与 8 官方团策',
  },
];

// ============================================================================
// 2. Procedural Team Skins (1 Default + 8 Factions x 2 = 17 Total)
// ============================================================================
export const TEAM_SKINS: readonly TeamSkinDef[] = [
  {
    id: 'skin_default',
    factionId: 'all',
    name: '标准战团原厂涂装',
    nameEn: 'Standard Chapter Colors',
    description: '原版高清战棋立绘经典配色，完整保留各阵营官方涂装质感。',
    priceGold: 0,
    isDefault: true,
    tintHex: '#ffffff',
    badgeAccent: '#78909c',
    hueShiftDeg: 0,
    satScale: 1,
    tintStrength: 0,
  },
  // Angels of Death
  {
    id: 'skin_aod_imperial_gold',
    factionId: 'angels_of_death',
    name: '帝国圣金禁卫',
    nameEn: 'Imperial Sanctified Gold',
    description: '圣金精金甲镀层配绯红肩缘，彰显帝皇禁卫般的庄严荣光。',
    priceGold: 450,
    tintHex: '#ffd54f',
    additiveHex: '#2e1f00',
    badgeAccent: '#c62828',
    hueShiftDeg: 175,
    satScale: 1.12,
    tintStrength: 0.42,
  },
  {
    id: 'skin_aod_raven_obsidian',
    factionId: 'angels_of_death',
    name: '暗鸦黑甲潜影',
    nameEn: 'Raven Obsidian Stealth',
    description: '哑光黑曜石降饱和隐秘装甲配冷白鹰徽，潜行于暗影之中。',
    priceGold: 350,
    tintHex: '#263238',
    badgeAccent: '#eceff1',
    hueShiftDeg: 0,
    satScale: 0.25,
    lightnessOffset: -0.08,
    tintStrength: 0.38,
  },
  // Space Wolves
  {
    id: 'skin_sw_frost_13th',
    factionId: 'space_wolves',
    name: '芬里斯冰霜十三连',
    nameEn: 'Fenrisian 13th Frost',
    description: '极寒冰川青蓝涂装与霜白符文，重现失落第十三连的凛冬传说。',
    priceGold: 400,
    tintHex: '#4dd0e1',
    additiveHex: '#0a222b',
    badgeAccent: '#e0f7fa',
    hueShiftDeg: -18,
    satScale: 1.1,
    tintStrength: 0.38,
  },
  {
    id: 'skin_sw_blood_maw',
    factionId: 'space_wolves',
    name: '血爪赤狼猎群',
    nameEn: 'Bloodmaw Crimson Pack',
    description: '铁锈暗红猎杀战纹覆盖动力甲与皮毛，宣告残酷血猎开启。',
    priceGold: 350,
    tintHex: '#c62828',
    badgeAccent: '#ff5252',
    hueShiftDeg: 145,
    satScale: 1.08,
    tintStrength: 0.36,
  },
  // Plague Marines
  {
    id: 'skin_pm_pallid_hand',
    factionId: 'plague_marines',
    name: '苍白腐疫卫队',
    nameEn: 'The Pallid Hand',
    description: '叛乱前象牙白骨陶钢搭配铜绿锈迹，散发古老而肃杀的衰败气息。',
    priceGold: 400,
    tintHex: '#dfd8c0',
    badgeAccent: '#4db6ac',
    hueShiftDeg: -12,
    satScale: 0.38,
    lightnessOffset: 0.08,
    tintStrength: 0.44,
  },
  {
    id: 'skin_pm_glooming_lords',
    factionId: 'plague_marines',
    name: '幽暗腐沼领主',
    nameEn: 'Glooming Lords',
    description: '深渊黑绿重甲镶嵌剧毒荧光饰边，宛如从死沼缓步而来的铁壁。',
    priceGold: 350,
    tintHex: '#1f2a24',
    additiveHex: '#0b2404',
    badgeAccent: '#76ff03',
    hueShiftDeg: 15,
    satScale: 0.55,
    lightnessOffset: -0.1,
    tintStrength: 0.4,
  },
  // Ork Kommandos
  {
    id: 'skin_kom_blood_axes',
    factionId: 'kommandos',
    name: '血斧迷彩特遣',
    nameEn: 'Blood Axes Camo',
    description: '废墟赤褐战术迷彩，最具“战术头脑”的狡诈血斧部落涂装。',
    priceGold: 350,
    tintHex: '#a93226',
    badgeAccent: '#d4ac0d',
    hueShiftDeg: -55,
    satScale: 0.95,
    tintStrength: 0.35,
  },
  {
    id: 'skin_kom_sneaky_purple',
    factionId: 'kommandos',
    name: '紫影潜行小子',
    nameEn: 'Sneaky Purple Boyz',
    description: '传说潜行皇家紫——“因为从来没人见过紫色的兽人！”',
    priceGold: 400,
    tintHex: '#8e24aa',
    additiveHex: '#1c0524',
    badgeAccent: '#ce93d8',
    hueShiftDeg: 165,
    satScale: 1.15,
    tintStrength: 0.4,
  },
  // Ork Nobz Mob
  {
    id: 'skin_nobz_bad_moons',
    factionId: 'nobz_mob',
    name: '恶月黄金牙豪门',
    nameEn: 'Bad Moons Flash',
    description: '炫富明黄重甲板与鎏金战纹，用最闪亮的装备砸碎对手。',
    priceGold: 450,
    tintHex: '#fbc02d',
    additiveHex: '#261c00',
    badgeAccent: '#fff176',
    hueShiftDeg: 42,
    satScale: 1.18,
    tintStrength: 0.44,
  },
  {
    id: 'skin_nobz_evil_sunz',
    factionId: 'nobz_mob',
    name: '邪日赤红飙客',
    nameEn: 'Evil Sunz Red',
    description: '“红色跑得更快！”烈焰赤红重甲与灼热冲锋气势。',
    priceGold: 400,
    tintHex: '#e53935',
    badgeAccent: '#ff8a65',
    hueShiftDeg: -12,
    satScale: 1.15,
    tintStrength: 0.4,
  },
  // Hunter Clade (AdMech)
  {
    id: 'skin_adm_metallica',
    factionId: 'hunter_clade',
    name: '米塔利卡纯白神机',
    nameEn: 'Forge World Metalica',
    description: '圣洁纯白罩袍与赤铜义体，象征米塔利卡铸造世界的无瑕圣仪。',
    priceGold: 400,
    tintHex: '#eceff1',
    badgeAccent: '#d84315',
    hueShiftDeg: 0,
    satScale: 0.22,
    lightnessOffset: 0.12,
    tintStrength: 0.46,
  },
  {
    id: 'skin_adm_ryza_plasma',
    factionId: 'hunter_clade',
    name: '莱扎等离子橙袍',
    nameEn: 'Forge World Ryza',
    description: '莱扎铸造世界炽橙长袍配等离子电弧辉光，专为高能火力而生。',
    priceGold: 350,
    tintHex: '#fb8c00',
    additiveHex: '#241200',
    badgeAccent: '#4dd0e1',
    hueShiftDeg: 28,
    satScale: 1.15,
    tintStrength: 0.38,
  },
  // T'au Pathfinders
  {
    id: 'skin_tau_farsight',
    factionId: 'pathfinders',
    name: '远见赤色黎明',
    nameEn: 'Farsight Enclaves',
    description: '远见飞地黎明深红配炭灰战甲，无畏追寻独立上上善道。',
    priceGold: 450,
    tintHex: '#b71c1c',
    badgeAccent: '#cfd8dc',
    hueShiftDeg: -24,
    satScale: 1.12,
    tintStrength: 0.4,
  },
  {
    id: 'skin_tau_sacea',
    factionId: 'pathfinders',
    name: '萨西亚都市幽蓝',
    nameEn: "Sa'cea Sept Urban",
    description: '萨西亚猎群都市钢蓝迷彩配琥珀标线，专精密集废墟巷战。',
    priceGold: 350,
    tintHex: '#3949ab',
    badgeAccent: '#ffab40',
    hueShiftDeg: 185,
    satScale: 1.05,
    tintStrength: 0.38,
  },
  // Legion of the Damned
  {
    id: 'skin_lotd_warp_emerald',
    factionId: 'legion_of_the_damned',
    name: '幽冥碧火咒缚',
    nameEn: 'Warp Emerald Flames',
    description: '亚空间碧绿魂火缠绕幽青骸骨，散发摄人心魄的异界灵压。',
    priceGold: 500,
    tintHex: '#00e676',
    additiveHex: '#002614',
    badgeAccent: '#69f0ae',
    hueShiftDeg: 110,
    satScale: 1.2,
    tintStrength: 0.38,
  },
  {
    id: 'skin_lotd_ashen_revenant',
    factionId: 'legion_of_the_damned',
    name: '灰烬白骨复仇者',
    nameEn: 'Ashen Revenant',
    description: '苍白骨甲覆满燃尽灰烬与紫罗兰余烬，沉默降临终结战局。',
    priceGold: 400,
    tintHex: '#cfd8dc',
    additiveHex: '#1a0a24',
    badgeAccent: '#ab47bc',
    hueShiftDeg: 240,
    satScale: 0.45,
    lightnessOffset: 0.08,
    tintStrength: 0.36,
  },
];

// ============================================================================
// 3. Miniature Translucent Glass Pedestal Styles (6 Total, centerAlpha <= 0.22)
// ============================================================================
export const PEDESTAL_STYLES: readonly PedestalStyleDef[] = [
  {
    id: 'pedestal_tactical_glass',
    name: '标准战术玻璃底座',
    nameEn: 'Tactical Glass Base',
    description: '经典半透玻璃中心 + 敌我清晰单环 + 中心定位准星，脚下地形一目了然。',
    priceGold: 0,
    isDefault: true,
    centerAlpha: 0.14,
    rimPrimaryHex: '#4fc3f7',
    rimAccentHex: '#ffffff',
    pattern: 'tactical_glass',
  },
  {
    id: 'pedestal_aquila_gold',
    name: '神圣双头鹰金环底座',
    nameEn: 'Sanctified Aquila Gold',
    description: '双层帝皇鎏金外环配东南西北 4 枚微雕鹰翼刻度线。',
    priceGold: 500,
    unlockHint: '新兵训练营第 3 关首通免费赠送，或使用 500 🪙 解锁',
    centerAlpha: 0.15,
    rimPrimaryHex: '#f5c542',
    rimAccentHex: '#fff3b0',
    pattern: 'aquila_gold',
  },
  {
    id: 'pedestal_warp_balefire',
    name: '亚空间幽炎光环',
    nameEn: 'Warp Balefire Halo',
    description: '紫青渐变虚线秘法内环与外沿柔和幽光描边，神秘而不遮挡地砖。',
    priceGold: 550,
    centerAlpha: 0.16,
    rimPrimaryHex: '#b388ff',
    rimAccentHex: '#18ffff',
    pattern: 'warp_balefire',
  },
  {
    id: 'pedestal_ork_scrap_saw',
    name: '兽人废铁锯齿底座',
    nameEn: 'Ork Scrap Saw Rim',
    description: '8 颗铆钉圆点搭配黄黑警示斜纹锯齿外沿，粗犷废土工业风。',
    priceGold: 450,
    centerAlpha: 0.15,
    rimPrimaryHex: '#ffca28',
    rimAccentHex: '#263238',
    pattern: 'ork_scrap_saw',
  },
  {
    id: 'pedestal_fenris_rune',
    name: '芬里斯寒霜符文环',
    nameEn: 'Fenrisian Frost Runes',
    description: '6 枚冰晶菱形符文角标 + 冰蓝高光内切椭圆，凛冽北境战团风格。',
    priceGold: 450,
    centerAlpha: 0.15,
    rimPrimaryHex: '#4dd0e1',
    rimAccentHex: '#e0f7fa',
    pattern: 'fenris_rune',
  },
  {
    id: 'pedestal_mechanicus_cog',
    name: '万机神教齿轮刻度',
    nameEn: 'Cog Mechanicum Rim',
    description: '12 齿机械教齿轮刻度外圈配黄铜细内环，精密校准每一英寸站位。',
    priceGold: 450,
    centerAlpha: 0.14,
    rimPrimaryHex: '#d4a359',
    rimAccentHex: '#e57373',
    pattern: 'mechanicus_cog',
  },
];

// ============================================================================
// 4. Combat Particle VFX & Pixel D6 Dice Skin Bundles (5 Total)
// ============================================================================
export const COMBAT_VFX_STYLES: readonly CombatVfxStyleDef[] = [
  {
    id: 'vfx_standard',
    name: '标准战术火控 (默认)',
    nameEn: 'Standard Fire Control',
    description: '经典弹道曳光、十字斩痕、受击白闪与象牙精钢像素骰。',
    priceGold: 0,
    isDefault: true,
    diceSkinClass: 'dice-skin-standard',
    dicePreviewLabel: '经典象牙/精钢像素骰',
    sfxPreset: 'standard',
    particlePrimaryHex: '#fff59d',
    particleSecondaryHex: '#ff8a65',
    particleEndHex: '#616161',
    additive: false,
  },
  {
    id: 'vfx_plasma_arc',
    name: '暴击电浆火花 + 等离子蓝骰',
    nameEn: 'Plasma Arc & Overcharge Dice',
    description: '命中与暴击迸发叠加态青白电弧火花尾迹，配套过载幽蓝发光骰。',
    priceGold: 500,
    diceSkinClass: 'dice-skin-plasma',
    dicePreviewLabel: '过载幽蓝发光边框骰',
    sfxPreset: 'plasma',
    particlePrimaryHex: '#84ffff',
    particleSecondaryHex: '#ffffff',
    particleEndHex: '#0091ea',
    additive: true,
  },
  {
    id: 'vfx_waaagh_shockwave',
    name: 'WAAAGH! 震波 + 兽人赤铁骰',
    nameEn: 'WAAAGH! Shockwave & Scrap Dice',
    description: '爆炸与近战扩散锯齿冲击波环及赤橙废铁火星，配套赤红铆钉重铁骰。',
    priceGold: 500,
    diceSkinClass: 'dice-skin-ork',
    dicePreviewLabel: '赤红铆钉重铁骰',
    sfxPreset: 'waaagh',
    particlePrimaryHex: '#ff6e40',
    particleSecondaryHex: '#ffd740',
    particleEndHex: '#bf360c',
    additive: false,
    shockwaveRing: true,
  },
  {
    id: 'vfx_imperial_sanctified',
    name: '帝皇圣焰雷霆 + 圣金鹰骰',
    nameEn: 'Imperial Sanctified & Gold Dice',
    description: '暴击与格挡迸发鎏金闪电光点与圣洁十字星芒，配套皇家圣金黑点骰。',
    priceGold: 600,
    diceSkinClass: 'dice-skin-gold',
    dicePreviewLabel: '皇家圣金黑点骰',
    sfxPreset: 'imperial',
    particlePrimaryHex: '#ffe57f',
    particleSecondaryHex: '#ffffff',
    particleEndHex: '#ff8f00',
    additive: true,
  },
  {
    id: 'vfx_warp_soulfire',
    name: '幽冥碧火残影 + 咒缚骸骨骰',
    nameEn: 'Warp Soulfire & Bone Dice',
    description: '射束与斩击附带碧绿至紫罗兰漂浮魂火余烬，配套焦黑骨白碧火骰。',
    priceGold: 550,
    diceSkinClass: 'dice-skin-bone',
    dicePreviewLabel: '焦黑骨白碧火点数骰',
    sfxPreset: 'soulfire',
    particlePrimaryHex: '#69f0ae',
    particleSecondaryHex: '#b388ff',
    particleEndHex: '#4a148c',
    additive: true,
  },
];

// ============================================================================
// 5. Stylized Killzone Map Themes (4 Total, 100% static-cached palette + <= 24 ambient)
// ============================================================================
export const MAP_THEMES: readonly MapThemeDef[] = [
  {
    id: 'map_theme_classic',
    name: '经典暗黑战锤 (默认)',
    nameEn: 'Classic Grimdark',
    description: '完整保留 9 张官方杀戮区原厂美术调色板，零环境粒子干扰。',
    priceGold: 0,
    isDefault: true,
    blendHex: '#000000',
    bgBlend: 0,
    midBlend: 0,
    roadBlend: 0,
    accentHex: '#000000',
    accentBlend: 0,
    ambientParticleKind: 'none',
    ambientMaxParticles: 0,
    ambientColorA: '#ffffff',
    ambientColorB: '#ffffff',
    previewGradient: 'linear-gradient(135deg, #635c4e 0%, #8a8270 50%, #4b5254 100%)',
  },
  {
    id: 'map_theme_armageddon_ash',
    name: '哈米吉多顿赤红灰烬风暴',
    nameEn: 'Armageddon Ash Storm',
    description: '焦土赤褐地面混色配缓慢斜向飘散的橙红余烬火星。',
    priceGold: 500,
    blendHex: '#6e3422',
    bgBlend: 0.34,
    midBlend: 0.3,
    roadBlend: 0.28,
    accentHex: '#b84a27',
    accentBlend: 0.4,
    ambientParticleKind: 'ash_embers',
    ambientMaxParticles: 20,
    ambientColorA: '#ff8a3d',
    ambientColorB: '#ffd54f',
    previewGradient: 'linear-gradient(135deg, #4a2016 0%, #8a3d24 55%, #d86b2e 100%)',
  },
  {
    id: 'map_theme_fenris_polar',
    name: '芬里斯极夜寒霜',
    nameEn: 'Fenris Polar Frost',
    description: '极夜深蓝岩板混色与冷白霜边，伴随轻柔飘落的冰晶雪尘。',
    priceGold: 500,
    blendHex: '#233b54',
    bgBlend: 0.38,
    midBlend: 0.32,
    roadBlend: 0.34,
    accentHex: '#a7d8f0',
    accentBlend: 0.42,
    ambientParticleKind: 'polar_snow',
    ambientMaxParticles: 22,
    ambientColorA: '#e1f5fe',
    ambientColorB: '#80deea',
    previewGradient: 'linear-gradient(135deg, #1b2f45 0%, #375a78 55%, #a7d8f0 100%)',
  },
  {
    id: 'map_theme_hive_acid_neon',
    name: '巢都霓虹酸雨',
    nameEn: 'Underhive Acid Neon',
    description: '下巢暗青黑底色配青绿琥珀高对比警示线及细微斜向酸雨丝。',
    priceGold: 550,
    blendHex: '#142b2e',
    bgBlend: 0.42,
    midBlend: 0.36,
    roadBlend: 0.38,
    accentHex: '#26c6da',
    accentBlend: 0.45,
    ambientParticleKind: 'acid_rain',
    ambientMaxParticles: 24,
    ambientColorA: '#64ffda',
    ambientColorB: '#aeea00',
    previewGradient: 'linear-gradient(135deg, #0d1f24 0%, #1d4347 55%, #4de8b8 100%)',
  },
];

// ============================================================================
// 6. Commander Chibi Portrait Avatars (8 Options, 1 Per Official Faction)
// ============================================================================
export const COMMANDER_AVATARS: readonly CommanderAvatarDef[] = [
  {
    id: 'avatar_sw_scout',
    name: '芬里斯灰猎队长',
    factionId: 'space_wolves',
    sprite: 'sw_scout_leader',
    templateId: 'ws_pack_leader',
    borderColor: '#4dd0e1',
    titleTag: '太空野狼',
  },
  {
    id: 'avatar_aod_captain',
    name: '阿斯塔特连长',
    factionId: 'angels_of_death',
    sprite: 'sm_captain',
    templateId: 'sm_captain',
    borderColor: '#42a5f5',
    titleTag: '死亡天使',
  },
  {
    id: 'avatar_ork_nob',
    name: '特战绿皮老大',
    factionId: 'kommandos',
    sprite: 'ork_nob',
    templateId: 'ork_nob',
    borderColor: '#66bb6a',
    titleTag: '兽人特战兵',
  },
  {
    id: 'avatar_pm_champion',
    name: '瘟疫冠军领主',
    factionId: 'plague_marines',
    sprite: 'pm_champion',
    templateId: 'pm_champion',
    borderColor: '#9ccc65',
    titleTag: '死亡守卫',
  },
  {
    id: 'avatar_adm_alpha',
    name: '万机游侠阿尔法',
    factionId: 'hunter_clade',
    sprite: 'adm_alpha',
    templateId: 'adm_alpha',
    borderColor: '#ef5350',
    titleTag: '机械神教',
  },
  {
    id: 'avatar_tau_leader',
    name: '沙斯威战术队长',
    factionId: 'pathfinders',
    sprite: 'tau_leader',
    templateId: 'tau_leader',
    borderColor: '#ffa726',
    titleTag: '钛帝国',
  },
  {
    id: 'avatar_lotd_sergeant',
    name: '亡火咒缚士官',
    factionId: 'legion_of_the_damned',
    sprite: 'lotd_sergeant',
    templateId: 'lotd_sergeant',
    borderColor: '#ff7043',
    titleTag: '咒缚军团',
  },
  {
    id: 'avatar_nobz_boss',
    name: '铁颚杀手老大',
    factionId: 'nobz_mob',
    sprite: 'nob_killa_boss',
    templateId: 'nob_killa_boss',
    borderColor: '#ffd54f',
    titleTag: '兽人老大队',
  },
];

export const TOTAL_COLLECTIBLE_COSMETICS =
  TEAM_SKINS.length +
  PEDESTAL_STYLES.length +
  COMBAT_VFX_STYLES.length +
  MAP_THEMES.length;

// ============================================================================
// Pure Color & Palette Math Helpers
// ============================================================================

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [128, 128, 128];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const rr = clampByte(r).toString(16).padStart(2, '0');
  const gg = clampByte(g).toString(16).padStart(2, '0');
  const bb = clampByte(b).toString(16).padStart(2, '0');
  return `#${rr}${gg}${bb}`;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) {
    return [0, 0, l];
  }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h / 6, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 1) + 1) % 1;
  const sn = clamp01(s);
  const ln = clamp01(l);
  if (sn === 0) {
    const v = clampByte(ln * 255);
    return [v, v, v];
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (tIn: number): number => {
    let t = tIn;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [
    clampByte(hue2rgb(hn + 1 / 3) * 255),
    clampByte(hue2rgb(hn) * 255),
    clampByte(hue2rgb(hn - 1 / 3) * 255),
  ];
}

export function blendHexColor(baseHex: string, targetHex: string, weight: number): string {
  const w = clamp01(weight);
  if (w <= 0) return baseHex;
  const [br, bg, bb] = hexToRgb(baseHex);
  const [tr, tg, tb] = hexToRgb(targetHex);
  return rgbToHex(
    br + (tr - br) * w,
    bg + (tg - bg) * w,
    bb + (tb - bb) * w
  );
}

/**
 * Pure luminance-preserving pixel transformer adapted from LittleJS tintImageData (MIT).
 * Preserves transparent background (a < 16), pure black outlines (Y < 0.13),
 * and pure white eye/specular highlights (Y > 0.91) untouched.
 */
export function transformSkinPixelRgba(
  r: number,
  g: number,
  b: number,
  a: number,
  skin: TeamSkinDef,
  precomputedTintRgb?: readonly [number, number, number],
  precomputedAdditiveRgb?: readonly [number, number, number]
): [number, number, number, number] {
  if (a < 16 || skin.isDefault || (skin.tintStrength <= 0 && skin.hueShiftDeg === 0 && skin.satScale === 1)) {
    return [r, g, b, a];
  }

  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luminance < 0.13 || luminance > 0.91) {
    return [r, g, b, a];
  }

  const [h, s, l] = rgbToHsl(r, g, b);
  const nextH = (h + skin.hueShiftDeg / 360) % 1;
  const nextS = clamp01(s * skin.satScale);
  const nextL = clamp01(l + (skin.lightnessOffset ?? 0));
  const [hr, hg, hb] = hslToRgb(nextH, nextS, nextL);

  const [tr, tg, tb] = precomputedTintRgb ?? hexToRgb(skin.tintHex);
  const mix = clamp01(skin.tintStrength);
  let outR = hr * (1 - mix) + tr * mix;
  let outG = hg * (1 - mix) + tg * mix;
  let outB = hb * (1 - mix) + tb * mix;

  if (skin.additiveHex) {
    const [ar, ag, ab] = precomputedAdditiveRgb ?? hexToRgb(skin.additiveHex);
    outR += ar;
    outG += ag;
    outB += ab;
  }

  return [clampByte(outR), clampByte(outG), clampByte(outB), a];
}

export function applyMapThemePalette(
  palette: GroundPalette,
  mapThemeId?: string
): GroundPalette {
  const theme = getMapThemeById(mapThemeId);
  if (theme.isDefault || theme.id === DEFAULT_MAP_THEME_ID) {
    return {
      bg: palette.bg,
      mid: palette.mid,
      road: palette.road,
      accent: palette.accent,
    };
  }
  return {
    bg: blendHexColor(palette.bg, theme.blendHex, theme.bgBlend),
    mid: blendHexColor(palette.mid, theme.blendHex, theme.midBlend),
    road: blendHexColor(palette.road, theme.blendHex, theme.roadBlend),
    accent: blendHexColor(palette.accent, theme.accentHex, theme.accentBlend),
  };
}

// ============================================================================
// Indexed Lookup Helpers
// ============================================================================

const ROSTER_UNLOCK_MAP = new Map<RosterVariantId, RosterUnlockMeta>(
  ROSTER_UNLOCK_CATALOG.map((item) => [item.rosterId, item])
);
const TEAM_SKIN_MAP = new Map<string, TeamSkinDef>(
  TEAM_SKINS.map((item) => [item.id, item])
);
const PEDESTAL_MAP = new Map<string, PedestalStyleDef>(
  PEDESTAL_STYLES.map((item) => [item.id, item])
);
const VFX_MAP = new Map<string, CombatVfxStyleDef>(
  COMBAT_VFX_STYLES.map((item) => [item.id, item])
);
const MAP_THEME_MAP = new Map<string, MapThemeDef>(
  MAP_THEMES.map((item) => [item.id, item])
);
const AVATAR_MAP = new Map<string, CommanderAvatarDef>(
  COMMANDER_AVATARS.map((item) => [item.id, item])
);

export function getRosterUnlockMeta(rosterId: RosterVariantId): RosterUnlockMeta {
  return ROSTER_UNLOCK_MAP.get(rosterId) ?? ROSTER_UNLOCK_CATALOG[0];
}

export function getTeamSkinById(skinId?: string): TeamSkinDef {
  if (!skinId) return TEAM_SKINS[0];
  return TEAM_SKIN_MAP.get(skinId) ?? TEAM_SKINS[0];
}

export function getTeamSkinsForFaction(factionId: FactionId): TeamSkinDef[] {
  return TEAM_SKINS.filter(
    (skin) => skin.factionId === 'all' || skin.factionId === factionId
  );
}

export function getPedestalStyleById(pedestalId?: string): PedestalStyleDef {
  if (!pedestalId) return PEDESTAL_STYLES[0];
  return PEDESTAL_MAP.get(pedestalId) ?? PEDESTAL_STYLES[0];
}

export function getCombatVfxStyleById(vfxId?: string): CombatVfxStyleDef {
  if (!vfxId) return COMBAT_VFX_STYLES[0];
  return VFX_MAP.get(vfxId) ?? COMBAT_VFX_STYLES[0];
}

export function getDiceSkinClassForVfx(vfxId?: string): DiceSkinClassName {
  return getCombatVfxStyleById(vfxId).diceSkinClass;
}

export function resolveDiceSkinClass(
  diceSkinClass?: string,
  diceSkinId?: string
): string {
  if (diceSkinClass && diceSkinClass.trim()) {
    return diceSkinClass.trim();
  }
  const normalizedId = diceSkinId?.trim();
  if (!normalizedId) {
    return getDiceSkinClassForVfx(DEFAULT_VFX_ID);
  }
  if (normalizedId.startsWith('dice-skin-')) {
    return normalizedId;
  }
  return getDiceSkinClassForVfx(normalizedId);
}

export function getMapThemeById(mapThemeId?: string): MapThemeDef {
  if (!mapThemeId) return MAP_THEMES[0];
  return MAP_THEME_MAP.get(mapThemeId) ?? MAP_THEMES[0];
}

export function getCommanderAvatarById(avatarId?: string): CommanderAvatarDef {
  if (!avatarId) return COMMANDER_AVATARS[0];
  return AVATAR_MAP.get(avatarId) ?? COMMANDER_AVATARS[0];
}

export function getCosmeticCategoryById(cosmeticId: string): CosmeticCategory | null {
  if (TEAM_SKIN_MAP.has(cosmeticId)) return 'team_skin';
  if (PEDESTAL_MAP.has(cosmeticId)) return 'pedestal';
  if (VFX_MAP.has(cosmeticId)) return 'combat_vfx';
  if (MAP_THEME_MAP.has(cosmeticId)) return 'map_theme';
  return null;
}

export function getCosmeticPriceById(cosmeticId: string): number | null {
  const skin = TEAM_SKIN_MAP.get(cosmeticId);
  if (skin) return skin.priceGold;
  const pedestal = PEDESTAL_MAP.get(cosmeticId);
  if (pedestal) return pedestal.priceGold;
  const vfx = VFX_MAP.get(cosmeticId);
  if (vfx) return vfx.priceGold;
  const mapTheme = MAP_THEME_MAP.get(cosmeticId);
  if (mapTheme) return mapTheme.priceGold;
  return null;
}
