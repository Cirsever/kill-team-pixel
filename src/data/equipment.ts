import type { EquipmentCard } from '../types/game';

export const EQUIPMENT_CARDS: EquipmentCard[] = [
  {
    id: 'eq_smoke_grenade',
    name: '战术烟雾手雷',
    nameEn: 'Smoke Grenades',
    icon: '💨',
    summary: '全队共享 1 次（1AP）：在 6" 内投掷半径 2.5" 的浓烟区，穿过烟雾的射击全部承受【遮蔽】(无暴击且少1命中)！',
    tabletopNote: 'KT3E 通用装备必带神卡！掩护短腿或近战小队安全横穿开阔枪线。',
  },
  {
    id: 'eq_climbing_rope',
    name: '攀爬绳梯装具',
    nameEn: 'Ladders & Climbing Gear',
    icon: '🪜',
    summary: '被动常驻：我方所有特工攀爬【制高点】与翻越【轻掩体】时免除额外移动力惩罚！',
    tabletopNote: '沃库斯废墟与芬里斯栈桥地图神器，狙击手与枪兵轻松一步登顶。',
  },
  {
    id: 'eq_purity_talisman',
    name: '纯洁圣印 / 狼牙项链',
    nameEn: 'Wolfteeth / Purity Seals',
    icon: '📿',
    summary: '被动常驻：每轮额外赠送 1 次免费的【指令重投】(无需消耗 CP 重投攻击或防御失败骰)！',
    tabletopNote: '极大缓解 CP 压力，关键时刻救回一发等离子或护甲检定。',
  },
  {
    id: 'eq_frag_pack',
    name: '高爆破片手雷箱',
    nameEn: 'Explosive Grenade Pack',
    icon: '💣',
    summary: '全队共享 1 次（1AP）：任意特工可向 6" 内投掷破片手雷，对 2.2" 范围内敌军造成爆破伤害！',
    tabletopNote: '桌面通用手雷包，专门轰炸扎堆蹲在目标点掩体后的敌军。',
  },
  {
    id: 'eq_med_stimms',
    name: '战地复苏兴奋剂',
    nameEn: 'Combat Med-Stimms',
    icon: '💉',
    summary: '被动常驻：所有我方特工开局最大生命值 +1，且在战斗中可执行 1 次紧急自愈 (+4 HP，1AP)！',
    tabletopNote: '提升精英特工斩杀阈值，多扛一刀往往决定目标点归属。',
  },
  {
    id: 'eq_barricade',
    name: '便携防弹路障盾',
    nameEn: 'Portable Barricade',
    icon: '🛡️',
    summary: '全队共享 1 次（1AP）：在特工前方 2" 内架设一道永久【轻掩体防弹盾】，随时随地自造掩体！',
    tabletopNote: '在空旷目标点上凭空架起一面掩体墙，配合【隐蔽】命令原地无敌占点！',
  },
];
