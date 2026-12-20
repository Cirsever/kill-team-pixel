import React, { useState } from 'react';
import {
  loadLlmAiConfig,
  saveLlmAiConfig,
  testLlmConnection,
  type LlmAiConfig,
  type LlmConnectionTestResult,
} from '../engine/llmAi';
import { sfx } from '../engine/sfx';

interface LlmAiConfigModalProps {
  onSave: (cfg: LlmAiConfig) => void;
  onClose: () => void;
}

const PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  {
    label: 'OpenAI (gpt-6)',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-6',
  },
  {
    label: 'OpenAI (gpt-4o-mini)',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    label: 'Gemini (2.5-flash)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
  },
  {
    label: 'DeepSeek (deepseek-chat)',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    label: '硅基流动 (Qwen2.5-7B)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
  },
  {
    label: 'OpenRouter (免费/低价)',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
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
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LlmConnectionTestResult | null>(
    null
  );

  const handleSave = () => {
    sfx.playClick();
    saveLlmAiConfig(cfg);
    onSave(cfg);
    setSavedNotice(true);
    setTimeout(() => onClose(), 400);
  };

  const handleTest = async () => {
    sfx.playClick();
    setTesting(true);
    setTestResult(null);
    const res = await testLlmConnection(cfg);
    setTestResult(res);
    setTesting(false);
  };

  return (
    <div className="kt-modal-backdrop" onClick={onClose}>
      <div
        className="kt-parchment-modal"
        style={{ maxWidth: 600 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="外部 LLM 战术 AI 指挥官设置"
      >
        <button className="kt-modal-close-x" onClick={onClose}>
          ✕
        </button>
        <div className="kt-crimson-banner">
          <span className="kt-rivet-dot" />
          <span>🤖 外部大模型 AI 指挥官接入（OpenAI 兼容接口）</span>
          <span className="kt-rivet-dot" />
        </div>

        <p className="codex-lead" style={{ marginTop: 8 }}>
          开启后，每当红方 AI 行动时，会把合法棋局 JSON（<strong>严格过滤受隐蔽 / 掩体 / 弹药屁精保护的非法目标！</strong>）发给你接入的大模型，由它决定战术与中文解说；超时 / 断网 / 未填 Key 时自动无缝回退至内置升级版战术 AI。
        </p>

        <div className="llm-toggle-row">
          <label className="llm-switch-label">
            <input
              id="llm-ai-enabled-checkbox"
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) =>
                setCfg((c) => ({ ...c, enabled: e.target.checked }))
              }
            />
            <strong>启用外部 LLM 模型接管红方 AI 战术决策</strong>
          </label>
        </div>

        <div className="llm-preset-row">
          {PRESETS.map((p) => {
            const active =
              cfg.baseUrl.trim() === p.baseUrl && cfg.model.trim() === p.model;
            return (
              <button
                key={p.label}
                type="button"
                className={`tl-mini-filter ${active ? 'active' : ''}`}
                onClick={() => {
                  sfx.playClick();
                  setTestResult(null);
                  setCfg((c) => ({ ...c, baseUrl: p.baseUrl, model: p.model }));
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="llm-form-grid">
          <label>
            <span>API Base URL（OpenAI 兼容接口地址，不含 /chat/completions）</span>
            <input
              id="llm-base-url-input"
              type="text"
              value={cfg.baseUrl}
              placeholder="https://api.openai.com/v1"
              onChange={(e) => {
                setTestResult(null);
                setCfg((c) => ({ ...c, baseUrl: e.target.value }));
              }}
            />
          </label>

          <label>
            <span>模型名称 (Model)</span>
            <input
              id="llm-model-input"
              type="text"
              value={cfg.model}
              placeholder="gpt-4o-mini"
              onChange={(e) => {
                setTestResult(null);
                setCfg((c) => ({ ...c, model: e.target.value }));
              }}
            />
          </label>

          <label>
            <span>API Key（仅存本机浏览器 localStorage，绝不上传任何中转服务器；本地 Ollama 可留空）</span>
            <input
              id="llm-apikey-input"
              type="password"
              value={cfg.apiKey}
              placeholder="sk-... （本地 Ollama / LM Studio 可留空）"
              onChange={(e) => {
                setTestResult(null);
                setCfg((c) => ({ ...c, apiKey: e.target.value }));
              }}
            />
          </label>
        </div>

        {testResult && (
          <div
            className="kt-coach-note"
            style={{
              marginTop: 8,
              borderColor: testResult.ok ? '#3c8c50' : '#c0392b',
              background: testResult.ok
                ? 'rgba(60, 140, 80, 0.14)'
                : 'rgba(192, 57, 43, 0.14)',
            }}
          >
            {testResult.ok ? '✅ ' : '⚠️ '}
            {testResult.message}
          </div>
        )}

        {savedNotice && (
          <div className="kt-coach-note" style={{ marginTop: 8 }}>
            ✅ AI 指挥官配置已保存！
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
          <button
            id="save-llm-config-btn"
            type="button"
            className="kt-yellow-cta"
            onClick={handleSave}
          >
            <span>✅ 保存并应用</span>
          </button>
          <button
            id="test-llm-config-btn"
            type="button"
            className="cream-rivet-btn"
            disabled={testing}
            onClick={handleTest}
          >
            {testing ? '⏳ 测试中...' : '🔌 测试连接'}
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

