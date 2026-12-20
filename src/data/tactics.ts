import type { KillzoneId, PloyCard, RosterVariantId } from '../types/game';

/**
 * Core KT3E-style universal tactical ploys available to every Kill Team roster.
 * They complement each faction's 4 signature ploys and support multi-ploy stacking.
 */
export const UNIVERSAL_PLOYS: PloyCard[] = [
  {
    id: 'ploy_univ_flank_march',
    name: '侧翼强行军',
    nameEn: 'Flank March',
    type: 'strategy',
    cpCost: 1,
    description:
      '本轮内，我方全体特工执行【移动】与【冲刺】时最大距离额外 +1"（抢点、翻墙、上二层高台更快）。',
    tabletopNote:
      '通用核心机动指令：第一回合抢占关键掩体与中场目标点 B 的万金油团策。',
  },
  {
    id: 'ploy_univ_suppress',
    name: '压制火力校准',
    nameEn: 'Covering Fire',
    type: 'firefight',
    cpCost: 1,
    description:
      '本轮内，我方远程射击额外获得「均衡 Balanced」（每次射击自动重投 1 颗未命中骰）。',
    tabletopNote:
      '通用核心射击强化：搭配穿甲/致命武器时显著提升稳定命中率。',
  },
  {
    id: 'ploy_univ_go_to_ground',
    name: '紧急隐蔽规避',
    nameEn: 'Go To Ground',
    type: 'firefight',
    cpCost: 1,
    description:
      '立即令当前激活特工切换为【▼隐蔽】状态，并获得本轮【遮蔽缓冲】（受远程射击无暴击且自动丢弃 1 颗普通命中）。',
    tabletopNote:
      '通用保命绝技：特工刚摸完目标点或打完黑枪，立刻低姿态躲入掩体防敌方反打！',
  },
];

export function getCombinedPloysForRoster(factionPloys: PloyCard[]): PloyCard[] {
  return [...factionPloys, ...UNIVERSAL_PLOYS];
}

export interface MapTacticalGuide {
  killzoneId: KillzoneId;
  diceRange: string;
  playstyleTag: string;
  openingAdvice: string;
  verticalRuleTip: string;
  keyLanes: Array<{ lane: string; detail: string }>;
  bestFactions: string[];
  counterTip: string;
}

export const MAP_TACTICAL_GUIDES: MapTacticalGuide[] = [
  {
    killzoneId: 'volkus',
    diceRange: 'D6：1 ~ 2 点',
    playstyleTag: '立体巷战 · 高台俯射',
    openingAdvice:
      '开局 TP1 优先安排狙击手或长射程枪手挂【▼隐蔽】靠近己方双层废墟堡垒；TP2 起用 1AP 登上 ▲2F 露台，即可无视敌方轻掩体隐蔽进行俯射压制！',
    verticalRuleTip:
      '1F 拱廊室内无需攀爬（0"），适合近战突击手避开高台视线潜伏；▲2F 露台攀爬需额外 +1.5" 移动力（带【攀爬绳梯】免费）。',
    keyLanes: [
      {
        lane: '西翼 A 点中继站',
        detail: '连接南侧双层堡垒与西北废墟，适合狼群/刺客借轻掩体推进。',
      },
      {
        lane: '中路 B 点信号塔',
        detail: '两侧被圣堂重墙切隔，正面推进易吃高台火力，建议投烟雾弹掩护。',
      },
      {
        lane: '东翼 C 点储藏点',
        detail: '敌方双层堡垒俯射区，建议用重掩体断墙卡视角切入。',
      },
    ],
    bestFactions: ['太空野狼·侦察狼', '死亡天使', '钛帝国探路者'],
    counterTip: '面对占据 2F 的狙击手，务必贴近【重掩体墙角】而非轻掩体沙袋，并配合烟雾弹打破直瞄。',
  },
  {
    killzoneId: 'gallowdark',
    diceRange: 'D6：3 点',
    playstyleTag: '封闭舱室 · 门战绞肉',
    openingAdvice:
      '所有金属舱壁彻底隔绝视线且不可翻越，开局全队安全度极高。抢先靠近中央装甲舱门，掌握“我先开门打完再关门”的主动权是胜负关键！',
    verticalRuleTip:
      '舰桥中央设有全图唯一的双层指挥廊台：1F 主气闸通道抢占 B 点核心，2F 高架观察廊俯瞰左右两道气闸门。',
    keyLanes: [
      {
        lane: '左舷 A 点反应堆舱',
        detail: '狭窄舱门走廊，极适合喷火器、爆破与兽人破墙小子偷袭。',
      },
      {
        lane: '中央 B 点舰桥气闸',
        detail: '东西双门连通，兵力投送效率最高，是每轮必争的绞肉核心。',
      },
      {
        lane: '右舷 C 点军械库',
        detail: '控制舱门开关可延缓敌方精英增援，用 1 人卡门拖住 2 人。',
      },
    ],
    bestFactions: ['兽人突击队', '死亡守卫', '太空野狼·突击狼'],
    counterTip: '不要在未关门的情况下把脆皮枪手停在门口直线；多用【防卫警戒】或近战专家守住门框 1" 区域。',
  },
  {
    killzoneId: 'fenris_rig',
    diceRange: 'D6：4 点',
    playstyleTag: '双层栈桥 · 冰雾遮蔽',
    openingAdvice:
      '中央两团地热冰雾喷口自带【遮蔽 Obscured】属性，穿过冰雾的远程射击无暴击且自动丢弃 1 命中，非常适合隐蔽推进夺取中场熔炉 B 点！',
    verticalRuleTip:
      '东西两侧的 8" 长【双层高架钢铁栈桥】是全图灵魂：1F 下层管廊隐蔽潜行绕后，2F 钢铁高台覆盖整片中场。',
    keyLanes: [
      {
        lane: '西翼 A 点抽油栈桥',
        detail: '双层长廊控制侧翼通道，抢先爬上 2F 可封锁半张地图。',
      },
      {
        lane: '中央 B 点地热熔炉',
        detail: '夹在东西两团冰雾之间，远程互射效率低，近战与手雷统治中场。',
      },
      {
        lane: '东翼 C 点停机坪',
        detail: '与西翼对称的高架栈桥区，高机动单位可快速转点偷分。',
      },
    ],
    bestFactions: ['机械教猎手集群', '太空野狼·侦察狼', '兽人突击队'],
    counterTip: '远程输出队伍应尽量从栈桥 2F 避开中路冰雾取得斜角视线，或携带标记光束/高爆手雷逼走蹲雾敌人。',
  },
  {
    killzoneId: 'armageddon',
    diceRange: 'D6：5 ~ 6 点 · Map 1',
    playstyleTag: '加固碉堡 · 经典对称局',
    openingAdvice:
      'TP1 优先将射手与弹药屁精/古旗手藏入己方加固碉堡 1F 射孔（抵消 1 点穿甲）或坦克残骸重掩体后挂【▼隐蔽】，切勿暴露在开阔焦土中！',
    verticalRuleTip:
      '两侧【双层加固碉堡】是全图核心：1F 碉堡射孔免除 1 点穿甲，▲2F 顶棚(+1.5")提供制高点俯射破轻掩体隐蔽，配合信号脉冲抢点极其关键。',
    keyLanes: [
      {
        lane: '西翼 A 点机甲残骸',
        detail: '紧邻南侧加固碉堡，是蓝方最稳的保底控点与炮手架枪点。',
      },
      {
        lane: '中央 B 点焦土指挥所',
        detail: '左右由大型废墟壁夹击，近战老大与咒缚链锯的终极绞肉场！',
      },
      {
        lane: '东翼 C 点坦克墓地',
        detail: '多恩坦克残骸提供重掩体掩护，适合预备队降临或突击包抄。',
      },
    ],
    bestFactions: ['咒缚军团', '兽人老大队', '死亡天使'],
    counterTip: '面对碉堡 1F 守军时，常规穿甲弹效果被削弱 1 点——改用【饱和喷火】、高爆手雷或直接冲锋强拆最有效！',
  },
  {
    killzoneId: 'armageddon_2',
    diceRange: 'D6：5 ~ 6 点 · Map 2',
    playstyleTag: '中央大废墟 · 东西斜射',
    openingAdvice:
      '开局务必抢先派机动特工进驻【中央双层废墟要塞】1F 控制 B 点；远程主力则抢占西/东侧翼加固碉堡 2F 封锁对手增援通道。',
    verticalRuleTip:
      '全图拥有 3 座双层立体建筑：中央大废墟直接横跨 B 点，1F 免攀爬稳控目标，▲2F 露台可同时俯射 A/C 两翼！',
    keyLanes: [
      {
        lane: '西翼 A 点弹坑通道',
        detail: '紧邻西南加固碉堡，适合蓝方射手交叉掩护。',
      },
      {
        lane: '中央 B 点双层要塞',
        detail: '胜负手！1F 与 2F 无法底盘重叠，上下楼争夺极度刺激。',
      },
      {
        lane: '东翼 C 点残骸通道',
        detail: '东北碉堡俯射区，建议借坦克与碎石掩体隐蔽推进。',
      },
    ],
    bestFactions: ['太空野狼·侦察狼', '咒缚军团', '死亡守卫'],
    counterTip: '不要用脆皮蹲在中央废墟 1F 等死——对手爬上 2F 俯射轻掩体后无处可逃，务必配合重掩体壁角与烟雾弹。',
  },
  {
    killzoneId: 'armageddon_3',
    diceRange: 'D6：5 ~ 6 点 · Map 3',
    playstyleTag: '对角战线 · 装甲走廊',
    openingAdvice:
      '目标点呈斜角布置（A 偏蓝方、C 偏红方），TP1 先稳拿近点同时用烟雾掩护主力穿过斜向多恩坦克走廊争夺 B 点。',
    verticalRuleTip:
      '西北与东南碉堡遥遥相对，东侧【双层废墟哨楼】是夺取 C 点并俯瞰 B 点的关键跳板。',
    keyLanes: [
      {
        lane: '西南 A 点前哨',
        detail: '蓝方天然近点，适合派屁精或隐蔽侦察兵低成本守分。',
      },
      {
        lane: '中央 B 点交火十字',
        detail: '两侧坦克残骸形成斜向重掩体遮蔽，近战突击最佳通道。',
      },
      {
        lane: '东北 C 点前哨',
        detail: '红方近点，由东北碉堡与东侧废墟双层压制。',
      },
    ],
    bestFactions: ['兽人突击队', '钛帝国探路者', '咒缚军团'],
    counterTip: '斜角图极怕被对方高机动单位“换家偷点”——己方近点切记留一名低成本单位警戒防冲锋。',
  },
  {
    killzoneId: 'armageddon_4',
    diceRange: 'D6：5 ~ 6 点 · Map 4',
    playstyleTag: '纵深双堡 · 交叉火力',
    openingAdvice:
      '本图视线较通透，TP1 严禁全员交战冲中场！必须贴着三辆错列多恩坦克残骸挂【▼隐蔽】推进，利用西翼长廊废墟侧翼破局。',
    verticalRuleTip:
      '南北中央双碉堡深处自家半场，适合重型枪手长期架点；西侧 5.6" 长双层废墟楼则是突破火力封锁的黄金暗道。',
    keyLanes: [
      {
        lane: '西翼 A 点燃料库',
        detail: '紧贴西缘双层废墟长廊，近战队绕后突袭的最佳选择。',
      },
      {
        lane: '中央 B 点炮击坑',
        detail: '双碉堡直瞄焦点！没有烟雾弹千万别在交战态下硬站。',
      },
      {
        lane: '东翼 C 点指挥车',
        detail: '两段小废墟隔开射界，适合精锐小队稳步推进换血。',
      },
    ],
    bestFactions: ['死亡天使', '钛帝国探路者', '咒缚军团'],
    counterTip: '面对纵深碉堡火力网，用烟雾弹封死中路或从西翼 1F 走廊强切是最稳的破局之道。',
  },
  {
    killzoneId: 'armageddon_5',
    diceRange: 'D6：5 ~ 6 点 · Map 5',
    playstyleTag: '窄壕绞肉 · 双翼反制',
    openingAdvice:
      '中路两堵小废墟壁将 B 点挤成狭窄战壕口，爆破/喷火/链锯收益最大化！远程单位应从斜向碉堡抢占东/西翼出口。',
    verticalRuleTip:
      '东南/西北碉堡错位对峙，东侧指挥废墟可爬上 ▲2F 压制 C 点补给壕。',
    keyLanes: [
      {
        lane: '西翼 A 点突破口',
        detail: '靠近红方碉堡，蓝方可用坦克残骸掩护步步紧逼。',
      },
      {
        lane: '中央 B 点战壕中心',
        detail: '重壁隔断所有远程侧面视线，纯粹的近战猛男修罗场！',
      },
      {
        lane: '东翼 C 点补给壕',
        detail: '紧邻蓝方碉堡与东侧双层废墟，易守难攻的稳定得分点。',
      },
    ],
    bestFactions: ['兽人老大队', '死亡守卫', '太空野狼·突击狼'],
    counterTip: '切忌把射手扎堆塞进中路窄壕，容易吃【爆破/喷射】一锅端；保持前后拉开 2" 以上站位。',
  },
  {
    killzoneId: 'armageddon_6',
    diceRange: 'D6：5 ~ 6 点 · Map 6',
    playstyleTag: '非对称双线 · 坦克墓地',
    openingAdvice:
      '极高博弈张力的不对称布局！决定好兵力分配：是在西翼双堡与对手正面死磕 A 点，还是派精锐沿东翼坦克墓地极速绕后抢 C 点？',
    verticalRuleTip:
      '西翼南北双碉堡正面对轰，东翼【双层废墟高地】掌控 C 点与坦克墓地外侧枪线。',
    keyLanes: [
      {
        lane: '西翼 A 点双堡修罗场',
        detail: '双方碉堡贴脸对峙，防穿甲 1F 射孔让换血极为漫长胶着。',
      },
      {
        lane: '中央 B 点坦克墓地中枢',
        detail: '三辆多恩重残骸环绕，遮蔽充足，适合机动奇袭夺取。',
      },
      {
        lane: '东翼 C 点绕后高地',
        detail: '蓝方近侧有双层废墟高台，是发动奇袭或稳拿双点的关键翼。',
      },
    ],
    bestFactions: ['咒缚军团', '机械教猎手集群', '兽人老大队'],
    counterTip: '对手重兵投入西翼死磕碉堡时，千万别跟着添油——分兵快推东翼 C+B 拿满主任务分即可取胜！',
  },
];

export interface PregameRitualStep {
  step: number;
  title: string;
  titleEn: string;
  diceLabel: string;
  summary: string;
  whyItMatters: string;
}

export const PREGAME_RITUAL_STEPS: PregameRitualStep[] = [
  {
    step: 1,
    title: '双 D6 抽取杀戮区地图',
    titleEn: 'Roll Killzone (D6)',
    diceLabel: '1-2 沃库斯 / 3 绞架暗渊 / 4 芬里斯 / 5-6 哈米吉多顿',
    summary:
      '开局前投掷第 1 颗 D6 决定战场地形。不同地图的掩体密度、2F 制高点、加固碉堡与舱门机制会彻底改变打法重心。',
    whyItMatters: '了解 4 张地图的热门枪线、碉堡射孔免穿甲与 1F/2F 攀爬消耗，才能针对性安排开局部署与装备。',
  },
  {
    step: 2,
    title: 'D6 抽取共有主任务 (Crit Op)',
    titleEn: 'Roll Crit Op (D6)',
    diceLabel: '1 轨道传输 / 2 稳固阵地 / 3 军火搜刮 / 4 情报截获 / 5 信号脉冲 / 6 序列破译',
    summary:
      '投掷第 2 颗 D6 决定双方共同争夺的目标点计分方式（上限 6VP）。',
    whyItMatters: '【稳固阵地】适合精锐打压制；【信号脉冲】鼓励多点同控爆发；【序列破译】奖励稳步跑齐 A/B/C 三点。',
  },
  {
    step: 3,
    title: '秘密选择战术暗牌与主攻押注',
    titleEn: 'Select Tac Op & Primary Bet',
    diceLabel: '暗牌保密 · 终局额外 +3VP',
    summary:
      '从 4 大原型（渗透 / 搜寻歼灭 / 侦察 / 防卫）中选择 1 张【Tac Op 机密卡】(6VP)，并秘密押注本局得分最高的类别作为【Primary Op】(最高 +3VP)。',
    whyItMatters: '同屏双人采用防偷窥盲选，不让对手猜到你的真正得分路线！',
  },
  {
    step: 4,
    title: '确定初始教条与 4EP 军备',
    titleEn: 'Doctrine & 4EP Loadout',
    diceLabel: '全队上限 4 EP · 可随时换装',
    summary:
      '为队伍选定开局生效的【阵营教条/印记/氏族/哲学】（战略阶段还可免费切换），并分配最多 4 EP 的阵营圣物与通用装备（烟雾弹/攀爬绳梯/防弹路障等）。',
    whyItMatters: '克制地图短板的关键步骤——沃库斯必考虑攀爬绳梯，开阔图必带烟雾弹！',
  },
  {
    step: 5,
    title: '交替部署与隐蔽/交战声明',
    titleEn: 'Alternating Drop Zone Deployment',
    diceLabel: '双方逐一落子 · 首回合定生死',
    summary:
      '双方在各自底线出发区（蓝色南侧 / 红色北侧）放置特工，并决定每名特工的开局姿态：【▼隐蔽】（安全推进）或【▲交战】（准备开火）。',
    whyItMatters: 'TP1 切忌全员【▲交战】站开阔地！贴紧重掩体挂【▼隐蔽】能避免被对手先手秒杀。',
  },
  {
    step: 6,
    title: '先手投骰决胜 (Initiative Roll-Off)',
    titleEn: 'Initiative & Strategy Phase',
    diceLabel: '每轮开始 D6 对决 + CP 补给',
    summary:
      '每轮开头双方投 D6 抢先手（平局由上一轮无先手方胜出）。先手方决定行动顺序；后手方自 TP2 起获得 +2CP 追赶补给！随后双方叠加发动战略团策进入交火。',
    whyItMatters: '控制先手时机（抢开门、先手斩杀、或后手反制）是高手对弈的最高境界。',
  },
];

export interface RosterTacticalGuide {
  rosterId: RosterVariantId;
  archetypeBadges: string[];
  difficultyLabel: string;
  openingPlan: string;
  coreCombo: string;
  counterTip: string;
}

export const ROSTER_TACTICAL_GUIDES: RosterTacticalGuide[] = [
  {
    rosterId: 'sw_wolf_scouts',
    archetypeBadges: ['风暴游击', '隐蔽冲锋', '双战精锐'],
    difficultyLabel: '进阶 ★★★★',
    openingPlan:
      'TP1 灵能萨满立即迁跃【元素风暴】覆盖中场或左翼通道，狼群借风暴【▼隐蔽】全速压上埋伏诡雷并占点。',
    coreCombo: '【元素风暴】+【风暴蔽影】防御重投弱穿甲 +【狼群围猎】重创升暴击撕裂双暴击！',
    counterTip: '尽量把主力拉开距离，避免被巨狼一轮连锁冲锋切入；优先集火萨满限制风暴移动。',
  },
  {
    rosterId: 'sw_strike_pack',
    archetypeBadges: ['重装近战', '高耐久', '爆发斩杀'],
    difficultyLabel: '上手 ★★★',
    openingPlan:
      '借助【熊之伟业】免伤或【战团战士】重投，利用烟雾弹掩护血爪与猎头者推进到敌军冲锋范围内。',
    coreCombo: '【原始狂怒】冲锋 +1" 且斩杀回血 +【战嚎压制】重创近战，近身无人能敌！',
    counterTip: '保持 8" 以上距离拉扯风筝，用穿甲武器或【高爆破片雷】削弱其精英人数优势。',
  },
  {
    rosterId: 'aod_intercession',
    archetypeBadges: ['全能精英', '3APL机动', '稳健入门'],
    difficultyLabel: '推荐 ★★',
    openingPlan:
      '依靠 3APL 优势完成“移动+射击+回撤掩体”或“移动+摸点+射击”，TP1 先稳稳控制 2 个目标点。',
    coreCombo: '【神射手信条】远程均衡 +【战斗教条】重投 1 点 +【超人坚毅】将暴击降为普通命中！',
    counterTip: '精英队伍怕掉人！集中火力先打掉 1 名星际战士（例如爆裂狙或重机枪手），其控场效率骤降。',
  },
  {
    rosterId: 'pm_bubonic',
    archetypeBadges: ['铁桶免伤', '毒雾控场', '阵地推进'],
    difficultyLabel: '稳健 ★★',
    openingPlan:
      '全员 5+【恶心顽强】免伤极其肉厚！TP1 由疫病施法者在中场 B 点铺开腐蝇毒云，抱团稳步压线。',
    coreCombo: '【腐蝇之云】防御重投 +【慈父恩赐】回 4HP +【毒疫蔓延】逼迫对手陷入近战消耗战。',
    counterTip: '不要跟死亡守卫在中场打无意义的消耗战！利用高机动包抄偷点，或靠穿甲大威力武器瞬间溢伤斩杀。',
  },
  {
    rosterId: 'ork_kommandos',
    archetypeBadges: ['人海潜行', '破墙突袭', '诡计爆发'],
    difficultyLabel: '进阶 ★★★★',
    openingPlan:
      'TP1 发动【嘘！潜行】全员隐蔽白嫖前移，破墙小子直逼舱壁/重墙准备强行破墙奇袭！',
    coreCombo: '【WAAAGH!】近战全面升暴击 +【破墙突袭】无视墙体 + 炸弹史古格原地 2.8" 自爆！',
    counterTip: '兽人怕高台俯射与范围爆破！把阵型分散开防炸弹史古格一炸多，优先点杀火箭与破墙手。',
  },
  {
    rosterId: 'admech_clade',
    archetypeBadges: ['教条切换', '远射穿透', '刺客斩首'],
    difficultyLabel: '硬核 ★★★★★',
    openingPlan:
      '根据敌我阵型每轮切换【保护者(射击均衡)】/【征服者(近战均衡)】/【堡垒(防御重投)】，欧姆尼扫描仪优先点亮敌方重甲目标！',
    coreCombo: '【武备协议】远程重创 +【神经加速剂】锈蚀刺客提速减伤 +【机械修复圣歌】即时回血！',
    counterTip: '机械教身板较脆，趁其未开【堡垒教条】时用重火力和范围手雷快速压制其脆皮枪手。',
  },
  {
    rosterId: 'tau_pathfinders',
    archetypeBadges: ['标记集火', '闪身枪线', '人海控场'],
    difficultyLabel: '进阶 ★★★★',
    openingPlan:
      'TP1 将探路者与电磁枪手散布至开阔枪线两侧掩体，先手用【标记光束】点亮敌方核心大怪。',
    coreCombo: '【标记光束】+【上善集火】暴伤 +1 +【侦察扫荡】开枪后立刻 +1AP 缩回掩体！',
    counterTip: '贴身肉搏是钛帝国死穴！借烟雾弹、冰雾与重掩体强行拉近距离，一旦冲锋锁入近战即可收割。',
  },
  {
    rosterId: 'lotd_spectral',
    archetypeBadges: ['亡火幽魂', '预备降临', '双打精锐'],
    difficultyLabel: '进阶 ★★★★',
    openingPlan:
      'TP1 仅部署军士与古旗手，其余 6 人留守【预备队】，利用前推的🔥显现信标（每回合推进 2"×TP）每轮最多显现降临 2 名幽魂战士！',
    coreCombo: '【古旗手亡火共鸣】提升亡火等级(+1，对 APL ≤ 等级获致命5+) + TP2 起 3APL/任意姿态反击 + TP3 解锁双射/双战！',
    counterTip: '咒缚军团怕高密度集火点杀关键重枪手（热熔/等离子），利用重掩体避开重型喷火器直瞄并压制显现信标周围。',
  },
  {
    rosterId: 'ork_nobz_mob',
    archetypeBadges: ['重装暴徒', '弹药屁精', '激怒双战'],
    difficultyLabel: '推荐 ★★',
    openingPlan:
      '3 只屁精挂【▼隐蔽】躲在掩体后（>2" 免疫高台/搜寻/扫描仪），先手抢占目标点；5 名 15~16HP 老大（APL 3）贴近屁精 3" 内准备哒咔双射或暴力拆迁！',
    coreCombo: '受非致命伤获【激怒标记】（交战近战骰 +1）+ 老大天然双战 + 屁精 3" 内赋能【射具双射】，火力与绞肉双爆表！',
    counterTip: '老大护甲仅 5+，畏惧高穿甲等离子/热熔/磁轨点杀；切勿远距离对隐蔽屁精浪费行动，逼近 2" 内强杀或直接先秒老大。',
  },
];
