import React, { useState } from 'react';
import type { KillzoneMap, TerrainFeature, TerrainTrait } from '../types/game';

interface KillzonePreviewSvgProps {
  killzone: KillzoneMap;
  compact?: boolean;
  showLegend?: boolean;
}

const TRAIT_STYLE: Record<
  TerrainTrait,
  { fill: string; stroke: string; label: string; rule: string }
> = {
  heavy: {
    fill: '#6c6256',
    stroke: '#302922',
    label: '重掩体',
    rule: '阻挡移动 · 隔断远距射击形成【遮蔽】· 贴墙防高台狙击',
  },
  light: {
    fill: '#c29c64',
    stroke: '#634721',
    label: '轻掩体',
    rule: '可翻越 · 贴近 1" 享保底 1 防骰 · 可被二层俯射破隐蔽',
  },
  vantage: {
    fill: '#467ca8',
    stroke: '#1d3e5a',
    label: '2F 双层高台',
    rule: '1F 室内免攀爬；▲2F 需 +1.5" 攀爬 · 高打低破轻掩体隐蔽',
  },
  wall: {
    fill: '#39414a',
    stroke: '#15191e',
    label: '封闭舱壁',
    rule: '彻底阻挡视线与通行（兽人破墙小子除外）',
  },
  door: {
    fill: '#e39a32',
    stroke: '#6b3e08',
    label: '装甲舱门',
    rule: '靠近 1" 可耗 1AP 开门或关门 · 室内战抢主动权核心',
  },
  obscuring: {
    fill: 'rgba(130, 210, 240, 0.5)',
    stroke: '#3f8fb3',
    label: '遮蔽雾区',
    rule: '穿过雾区的射击承受【遮蔽】(无暴击且自动丢弃 1 命中)',
  },
  hazardous: {
    fill: '#d9534f',
    stroke: '#7a1f1c',
    label: '危险地形',
    rule: '踏入或穿越承受伤害风险',
  },
};

export const KillzonePreviewSvg: React.FC<KillzonePreviewSvgProps> = ({
  killzone,
  compact = false,
  showLegend = true,
}) => {
  const [hoveredTerrain, setHoveredTerrain] = useState<TerrainFeature | null>(null);
  const w = killzone.boardWidth; // 22
  const h = killzone.boardHeight; // 30

  const presentTraits = Array.from(
    new Set(killzone.terrains.map((t) => t.trait))
  );

  return (
    <div className={`kz-preview-wrap ${compact ? 'compact' : ''}`}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="kz-preview-svg"
        role="img"
        aria-label={`${killzone.name} 战术俯视图`}
      >
        {/* Board background */}
        <rect
          x={0}
          y={0}
          width={w}
          height={h}
          fill={killzone.groundPalette.bg}
          rx={0.5}
        />

        {/* Subtle 2" tactical grid */}
        {Array.from({ length: Math.floor(w / 2) + 1 }).map((_, idx) => (
          <line
            key={`gx-${idx}`}
            x1={idx * 2}
            y1={0}
            x2={idx * 2}
            y2={h}
            stroke="rgba(255,255,255,0.09)"
            strokeWidth={0.07}
          />
        ))}
        {Array.from({ length: Math.floor(h / 2) + 1 }).map((_, idx) => (
          <line
            key={`gy-${idx}`}
            x1={0}
            y1={idx * 2}
            x2={w}
            y2={idx * 2}
            stroke="rgba(255,255,255,0.09)"
            strokeWidth={0.07}
          />
        ))}

        {/* Drop Zones */}
        <rect
          x={0.2}
          y={0.2}
          width={w - 0.4}
          height={3.6}
          fill="rgba(220, 62, 54, 0.22)"
          stroke="rgba(248, 120, 110, 0.6)"
          strokeWidth={0.14}
          strokeDasharray="0.5 0.3"
        />
        <text
          x={w / 2}
          y={1.9}
          textAnchor="middle"
          fontSize={0.95}
          fontWeight={800}
          fill="#ffe4e0"
        >
          🔴 红方北侧部署区
        </text>

        <rect
          x={0.2}
          y={h - 3.8}
          width={w - 0.4}
          height={3.6}
          fill="rgba(45, 130, 224, 0.24)"
          stroke="rgba(120, 190, 255, 0.65)"
          strokeWidth={0.14}
          strokeDasharray="0.5 0.3"
        />
        <text
          x={w / 2}
          y={h - 1.5}
          textAnchor="middle"
          fontSize={0.95}
          fontWeight={800}
          fill="#dff1ff"
        >
          🔵 蓝方南侧部署区
        </text>

        {/* Center Line */}
        <line
          x1={0}
          y1={h / 2}
          x2={w}
          y2={h / 2}
          stroke="rgba(255, 228, 125, 0.4)"
          strokeWidth={0.12}
          strokeDasharray="0.6 0.4"
        />

        {/* Terrain Pieces */}
        {killzone.terrains.map((t) => {
          const style = TRAIT_STYLE[t.trait] || TRAIT_STYLE.light;
          const isHovered = hoveredTerrain?.id === t.id;
          const isDoorOpen = t.trait === 'door' && t.isOpen;
          return (
            <g
              key={t.id}
              className="kz-terrain-node"
              onMouseEnter={() => setHoveredTerrain(t)}
              onMouseLeave={() => setHoveredTerrain(null)}
              onClick={() => setHoveredTerrain(t)}
            >
              <rect
                x={t.x}
                y={t.y}
                width={t.width}
                height={t.height}
                rx={t.trait === 'obscuring' ? 0.9 : 0.16}
                fill={
                  isDoorOpen
                    ? 'rgba(227, 154, 50, 0.35)'
                    : style.fill
                }
                stroke={isHovered ? '#ffe066' : style.stroke}
                strokeWidth={isHovered ? 0.24 : 0.12}
                strokeDasharray={
                  isDoorOpen || t.trait === 'obscuring' ? '0.35 0.2' : undefined
                }
              />
              {t.twoStory && (
                <text
                  x={t.x + t.width / 2}
                  y={t.y + t.height / 2 + 0.32}
                  textAnchor="middle"
                  fontSize={t.visualStyle === 'bunker' ? 0.72 : 0.9}
                  fontWeight={900}
                  fill="#ffffff"
                  style={{ pointerEvents: 'none' }}
                >
                  {t.visualStyle === 'bunker' ? '碉堡2F' : '▲2F'}
                </text>
              )}
              {t.visualStyle === 'tank_wreck' && (
                <text
                  x={t.x + t.width / 2}
                  y={t.y + t.height / 2 + 0.28}
                  textAnchor="middle"
                  fontSize={0.62}
                  fontWeight={800}
                  fill="#f7e7cf"
                  style={{ pointerEvents: 'none' }}
                >
                  坦克残骸
                </text>
              )}
              {t.trait === 'door' && (
                <text
                  x={t.x + t.width / 2}
                  y={t.y + t.height / 2 + 0.28}
                  textAnchor="middle"
                  fontSize={0.62}
                  fontWeight={800}
                  fill="#fff7e6"
                  style={{ pointerEvents: 'none' }}
                >
                  {isDoorOpen ? '开' : '门'}
                </text>
              )}
              {t.trait === 'obscuring' && (
                <text
                  x={t.x + t.width / 2}
                  y={t.y + t.height / 2 + 0.28}
                  textAnchor="middle"
                  fontSize={0.78}
                  fontWeight={800}
                  fill="#eaf8ff"
                  style={{ pointerEvents: 'none' }}
                >
                  雾
                </text>
              )}
            </g>
          );
        })}

        {/* Objective Markers A / B / C */}
        {killzone.objectives.map((obj) => (
          <g key={obj.id} style={{ pointerEvents: 'none' }}>
            <circle
              cx={obj.x}
              cy={obj.y}
              r={2.0}
              fill="rgba(255, 206, 86, 0.16)"
              stroke="rgba(255, 210, 80, 0.6)"
              strokeWidth={0.1}
              strokeDasharray="0.3 0.2"
            />
            <circle
              cx={obj.x}
              cy={obj.y}
              r={0.85}
              fill="#f3b628"
              stroke="#4a2e00"
              strokeWidth={0.15}
            />
            <text
              x={obj.x}
              y={obj.y + 0.34}
              textAnchor="middle"
              fontSize={0.95}
              fontWeight={900}
              fill="#2b1800"
            >
              {obj.id}
            </text>
          </g>
        ))}

        {/* Dimensions tag */}
        <text
          x={w - 0.35}
          y={h - 0.35}
          textAnchor="end"
          fontSize={0.72}
          fill="rgba(255,255,255,0.65)"
        >
          {w}" × {h}"
        </text>
      </svg>

      {!compact && (
        <div className="kz-hover-inspector">
          {hoveredTerrain ? (
            <>
              <strong>
                {hoveredTerrain.name}（
                {TRAIT_STYLE[hoveredTerrain.trait]?.label ?? hoveredTerrain.trait}
                ）
              </strong>
              <span>{TRAIT_STYLE[hoveredTerrain.trait]?.rule}</span>
            </>
          ) : (
            <span>
              💡 悬停或点击图中任意地形块，可查看该掩体/建筑/雾区的实战规则说明。
            </span>
          )}
        </div>
      )}

      {showLegend && (
        <div className="kz-legend-row">
          {presentTraits.map((tr) => {
            const st = TRAIT_STYLE[tr];
            if (!st) return null;
            return (
              <span key={tr} className="kz-legend-chip">
                <i
                  className="kz-legend-swatch"
                  style={{
                    background: st.fill,
                    borderColor: st.stroke,
                  }}
                />
                {st.label}
              </span>
            );
          })}
          <span className="kz-legend-chip">
            <i
              className="kz-legend-swatch"
              style={{
                background: '#f3b628',
                borderColor: '#4a2e00',
                borderRadius: '50%',
              }}
            />
            目标点 (2"控点圈)
          </span>
        </div>
      )}
    </div>
  );
};
