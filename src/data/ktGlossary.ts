import type { WeaponRuleKey } from '../types/game';

export type KtGlossaryCategory = 'weapon_rule' | 'core_rule';

export interface KtGlossaryEntry {
  id: string;
  titleZh: string;
  titleEn: string;
  category: KtGlossaryCategory;
  summaryZh: string;
  detailZh?: string;
  matchAliases: string[];
}

export type KtGlossaryToken =
  | { type: 'text'; value: string }
  | { type: 'term'; value: string; entryId: string };

export const KT_GLOSSARY_ENTRIES: Record<string, KtGlossaryEntry> = {
  // ==================== WEAPON RULES (ALL 22 WeaponRuleKey + range_x) ====================
  piercing_1: {
    id: 'piercing_1',
    titleZh: '穿甲 1',
    titleEn: 'Piercing 1',
    category: 'weapon_rule',
    summaryZh:
      '防御方收集的防御骰减少 1 颗。若目标具备无敌豁免，改用无敌豁免时仍受骰数减少影响，仅豁免阈值固定不变。',
    detailZh: '若同时存在暴击穿甲 1，则取较高穿甲值生效而非叠加。',
    matchAliases: ['穿甲 1', '穿甲1'],
  },
  piercing_2: {
    id: 'piercing_2',
    titleZh: '穿甲 2',
    titleEn: 'Piercing 2',
    category: 'weapon_rule',
    summaryZh:
      '防御方收集的防御骰减少 2 颗（通常仅剩 1 颗防御骰，专克 3+ 重甲目标）。',
    detailZh: '若目标处于掩护中，仍可照常免投 1 颗防御骰保留为普通成功（除非具备饱和火力）。',
    matchAliases: ['穿甲 2', '穿甲2'],
  },
  piercing_crit_1: {
    id: 'piercing_crit_1',
    titleZh: '暴击穿甲 1',
    titleEn: 'Piercing Crits 1',
    category: 'weapon_rule',
    summaryZh:
      '仅当你保留至少 1 颗暴击成功时生效：防御方收集的防御骰减少 1 颗。',
    matchAliases: ['暴击穿甲 1', '暴击穿甲1', '暴击穿甲'],
  },
  lethal_5: {
    id: 'lethal_5',
    titleZh: '致命 5+',
    titleEn: 'Lethal 5+',
    category: 'weapon_rule',
    summaryZh:
      '投出 5 或 6 的攻击骰均视为暴击成功（常规武器仅 6 为暴击）。',
    matchAliases: ['致命 5+', '致命5+'],
  },
  rending: {
    id: 'rending',
    titleZh: '撕裂',
    titleEn: 'Rending',
    category: 'weapon_rule',
    summaryZh:
      '若本次攻击保留至少 1 颗暴击成功，可将 1 颗普通成功升级为暴击成功。',
    matchAliases: ['撕裂'],
  },
  balanced: {
    id: 'balanced',
    titleZh: '平衡',
    titleEn: 'Balanced',
    category: 'weapon_rule',
    summaryZh: '本次攻击投骰阶段可免费重投 1 颗攻击骰。',
    matchAliases: ['平衡'],
  },
  ceaseless: {
    id: 'ceaseless',
    titleZh: '连绵',
    titleEn: 'Ceaseless',
    category: 'weapon_rule',
    summaryZh:
      '攻击投骰后，可免费重投任意数量的同一点数失败骰（通常用于重投所有 1 点）。',
    matchAliases: ['连绵'],
  },
  severe: {
    id: 'severe',
    titleZh: '重创',
    titleEn: 'Severe',
    category: 'weapon_rule',
    summaryZh:
      '若未保留任何暴击成功，可将 1 颗普通成功直接升级为暴击成功（无法与撕裂、惩罚等需先有暴击的条件同时白嫖，须按顺序结算）。',
    matchAliases: ['重创'],
  },
  stun: {
    id: 'stun',
    titleZh: '震慑',
    titleEn: 'Stun',
    category: 'weapon_rule',
    summaryZh:
      '若本次攻击保留至少 1 颗暴击成功，目标的行动点上限（APL）减 1，持续至目标下一次激活结束。',
    matchAliases: ['震慑'],
  },
  blast_2: {
    id: 'blast_2',
    titleZh: '爆破 2"',
    titleEn: 'Blast 2"',
    category: 'weapon_rule',
    summaryZh:
      '结算主目标后，对主目标 2" 内且对其可见的所有其他模型依次各进行一次独立射击（无视这些次要目标的隐蔽命令与射程限制，但不受主目标以外的额外溅射连锁）。',
    matchAliases: ['爆破 2"', '爆破2"'],
  },
  torrent_2: {
    id: 'torrent_2',
    titleZh: '洪流 2"',
    titleEn: 'Torrent 2"',
    category: 'weapon_rule',
    summaryZh:
      '选定主目标后，可同时将距离主目标 2" 内的其余有效目标一并纳入本次射击目标列表，分别独立结算攻击骰。',
    matchAliases: ['洪流 2"', '洪流2"'],
  },
  silent: {
    id: 'silent',
    titleZh: '静默',
    titleEn: 'Silent',
    category: 'weapon_rule',
    summaryZh:
      '特工处于隐蔽命令下时，依然可以使用该武器执行射击行动而不必切换为交战。',
    matchAliases: ['静默'],
  },
  seek_light: {
    id: 'seek_light',
    titleZh: '探寻轻掩体',
    titleEn: 'Seek Light',
    category: 'weapon_rule',
    summaryZh:
      '选定有效目标时，无视轻掩体地形为目标提供的隐蔽保护（可直接射击躲在轻掩体后的隐蔽敌军）。',
    detailZh: '仅在选定有效目标阶段无视轻掩体；防御阶段目标仍可享受掩护保底防御骰，除非同时具备饱和火力。',
    matchAliases: ['探寻轻掩体'],
  },
  saturate: {
    id: 'saturate',
    titleZh: '饱和火力',
    titleEn: 'Saturate',
    category: 'weapon_rule',
    summaryZh:
      '防御方在本次射击中无法保留掩护带来的自动成功防御骰，必须正常投掷全部防御骰。',
    matchAliases: ['饱和火力'],
  },
  devastating_2: {
    id: 'devastating_2',
    titleZh: '毁灭 2',
    titleEn: 'Devastating 2',
    category: 'weapon_rule',
    summaryZh:
      '你每保留 1 颗暴击成功，立即对目标造成 2 点伤害；该伤害在防御投骰前即时结算，无法通过豁免格挡。',
    matchAliases: ['毁灭 2', '毁灭2'],
  },
  accurate_1: {
    id: 'accurate_1',
    titleZh: '精准 1',
    titleEn: 'Accurate 1',
    category: 'weapon_rule',
    summaryZh:
      '投掷攻击骰前，可直接将 1 颗攻击骰免投并保留为普通成功（可与制高点精准叠加，最高累计至精准 2）。',
    matchAliases: ['精准 1', '精准1'],
  },
  heavy: {
    id: 'heavy',
    titleZh: '重型',
    titleEn: 'Heavy',
    category: 'weapon_rule',
    summaryZh:
      '特工在同一激活内不可同时使用该武器射击与执行任何移动类行动（常规移动、冲刺、冲锋或撤退）。',
    matchAliases: ['重型'],
  },
  heavy_dash: {
    id: 'heavy_dash',
    titleZh: '重型(仅冲刺)',
    titleEn: 'Heavy (Dash Only)',
    category: 'weapon_rule',
    summaryZh:
      '特工在同一激活内仅允许配合冲刺使用该武器射击；若已执行常规移动、冲锋或撤退则不可开火，开火后亦不可执行上述移动。',
    matchAliases: ['重型(仅冲刺)', '重型（仅冲刺）'],
  },
  heavy_reposition: {
    id: 'heavy_reposition',
    titleZh: '重型(仅常规移动)',
    titleEn: 'Heavy (Reposition Only)',
    category: 'weapon_rule',
    summaryZh:
      '特工在同一激活内仅允许配合常规移动使用该武器射击；若已执行冲刺、冲锋或撤退则不可开火，开火后亦不可执行上述移动。',
    matchAliases: ['重型(仅常规移动)', '重型（仅常规移动）'],
  },
  shock: {
    id: 'shock',
    titleZh: '冲击',
    titleEn: 'Shock',
    category: 'weapon_rule',
    summaryZh:
      '肉搏战中，你首次使用暴击成功发动劈砍时，立即额外弃置对方 1 颗未结算的普通成功骰（若对方无普通成功，则弃置 1 颗暴击成功）。',
    matchAliases: ['冲击'],
  },
  brutal: {
    id: 'brutal',
    titleZh: '残暴',
    titleEn: 'Brutal',
    category: 'weapon_rule',
    summaryZh:
      '肉搏战中，对手只能使用暴击成功来格挡你的攻击骰（普通成功无法用于格挡）。',
    matchAliases: ['残暴'],
  },
  punishing: {
    id: 'punishing',
    titleZh: '惩罚',
    titleEn: 'Punishing',
    category: 'weapon_rule',
    summaryZh:
      '若本次攻击保留至少 1 颗暴击成功，可将 1 颗未命中的失败攻击骰保留为普通成功。',
    matchAliases: ['惩罚'],
  },
  range_x: {
    id: 'range_x',
    titleZh: '射程 X"',
    titleEn: 'Range X"',
    category: 'weapon_rule',
    summaryZh: '只有距离激活特工 X" 内的目标才能成为该武器的有效目标。',
    detailZh:
      '距离以双方底座边缘间的最短水平或三维视线距离测算；无射程词条的远程武器默认全图有效。',
    matchAliases: ['射程 X"'],
  },

  // ==================== CORE KT3E TABLETOP RULES ====================
  control_range: {
    id: 'control_range',
    titleZh: '控制范围',
    titleEn: 'Control Range',
    category: 'core_rule',
    summaryZh:
      '距离特工 1" 内且对其可见的区域。进入敌方控制范围即陷入近战缠斗，通常无法执行常规移动或射击，必须通过肉搏或撤退脱离。',
    matchAliases: ['控制范围'],
  },
  valid_target: {
    id: 'valid_target',
    titleZh: '有效目标',
    titleEn: 'Valid Target',
    category: 'core_rule',
    summaryZh:
      '处于攻击者视线内且满足命令与地形条件的目标：交战目标只要可见即为有效目标；隐蔽目标若处于掩护中通常不可被选定，除非攻击者位于 2" 内、处于制高点（针对轻掩体）或使用探寻轻掩体武器。',
    matchAliases: ['有效目标'],
  },
  cover: {
    id: 'cover',
    titleZh: '掩护',
    titleEn: 'Cover',
    category: 'core_rule',
    summaryZh:
      '目标贴靠介入的轻掩体或重掩体地形 1" 内时处于掩护：防御投骰前可免投 1 颗防御骰直接保留为普通成功；若同时处于隐蔽命令，还可防止被敌方远程选定为有效目标。',
    detailZh:
      '轻掩体可提供掩护但不产生遮蔽；重掩体既可贴靠获取掩护，亦可在双方均远离其 1" 外时提供遮蔽。',
    matchAliases: ['轻掩体', '重掩体', '掩护', '掩体'],
  },
  obscured: {
    id: 'obscured',
    titleZh: '遮蔽',
    titleEn: 'Obscured',
    category: 'core_rule',
    summaryZh:
      '射击线穿过重掩体或烟雾等遮蔽区（且攻防双方均不在该地形 1" 内）时触发：攻击方无法保留暴击（暴击自动降级为普通成功），且必须额外弃置 1 颗普通成功骰。',
    matchAliases: ['遮蔽'],
  },
  conceal_order: {
    id: 'conceal_order',
    titleZh: '隐蔽',
    titleEn: 'Conceal',
    category: 'core_rule',
    summaryZh:
      '潜行命令。处于隐蔽且位于掩护中时，敌方通常无法将其选定为远程射击的有效目标；隐蔽特工不可执行常规射击（静默武器除外）或冲锋行动。',
    matchAliases: ['隐蔽命令', '隐蔽态', '隐蔽'],
  },
  engage_order: {
    id: 'engage_order',
    titleZh: '交战',
    titleEn: 'Engage',
    category: 'core_rule',
    summaryZh:
      '公开接敌命令。可执行全部射击、冲锋、肉搏与戒备行动；但只要进入敌方视线即可成为有效目标（仍可正常获取掩护防御骰与遮蔽减益）。',
    matchAliases: ['交战命令', '交战态', '交战'],
  },
  vantage: {
    id: 'vantage',
    titleZh: '制高点',
    titleEn: 'Vantage',
    category: 'core_rule',
    summaryZh:
      '高出目标至少 2" 的二层地形平台。向下方交战目标射击获得精准 1；向下方躲在轻掩体后的隐蔽目标射击时，无视其隐蔽保护将其视为有效目标，但目标可改为保留 2 颗普通或 1 颗暴击掩护防御骰。',
    matchAliases: ['制高点'],
  },
  counteract: {
    id: 'counteract',
    titleZh: '反制',
    titleEn: 'Counteract',
    category: 'core_rule',
    summaryZh:
      '当我方所有特工均已激活、而敌方仍有未激活特工时，轮到我方行动可指定 1 名已激活的交战态特工执行 1 次免费的 1 AP 行动（移动类行动上限 2"），每名特工每转折点限反制 1 次。',
    matchAliases: ['反制'],
  },
  guard: {
    id: 'guard',
    titleZh: '戒备',
    titleEn: 'Guard',
    category: 'core_rule',
    summaryZh:
      '狭域战区核心行动（1 AP）：交战态特工进入警戒架枪待机，在敌方完成一次行动后可立即打断并执行一次免费射击或肉搏，随后结束戒备状态。',
    matchAliases: ['警戒架枪', '戒备', '警戒'],
  },
  riled: {
    id: 'riled',
    titleZh: '激怒',
    titleEn: 'Riled',
    category: 'core_rule',
    summaryZh:
      '兽人老大专属态势标记（上限 1 枚）。交战态承受非暴击、非毁灭伤害时可消耗激怒投 1D6 免除等量伤害；或在肉搏劈砍时消耗激怒追加 1D3 伤害（同一次行动内不可既获得又消耗）。',
    matchAliases: ['激怒'],
  },
  invuln_save: {
    id: 'invuln_save',
    titleZh: '无敌豁免',
    titleEn: 'Invulnerable Save',
    category: 'core_rule',
    summaryZh:
      '以星号 * 标注的特殊防御豁免值。防骰阶段可选择改用无敌豁免替代常规护甲豁免，其豁免点数不受常规修正影响。',
    matchAliases: ['无敌豁免', '无敌'],
  },
  apl_mod: {
    id: 'apl_mod',
    titleZh: '行动点上限',
    titleEn: 'APL',
    category: 'core_rule',
    summaryZh:
      '决定特工每次激活可获得的行动点（AP）基数。震慑等修正对 APL 的净影响上限为 ±1，且特工行动点上限最低不低于 1。',
    matchAliases: ['行动点上限', 'APL'],
  },
};

interface CompiledAlias {
  alias: string;
  entryId: string;
  isAsciiWord: boolean;
}

const ASCII_WORD_RE = /^[A-Za-z0-9_+]+$/;
const ASCII_CHAR_RE = /[A-Za-z0-9_]/;

const COMPILED_ALIASES: CompiledAlias[] = (() => {
  const list: CompiledAlias[] = [];
  const seen = new Set<string>();
  for (const entry of Object.values(KT_GLOSSARY_ENTRIES)) {
    for (const alias of entry.matchAliases) {
      if (!alias || seen.has(alias)) continue;
      seen.add(alias);
      list.push({
        alias,
        entryId: entry.id,
        isAsciiWord: ASCII_WORD_RE.test(alias),
      });
    }
  }
  // Longest-match first; deterministic tie-break by lexicographical order.
  list.sort((a, b) => b.alias.length - a.alias.length || a.alias.localeCompare(b.alias));
  return list;
})();

export function getWeaponRuleGlossaryEntry(ruleKey: WeaponRuleKey): KtGlossaryEntry {
  return KT_GLOSSARY_ENTRIES[ruleKey];
}

export function getRangeRuleGlossaryEntry(rangeInches: number): KtGlossaryEntry {
  const safeRange = Number.isFinite(rangeInches) && rangeInches > 0 ? rangeInches : 0;
  return {
    id: `range_${safeRange}`,
    titleZh: `射程 ${safeRange}"`,
    titleEn: `Range ${safeRange}"`,
    category: 'weapon_rule',
    summaryZh: `只有距离激活特工 ${safeRange}" 内的目标才能成为该武器的有效目标。`,
    detailZh: `测距时以双方底座边缘间距离为准；超出 ${safeRange}" 的敌方特工无法成为该武器本次射击的有效目标。`,
    matchAliases: [`射程 ${safeRange}"`, `射程${safeRange}"`],
  };
}

export function getGlossaryEntryById(entryId: string): KtGlossaryEntry | undefined {
  if (entryId in KT_GLOSSARY_ENTRIES) {
    return KT_GLOSSARY_ENTRIES[entryId];
  }
  const rangeMatch = /^range_(\d+(?:\.\d+)?)$/.exec(entryId);
  if (rangeMatch) {
    return getRangeRuleGlossaryEntry(Number(rangeMatch[1]));
  }
  return undefined;
}

/**
 * Longest-match deterministic tokenizer splitting prose into plain text and
 * glossary term tokens without ever matching inside already-tokenized spans.
 */
export function tokenizeTextWithGlossaryTerms(text: string): KtGlossaryToken[] {
  if (!text) return [];
  const tokens: KtGlossaryToken[] = [];
  let cursor = 0;
  let plainStart = 0;
  const len = text.length;

  while (cursor < len) {
    let matched: CompiledAlias | null = null;
    for (let i = 0; i < COMPILED_ALIASES.length; i += 1) {
      const candidate = COMPILED_ALIASES[i];
      const aliasLen = candidate.alias.length;
      if (cursor + aliasLen > len) continue;
      if (!text.startsWith(candidate.alias, cursor)) continue;

      if (candidate.isAsciiWord) {
        const prevChar = cursor > 0 ? text[cursor - 1] : '';
        const nextChar = cursor + aliasLen < len ? text[cursor + aliasLen] : '';
        if ((prevChar && ASCII_CHAR_RE.test(prevChar)) || (nextChar && ASCII_CHAR_RE.test(nextChar))) {
          continue;
        }
      }

      matched = candidate;
      break;
    }

    if (matched) {
      if (cursor > plainStart) {
        tokens.push({ type: 'text', value: text.slice(plainStart, cursor) });
      }
      tokens.push({
        type: 'term',
        value: matched.alias,
        entryId: matched.entryId,
      });
      cursor += matched.alias.length;
      plainStart = cursor;
    } else {
      cursor += 1;
    }
  }

  if (plainStart < len) {
    tokens.push({ type: 'text', value: text.slice(plainStart) });
  }

  return tokens;
}

const LEADING_EMOJI_NOISE_RE =
  /^(?:(?:[\p{Extended_Pictographic}\u2600-\u27BF])(?:\uFE0E|\uFE0F|\u200D|\u20E3|\p{Emoji_Modifier}|[\p{Extended_Pictographic}\u2600-\u27BF])*\s*)+/u;

/**
 * Strips leading decorative emoji prefixes (including variation selectors and
 * trailing whitespace) from legacy labels so editorial datacards stay clean.
 */
export function stripLeadingEmojiNoise(text: string): string {
  if (!text) return '';
  return text.replace(LEADING_EMOJI_NOISE_RE, '').trimStart();
}
