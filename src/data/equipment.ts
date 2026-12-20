import type {
  BattlefieldZoneToken,
  EquipmentCard,
  EquipmentId,
  OperativeTemplate,
  UniqueActionDef,
} from '../types/game';

export const EQUIPMENT_CARDS: EquipmentCard[] = [
  {
    id: 'eq_smoke_grenade',
    name: '战术烟雾手雷',
    nameEn: 'Smoke Grenades',
    icon: '💨',
    summary:
      '全队共享 1 次（1AP）：任意人形特工（如队长等）可向 6" 内投掷半径 2.5" 的浓烟区（持续至本轮结束），穿过浓烟的所有射击承受【遮蔽】(无暴击且自动丢弃1颗普通命中)！',
    tabletopNote:
      'KT3E 通用装备必带神卡！并非某一人绑定，全队任意人形特工均可掏出投掷，掩护小队安全横穿开阔枪线。',
  },
  {
    id: 'eq_climbing_rope',
    name: '攀爬绳梯装具',
    nameEn: 'Ladders & Climbing Gear',
    icon: '🪜',
    summary:
      '被动常驻生效：我方所有特工攀爬二层【制高点】与翻越【轻掩体】时免除额外 2" 移动力惩罚！',
    tabletopNote:
      '沃库斯废墟与芬里斯栈桥地图神器，无需消耗行动点，移动测距时自动减免攀爬消耗。',
  },
  {
    id: 'eq_purity_talisman',
    name: '战术通讯与弹药箱',
    nameEn: 'Comms & Ammo Cache',
    icon: '📡',
    summary:
      '被动常驻生效：全队共享加密战术电台与备用弹匣，每轮额外赠送我方 1 次免费【指令重投】（攻击骰或防御骰均可免费重投 1 颗，省 1 CP）！',
    tabletopNote:
      'KT3E 战区通用指挥与弹药装备，各阵营均可携带，关键时刻免费救回一颗失败骰。',
  },
  {
    id: 'eq_frag_pack',
    name: '高爆破片手雷箱',
    nameEn: 'Explosive Grenade Pack',
    icon: '💣',
    summary:
      '全队共享 1 次（1AP）：任意人形特工可向 6" 内投掷破片手雷，对落点 2.3" 范围内所有敌军造成 3~5 点爆破伤害（隐蔽投掷后转为▲交战）！',
    tabletopNote:
      '桌面通用手雷包，专门轰炸扎堆蹲在目标点掩体后的敌军小队。',
  },
  {
    id: 'eq_med_stimms',
    name: '战地复苏兴奋剂',
    nameEn: 'Combat Med-Stimms',
    icon: '💉',
    summary:
      '常驻+主动双效：我方全体开局最大生命值 +1；且全队共享 1 次紧急注射（1AP，立即为当前特工恢复 +4 HP）！',
    tabletopNote:
      '被动提高精英特工斩杀线，主动扎针往往能在中场肉搏战多扛一轮重击。',
  },
  {
    id: 'eq_barricade',
    name: '便携防弹路障盾',
    nameEn: 'Portable Barricade',
    icon: '🛡️',
    summary:
      '全队共享 1 次（1AP）：任意人形特工可在自身 2" 内原地架设一道永久【轻掩体防弹盾】，随时随地自造掩体！',
    tabletopNote:
      '在空旷中场目标点上凭空架起一面掩体墙，配合【▼隐蔽】命令即可免疫平地远程黑枪！',
  },
];

export interface EquipmentRichMeta {
  card: EquipmentCard;
  isActive: boolean;
  isPassiveToo: boolean;
  castRangeInches?: number;
  aoeRadiusInches?: number;
  tagLabel: string;
  shortSpec: string;
  howToUse: string;
  aimPrompt?: string;
}

export function getEquipmentRichMeta(eqId: EquipmentId): EquipmentRichMeta {
  const card = EQUIPMENT_CARDS.find((c) => c.id === eqId) || EQUIPMENT_CARDS[0];
  switch (eqId) {
    case 'eq_smoke_grenade':
      return {
        card,
        isActive: true,
        isPassiveToo: false,
        castRangeInches: 6.0,
        aoeRadiusInches: 2.5,
        tagLabel: '主动投掷 · 全队共享1次',
        shortSpec: '射程 6" · 浓烟半径 2.5" · 本轮遮蔽防暴击',
        howToUse:
          '交火阶段选中任意人形特工（如侦察队长等）→ 点击底部【⚙️ 交互】→ 点击【💨 战术烟雾手雷】，在角色 6" 圈内点击落点即可铺开浓烟（穿过浓烟的射击无法打出暴击且自动丢弃 1 颗普通命中）。',
        aimPrompt:
          '点击特工周围 6" 青色射程圈内位置投掷：生成半径 2.5" 浓烟（本轮穿过浓烟的射击无暴击且少 1 命中）',
      };
    case 'eq_frag_pack':
      return {
        card,
        isActive: true,
        isPassiveToo: false,
        castRangeInches: 6.0,
        aoeRadiusInches: 2.3,
        tagLabel: '主动投掷 · 全队共享1次',
        shortSpec: '射程 6" · 爆炸半径 2.3" · 3~5点范围伤',
        howToUse:
          '交火阶段选中任意人形特工 → 点击底部【⚙️ 交互】→ 点击【💣 高爆破片手雷箱】，向 6" 内敌军密集处投掷，对 2.3" 内所有敌军造成 3~5 点无视掩体爆破伤害（投掷后自身变为▲交战）。',
        aimPrompt:
          '点击特工周围 6" 射程圈内目标点投掷：对落点 2.3" 范围内所有敌军造成 3~5 点爆破伤害！',
      };
    case 'eq_barricade':
      return {
        card,
        isActive: true,
        isPassiveToo: false,
        castRangeInches: 2.0,
        tagLabel: '主动架设 · 全队共享1次',
        shortSpec: '射程 2" · 生成永久轻掩体防弹盾',
        howToUse:
          '交火阶段选中任意人形特工 → 点击底部【⚙️ 交互】→ 点击【🛡️ 便携防弹路障盾】，在身前 2" 内点击地面即可永久架设一面轻掩体盾（贴盾保底 1 防御骰，配▼隐蔽防平地射击）。',
        aimPrompt:
          '点击特工身前 2" 圈内空地架设永久【轻掩体防弹盾】（贴近 1" 内即享掩体保护）！',
      };
    case 'eq_med_stimms':
      return {
        card,
        isActive: true,
        isPassiveToo: true,
        tagLabel: '常驻+1HP & 主动自愈1次',
        shortSpec: '全员上限+1HP · 1AP立即恢复+4HP',
        howToUse:
          '开局已自动为全队特工增加 +1 最大生命值；受伤后选中人形特工 → 点击【⚙️ 交互】→ 点击【💉 战地复苏兴奋剂】立即恢复 4 点 HP（全队限用 1 次）。',
      };
    case 'eq_climbing_rope':
      return {
        card,
        isActive: false,
        isPassiveToo: true,
        tagLabel: '被动常驻生效',
        shortSpec: '攀爬2F制高点与翻越掩体免除额外移动惩罚',
        howToUse:
          '无需手动释放！我方所有特工在【移动 / 冲刺 / 冲锋】爬上二层制高点或翻越轻掩体时，系统已自动免除额外攀爬英寸消耗。',
      };
    case 'eq_purity_talisman':
      return {
        card,
        isActive: false,
        isPassiveToo: true,
        tagLabel: '被动常驻生效',
        shortSpec: '每轮赠送 1 次免费指令重投 (省 1CP)',
        howToUse:
          '无需在交互栏释放！在射击投骰或防御投骰界面，点击任意带虚线框的失败骰即可直接触发免费重投（每转折点刷新 1 次）。',
      };
  }
}

export interface UniqueActionRichMeta {
  icon: string;
  limitLabel: string;
  rangeLabel: string;
  castRangeInches?: number;
  aoeRadiusInches?: number;
  targetType: 'ground' | 'ally' | 'enemy' | 'self_immediate';
  shortBadge: string;
  aimPrompt: string;
}

export function getUniqueActionRichMeta(ua: UniqueActionDef): UniqueActionRichMeta {
  const limitLabel = ua.oncePerBattle
    ? '每局限 1 次'
    : ua.oncePerTurn
    ? '每轮限 1 次'
    : '可重复释放';

  switch (ua.effectType) {
    case 'place_mine':
      return {
        icon: '⚡',
        limitLabel,
        rangeLabel: `布设距离 ${ua.range ?? 4}" · 感应半径 1.8"`,
        castRangeInches: ua.range ?? 4,
        aoeRadiusInches: 1.8,
        targetType: 'ground',
        shortBadge: `⚡${ua.name}`,
        aimPrompt: `点击特工周围 ${ua.range ?? 4}" 圈内通道或目标点埋设诡雷：敌军一旦移动进入 1.8" 感应圈立即引爆，造成 4~6 点电击直伤并削减 1 点行动点 (APL)！`,
      };
    case 'move_storm':
      return {
        icon: '❄️',
        limitLabel,
        rangeLabel: `召唤距离 ${ua.range ?? 18}" · 风暴半径 6"`,
        castRangeInches: ua.range ?? 18,
        aoeRadiusInches: 6.0,
        targetType: 'ground',
        shortBadge: `❄️${ua.name}`,
        aimPrompt: `点击 ${ua.range ?? 18}" 内任意战场坐标迁跃 6" 元素风暴（风暴内野狼可▼隐蔽冲锋且战斗刃致命5+，施法者自身获冰霜遮蔽）！`,
      };
    case 'place_contagion':
      return {
        icon: '☣️',
        limitLabel,
        rangeLabel: `释放距离 ${ua.range ?? 12}" · 毒云半径 3.5"`,
        castRangeInches: ua.range ?? 12,
        aoeRadiusInches: 3.5,
        targetType: 'ground',
        shortBadge: `☣️${ua.name}`,
        aimPrompt: `点击 ${ua.range ?? 12}" 内位置释放 3.5" 腐蝇毒云：雾内友军立即恢复 3HP 并享毒雾遮蔽，踏入的敌军命中恶化！`,
      };
    case 'heal_ally':
    case 'buff_ally': {
      const isMead = ua.id === 'ua_sw_mead';
      return {
        icon: isMead ? '🍺' : '💚',
        limitLabel,
        rangeLabel: `作用距离 ${ua.range ?? 3}" · 点击友军或自身`,
        castRangeInches: ua.range ?? 3,
        aoeRadiusInches: 1.2,
        targetType: 'ally',
        shortBadge: `${isMead ? '🍺' : '💚'}${ua.name}`,
        aimPrompt: `点击 ${ua.range ?? 3}" 绿圈内的我方特工（或直接点击自身）：${ua.description}`,
      };
    }
    case 'scan_enemy':
    case 'markerlight':
      return {
        icon: '🎯',
        limitLabel,
        rangeLabel: `${ua.range ? `射程 ${ua.range}"` : '全图视线内'} · 点击敌军`,
        castRangeInches: ua.range,
        aoeRadiusInches: 1.2,
        targetType: 'enemy',
        shortBadge: `🎯${ua.name}`,
        aimPrompt: `点击战场上高亮的敌方特工施放【${ua.name}】：${ua.description}`,
      };
    case 'aoe_attack': {
      const isDynamite = ua.id === 'ua_ork_dynamite';
      const isStun = ua.id === 'ua_ork_stun_grenade';
      const isSkavSquig = ua.id === 'ua_nobz_skav_squig';
      const isKrak = ua.id.includes('krak');
      const icon = isDynamite ? '🧨' : isSkavSquig ? '🦷' : isStun ? '💥' : '💣';
      const dmgHint = isDynamite
        ? '造成 5~8 点重型毁灭爆破伤害'
        : isSkavSquig
        ? '投 D6 > 目标 APL 则震慑削减 -1 APL（无伤害）'
        : isStun
        ? '造成 2~4 点震荡伤并削减 -1 点行动点 (APL)'
        : isKrak
        ? '造成 4~6 点高穿甲爆破伤害'
        : '造成 3~5 点高爆伤害';
      return {
        icon,
        limitLabel,
        rangeLabel: `投掷距离 ${ua.range ?? 6}" · 爆炸半径 2.4"`,
        castRangeInches: ua.range ?? 6,
        aoeRadiusInches: 2.4,
        targetType: 'ground',
        shortBadge: `${icon}${ua.name}`,
        aimPrompt: `点击周围 ${ua.range ?? 6}" 圈内位置施放【${ua.name}】：对 2.4" 范围内所有敌军${dmgHint}！`,
      };
    }
    case 'squig_boom':
      return {
        icon: '💥',
        limitLabel,
        rangeLabel: '原地自爆 · 半径 2.8"',
        aoeRadiusInches: 2.8,
        targetType: 'self_immediate',
        shortBadge: `💥${ua.name}`,
        aimPrompt: '点击后立即原地引爆，对周围 2.8" 内所有目标造成高额毁灭爆破伤害！',
      };
  }
}

export function getOperativeWargearTags(tpl: OperativeTemplate): string[] {
  const tags: string[] = [];
  for (const ua of tpl.uniqueActions) {
    const m = getUniqueActionRichMeta(ua);
    tags.push(m.shortBadge);
  }
  for (const p of tpl.passives) {
    if (p.id.startsWith('gear_') || p.triggerLabel === '装备加成') {
      tags.push(p.name);
    } else if (p.id === 'alpha_instinct' || p.description.includes('重投')) {
      tags.push(`👑${p.name}`);
    } else if (p.id === 'morkai_vigil' || p.description.includes('保留 1 点生命')) {
      tags.push(`🛡️${p.name}`);
    } else if (tpl.weapons.some((w) => w.rules.includes('silent'))) {
      tags.push('🔇静默狙击');
    }
  }
  return tags.slice(0, 3);
}

export function getZoneTokenRuleInfo(z: BattlefieldZoneToken): {
  title: string;
  badge: string;
  desc: string;
} {
  const sideLabel = z.owner === 'player' ? '我方' : '敌方';
  switch (z.type) {
    case 'storm':
      return {
        title: `❄️ ${sideLabel}元素风暴信标`,
        badge: `半径 ${z.radius}" · 持续在场`,
        desc: '风暴圈内的太空野狼可在【▼隐蔽】状态下直接发起冲锋，寒霜战斗刃获「致命 5+」，且远程受风暴灵能掩护！',
      };
    case 'contagion':
      return {
        title: `☣️ ${sideLabel}腐蝇毒云领域`,
        badge: `半径 ${z.radius}" · 持续在场`,
        desc: '毒云内的死亡守卫获得腐蝇遮蔽（抵御远程暴击）；踏入毒云的敌方特工攻击命中率恶化！',
      };
    case 'smoke':
      return {
        title: `💨 ${sideLabel}战术烟雾浓烟区`,
        badge: `半径 ${z.radius}" · 本轮结束散去`,
        desc: '来自通用装备【战术烟雾手雷】：任何穿过或射入浓烟区的远程射击均承受【遮蔽 Obscured】（无法打出暴击，且自动丢弃 1 颗普通命中）！',
      };
    case 'haywire_mine':
      return {
        title: `⚡ ${sideLabel}感应电磁脉冲诡雷`,
        badge: `触发半径 ${z.radius}" · 踩中即爆`,
        desc: '来自陷阱大师专属【布设电磁雷】：敌方特工一旦移动/冲锋踏入 1.8" 感应圈立即自动引爆，造成 4~6 点电击直伤并削减 1 点行动点 (APL)！',
      };
    case 'manifestation':
      return {
        title: `🔥 ${sideLabel}亡火显现信标`,
        badge: `降临半径 ${z.radius}" · 应需降临`,
        desc: '来自咒缚军团【应需降临】：预备队军团战士可凭空显现至该信标周围（每轮最多 2 人），落场后自动进入【▲交战】并立即投入战斗！',
      };
  }
}
