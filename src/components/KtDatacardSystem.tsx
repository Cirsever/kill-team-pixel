import React, { useState } from 'react';
import type {
  OperativeInstance,
  OperativeTemplate,
  WeaponProfile,
} from '../types/game';
import {
  type KtGlossaryEntry,
  getGlossaryEntryById,
  getRangeRuleGlossaryEntry,
  getWeaponRuleGlossaryEntry,
  stripLeadingEmojiNoise,
  tokenizeTextWithGlossaryTerms,
} from '../data/ktGlossary';
import { getOperativeDataUrl } from '../renderer/pixelSprites';
import './kt-datacard.css';

export interface KtTermTextProps {
  text: string;
  onSelectTerm?: (entry: KtGlossaryEntry) => void;
  activeEntryId?: string | null;
  className?: string;
}

export const KtTermText: React.FC<KtTermTextProps> = ({
  text,
  onSelectTerm,
  activeEntryId,
  className,
}) => {
  const tokens = tokenizeTextWithGlossaryTerms(text);
  return (
    <span className={className}>
      {tokens.map((tok, idx) => {
        if (tok.type === 'text') {
          return <React.Fragment key={`txt-${idx}`}>{tok.value}</React.Fragment>;
        }
        const entry = getGlossaryEntryById(tok.entryId);
        if (!entry) {
          return <React.Fragment key={`raw-${idx}`}>{tok.value}</React.Fragment>;
        }
        const isActive = activeEntryId === entry.id;
        return (
          <button
            key={`term-${idx}-${entry.id}`}
            type="button"
            className={`kt-term-link${isActive ? ' is-active' : ''}`}
            data-glossary-id={entry.id}
            onClick={(e) => {
              e.stopPropagation();
              onSelectTerm?.(entry);
            }}
          >
            {tok.value}
          </button>
        );
      })}
    </span>
  );
};

export interface KtRuleFocusCardProps {
  entry: KtGlossaryEntry;
  canGoBack?: boolean;
  onBack?: () => void;
  onClose: () => void;
  onSelectTerm?: (entry: KtGlossaryEntry) => void;
  className?: string;
}

export const KtRuleFocusCard: React.FC<KtRuleFocusCardProps> = ({
  entry,
  canGoBack = false,
  onBack,
  onClose,
  onSelectTerm,
  className,
}) => {
  const categoryLabel = entry.category === 'weapon_rule' ? '武器规则' : '核心规则';
  return (
    <section
      className={`ktcn-rule-focus-card${className ? ` ${className}` : ''}`}
      role="region"
      aria-label="词条规则说明"
      data-glossary-focus-id={entry.id}
    >
      <div className="ktcn-rule-focus-topbar">
        <span className="ktcn-rule-focus-cat">{categoryLabel}</span>
        <div className="ktcn-rule-focus-actions">
          {canGoBack && onBack && (
            <button
              type="button"
              className="ktcn-rule-focus-btn"
              onClick={onBack}
            >
              ← 上一词条
            </button>
          )}
          <button
            type="button"
            className="ktcn-rule-focus-btn"
            onClick={onClose}
            aria-label="收起词条说明"
          >
            收起 ✕
          </button>
        </div>
      </div>

      <div className="ktcn-rule-focus-title-row">
        <strong className="ktcn-rule-focus-title-zh">{entry.titleZh}</strong>
        <span className="ktcn-rule-focus-title-en">{entry.titleEn}</span>
      </div>

      <p className="ktcn-rule-focus-body">
        <KtTermText
          text={entry.summaryZh}
          onSelectTerm={onSelectTerm}
          activeEntryId={entry.id}
        />
      </p>

      {entry.detailZh && (
        <p className="ktcn-rule-focus-detail">
          <KtTermText
            text={entry.detailZh}
            onSelectTerm={onSelectTerm}
            activeEntryId={entry.id}
          />
        </p>
      )}
    </section>
  );
};

export interface KtWeaponTableProps {
  weapons: WeaponProfile[];
  onSelectRule?: (entry: KtGlossaryEntry) => void;
  activeEntryId?: string | null;
  showEn?: boolean;
  className?: string;
}

export const KtWeaponTable: React.FC<KtWeaponTableProps> = ({
  weapons,
  onSelectRule,
  activeEntryId,
  showEn = false,
  className,
}) => {
  return (
    <table className={`ktcn-weapon-table${className ? ` ${className}` : ''}`}>
      <colgroup>
        <col className="ktcn-col-name" />
        <col className="ktcn-col-atk" />
        <col className="ktcn-col-hit" />
        <col className="ktcn-col-dmg" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">武器</th>
          <th scope="col">攻击</th>
          <th scope="col">命中</th>
          <th scope="col">伤害</th>
        </tr>
      </thead>
      <tbody>
        {weapons.map((w) => {
          const ruleEntries: KtGlossaryEntry[] = [];
          if (w.type === 'ranged' && typeof w.range === 'number' && w.range > 0) {
            ruleEntries.push(getRangeRuleGlossaryEntry(w.range));
          }
          for (const rk of w.rules) {
            const entry = getWeaponRuleGlossaryEntry(rk);
            if (entry) {
              ruleEntries.push(entry);
            }
          }
          const hasSubRow = ruleEntries.length > 0;
          const cleanName = stripLeadingEmojiNoise(w.name);

          return (
            <React.Fragment key={w.id}>
              <tr className={`ktcn-weapon-main-row${hasSubRow ? ' has-subrow' : ''}`}>
                <td className="ktcn-weapon-name-cell">
                  <span>{cleanName}</span>
                  {showEn && w.nameEn && (
                    <span className="ktcn-en-sub">{w.nameEn}</span>
                  )}
                </td>
                <td className="ktcn-num-cell">{w.attacks}</td>
                <td className="ktcn-num-cell">{w.hit}+</td>
                <td className="ktcn-num-cell">
                  {w.dmgNormal}/{w.dmgCrit}
                </td>
              </tr>
              {hasSubRow && (
                <tr className="ktcn-weapon-rules-row">
                  <td colSpan={4}>
                    {ruleEntries.map((entry, idx) => (
                      <React.Fragment key={`${w.id}-rule-${entry.id}-${idx}`}>
                        {idx > 0 && <span className="ktcn-rule-sep">，</span>}
                        <button
                          type="button"
                          className={`kt-term-link${
                            activeEntryId === entry.id ? ' is-active' : ''
                          }`}
                          data-glossary-id={entry.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRule?.(entry);
                          }}
                        >
                          {entry.titleZh}
                        </button>
                      </React.Fragment>
                    ))}
                  </td>
                </tr>
              )}
            </React.Fragment>
          );
        })}
      </tbody>
    </table>
  );
};

export interface KtOperativeCardProps {
  template: OperativeTemplate;
  factionLabel: string;
  liveInstance?: OperativeInstance | null;
  skinId?: string;
  showEn?: boolean;
  collapsible?: boolean;
  expanded?: boolean;
  defaultExpanded?: boolean;
  onToggleExpand?: () => void;
  headerAction?: React.ReactNode;
  onSelectGlossaryEntry?: (entry: KtGlossaryEntry) => void;
  initialActiveEntry?: KtGlossaryEntry | null;
  className?: string;
}

export const KtOperativeCard: React.FC<KtOperativeCardProps> = ({
  template,
  factionLabel,
  liveInstance = null,
  skinId,
  showEn = false,
  collapsible = false,
  expanded,
  defaultExpanded = true,
  onToggleExpand,
  headerAction,
  onSelectGlossaryEntry,
  initialActiveEntry = null,
  className,
}) => {
  const [internalExpanded, setInternalExpanded] = useState<boolean>(defaultExpanded);
  const [ruleStack, setRuleStack] = useState<KtGlossaryEntry[]>(() =>
    initialActiveEntry ? [initialActiveEntry] : []
  );

  const isExpanded = collapsible
    ? expanded !== undefined
      ? expanded
      : internalExpanded
    : true;

  const activeEntry = ruleStack.length > 0 ? ruleStack[ruleStack.length - 1] : null;

  const handleToggleExpand = () => {
    if (!collapsible) return;
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded((prev) => !prev);
    }
  };

  const handleSelectTerm = (entry: KtGlossaryEntry) => {
    onSelectGlossaryEntry?.(entry);
    setRuleStack((prev) => {
      const top = prev.length > 0 ? prev[prev.length - 1] : null;
      if (top && top.id === entry.id) {
        return [];
      }
      return [...prev, entry];
    });
  };

  const handleRuleBack = () => {
    setRuleStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : []));
  };

  const handleRuleClose = () => {
    setRuleStack([]);
  };

  const portraitUrl = getOperativeDataUrl(template, true, skinId);
  const cleanOpName = stripLeadingEmojiNoise(template.name);
  const cleanFaction = stripLeadingEmojiNoise(factionLabel);
  const cleanRoleTag = stripLeadingEmojiNoise(template.roleTag);

  const aplValue = liveInstance
    ? `${liveInstance.ap}/${liveInstance.maxAp}`
    : String(template.apl);
  const isAplEmpty = Boolean(liveInstance && liveInstance.ap <= 0);
  const aplPipTotal = liveInstance
    ? Math.min(5, Math.max(liveInstance.maxAp, liveInstance.ap, 1))
    : Math.min(5, Math.max(template.apl, 1));
  const aplPipFilled = liveInstance
    ? Math.max(0, liveInstance.ap)
    : Math.max(0, template.apl);
  const saveValue = `${template.save}+${
    template.invulnSave ? `/${template.invulnSave}+*` : ''
  }`;
  const woundsValue = liveInstance
    ? `${liveInstance.hp}/${liveInstance.maxHp}`
    : String(template.wounds);

  const keywordParts = [cleanFaction, cleanRoleTag].filter(Boolean);
  if (template.invulnSave) {
    keywordParts.push(`无敌豁免 ${template.invulnSave}+`);
  }
  const keywordsLine = keywordParts.join(' · ');

  const headerContent = (
    <>
      <img
        src={portraitUrl}
        alt={cleanOpName}
        width={40}
        height={40}
        className="ktcn-op-thumb"
      />
      <div className="ktcn-card-title-group">
        <div className="ktcn-card-title-line">
          <h3 className="ktcn-card-title">{cleanOpName}</h3>
          {showEn && template.nameEn && (
            <span className="ktcn-en-sub">{template.nameEn}</span>
          )}
        </div>
        {liveInstance && (
          <div className="ktcn-status-pills">
            <span
              className={`ktcn-status-pill ${
                liveInstance.ap > 0 ? 'is-ap-active' : 'is-ap-empty'
              }`}
              aria-label={`行动点 ${liveInstance.ap}/${liveInstance.maxAp}`}
            >
              <span>
                AP {liveInstance.ap}/{liveInstance.maxAp}
              </span>
              <span className="ktcn-ap-pips" aria-hidden="true">
                {Array.from({ length: aplPipTotal }, (_, idx) => (
                  <span
                    key={idx}
                    className={`ktcn-ap-pip${idx < aplPipFilled ? ' is-on' : ''}`}
                  />
                ))}
              </span>
            </span>
            <span
              className={`ktcn-status-pill ${
                liveInstance.order === 'engage' ? 'is-engage' : 'is-conceal'
              }`}
            >
              {liveInstance.order === 'engage' ? '交战' : '隐蔽'}
            </span>
            <span
              className={`ktcn-status-pill ${
                liveInstance.hp <= 0 || liveInstance.activatedThisTurn
                  ? 'is-spent'
                  : 'is-ready'
              }`}
            >
              {liveInstance.hp <= 0
                ? '阵亡'
                : liveInstance.activatedThisTurn
                ? '已行动'
                : '待命'}
            </span>
            {liveInstance.onGuard && liveInstance.hp > 0 && (
              <span className="ktcn-status-pill is-engage">戒备</span>
            )}
            {(liveInstance.riledTokens ?? 0) > 0 && (
              <span className="ktcn-status-pill is-riled">
                激怒 ×{liveInstance.riledTokens}
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );

  return (
    <article
      className={`ktcn-card${className ? ` ${className}` : ''}`}
      data-template-id={template.templateId}
    >
      <header
        className={`ktcn-card-header${collapsible ? ' is-collapsible' : ''}`}
      >
        {collapsible ? (
          <button
            type="button"
            className="ktcn-card-header-main"
            aria-expanded={isExpanded}
            onClick={handleToggleExpand}
          >
            {headerContent}
          </button>
        ) : (
          <div className="ktcn-card-header-main">{headerContent}</div>
        )}

        <div className="ktcn-card-header-right">
          {headerAction}
          {collapsible && (
            <button
              type="button"
              className="ktcn-chevron-btn"
              aria-label={isExpanded ? '收起数据卡' : '展开数据卡'}
              aria-expanded={isExpanded}
              onClick={handleToggleExpand}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                {isExpanded ? (
                  <path
                    d="M3.5 10L8 5.5L12.5 10"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <path
                    d="M3.5 6L8 10.5L12.5 6"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </button>
          )}
        </div>
      </header>

      {isExpanded && (
        <div className="ktcn-card-body">
          <dl className="ktcn-stat-strip">
            <div
              className={`ktcn-stat-cell is-apl${
                isAplEmpty ? ' is-apl-empty' : ''
              }`}
            >
              <dt>APL</dt>
              <dd>
                <span className="ktcn-apl-val">{aplValue}</span>
                <span className="ktcn-ap-pips is-stat" aria-hidden="true">
                  {Array.from({ length: aplPipTotal }, (_, idx) => (
                    <span
                      key={idx}
                      className={`ktcn-ap-pip${
                        idx < aplPipFilled ? ' is-on' : ''
                      }`}
                    />
                  ))}
                </span>
              </dd>
            </div>
            <div className="ktcn-stat-cell">
              <dt>移动</dt>
              <dd>{template.move}&quot;</dd>
            </div>
            <div className="ktcn-stat-cell">
              <dt>豁免</dt>
              <dd>{saveValue}</dd>
            </div>
            <div className="ktcn-stat-cell">
              <dt>耐伤</dt>
              <dd>{woundsValue}</dd>
            </div>
            <div className="ktcn-stat-cell">
              <dt>底座</dt>
              <dd>⌀{template.baseSize}</dd>
            </div>
          </dl>

          <KtWeaponTable
            weapons={template.weapons}
            onSelectRule={handleSelectTerm}
            activeEntryId={activeEntry?.id ?? null}
            showEn={showEn}
          />

          {activeEntry && (
            <KtRuleFocusCard
              entry={activeEntry}
              canGoBack={ruleStack.length > 1}
              onBack={handleRuleBack}
              onClose={handleRuleClose}
              onSelectTerm={handleSelectTerm}
            />
          )}

          {keywordsLine && (
            <div className="ktcn-keywords-row">
              <KtTermText
                text={keywordsLine}
                onSelectTerm={handleSelectTerm}
                activeEntryId={activeEntry?.id ?? null}
              />
            </div>
          )}

          {template.passives.length > 0 && (
            <div className="ktcn-section-block">
              <div className="ktcn-section-label">能力</div>
              <div className="ktcn-passive-list">
                {template.passives.map((p) => {
                  const cleanPassiveName = stripLeadingEmojiNoise(p.name);
                  return (
                    <p key={p.id} className="ktcn-passive-item">
                      <span className="ktcn-ability-name">
                        {cleanPassiveName}
                        {showEn && p.nameEn && (
                          <span className="ktcn-en-sub">{p.nameEn}</span>
                        )}
                      </span>
                      <KtTermText
                        text={p.description}
                        onSelectTerm={handleSelectTerm}
                        activeEntryId={activeEntry?.id ?? null}
                      />
                    </p>
                  );
                })}
              </div>
            </div>
          )}

          {template.uniqueActions.length > 0 && (
            <div className="ktcn-section-block">
              <div className="ktcn-section-label">特殊行动</div>
              <div className="ktcn-action-list">
                {template.uniqueActions.map((ua) => {
                  const cleanActionName = stripLeadingEmojiNoise(ua.name);
                  const isUsed = liveInstance
                    ? liveInstance.usedOnceBattleActions.includes(ua.id) ||
                      liveInstance.usedOnceTurnActions.includes(ua.id)
                    : false;
                  return (
                    <div key={ua.id} className="ktcn-unique-action-item">
                      <div className="ktcn-unique-action-head">
                        <span className="ktcn-ability-name">
                          {cleanActionName}
                          {showEn && ua.nameEn && (
                            <span className="ktcn-en-sub">{ua.nameEn}</span>
                          )}
                        </span>
                        <span className="ktcn-ap-badge">{ua.apCost}AP</span>
                        {liveInstance && (
                          <span
                            className={`ktcn-usage-tag ${
                              isUsed ? 'is-used' : 'is-available'
                            }`}
                          >
                            {isUsed ? '已用' : '可用'}
                          </span>
                        )}
                      </div>
                      <p className="ktcn-unique-action-desc">
                        <KtTermText
                          text={ua.description}
                          onSelectTerm={handleSelectTerm}
                          activeEntryId={activeEntry?.id ?? null}
                        />
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
};
