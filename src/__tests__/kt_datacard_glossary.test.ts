import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { OperativeInstance, WeaponRuleKey } from '../types/game';
import { ALL_ROSTERS, WEAPON_RULE_META } from '../data/factions';
import {
  KT_GLOSSARY_ENTRIES,
  getGlossaryEntryById,
  getRangeRuleGlossaryEntry,
  getWeaponRuleGlossaryEntry,
  stripLeadingEmojiNoise,
  tokenizeTextWithGlossaryTerms,
} from '../data/ktGlossary';
import {
  KtOperativeCard,
  KtRuleFocusCard,
  KtTermText,
  KtWeaponTable,
} from '../components/KtDatacardSystem';

const EMOJI_RE = /\p{Extended_Pictographic}/u;
const LEAKED_INTERNAL_ID_RE =
  /\b(?:OperativeDetailModal|SetupScreen|ShootingModal|MeleeModal|CombatModals|AccountAuthModal|ArmoryAndShopPanel|BootcampAndPuzzlesPanel|CommanderCareerPanel|TopAccountBar|GuidedTutorialOverlay|BattlefieldCanvas|KtOperativeCard|KtWeaponTable|KtRuleFocusCard|KtTermText|[A-Z][a-zA-Z0-9]*(?:Modal|Props|State|Component))\b/;

describe('KT3E Glossary & killteam.cn-Inspired Compact Datacard System', () => {
  it('covers 100% of WEAPON_RULE_META keys plus range_x and core KT3E terms with zero emojis', () => {
    const ruleKeys = Object.keys(WEAPON_RULE_META) as WeaponRuleKey[];
    expect(ruleKeys.length).toBeGreaterThanOrEqual(22);

    for (const key of ruleKeys) {
      const entry = getWeaponRuleGlossaryEntry(key);
      expect(entry, `Missing glossary entry for WeaponRuleKey "${key}"`).toBeDefined();
      expect(entry.id).toBe(key);
      expect(entry.category).toBe('weapon_rule');
      expect(entry.titleZh.length).toBeGreaterThan(0);
      expect(entry.titleEn.length).toBeGreaterThan(0);
      expect(entry.summaryZh.length).toBeGreaterThan(0);
    }

    // Synthetic range_x and dynamic getRangeRuleGlossaryEntry
    expect(KT_GLOSSARY_ENTRIES.range_x).toBeDefined();
    const range8 = getRangeRuleGlossaryEntry(8);
    expect(range8.id).toBe('range_8');
    expect(range8.titleZh).toBe('射程 8"');
    expect(range8.titleEn).toBe('Range 8"');
    expect(range8.summaryZh).toContain('8"');
    expect(range8.summaryZh).toContain('有效目标');
    expect(getGlossaryEntryById('range_6')?.titleZh).toBe('射程 6"');

    // Required core KT3E terms
    const requiredCoreIds = [
      'control_range',
      'valid_target',
      'cover',
      'obscured',
      'conceal_order',
      'engage_order',
      'vantage',
      'counteract',
      'guard',
      'riled',
      'invuln_save',
      'apl_mod',
    ];
    for (const coreId of requiredCoreIds) {
      expect(KT_GLOSSARY_ENTRIES[coreId]?.category).toBe('core_rule');
    }

    // Strictly ZERO emojis across every single glossary entry & synthetic range entry
    const allEntries = [...Object.values(KT_GLOSSARY_ENTRIES), range8];
    for (const entry of allEntries) {
      const fields = [
        entry.id,
        entry.titleZh,
        entry.titleEn,
        entry.summaryZh,
        entry.detailZh ?? '',
        ...entry.matchAliases,
      ];
      for (const field of fields) {
        expect(
          EMOJI_RE.test(field),
          `Found prohibited emoji in glossary entry "${entry.id}": ${field}`
        ).toBe(false);
      }
    }
  });

  it('tokenizes core KT3E terms with longest-match priority without corrupting surrounding Chinese text', () => {
    const sample =
      '若敌军在轻掩体后处于隐蔽，且在控制范围外受到遮蔽，使用重型(仅冲刺)或暴击穿甲 1 射击仍需判定有效目标与无敌豁免，APL 不受 APPLE 干扰。';
    const tokens = tokenizeTextWithGlossaryTerms(sample);

    // Exact lossless round-trip
    expect(tokens.map((t) => t.value).join('')).toBe(sample);

    const termPairs = tokens
      .filter((t): t is Extract<typeof t, { type: 'term' }> => t.type === 'term')
      .map((t) => [t.value, t.entryId]);

    expect(termPairs).toEqual([
      ['轻掩体', 'cover'],
      ['隐蔽', 'conceal_order'],
      ['控制范围', 'control_range'],
      ['遮蔽', 'obscured'],
      ['重型(仅冲刺)', 'heavy_dash'],
      ['暴击穿甲 1', 'piercing_crit_1'],
      ['有效目标', 'valid_target'],
      ['无敌豁免', 'invuln_save'],
      ['APL', 'apl_mod'],
    ]);

    // Ensure ASCII word boundary prevents matching "APL" inside "APPLE"
    const appleTokens = tokenizeTextWithGlossaryTerms('APPLE');
    expect(appleTokens).toEqual([{ type: 'text', value: 'APPLE' }]);
  });

  it('strips leading decorative emoji prefixes cleanly via stripLeadingEmojiNoise', () => {
    expect(stripLeadingEmojiNoise('🛡️ 风暴护盾')).toBe('风暴护盾');
    expect(stripLeadingEmojiNoise('⚡ 布设电磁雷')).toBe('布设电磁雷');
    expect(stripLeadingEmojiNoise('🔫 等离子手枪')).toBe('等离子手枪');
    expect(stripLeadingEmojiNoise('💥 高爆破片手雷')).toBe('高爆破片手雷');
    expect(stripLeadingEmojiNoise('📖 桌面提示')).toBe('桌面提示');
    expect(stripLeadingEmojiNoise('穿甲 1')).toBe('穿甲 1');
    expect(stripLeadingEmojiNoise('')).toBe('');
  });

  it('SSR-renders KtOperativeCard cleanly across all 9 rosters with 5-cell stat strip, 4-col weapon table, and zero leaked IDs', () => {
    expect(ALL_ROSTERS.length).toBe(9);
    let totalOperativesRendered = 0;

    for (const roster of ALL_ROSTERS) {
      expect(roster.operatives.length).toBeGreaterThan(0);
      for (const op of roster.operatives) {
        totalOperativesRendered += 1;
        const html = renderToStaticMarkup(
          React.createElement(KtOperativeCard, {
            template: op,
            factionLabel: roster.name,
          })
        );

        // 5-cell core stat strip
        expect(html).toContain('ktcn-stat-strip');
        expect(html).toContain('<dt>APL</dt>');
        expect(html).toContain('<dt>移动</dt>');
        expect(html).toContain('<dt>豁免</dt>');
        expect(html).toContain('<dt>耐伤</dt>');
        expect(html).toContain('<dt>底座</dt>');
        expect(html).toContain(`⌀${op.baseSize}`);

        // 4-column fixed weapon table headers
        expect(html).toContain('ktcn-weapon-table');
        expect(html).toContain('<th scope="col">武器</th>');
        expect(html).toContain('<th scope="col">攻击</th>');
        expect(html).toContain('<th scope="col">命中</th>');
        expect(html).toContain('<th scope="col">伤害</th>');

        // Every operative with weapon range/rules must emit .kt-term-link buttons
        const hasWeaponKeywords = op.weapons.some(
          (w) => (w.type === 'ranged' && typeof w.range === 'number' && w.range > 0) || w.rules.length > 0
        );
        if (hasWeaponKeywords) {
          expect(html).toContain('kt-term-link');
        }

        // Zero leaked internal PascalCase React/TS identifiers
        expect(
          LEAKED_INTERNAL_ID_RE.test(html),
          `Leaked internal identifier in rendered datacard for ${roster.id}/${op.templateId}`
        ).toBe(false);
      }
    }

    expect(totalOperativesRendered).toBeGreaterThanOrEqual(50);
  });

  it('supports collapsible mode, live battle pills, showEn toggle, and KtRuleFocusCard drilldown', () => {
    const sampleRoster = ALL_ROSTERS[0];
    const sampleOp = sampleRoster.operatives[0];

    const liveOp: OperativeInstance = {
      uid: 'live-1',
      side: 'player',
      template: sampleOp,
      x: 100,
      y: 100,
      hp: 9,
      maxHp: sampleOp.wounds,
      ap: 2,
      maxAp: sampleOp.apl,
      aplModifier: 0,
      order: 'conceal',
      activatedThisTurn: false,
      counteractedThisTurn: false,
      hasMovedThisActivation: false,
      hasDashedThisActivation: false,
      hasChargedThisTurn: false,
      shootCountThisActivation: 0,
      fightCountThisActivation: 0,
      ironHaloUsed: false,
      fangSaveUsed: false,
      onGuard: false,
      obscuredBuff: false,
      omnispexScanned: false,
      markerlights: 0,
      implanted: false,
      riledTokens: 1,
      usedOnceBattleActions: [],
      usedOnceTurnActions: [],
      facing: 'right',
    };

    // Collapsed mode hides body
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(KtOperativeCard, {
        template: sampleOp,
        factionLabel: sampleRoster.name,
        collapsible: true,
        expanded: false,
      })
    );
    expect(collapsedHtml).toContain('aria-expanded="false"');
    expect(collapsedHtml).not.toContain('ktcn-stat-strip');

    // Expanded mode with liveInstance + showEn + initialActiveEntry
    const expandedHtml = renderToStaticMarkup(
      React.createElement(KtOperativeCard, {
        template: sampleOp,
        factionLabel: sampleRoster.name,
        liveInstance: liveOp,
        showEn: true,
        initialActiveEntry: getWeaponRuleGlossaryEntry('piercing_1'),
      })
    );
    expect(expandedHtml).toContain(sampleOp.nameEn);
    expect(expandedHtml).toContain('隐蔽');
    expect(expandedHtml).toContain('待命');
    expect(expandedHtml).toContain('激怒 ×1');
    expect(expandedHtml).toContain(`9/${sampleOp.wounds}`);
    expect(expandedHtml).toContain(`2/${sampleOp.apl}`);
    expect(expandedHtml).toContain('role="region"');
    expect(expandedHtml).toContain('aria-label="词条规则说明"');
    expect(expandedHtml).toContain('穿甲 1');
    expect(expandedHtml).toContain('Piercing 1');

    // Standalone KtRuleFocusCard with back button & KtTermText + KtWeaponTable
    const focusHtml = renderToStaticMarkup(
      React.createElement(KtRuleFocusCard, {
        entry: getWeaponRuleGlossaryEntry('seek_light'),
        canGoBack: true,
        onBack: () => {},
        onClose: () => {},
      })
    );
    expect(focusHtml).toContain('← 上一词条');
    expect(focusHtml).toContain('收起 ✕');
    expect(focusHtml).toContain('武器规则');
    expect(focusHtml).toContain('kt-term-link');

    const termTextHtml = renderToStaticMarkup(
      React.createElement(KtTermText, {
        text: '在控制范围内无法射击，但可借轻掩体获取掩护。',
      })
    );
    expect(termTextHtml).toContain('data-glossary-id="control_range"');
    expect(termTextHtml).toContain('data-glossary-id="cover"');

    const tableHtml = renderToStaticMarkup(
      React.createElement(KtWeaponTable, {
        weapons: sampleOp.weapons,
        showEn: true,
      })
    );
    expect(tableHtml).toContain('ktcn-weapon-table');
    expect(tableHtml).toContain('ktcn-weapon-rules-row');
  });
});
