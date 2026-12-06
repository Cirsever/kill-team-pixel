import type {
  CritOpId,
  FactionId,
  KillzoneId,
  OperativeTemplate,
  RosterDefinition,
  SquadCustomConfig,
  UniqueActionDef,
  WeaponProfile,
  WeaponRuleKey,
} from '../types/game';

export const MAX_PERSONAL_EP = 4;

// ==================== PRE-BATTLE D6 ROLL TABLES ====================

export interface RollTableEntry<T extends string> {
  minRoll: number;
  maxRoll: number;
  diceBadge: string;
  targetId: T;
}

export const KILLZONE_D6_TABLE: RollTableEntry<KillzoneId>[] = [
  { minRoll: 1, maxRoll: 2, diceBadge: '🎲 1–2 点', targetId: 'volkus' },
  { minRoll: 3, maxRoll: 4, diceBadge: '🎲 3–4 点', targetId: 'gallowdark' },
  { minRoll: 5, maxRoll: 6, diceBadge: '🎲 5–6 点', targetId: 'fenris_rig' },
];

export const CRIT_OP_D6_TABLE: RollTableEntry<CritOpId>[] = [
  { minRoll: 1, maxRoll: 2, diceBadge: '🎲 1–2 点', targetId: 'transmission' },
  { minRoll: 3, maxRoll: 3, diceBadge: '🎲 3 点', targetId: 'secure' },
  { minRoll: 4, maxRoll: 5, diceBadge: '🎲 4–5 点', targetId: 'loot' },
  { minRoll: 6, maxRoll: 6, diceBadge: '🎲 6 点', targetId: 'extraction' },
];

export function resolveKillzoneFromD6(roll: number): KillzoneId {
  const clamped = Math.max(1, Math.min(6, Math.round(roll)));
  const found = KILLZONE_D6_TABLE.find(
    (e) => clamped >= e.minRoll && clamped <= e.maxRoll
  );
  return found ? found.targetId : 'volkus';
}

export function resolveCritOpFromD6(roll: number): CritOpId {
  const clamped = Math.max(1, Math.min(6, Math.round(roll)));
  const found = CRIT_OP_D6_TABLE.find(
    (e) => clamped >= e.minRoll && clamped <= e.maxRoll
  );
  return found ? found.targetId : 'transmission';
}

export function getKillzoneDiceBadge(id: KillzoneId): string {
  return KILLZONE_D6_TABLE.find((e) => e.targetId === id)?.diceBadge ?? '🎲 1–2 点';
}

export function getCritOpDiceBadge(id: CritOpId): string {
  return CRIT_OP_D6_TABLE.find((e) => e.targetId === id)?.diceBadge ?? '🎲 1–2 点';
}

// ==================== PER-OPERATIVE WEAPON LOADOUT OPTIONS ====================

export interface WeaponLoadoutOption {
  id: string;
  label: string;
  summary: string;
  isDefault?: boolean;
  weapons: WeaponProfile[];
  bonusInvulnSave?: number;
}

const ALT_WEAPON_LOADOUTS_BY_TEMPLATE: Record<string, WeaponLoadoutOption[]> = {
  // 太空野狼 · 狼群侦察兵 (保留原版优秀默认配置为首选项，支持按需微调)
  ws_pack_leader: [
    {
      id: 'ws_pl_carbine_axe',
      label: '特种爆弹卡宾 + 寒霜战斧',
      summary: '中远距稳定射击 + 5/6 高伤撕裂战斧',
      weapons: [
        {
          id: 'ws_pl_carbine',
          name: '特种爆弹卡宾枪',
          nameEn: 'Bolt Carbine',
          type: 'ranged',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['balanced'],
        },
        {
          id: 'ws_pl_frost_axe',
          name: '芬里斯寒霜战斧',
          nameEn: 'Frost Axe',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 5,
          dmgCrit: 6,
          rules: ['rending'],
        },
      ],
    },
    {
      id: 'ws_pl_twin_claws',
      label: '成对寒霜闪电狼爪 (纯近战猎王)',
      summary: '5骰 3+ 伤4/6 连绵+致命5+，极致绞肉',
      weapons: [
        {
          id: 'ws_pl_claws',
          name: '双持寒霜闪电爪',
          nameEn: 'Twin Frost Claws',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 6,
          rules: ['ceaseless', 'lethal_5', 'rending'],
        },
      ],
    },
  ],
  ws_trapmaster: [
    {
      id: 'ws_tm_shotgun',
      label: '阿斯塔特突击霰弹枪 + 寒霜刃',
      summary: '6" 近距 2+ 极高命中 4/4 面杀伤',
      weapons: [
        {
          id: 'ws_shotgun',
          name: '侦察突击霰弹枪',
          nameEn: 'Astartes Shotgun',
          type: 'ranged',
          range: 6,
          attacks: 4,
          hit: 2,
          dmgNormal: 4,
          dmgCrit: 4,
          rules: ['saturate'],
        },
        {
          id: 'ws_tm_blade_alt',
          name: '寒霜战斗刃',
          nameEn: 'Frost Combat Blade',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 5,
          rules: [],
        },
      ],
    },
  ],

  // 太空野狼 · 动力甲猎杀群 (保留雷锤狼爪优秀默认配置为首选项)
  sw_wg_leader: [
    {
      id: 'sw_wg_plasma_frostsword',
      label: '等离子手枪 + 寒霜巨剑 (配风暴盾)',
      summary: '8" 穿甲等离子 + 5骰 2+ 致命5+ 精准剑术',
      weapons: [
        {
          id: 'sw_wg_plasma',
          name: '精工等离子手枪',
          nameEn: 'Plasma Pistol',
          type: 'ranged',
          range: 8,
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 5,
          rules: ['piercing_1'],
          isPlasma: true,
        },
        {
          id: 'sw_wg_frost_greatsword',
          name: '芬里斯寒霜巨剑',
          nameEn: 'Frost Greatsword',
          type: 'melee',
          attacks: 5,
          hit: 2,
          dmgNormal: 5,
          dmgCrit: 6,
          rules: ['lethal_5'],
        },
      ],
    },
  ],
  sw_grey_hunter: [
    {
      id: 'sw_gh_melta',
      label: '热熔步枪 (Meltagun) + 链锯剑',
      summary: '6" 近距重甲克星：穿甲2 + 毁灭2 瞬间蒸发重坦！',
      weapons: [
        {
          id: 'sw_meltagun',
          name: '阿斯塔特热熔步枪',
          nameEn: 'Meltagun',
          type: 'ranged',
          range: 6,
          attacks: 4,
          hit: 3,
          dmgNormal: 6,
          dmgCrit: 4,
          rules: ['piercing_2', 'devastating_2'],
        },
        {
          id: 'sw_gh_chainsword_alt',
          name: '阿斯塔特链锯剑',
          nameEn: 'Astartes Chainsword',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: [],
        },
      ],
    },
  ],
  sw_headtaker: [
    {
      id: 'sw_ht_axe_shield',
      label: '精工动力战斧 + 风暴圆盾 (4+无敌)',
      summary: '获 4+ 无敌力场盾，近战 5/6 冲击破防',
      bonusInvulnSave: 4,
      weapons: [
        {
          id: 'sw_ht_power_axe',
          name: '大师动力战斧',
          nameEn: 'Master Power Axe',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 5,
          dmgCrit: 6,
          rules: ['lethal_5', 'shock'],
        },
      ],
    },
  ],

  // 兽人特战部队 (Ork Kommandos) — 丰富军械选配
  ork_nob: [
    {
      id: 'ork_nob_big_choppa',
      label: '大口径手枪 + 碎骨巨型大砍斧',
      summary: '5骰 2+ 超稳命中！伤 5/6 带撕裂 Rending',
      weapons: [
        {
          id: 'ork_slugga_nob_alt',
          name: '大口径手枪',
          nameEn: 'Slugga',
          type: 'ranged',
          range: 8,
          attacks: 4,
          hit: 4,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: [],
        },
        {
          id: 'ork_big_choppa',
          name: '碎骨巨型大砍斧',
          nameEn: 'Big Choppa',
          type: 'melee',
          attacks: 5,
          hit: 2,
          dmgNormal: 5,
          dmgCrit: 6,
          rules: ['rending'],
        },
      ],
    },
  ],
  ork_boy_1: [
    {
      id: 'ork_boy_twin_choppas',
      label: '双持狂暴割喉刀 (纯近战尖兵)',
      summary: '5骰 3+ 伤4/5 连绵+平衡，肉搏凶悍',
      weapons: [
        {
          id: 'ork_twin_choppas',
          name: '双持特战割喉刀',
          nameEn: 'Twin Choppas',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['ceaseless', 'balanced'],
        },
      ],
    },
  ],

  // 死亡天使 / 死亡守卫 / 机械神教 / 钛帝国
  sm_captain: [
    {
      id: 'sm_cap_rifle_sword',
      label: '精工爆弹步枪 + 帝皇动力剑',
      summary: '全图远程精准点射 + 5骰 2+ 致命5+ 动力剑',
      weapons: [
        {
          id: 'sm_mc_bolt_rifle',
          name: '精工重爆弹步枪',
          nameEn: 'Master-crafted Bolt Rifle',
          type: 'ranged',
          attacks: 4,
          hit: 2,
          dmgNormal: 3,
          dmgCrit: 5,
          rules: ['lethal_5', 'piercing_crit_1'],
        },
        {
          id: 'sm_power_sword_cap',
          name: '帝皇动力剑',
          nameEn: 'Power Sword',
          type: 'melee',
          attacks: 5,
          hit: 2,
          dmgNormal: 4,
          dmgCrit: 6,
          rules: ['lethal_5'],
        },
      ],
    },
  ],
  sm_gunner: [
    {
      id: 'sm_gunner_stalker_gl',
      label: '潜猎者重爆弹 + 下挂破片榴弹',
      summary: '致命5+ 狙击步枪 + 爆破2" 范围清场榴弹',
      weapons: [
        {
          id: 'sm_frag_gl',
          name: '下挂高爆破片榴弹',
          nameEn: 'Aux. Frag Grenade Launcher',
          type: 'ranged',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['blast_2'],
        },
        {
          id: 'sm_stalker_g',
          name: '潜猎者爆弹步枪',
          nameEn: 'Stalker Bolt Rifle',
          type: 'ranged',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 5,
          rules: ['lethal_5'],
        },
        {
          id: 'sm_knife_g2',
          name: '战斗刀',
          nameEn: 'Combat Knife',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: [],
        },
      ],
    },
  ],
  pm_gunner: [
    {
      id: 'pm_plague_spewer',
      label: '瘟疫吐息喷射器 + 淬毒瘟疫刀',
      summary: '7" 5骰 2+ 洪流饱和毒焰，无视敌方掩体防骰！',
      weapons: [
        {
          id: 'pm_spewer',
          name: '瘟疫脓毒喷射器',
          nameEn: 'Plague Spewer',
          type: 'ranged',
          range: 7,
          attacks: 5,
          hit: 2,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['torrent_2', 'saturate', 'severe'],
        },
        {
          id: 'pm_plague_knife_sp',
          name: '淬毒瘟疫刀',
          nameEn: 'Plague Knife',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 5,
          rules: ['severe'],
        },
      ],
    },
  ],
  adm_alpha: [
    {
      id: 'adm_alpha_phosphor_taser',
      label: '磷火爆破手枪 + 电击刺棒',
      summary: '探寻轻掩体射击 + 5骰电击震慑近战',
      weapons: [
        {
          id: 'adm_phosphor',
          name: '磷火爆破手枪',
          nameEn: 'Phosphor Blast Pistol',
          type: 'ranged',
          range: 8,
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['seek_light', 'rending'],
        },
        {
          id: 'adm_alpha_taser',
          name: '阿尔法电击刺棒',
          nameEn: 'Taser Goad',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 5,
          rules: ['lethal_5', 'stun'],
        },
      ],
    },
  ],
  tau_ion: [
    {
      id: 'tau_twin_rail',
      label: '第二把超高速磁轨步枪',
      summary: '双磁轨配置！4骰 3+ 穿甲2 + 致命5+ + 毁灭2',
      weapons: [
        {
          id: 'tau_rail_rifle_2',
          name: '超高速磁轨步枪',
          nameEn: 'Rail Rifle',
          type: 'ranged',
          attacks: 4,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 4,
          rules: ['piercing_2', 'lethal_5', 'devastating_2'],
        },
        {
          id: 'tau_gun_butt_i2',
          name: '枪托',
          nameEn: 'Gun Butt',
          type: 'melee',
          attacks: 3,
          hit: 5,
          dmgNormal: 2,
          dmgCrit: 3,
          rules: [],
        },
      ],
    },
  ],
};

export function getOperativeWeaponOptions(tpl: OperativeTemplate): WeaponLoadoutOption[] {
  const defaultLabel = tpl.weapons.map((w) => w.name).join(' + ');
  const baseOption: WeaponLoadoutOption = {
    id: 'default',
    label: `默认：${defaultLabel}`,
    summary: '官方推荐标准武备配置',
    isDefault: true,
    weapons: tpl.weapons,
  };
  const alts = ALT_WEAPON_LOADOUTS_BY_TEMPLATE[tpl.templateId] ?? [];
  return [baseOption, ...alts];
}

// ==================== PER-OPERATIVE PERSONAL WARGEAR POOL (4 EP BUDGET) ====================

export interface PersonalWargearItem {
  id: string;
  name: string;
  nameEn: string;
  icon: string;
  epCost: number;
  factions: FactionId[] | 'all';
  nonBeastOnly?: boolean;
  requiresRanged?: boolean;
  shortEffect: string;
  detailDesc: string;
  bonusWounds?: number;
  bonusMove?: number;
  grantOptimisedGait?: boolean;
  meleeCritDmgBonus?: number;
  meleeAddRules?: WeaponRuleKey[];
  rangedDmgBonus?: number;
  rangedAddRules?: WeaponRuleKey[];
  extraWeapon?: WeaponProfile;
  extraUniqueAction?: UniqueActionDef;
}

export const PERSONAL_WARGEAR_POOL: PersonalWargearItem[] = [
  // ---- 兽人特战部队 (Ork Kommandos) 6 种专属单兵挂件 ----
  {
    id: 'ork_dynamite',
    name: '重型捆绑炸药包',
    nameEn: 'Dynamite',
    icon: '🧨',
    epCost: 2,
    factions: ['kommandos'],
    nonBeastOnly: true,
    shortEffect: '主动1AP · 5"投掷 · 5~8点重型毁灭爆破',
    detailDesc:
      '桌面兽人王牌单兵装备！赋予该小子【投掷捆绑炸药 (1AP, 射程5", 半径2.4" 造成 5~8 点高爆伤害，每局限1次)】，专炸抱团重甲！',
    extraUniqueAction: {
      id: 'ua_ork_dynamite',
      name: '投掷捆绑炸药包',
      nameEn: 'Throw Dynamite',
      apCost: 1,
      range: 5,
      oncePerBattle: true,
      description: '向 5" 内投掷整捆高爆炸药，对落点 2.4" 内所有敌军造成 5~8 点重型爆破伤害！',
      tabletopNote: '兽人特战部队最具威慑力的 2EP 重型爆破物。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'ork_grapnel',
    name: '特战飞爪绳枪',
    nameEn: 'Climbing Rope & Grapnel',
    icon: '🪝',
    epCost: 1,
    factions: ['kommandos'],
    nonBeastOnly: true,
    shortEffect: '移动力 +1" · 攀爬二楼高台免惩罚',
    detailDesc:
      '为该兽人配发机动抓钩枪：基础移动提升 +1"，且攀爬二层制高点或翻越掩体时免除额外减速（狙击小子/破墙小子神器）！',
    bonusMove: 1,
    grantOptimisedGait: true,
  },
  {
    id: 'ork_extra_choppa',
    name: '副武器特战大砍刀',
    nameEn: 'Choppa',
    icon: '🔪',
    epCost: 1,
    factions: ['kommandos'],
    nonBeastOnly: true,
    shortEffect: '新增近战【特战大砍刀 4骰 3+ 伤4/5】',
    detailDesc:
      '专为火箭小子、狙击小子、喷火小子准备的防身利器：额外配发一把 4骰 3+ 伤4/5（平衡）特战砍刀，被贴脸也能反杀！',
    extraWeapon: {
      id: 'ork_eq_choppa_wep',
      name: '配发特战大砍刀',
      nameEn: 'Issued Choppa',
      type: 'melee',
      attacks: 4,
      hit: 3,
      dmgNormal: 4,
      dmgCrit: 5,
      rules: ['balanced'],
    },
  },
  {
    id: 'ork_stun_grenade',
    name: '震荡闪光手雷',
    nameEn: 'Stun Grenade',
    icon: '💥',
    epCost: 1,
    factions: ['kommandos'],
    nonBeastOnly: true,
    shortEffect: '主动1AP · 6"投掷 · 范围震慑 -1APL',
    detailDesc:
      '赋予该小子【投掷震荡闪光雷 (1AP, 射程6")】：对落点 2.4" 内敌军造成 2~4 点震荡伤并直接削减 -1 点行动点 (APL)！',
    extraUniqueAction: {
      id: 'ua_ork_stun_grenade',
      name: '投掷震荡闪光雷',
      nameEn: 'Stun Grenade',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '对 6" 内落点周围敌军造成 2~4 点冲击伤并震慑削减 1 点行动点 (APL -1)！',
      tabletopNote: '冲锋前先扔一颗震荡雷废掉敌方精英行动点。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'ork_squig_jerky',
    name: '腌制史奎格肉干',
    nameEn: 'Squig-Hide & Rations',
    icon: '🥩',
    epCost: 1,
    factions: ['kommandos'],
    shortEffect: '生命上限 +2 HP（更耐打抗集火）',
    detailDesc: '嚼劲十足的绿皮行军口粮与厚皮护具，令该兽人开局最大生命值 +2 HP！',
    bonusWounds: 2,
  },
  {
    id: 'ork_custom_slugs',
    name: '俺寻思穿甲独头弹',
    nameEn: 'Custom Slugs',
    icon: '🔩',
    epCost: 1,
    factions: ['kommandos'],
    requiresRanged: true,
    shortEffect: '该特工远程武器普通/暴击伤害均 +1',
    detailDesc: '塞满火药的手工重头弹，使该兽人携带的远程枪械普通伤害 +1、暴击伤害 +1！',
    rangedDmgBonus: 1,
  },

  // ---- 太空野狼 (Space Wolves) 5 种芬里斯个人圣物挂件 ----
  {
    id: 'sw_frost_stone',
    name: '寒霜符文砺石',
    nameEn: 'Frost-Whetstone',
    icon: '❄️',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '近战暴击伤害 +1 & 获「致命 5+」',
    detailDesc: '以极地寒冰符文打磨刀刃，使该特工近战武器暴击伤害 +1 且投出 5+ 即视为暴击！',
    meleeCritDmgBonus: 1,
    meleeAddRules: ['lethal_5'],
  },
  {
    id: 'sw_runic_totem',
    name: '鲁斯疾行符文石',
    nameEn: 'Rune of Swiftness',
    icon: '⚡',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '基础移动力 +1"（冲锋距离同步 +1"）',
    detailDesc: '铭刻狼王迅捷符文，令该野狼移动与冲锋威胁范围额外增加 +1"，轻松跨越火力封锁线！',
    bonusMove: 1,
  },
  {
    id: 'sw_wolf_pelt',
    name: '芬里斯巨狼毛皮披风',
    nameEn: 'Fenrisian Wolf Pelt',
    icon: '🐺',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '最大生命值 +2 HP',
    detailDesc: '厚实的极地白狼毛皮披风，为该太空野狼额外增加 +2 点最大生命值！',
    bonusWounds: 2,
  },
  {
    id: 'sw_krak_grenade',
    name: '精工穿甲手雷',
    nameEn: 'Krak Grenade',
    icon: '💣',
    epCost: 1,
    factions: ['space_wolves'],
    nonBeastOnly: true,
    shortEffect: '主动1AP · 6"投掷 · 4~6点穿甲爆破伤',
    detailDesc: '赋予该野狼特工【投掷穿甲手雷 (1AP, 射程6", 4~6点爆破伤害，每局限1次)】。',
    extraUniqueAction: {
      id: 'ua_sw_krak',
      name: '投掷精工穿甲雷',
      nameEn: 'Throw Krak Grenade',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '向 6" 内敌军投掷高穿甲手雷，造成 4~6 点破甲爆破伤害！',
      tabletopNote: '弥补近战突击手在冲锋距离差一点时的中距补刀手段。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'sw_fenris_mead',
    name: '芬里斯战吼烈酒角',
    nameEn: 'Mjod War-Horn',
    icon: '🍺',
    epCost: 1,
    factions: ['space_wolves'],
    nonBeastOnly: true,
    shortEffect: '主动1AP · 自愈 +4 HP 并清除震慑',
    detailDesc: '仰天痛饮芬里斯烈酒，消耗 1AP 立即为自身恢复 4 点生命值并清除行动点减益（每局限1次）！',
    extraUniqueAction: {
      id: 'ua_sw_mead',
      name: '痛饮芬里斯烈酒',
      nameEn: 'Drink Fenrisian Mjod',
      apCost: 1,
      range: 1,
      oncePerBattle: true,
      description: '立即恢复自身 4 点生命值并清除震慑减益！',
      tabletopNote: '让冲入敌阵核心的狼卫队长或猎头者续航翻倍。',
      effectType: 'heal_ally',
    },
  },

  // ---- 其他四大阵营通用精工个人挂件 ----
  {
    id: 'uni_krak_grenade',
    name: '战术穿甲手雷',
    nameEn: 'Krak Grenade',
    icon: '💣',
    epCost: 1,
    factions: ['angels_of_death', 'plague_marines', 'hunter_clade', 'pathfinders'],
    nonBeastOnly: true,
    shortEffect: '主动1AP · 6"投掷 · 4~6点穿甲爆破伤',
    detailDesc: '为该特工单独配发一枚反装甲穿甲雷（1AP, 射程6", 造成 4~6 点爆破伤，每局限1次）。',
    extraUniqueAction: {
      id: 'ua_uni_krak',
      name: '投掷战术穿甲雷',
      nameEn: 'Throw Krak Grenade',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '向 6" 内投掷反装甲手雷，造成 4~6 点高爆伤害！',
      tabletopNote: '单兵反重甲利器。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'uni_ceramite_plate',
    name: '强化护甲插板',
    nameEn: 'Reinforced Armour Plate',
    icon: '🛡️',
    epCost: 1,
    factions: ['angels_of_death', 'plague_marines', 'hunter_clade', 'pathfinders'],
    shortEffect: '最大生命值 +2 HP',
    detailDesc: '加装精工陶钢插板或赐福护甲，令该特工开局最大生命值 +2 HP！',
    bonusWounds: 2,
  },
  {
    id: 'uni_targeter_optics',
    name: '全息探寻瞄具',
    nameEn: 'Targeter Optics',
    icon: '🔭',
    epCost: 1,
    factions: ['angels_of_death', 'plague_marines', 'hunter_clade', 'pathfinders'],
    requiresRanged: true,
    shortEffect: '远程获「探寻轻掩体」&「精准 1」',
    detailDesc: '辅助热成像锁敌仪，使该特工远程武器获得「探寻轻掩体 (无视轻掩体隐蔽)」与「精准 1」！',
    rangedAddRules: ['seek_light', 'accurate_1'],
  },
  {
    id: 'uni_mono_edge',
    name: '高频精工刃口',
    nameEn: 'Master-Crafted Edge',
    icon: '⚔️',
    epCost: 1,
    factions: ['angels_of_death', 'plague_marines', 'hunter_clade', 'pathfinders'],
    shortEffect: '近战暴击伤 +1 & 获「平衡」重投',
    detailDesc: '单分子研磨或剧毒涂抹，令该特工近战武器暴击伤害 +1 且获得「平衡 (免费重投1骰)」！',
    meleeCritDmgBonus: 1,
    meleeAddRules: ['balanced'],
  },
  {
    id: 'uni_servo_booster',
    name: '机动伺服推进器',
    nameEn: 'Servo-Booster',
    icon: '💨',
    epCost: 1,
    factions: ['angels_of_death', 'plague_marines', 'hunter_clade', 'pathfinders'],
    shortEffect: '基础移动力 +1"',
    detailDesc: '腿部伺服液压超频或疾行赐福，令该特工基础移动距离 +1"！',
    bonusMove: 1,
  },
];

export function getPersonalWargearById(id: string): PersonalWargearItem | undefined {
  return PERSONAL_WARGEAR_POOL.find((item) => item.id === id);
}

export function getAvailablePersonalWargearForOperative(
  factionId: FactionId,
  tpl: OperativeTemplate,
  activeWeapons?: WeaponProfile[]
): PersonalWargearItem[] {
  const weps = activeWeapons ?? tpl.weapons;
  const hasRanged = weps.some((w) => w.type === 'ranged');

  return PERSONAL_WARGEAR_POOL.filter((item) => {
    if (item.factions !== 'all' && !item.factions.includes(factionId)) return false;
    if (item.nonBeastOnly && tpl.isBeastOrDrone) return false;
    if (item.requiresRanged && !hasRanged) return false;
    return true;
  });
}

export function getTotalSpentPersonalEp(
  roster: RosterDefinition,
  config: SquadCustomConfig
): number {
  let total = 0;
  for (const op of roster.operatives) {
    const gearIds = config[op.templateId]?.personalGearIds ?? [];
    for (const gid of gearIds) {
      const meta = getPersonalWargearById(gid);
      if (meta) total += meta.epCost;
    }
  }
  return total;
}

export function applySquadCustomizationsToRoster(
  roster: RosterDefinition,
  config?: SquadCustomConfig
): RosterDefinition {
  if (!config) return roster;

  const customizedOperatives: OperativeTemplate[] = roster.operatives.map((orig) => {
    const custom = config[orig.templateId];
    if (!custom) return orig;

    const options = getOperativeWeaponOptions(orig);
    const chosenOpt =
      options.find((o) => o.id === custom.weaponOptionId) ?? options[0];

    let weapons: WeaponProfile[] = chosenOpt.weapons.map((w) => ({
      ...w,
      rules: [...w.rules],
    }));
    let wounds = orig.wounds;
    let move = orig.move;
    let invulnSave = chosenOpt.bonusInvulnSave ?? orig.invulnSave;
    const passives = [...orig.passives];
    const uniqueActions = [...orig.uniqueActions];

    const gearIds = custom.personalGearIds ?? [];
    for (const gid of gearIds) {
      const g = getPersonalWargearById(gid);
      if (!g) continue;

      if (g.bonusWounds) wounds += g.bonusWounds;
      if (g.bonusMove) move += g.bonusMove;

      if (g.grantOptimisedGait && !passives.some((p) => p.id === 'optimised_gait')) {
        passives.push({
          id: 'optimised_gait',
          name: `${g.icon}${g.name}`,
          nameEn: g.nameEn,
          triggerLabel: '装备加成',
          description: g.shortEffect,
        });
      } else {
        passives.push({
          id: `gear_${g.id}`,
          name: `${g.icon}${g.name}`,
          nameEn: g.nameEn,
          triggerLabel: '单兵挂载',
          description: g.shortEffect,
        });
      }

      if (g.extraWeapon && !weapons.some((w) => w.id === g.extraWeapon!.id)) {
        weapons.push({ ...g.extraWeapon, rules: [...g.extraWeapon.rules] });
      }

      if (
        g.extraUniqueAction &&
        !uniqueActions.some((u) => u.id === g.extraUniqueAction!.id)
      ) {
        uniqueActions.push({ ...g.extraUniqueAction });
      }

      weapons = weapons.map((w) => {
        const nextRules = [...w.rules];
        let dmgN = w.dmgNormal;
        let dmgC = w.dmgCrit;

        if (w.type === 'melee') {
          if (g.meleeCritDmgBonus) dmgC += g.meleeCritDmgBonus;
          for (const rk of g.meleeAddRules ?? []) {
            if (!nextRules.includes(rk)) nextRules.push(rk);
          }
        } else if (w.type === 'ranged') {
          if (g.rangedDmgBonus) {
            dmgN += g.rangedDmgBonus;
            dmgC += g.rangedDmgBonus;
          }
          for (const rk of g.rangedAddRules ?? []) {
            if (!nextRules.includes(rk)) nextRules.push(rk);
          }
        }

        return { ...w, dmgNormal: dmgN, dmgCrit: dmgC, rules: nextRules };
      });
    }

    return {
      ...orig,
      wounds,
      move,
      invulnSave,
      weapons,
      passives,
      uniqueActions,
    };
  });

  return {
    ...roster,
    operatives: customizedOperatives,
  };
}
