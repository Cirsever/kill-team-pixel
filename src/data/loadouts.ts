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
  { minRoll: 3, maxRoll: 3, diceBadge: '🎲 3 点', targetId: 'gallowdark' },
  { minRoll: 4, maxRoll: 4, diceBadge: '🎲 4 点', targetId: 'fenris_rig' },
  { minRoll: 5, maxRoll: 6, diceBadge: '🎲 5–6 点', targetId: 'armageddon' },
];

export const CRIT_OP_D6_TABLE: RollTableEntry<CritOpId>[] = [
  { minRoll: 1, maxRoll: 1, diceBadge: '🎲 1 点', targetId: 'transmission' },
  { minRoll: 2, maxRoll: 2, diceBadge: '🎲 2 点', targetId: 'secure' },
  { minRoll: 3, maxRoll: 3, diceBadge: '🎲 3 点', targetId: 'loot' },
  { minRoll: 4, maxRoll: 4, diceBadge: '🎲 4 点', targetId: 'extraction' },
  { minRoll: 5, maxRoll: 5, diceBadge: '🎲 5 点', targetId: 'signal_pulse' },
  { minRoll: 6, maxRoll: 6, diceBadge: '🎲 6 点', targetId: 'sequence_code' },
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

export const ARMAGEDDON_MAP_IDS: KillzoneId[] = [
  'armageddon',
  'armageddon_2',
  'armageddon_3',
  'armageddon_4',
  'armageddon_5',
  'armageddon_6',
];

export function isArmageddonMapId(id: KillzoneId): boolean {
  return ARMAGEDDON_MAP_IDS.includes(id);
}

export function getKillzoneDiceBadge(id: KillzoneId): string {
  const agIdx = ARMAGEDDON_MAP_IDS.indexOf(id);
  if (agIdx >= 0) {
    return `🎲 5–6 点 · Map ${agIdx + 1}`;
  }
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
  // 咒缚军团 · 军士备选（Plasma Pistol + Chainsword）
  lotd_sergeant: [
    {
      id: 'lotd_sgt_plasma_cs',
      label: '等离子手枪 + 链锯剑 (官方备选)',
      summary: '官方 Plasma pistol 3/5 Piercing 1 + Chainsword 5A 3+ 4/5',
      weapons: [
        {
          id: 'lotd_sgt_pp',
          name: '等离子手枪 (标准)',
          nameEn: 'Plasma pistol (standard)',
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
          id: 'lotd_sgt_cs',
          name: '链锯剑',
          nameEn: 'Chainsword',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: [],
        },
      ],
    },
  ],
  // 兽人老大队 · 杀手大老大官方配装（动力钳/改装砍刀 + 复合火箭/改装射枪，或 大口径射枪+霸王铁棍）
  nob_killa_boss: [
    {
      id: 'nob_kb_klaw_shoota',
      label: '动力钳 + 改装射枪 (5A 5+ 射具双射)',
      summary: '配弹药屁精 3" 内可双射射枪，近战 4A 3+ 5/7 Brutal/Shock',
      weapons: [
        {
          id: 'nob_kb_ks',
          name: '改装射枪',
          nameEn: 'Kustom shoota',
          type: 'ranged',
          attacks: 5,
          hit: 5,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['ceaseless'],
        },
        {
          id: 'nob_kb_klaw2',
          name: '液压巨型动力钳',
          nameEn: 'Power klaw',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 5,
          dmgCrit: 7,
          rules: ['brutal', 'shock'],
        },
      ],
    },
    {
      id: 'nob_kb_choppa_rokkit',
      label: '改装砍刀 + 复合火箭 (5A Lethal 5+)',
      summary: '官方砍刀 5A 3+ 4/5 Lethal 5+，配 8" 复合火箭',
      weapons: [
        {
          id: 'nob_kb_rk2',
          name: '复合火箭 (火箭)',
          nameEn: 'Kombi-rokkit (rokkit)',
          type: 'ranged',
          range: 8,
          attacks: 6,
          hit: 5,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['blast_2'],
        },
        {
          id: 'nob_kb_ch',
          name: '改装大砍刀',
          nameEn: 'Kustom choppa',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['lethal_5'],
        },
      ],
    },
    {
      id: 'nob_kb_choppa_shoota',
      label: '改装砍刀 + 改装射枪 (射具双射流)',
      summary: '射枪配屁精双射 + 砍刀 5A 3+ Lethal 5+',
      weapons: [
        {
          id: 'nob_kb_ks2',
          name: '改装射枪',
          nameEn: 'Kustom shoota',
          type: 'ranged',
          attacks: 5,
          hit: 5,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['ceaseless'],
        },
        {
          id: 'nob_kb_ch2',
          name: '改装大砍刀',
          nameEn: 'Kustom choppa',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['lethal_5'],
        },
      ],
    },
    {
      id: 'nob_kb_bigshoota_stick',
      label: '大口径射枪 + 霸王铁棍 (官方套装)',
      summary: 'Focused 5A 4+ 4/5 Ceaseless (配屁精双射!) + Gitstikka 4/5',
      weapons: [
        {
          id: 'nob_kb_bs',
          name: '大口径射枪 (集中)',
          nameEn: 'Kustom big shoota (focused)',
          type: 'ranged',
          attacks: 5,
          hit: 4,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['ceaseless'],
        },
        {
          id: 'nob_kb_stick',
          name: '霸王铁棍 Gitstikka',
          nameEn: 'Gitstikka',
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
  // 兽人老大队 · 敲头铁锤老大备选（官方 Kombi-rokkit，或改为普通老大 Boss Nob）
  nob_klobber_boss: [
    {
      id: 'nob_kl_rokkit_maul',
      label: '复合火箭 + 碎颅重锤 (官方可选)',
      summary: '官方 Klobber Boss 备选：6A 5+ 4/5 (8" / Blast 1" / Limited 1)',
      weapons: [
        {
          id: 'nob_kl_rk',
          name: '复合火箭 (火箭)',
          nameEn: 'Kombi-rokkit (rokkit)',
          type: 'ranged',
          range: 8,
          attacks: 6,
          hit: 5,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['blast_2'],
        },
        {
          id: 'nob_kl_maul2',
          name: '碎颅重锤 Gobsmakka',
          nameEn: 'Gobsmakka',
          type: 'melee',
          attacks: 5,
          hit: 3,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['shock'],
        },
      ],
    },
    {
      id: 'nob_kl_boss_nob_klaw',
      label: '🔄 编为【普通老大 Boss Nob】(射枪+动力钳)',
      summary: '补齐官方第 6 张卡 Boss Nob：5A 5+ 射枪 + 动力钳 Brutal/Shock',
      weapons: [
        {
          id: 'nob_bn_ks',
          name: '改装射枪',
          nameEn: 'Kustom shoota',
          type: 'ranged',
          attacks: 5,
          hit: 5,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['ceaseless'],
        },
        {
          id: 'nob_bn_klaw',
          name: '液压动力钳',
          nameEn: 'Power klaw',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 5,
          dmgCrit: 7,
          rules: ['brutal', 'shock'],
        },
      ],
    },
  ],
  // 兽人老大队 · 哒咔老大备选（官方 Spray 扫射模式，或改为双动力钳 Klaw Boss）
  nob_dakka_boss: [
    {
      id: 'nob_dk_spray_build',
      label: '双联改装射枪 (扫射 Spray) + 拳头',
      summary: '官方三模式之一：多目标扫射 Heavy (Reposition only)',
      weapons: [
        {
          id: 'nob_dk_spray',
          name: '双联改装射枪 (扫射)',
          nameEn: 'Kustom shootas (spray)',
          type: 'ranged',
          attacks: 5,
          hit: 5,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: ['torrent_2', 'ceaseless'],
        },
        {
          id: 'nob_dk_fists2',
          name: '大铁拳头',
          nameEn: 'Fists',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 3,
          dmgCrit: 4,
          rules: [],
        },
      ],
    },
    {
      id: 'nob_dk_klaw_boss',
      label: '🔄 编为【双动力钳老大 Klaw Boss】',
      summary: '补齐官方第 7 张卡 Klaw Boss：纯近战 Power klaws 4A 3+ 5/7 Brutal/Ceaseless/Shock',
      weapons: [
        {
          id: 'nob_klaw_boss_dual',
          name: '双持液压动力钳',
          nameEn: 'Power klaws',
          type: 'melee',
          attacks: 4,
          hit: 3,
          dmgNormal: 5,
          dmgCrit: 7,
          rules: ['brutal', 'ceaseless', 'shock'],
        },
      ],
    },
  ],
  // 兽人老大队 · 烧烤老大官方喷火模式切换
  nob_skorcha_boss: [
    {
      id: 'nob_sk_torrent_build',
      label: '大喷火 (洪流 12" Torrent 2") + 霸王铁棍',
      summary: '官方 12" 远程洪流模式：5A 2+ 3/3 Saturate Torrent 2"',
      weapons: [
        {
          id: 'nob_sk_flamer_t',
          name: '大喷火 (洪流)',
          nameEn: 'Big skorcha (torrent)',
          type: 'ranged',
          range: 12,
          attacks: 5,
          hit: 2,
          dmgNormal: 3,
          dmgCrit: 3,
          rules: ['heavy_dash', 'saturate', 'torrent_2'],
        },
        {
          id: 'nob_sk_stick2',
          name: '霸王铁棍',
          nameEn: 'Gitstikka',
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
  // 兽人老大队 · 枪手屁精备用火箭模式
  nob_gun_grot: [
    {
      id: 'nob_gg_rokkit_build',
      label: '备用复合枪 (火箭模式 8")',
      summary: '官方 Kombi-rokkit (rokkit)：6A 4+ 4/5 Blast 1" (老大6"内偷射自伤2D3)',
      weapons: [
        {
          id: 'nob_gg_rk',
          name: '备用复合枪 (火箭)',
          nameEn: 'Kombi-rokkit (rokkit)',
          type: 'ranged',
          range: 8,
          attacks: 6,
          hit: 4,
          dmgNormal: 4,
          dmgCrit: 5,
          rules: ['blast_2'],
        },
        {
          id: 'nob_gg_fist2',
          name: '小拳头',
          nameEn: 'Fists',
          type: 'melee',
          attacks: 3,
          hit: 5,
          dmgNormal: 1,
          dmgCrit: 2,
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
  bonusSave?: number; // e.g. -1 improves Save from 5+ to 4+
  teamWideNonGrot?: boolean; // Applies to all non-Grot operatives in the roster
  grantOptimisedGait?: boolean;
  meleeCritDmgBonus?: number;
  meleeAddRules?: WeaponRuleKey[];
  rangedDmgBonus?: number;
  rangedAddRules?: WeaponRuleKey[];
  extraWeapon?: WeaponProfile;
  extraUniqueAction?: UniqueActionDef;
}

export const PERSONAL_WARGEAR_POOL: PersonalWargearItem[] = [
  // ---- 兽人特战部队 (Ork Kommandos) 官方 4 件阵营装备 + 2 件兼容拓展 ----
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
      '官方核心装备（Limited 1）：赋予该小子【投掷捆绑炸药 (1AP, 射程5", 半径2.4" 造成 5~8 点高爆伤害，每局限1次)】，专炸抱团重甲！',
    extraUniqueAction: {
      id: 'ua_ork_dynamite',
      name: '投掷捆绑炸药包',
      nameEn: 'Throw Dynamite',
      apCost: 1,
      range: 5,
      oncePerBattle: true,
      description: '向 5" 内投掷整捆高爆炸药，对落点 2.4" 内所有敌军造成 5~8 点重型爆破伤害！',
      tabletopNote: '兽人特战部队官方最具威慑力的爆破装备。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'ork_grapnel',
    name: '鱼叉钩索枪',
    nameEn: 'Harpoon / Grappling Hook',
    icon: '🪝',
    epCost: 1,
    factions: ['kommandos'],
    nonBeastOnly: true,
    shortEffect: '移动力 +1" · 攀爬二楼高台免惩罚',
    detailDesc:
      '对应官方【Harpoon 8" 4A 4+ 4/5 Lethal5+/Stun】与特战攀爬钩索：基础移动 +1" 且登上二层高台免惩罚！',
    bonusMove: 1,
    grantOptimisedGait: true,
  },
  {
    id: 'ork_extra_choppa',
    name: '配发特战砍刀',
    nameEn: 'Choppas',
    icon: '🔪',
    epCost: 1,
    factions: ['kommandos'],
    nonBeastOnly: true,
    shortEffect: '新增近战【特战砍刀 4骰 3+ 伤4/5】',
    detailDesc:
      '官方装备 Choppas：为火箭/狙击/喷火等远程小子配发一把 4骰 3+ 伤4/5 防身砍刀（官方除屁精/史奎格外全队可得）！',
    extraWeapon: {
      id: 'ork_eq_choppa_wep',
      name: '配发特战砍刀',
      nameEn: 'Issued Choppa',
      type: 'melee',
      attacks: 4,
      hit: 3,
      dmgNormal: 4,
      dmgCrit: 5,
      rules: [],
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
      '通用战术雷：对落点 2.4" 内敌军造成 2~4 点震荡伤并削减 -1 点行动点 (APL)！',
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
    shortEffect: '风味拓展 · 生命上限 +2 HP',
    detailDesc: '电子版风味拓展：嚼劲十足的绿皮口粮与厚皮护具，令该兽人开局最大生命值 +2 HP！',
    bonusWounds: 2,
  },
  {
    id: 'ork_custom_slugs',
    name: '折叠枪托 / 定制弹',
    nameEn: 'Collapsible Stocks',
    icon: '🔩',
    epCost: 1,
    factions: ['kommandos'],
    requiresRanged: true,
    shortEffect: '远程伤害 +1/+1（对应官方移除手枪射程限制）',
    detailDesc: '对应官方 Collapsible Stocks（移除 Slugga/Shokka pistol 射程限制）：电子版强化该特工远程伤害 +1/+1！',
    rangedDmgBonus: 1,
  },

  // ---- 太空野狼 (Space Wolves) 官方 4 件阵营装备 + 风味拓展 ----
  {
    id: 'sw_wolfteeth_necklace',
    name: '狼牙项链',
    nameEn: 'Wolfteeth Necklaces',
    icon: '📿',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '近战与远程均获「平衡 (免费重投1骰)」',
    detailDesc:
      '官方 Wolf Scouts 阵营装备（每转折点 1 次 2 失败弃 1 换 1 成功）：电子版表现为全武器「平衡 Balanced」重投 1 骰！',
    meleeAddRules: ['balanced'],
    rangedAddRules: ['balanced'],
  },
  {
    id: 'sw_purity_seal',
    name: '护身战利品 / 符印',
    nameEn: 'Talismanic Trophies',
    icon: '📜',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '生命上限 +1 HP & 近战暴击伤害 +1',
    detailDesc:
      '对应官方 Talismanic Trophies（风暴内近战减伤 1）与誓言符印：赋予 +1 最大生命值，且近战暴击伤害 +1！',
    bonusWounds: 1,
    meleeCritDmgBonus: 1,
  },
  {
    id: 'sw_frost_stone',
    name: '寒霜武器',
    nameEn: 'Frost Weapons',
    icon: '❄️',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '近战暴击伤害 +1 & 获「致命 5+」',
    detailDesc: '官方 Frost Weapons（风暴内战斗刃获 Lethal 5+）：电子版赋予近战「致命 5+」与暴伤 +1！',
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
    shortEffect: '风味拓展 · 基础移动力 +1"',
    detailDesc: '电子版风味拓展：令该野狼移动与冲锋威胁范围额外增加 +1"！',
    bonusMove: 1,
  },
  {
    id: 'sw_wolf_pelt',
    name: '符文护符',
    nameEn: 'Runic Charms',
    icon: '🐺',
    epCost: 1,
    factions: ['space_wolves'],
    shortEffect: '最大生命值 +2 HP（对应官方风暴内削弱穿甲）',
    detailDesc: '对应官方 Runic Charms（风暴内受射击使敌方 Piercing -1）：电子版表现为最大生命值 +2 HP 增强抗穿甲容错！',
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
    detailDesc: '通用穿甲雷：赋予该野狼特工【投掷穿甲手雷 (1AP, 射程6", 4~6点爆破伤害，每局限1次)】。',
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

  // ---- 死亡天使 (Angels of Death) 官方 4 件阵营专属装备 ----
  {
    id: 'aod_purity_seals',
    name: '纯洁印记',
    nameEn: 'Purity Seals',
    icon: '📜',
    epCost: 1,
    factions: ['angels_of_death'],
    shortEffect: '远程与近战均获「平衡 (免费重投1骰)」',
    detailDesc:
      '官方装备（每转折点 1 次 2 失败弃 1 换 1 成功）：电子版表现为所有武器「平衡 Balanced」重投 1 骰！',
    meleeAddRules: ['balanced'],
    rangedAddRules: ['balanced'],
  },
  {
    id: 'aod_auspex_optics',
    name: '鸟卜仪',
    nameEn: 'Auspex',
    icon: '🔭',
    epCost: 1,
    factions: ['angels_of_death'],
    requiresRanged: true,
    shortEffect: '远程获「探寻轻掩体」&「精准 1」（官方 8" 无视遮蔽）',
    detailDesc:
      '官方装备 Auspex（每转折点 1 次令 8" 内敌军无法被遮蔽）：电子版表现为「探寻轻掩体」与「精准 1」！',
    rangedAddRules: ['seek_light', 'accurate_1'],
  },
  {
    id: 'aod_tilting_shield',
    name: '骑士小肩盾',
    nameEn: 'Tilting Shields',
    icon: '🛡️',
    epCost: 1,
    factions: ['angels_of_death'],
    shortEffect: '最大生命值 +2 HP（官方近战防 <6 暴击）',
    detailDesc: '官方装备 Tilting Shields（每转折点 1 次近战令对手 <6 骰无法变暴击）：电子版赋予 +2 HP 提升近战容错！',
    bonusWounds: 2,
  },
  {
    id: 'aod_krak_grenade',
    name: '战团圣物匣 / 穿甲雷',
    nameEn: 'Chapter Reliquaries',
    icon: '💣',
    epCost: 1,
    factions: ['angels_of_death'],
    shortEffect: '主动1AP · 6"投掷 · 4~6点破甲爆破伤',
    detailDesc:
      '官方装备为 Chapter Reliquaries（交战态 0CP 发动复仇之怒）；电子版配发一枚高爆穿甲手雷（1AP, 6", 4~6 伤）！',
    extraUniqueAction: {
      id: 'ua_aod_krak',
      name: '投掷阿斯塔特穿甲雷',
      nameEn: 'Throw Krak Grenade',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '向 6" 内敌军投掷反装甲穿甲雷，造成 4~6 点高爆伤害！',
      tabletopNote: '星际战士标准单兵反重甲装备。',
      effectType: 'aoe_attack',
    },
  },

  // ---- 死亡守卫 (Plague Marines) 官方 4 件阵营专属装备 ----
  {
    id: 'pm_blight_grenade',
    name: '枯萎手雷',
    nameEn: 'Blight Grenades',
    icon: '☣️',
    epCost: 1,
    factions: ['plague_marines'],
    shortEffect: '主动1AP · 6"投掷 · 4~6点剧毒爆破（官方 4A 4+ 2/4 Poison/Severe）',
    detailDesc:
      '官方阵营装备 Blight Grenades（6", Blast 2", Saturate, Severe, Poison）：向 6" 内造成 4~6 点腐蚀爆破伤！',
    extraUniqueAction: {
      id: 'ua_pm_blight_krak',
      name: '投掷枯萎脓毒雷',
      nameEn: 'Throw Blight Grenade',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '向 6" 内投掷枯萎脓毒雷，造成 4~6 点腐蚀爆破伤害！',
      tabletopNote: '死亡守卫官方招牌阵营手雷。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'pm_plague_bell',
    name: '瘟疫丧钟',
    nameEn: 'Plague Bells',
    icon: '🔔',
    epCost: 1,
    factions: ['plague_marines'],
    shortEffect: '基础移动力 +1"（官方忽略受伤属性惩罚）',
    detailDesc:
      '官方装备 Plague Bells（全队忽略受伤导致的移动/命中减益）：电子版简化为移动力 +1"（5"→6"）弥补腿短！',
    bonusMove: 1,
  },
  {
    id: 'pm_virulent_filth',
    name: '瘟疫毒弹',
    nameEn: 'Plague Rounds',
    icon: '🧪',
    epCost: 1,
    factions: ['plague_marines'],
    shortEffect: '近战暴击伤 +1 & 获「致命 5+」（官方爆弹获 Poison/Severe）',
    detailDesc:
      '对应官方 Plague Rounds（全队爆弹枪/手枪获 Poison & Severe）：电子版强化近战暴伤 +1 且获「致命 5+」！',
    meleeCritDmgBonus: 1,
    meleeAddRules: ['lethal_5'],
  },
  {
    id: 'pm_nurglings',
    name: '毒气排气口',
    nameEn: 'Poison Vents',
    icon: '🪰',
    epCost: 1,
    factions: ['plague_marines'],
    shortEffect: '最大生命值 +2 HP（官方 3" 内敌方激活挂毒/伤 D3）',
    detailDesc: '对应官方 Poison Vents（3" 内敌方激活判定中毒或受 D3 伤）：电子版表现为最大生命值 +2 HP 增强肉盾威慑！',
    bonusWounds: 2,
  },

  // ---- 机械神教猎杀支队 (Hunter Clade) 官方 4 件阵营装备 ----
  {
    id: 'adm_servo_skull',
    name: '极智脑波链',
    nameEn: 'Extremis Mind-Link',
    icon: '💀',
    epCost: 1,
    factions: ['hunter_clade'],
    requiresRanged: true,
    shortEffect: '远程获「探寻轻掩体」&「精准 1」',
    detailDesc:
      '官方装备 Extremis Mind-Link（强化领袖对护教军与西卡里的指令联动）：电子版赋予远程「探寻轻掩体」与「精准 1」！',
    rangedAddRules: ['seek_light', 'accurate_1'],
  },
  {
    id: 'adm_mechadendrite',
    name: '冗余义体系统',
    nameEn: 'Redundancy Systems',
    icon: '🦾',
    epCost: 1,
    factions: ['hunter_clade'],
    shortEffect: '移动力 +1" · 攀爬制高点免惩罚',
    detailDesc: '官方装备 Redundancy Systems（每轮 1 次激活续航回血）：电子版表现为机动机械肢 +1" 移动与攀爬免惩！',
    bonusMove: 1,
    grantOptimisedGait: true,
  },
  {
    id: 'adm_arc_capacitor',
    name: '辐射炮击信标',
    nameEn: 'Rad Bombardment',
    icon: '⚡',
    epCost: 1,
    factions: ['hunter_clade'],
    shortEffect: '远程伤害 +1 & 近战暴击伤害 +1',
    detailDesc: '官方装备 Rad Bombardment（呼叫辐射迫击炮逼走掩体敌军）：电子版强化携带者输出伤害 +1！',
    rangedDmgBonus: 1,
    meleeCritDmgBonus: 1,
  },
  {
    id: 'adm_refractor_plate',
    name: '折光力场发生器',
    nameEn: 'Refractor Field',
    icon: '🛡️',
    epCost: 1,
    factions: ['hunter_clade'],
    shortEffect: '最大生命值 +2 HP（官方每轮 1 次强化防御）',
    detailDesc: '官方装备 Refractor Field（每转折点 1 次受射击时启动力场护盾）：电子版表现为最大生命值 +2 HP！',
    bonusWounds: 2,
  },

  // ---- 钛帝国探路者 (Pathfinders) 官方 4 件阵营装备 ----
  {
    id: 'tau_high_cap_cell',
    name: '高强度标记光束',
    nameEn: 'High-Intensity Markerlight',
    icon: '🔋',
    epCost: 1,
    factions: ['pathfinders'],
    requiresRanged: true,
    shortEffect: '远程普通/暴击伤害均 +1',
    detailDesc: '官方装备 High-Intensity Markerlight（每转折点 1 次令目标额外视作 +1 层标记）：电子版提升远程伤害 +1/+1！',
    rangedDmgBonus: 1,
  },
  {
    id: 'tau_target_lock',
    name: '目标分析光学镜',
    nameEn: 'Target Analysis Optic',
    icon: '🎯',
    epCost: 1,
    factions: ['pathfinders'],
    requiresRanged: true,
    shortEffect: '远程获「探寻轻掩体」&「平衡」重投',
    detailDesc: '官方装备 Target Analysis Optic：赋予该探路者远程武器「探寻轻掩体」与「平衡」重投！',
    rangedAddRules: ['seek_light', 'balanced'],
  },
  {
    id: 'tau_grav_pack',
    name: '聚变手雷 / 反重力包',
    nameEn: 'Fusion Grenade Pack',
    icon: '💨',
    epCost: 1,
    factions: ['pathfinders'],
    shortEffect: '移动力 +1" · 攀爬二层高台免惩罚',
    detailDesc: '电子版轻型反重力辅助机动包（官方另配突击兵 Fusion Grenade 6" 穿甲 2 毁灭 2）：移动 +1" 且爬高免惩！',
    bonusMove: 1,
    grantOptimisedGait: true,
  },
  {
    id: 'tau_photon_grenade',
    name: '光子手雷',
    nameEn: 'Photon Grenade',
    icon: '💥',
    epCost: 1,
    factions: ['pathfinders'],
    nonBeastOnly: true,
    shortEffect: '主动1AP · 6"投掷 · 震慑敌军 -1APL',
    detailDesc:
      '官方装备 Photon Grenade（1AP, 射程6"）：造成 2~4 点震荡伤并削减敌方突击手 -1 点行动点 (APL)！',
    extraUniqueAction: {
      id: 'ua_ork_stun_grenade',
      name: '投掷光子震荡雷',
      nameEn: 'Throw Photon Grenade',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '对 6" 内落点周围敌军造成 2~4 点冲击伤并削减 1 点行动点 (APL -1)！',
      tabletopNote: '探路者官方防近战突脸神器。',
      effectType: 'aoe_attack',
    },
  },

  // ---- 咒缚军团 (Legion of the Damned) 官方 4 件阵营专属装备 (2026.12 PDF) ----
  {
    id: 'lotd_hellfire_bolts',
    name: '幽魂爆弹',
    nameEn: 'Gheist Shells',
    icon: '🔥',
    epCost: 1,
    factions: ['legion_of_the_damned'],
    requiresRanged: true,
    shortEffect: '远程获「饱和 Saturate」与「致命 5+」',
    detailDesc:
      '官方装备 Gheist Shells（每转折点 1 次令爆弹获 Saturate 与 1" Devastating 1）：电子版表现为「饱和 Saturate」与「致命 5+」！',
    rangedAddRules: ['saturate', 'lethal_5'],
  },
  {
    id: 'lotd_bone_reliquary',
    name: '诅咒圣印',
    nameEn: 'Seals of Execration',
    icon: '💀',
    epCost: 1,
    factions: ['legion_of_the_damned'],
    shortEffect: '远程与近战均获「平衡」& +1 HP（官方 2 失败弃 1 换 1 成功）',
    detailDesc: '官方装备 Seals of Execration（每转折点 1 次 2 失败弃 1 换 1 成功）：电子版表现为全武器「平衡 Balanced」并 +1 HP！',
    bonusWounds: 1,
    rangedAddRules: ['balanced'],
    meleeAddRules: ['balanced'],
  },
  {
    id: 'lotd_blazing_edge',
    name: '帝国塔罗占卜器',
    nameEn: 'Imperial Tarot Scryer',
    icon: '⚔️',
    epCost: 1,
    factions: ['legion_of_the_damned'],
    shortEffect: '近战暴伤 +1 & 获「重创 Severe」（官方战略阶段 3D6 对子 +1CP）',
    detailDesc: '官方装备 Imperial Tarot Scryer（每轮投 3D6 有对子得 +1CP，整局限 2CP）：电子版赋予近战暴伤 +1 与「重创 Severe」！',
    meleeCritDmgBonus: 1,
    meleeAddRules: ['severe'],
  },
  {
    id: 'lotd_flaming_censor',
    name: '幽冥烈焰',
    nameEn: 'Ghostly Flames',
    icon: '🧨',
    epCost: 1,
    factions: ['legion_of_the_damned'],
    shortEffect: '主动1AP · 6"喷灼 · 4~6点幽火伤（官方敌方冲锋近身反灼 D3）',
    detailDesc:
      '官方装备 Ghostly Flames（每转折点 1 次，敌军冲锋入控制区反灼 D3 伤）：电子版提供主动 1AP 幽火爆破清场！',
    extraUniqueAction: {
      id: 'ua_lotd_censor',
      name: '引燃幽冥烈焰',
      nameEn: 'Unleash Ghostly Flames',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '向 6" 内引爆硫磺鬼火，造成 4~6 点幽火爆破伤害！',
      tabletopNote: '官方 Ghostly Flames 2026.12 PDF：哈米吉多顿咒缚军团护体反灼神器。',
      effectType: 'aoe_attack',
    },
  },

  // ---- 兽人老大队 (Nobz Mob) 官方 4 件阵营专属装备 (2026.12 PDF) ----
  {
    id: 'nobz_bosspole',
    name: '老大战旗',
    nameEn: 'Bosspoles',
    icon: '🚩',
    epCost: 1,
    factions: ['nobz_mob'],
    teamWideNonGrot: true,
    shortEffect: '全队老大(不含屁精)：免疫 APL 修正 & 命中不差于 5+',
    detailDesc:
      '官方规则：装备后全队老大（不含屁精）免疫一切 APL 变更，且所有武器命中 Hit 需求最差不会低于 5+（受伤也不掉到 6+）！',
  },
  {
    id: 'nobz_eavy_armour',
    name: '焊铁重甲',
    nameEn: "'Eavy Armour",
    icon: '🛡️',
    epCost: 1,
    factions: ['nobz_mob'],
    teamWideNonGrot: true,
    shortEffect: '全队老大(不含屁精)：移动 -1" (6"→5") & 护甲 +1 (5+→4+)',
    detailDesc:
      '官方规则：往老大身上焊满厚铁板，全队老大（不含屁精）移动力 -1"（6"→5"），防御存档 Save 提升 1 点（5+→4+）！',
    bonusMove: -1,
    bonusSave: -1,
  },
  {
    id: 'nobz_skav_squig',
    name: '咬人史古格',
    nameEn: 'Skav Squig',
    icon: '🦷',
    epCost: 1,
    factions: ['nobz_mob'],
    shortEffect: '每局1次 · 6"内敌方激活 D6>APL 则该次激活 -1 APL (无伤)',
    detailDesc:
      '官方规则：敌方特工在任一老大 6" 可见范围内激活时可触发，投 1 颗 D6，若点数高于其 APL 则令该敌方本次激活 -1 APL（无伤害，整局 1 次）。',
    extraUniqueAction: {
      id: 'ua_nobz_skav_squig',
      name: '放出咬人史古格',
      nameEn: 'Unleash Skav Squig',
      apCost: 1,
      range: 6,
      oncePerBattle: true,
      description: '干扰 6" 内敌军：投 D6 > 目标 APL 则震慑削减 1 点行动点 (-1 APL，官方无直接伤害)。',
      tabletopNote: '官方 Skav Squig 2026.12 PDF：仅干扰 APL，不造成伤害，整局限 1 次。',
      effectType: 'aoe_attack',
    },
  },
  {
    id: 'nobz_mek_speshul',
    name: '技霸特改枪械',
    nameEn: 'Mek Speshul',
    icon: '🔧',
    epCost: 1,
    factions: ['nobz_mob'],
    requiresRanged: true,
    shortEffect: '射具(不含大口径)/手枪：伤害 +1/+1（失败骰每颗自伤 1HP）',
    detailDesc:
      '官方规则：每转折点 1 次，使用 shoota（不含 kustom big shoota）或 slugga 射击时普通/暴击伤害均 +1，但每丢弃 1 颗失败骰对射手自伤 1 HP！',
    rangedDmgBonus: 1,
  },
];

export function getFactionEquipmentPool(factionId: FactionId): PersonalWargearItem[] {
  return PERSONAL_WARGEAR_POOL.filter(
    (item) => item.factions === 'all' || item.factions.includes(factionId)
  );
}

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
    if (item.factions !== 'all' && item.factions.includes('nobz_mob') && tpl.templateId.includes('grot')) {
      return false;
    }
    if (item.teamWideNonGrot && tpl.templateId !== 'nob_killa_boss' && item.factions.includes('nobz_mob')) {
      // Team-wide Nobz gear (Bosspoles / 'Eavy Armour) is held by the Killa Boss or the Faction Shelf so every Nob isn't cluttered with duplicate global buttons
      return false;
    }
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

export function getTotalSquadEpSpent(
  roster: RosterDefinition,
  config: SquadCustomConfig,
  universalEquipmentCount: number
): number {
  return universalEquipmentCount + getTotalSpentPersonalEp(roster, config);
}

export function applySquadCustomizationsToRoster(
  roster: RosterDefinition,
  config?: SquadCustomConfig
): RosterDefinition {
  if (!config) return roster;

  // Collect team-wide non-Grot faction equipment (e.g. Bosspoles, 'Eavy Armour) so they affect all Nobz once
  const teamWideGearIds = new Set<string>();
  for (const op of roster.operatives) {
    for (const gid of config[op.templateId]?.personalGearIds ?? []) {
      const meta = getPersonalWargearById(gid);
      if (meta?.teamWideNonGrot) teamWideGearIds.add(gid);
    }
  }

  const customizedOperatives: OperativeTemplate[] = roster.operatives.map((orig) => {
    const custom = config[orig.templateId];
    const isGrot = orig.templateId.includes('grot');
    const inheritedGearIds = isGrot ? [] : Array.from(teamWideGearIds);
    if (!custom && inheritedGearIds.length === 0) return orig;

    const options = getOperativeWeaponOptions(orig);
    const chosenOpt = custom?.weaponOptionId
      ? options.find((o) => o.id === custom.weaponOptionId) ?? options[0]
      : options[0];

    let weapons: WeaponProfile[] = chosenOpt.weapons.map((w) => ({
      ...w,
      rules: [...w.rules],
    }));
    let wounds = orig.wounds;
    let move = orig.move;
    let save = orig.save;
    let invulnSave = chosenOpt.bonusInvulnSave ?? orig.invulnSave;
    const passives = [...orig.passives];
    const uniqueActions = [...orig.uniqueActions];

    const mergedGearIds = Array.from(
      new Set([...(custom?.personalGearIds ?? []), ...inheritedGearIds])
    );
    for (const gid of mergedGearIds) {
      const g = getPersonalWargearById(gid);
      if (!g) continue;

      if (g.bonusWounds) wounds += g.bonusWounds;
      if (g.bonusMove) move = Math.max(3, move + g.bonusMove);
      if (g.bonusSave) save = Math.max(2, Math.min(6, save + g.bonusSave));

      if (g.grantOptimisedGait && !passives.some((p) => p.id === 'optimised_gait')) {
        passives.push({
          id: 'optimised_gait',
          name: `${g.icon}${g.name}`,
          nameEn: g.nameEn,
          triggerLabel: '装备加成',
          description: g.shortEffect,
        });
      } else if (!passives.some((p) => p.id === `gear_${g.id}`)) {
        passives.push({
          id: `gear_${g.id}`,
          name: `${g.icon}${g.name}`,
          nameEn: g.nameEn,
          triggerLabel: g.teamWideNonGrot ? '全队光环' : '单兵挂载',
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
      save,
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
