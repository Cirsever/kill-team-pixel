import React, { useState } from 'react';
import {
  loadLlmAiConfig,
  saveLlmAiConfig,
  type LlmAiConfig,
} from '../engine/llmAi';
import { sfx } from '../engine/sfx';

interface LlmAiConfigModalProps {
  onSave: (cfg: LlmAiConfig) => void;
  onClose: () => void;
}

const PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  {
    label: 'OpenAI (gpt-4o-mini)',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    label: 'Gemini (2.5-flash 兼容接口)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
  },
  {
    label: 'DeepSeek (deepseek-chat)',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    label: '本地 Ollama (免 Key)',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
  },
];

export const LlmAiConfigModal: React.FC<LlmAiConfigModalProps> = ({
  onSave,
  onClose,
}) => {
  const [cfg, setCfg] = useState<LlmAiConfig>(() => loadLlmAiConfig());
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = () => {
    sfx.playClick();
    saveLlmAiConfig(cfg);
    onSave(cfg);
    setSavedNotice(true);
    setTimeout(() => onClose(), 400);
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="外部 LLM 战术 AI 指挥官设置"
      >
        <button className="kt-modal-close-x" onClick={onClose}>
          ✕
        </button>
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>🤖 AI 指挥官引擎设置（支持低价模型对弈）</span>
          <span className="kt-rivet-dot" />
        </div>

        <p className="codex-lead" style={{ marginTop: 8 }}>
          开启后，每当红方 AI 行动时，将把合法棋局 JSON（<strong>严格过滤所有受隐蔽/掩体/弹药屁精保护的非法目标！</strong>）发送给指定模型，由模型决定战术思路并给出中文解说气泡；若超时/断网/未填 Key，将无缝回退至内置升级版战术棋手 AI。
        </p>

        <div className="llm-toggle-row">
          <label className="llm-switch-label">
            <input
              id="llm-ai-enabled-checkbox"
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => setCfg((c) => ({ ...c, enabled: e.target.checked }))}
            />
            <strong>启用外部 LLM 模型接管红方 AI 战术决策</strong>
          </label>
        </div>

        <div className="llm-preset-row">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="tl-mini-filter"
              onClick={() => {
                sfx.playClick();
                setCfg((c) => ({ ...c, baseUrl: p.baseUrl, model: p.model }));
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="llm-form-grid">
          <label>
            <span>API Base URL（OpenAI 兼容接口）</span>
            <input
              id="llm-base-url-input"
              type="text"
              value={cfg.baseUrl}
              placeholder="https://api.openai.com/v1"
              onChange={(e) => setCfg((c) => ({ ...c, baseUrl: e.target.value }))}
            />
          </label>

          <label>
            <span>模型名称 (Model)</span>
            <input
              id="llm-model-input"
              type="text"
              value={cfg.model}
              placeholder="gpt-4o-mini"
              onChange={(e) => setCfg((c) => ({ ...c, model: e.target.value }))}
            />
          </label>

          <label>
            <span>API Key（仅存本机浏览器 localStorage，本地 Ollama 可留空）</span>
            <input
              id="llm-apikey-input"
              type="password"
              value={cfg.apiKey}
              placeholder="sk-... （留空则使用内置战术 AI 或无鉴权本地接口）"
              onChange={(e) => setCfg((c) => ({ ...c, apiKey: e.target.value }))}
            />
          </label>
        </div>

        {savedNotice && (
          <div className="kt-coach-note" style={{ marginTop: 8 }}>
            ✅ AI 指挥官配置已保存！
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <button
            id="save-llm-config-btn"
            type="button"
            className="kt-yellow-cta"
            onClick={handleSave}
          >
            <span>✅ 保存并应用</span>
          </button>
          <button
            type="button"
            className="cream-rivet-btn"
            onClick={onClose}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
};
