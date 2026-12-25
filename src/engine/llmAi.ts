import type { GameState } from '../types/game';
import { apiClient, ExternalHttpError, platformStorage } from '../platform';
import {
  edgeDistance,
  evaluateShootingTarget,
  getObjectiveControlInfo,
} from './geometry';

export interface LlmAiConfig {
  enabled: boolean;
  baseUrl: string; // OpenAI-compatible endpoint base, e.g. https://api.openai.com/v1 or http://localhost:11434/v1
  model: string; // e.g. gpt-4o-mini, gemini-2.5-flash, qwen2.5:7b
  apiKey: string; // Stored strictly in local platform storage only
}

export const LLM_AI_STORAGE_KEY = 'kt_llm_ai_config_v1';

export const DEFAULT_LLM_AI_CONFIG: LlmAiConfig = {
  enabled: false,
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
};

export function loadLlmAiConfig(): LlmAiConfig {
  try {
    const raw = platformStorage.getItem(LLM_AI_STORAGE_KEY);
    if (!raw) return DEFAULT_LLM_AI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<LlmAiConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
        ? parsed.baseUrl.trim()
        : DEFAULT_LLM_AI_CONFIG.baseUrl,
      model: typeof parsed.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : DEFAULT_LLM_AI_CONFIG.model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return DEFAULT_LLM_AI_CONFIG;
  }
}

export function saveLlmAiConfig(cfg: LlmAiConfig): void {
  try {
    platformStorage.setItem(LLM_AI_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export interface LlmAiDecision {
  actorUid?: string;
  order?: 'conceal' | 'engage';
  action?: 'shoot' | 'objective' | 'advance' | 'hold' | 'materialise';
  targetUid?: string;
  objectiveId?: 'A' | 'B' | 'C';
  reason: string;
}

/**
 * Serializes the live KT3E / Armageddon tactical board into a compact JSON snapshot
 * containing ONLY legally shootable targets (enforcing Conceal/Cover/Ammo Runt rules).
 */
export function serializeBoardForLlm(state: GameState) {
  const aiOps = state.operatives.filter(
    (o) => o.side === 'enemy' && o.hp > 0 && !o.activatedThisTurn
  );
  const playerOps = state.operatives.filter(
    (o) => o.side === 'player' && o.hp > 0 && !o.inReserve
  );

  const onBoardAi = aiOps.filter((o) => !o.inReserve);
  const reserveAi = aiOps.filter((o) => o.inReserve);

  const actorSummaries = onBoardAi.map((a) => {
    const ranged = a.template.weapons.find((w) => w.type === 'ranged');
    const legalTargets = ranged
      ? playerOps
          .map((p) => ({
            uid: p.uid,
            name: p.template.shortName,
            hp: p.hp,
            order: p.order,
            check: evaluateShootingTarget(
              { ...a, order: ranged.rules.includes('silent') ? a.order : 'engage' },
              p,
              ranged,
              state.killzone,
              state.operatives,
              state.zoneTokens
            ),
          }))
          .filter((x) => x.check.valid)
          .map((x) => ({
            uid: x.uid,
            name: x.name,
            hp: x.hp,
            order: x.order,
            dist: x.check.distanceInches,
            cover: x.check.coverType,
            obscured: x.check.obscured,
            bunker: Boolean(x.check.bunkerProtected),
          }))
      : [];

    return {
      uid: a.uid,
      name: a.template.shortName,
      x: a.x,
      y: a.y,
      hp: `${a.hp}/${a.maxHp}`,
      ap: a.ap,
      order: a.order,
      riled: a.riledTokens ?? 0,
      pyromortis: a.pyromortisBoost ?? 0,
      legalShootTargets: legalTargets,
    };
  });

  return {
    turningPoint: state.turningPoint,
    killzone: state.killzone.name,
    critOp: `${state.critOp.name}: ${state.critOp.shortRule}`,
    vp: {
      ai: state.enemy.score.critVp + state.enemy.score.tacVp + state.enemy.score.killVp,
      player: state.player.score.critVp + state.player.score.tacVp + state.player.score.killVp,
    },
    objectives: state.killzone.objectives.map((o) => {
      const ctrl = getObjectiveControlInfo(o, state.operatives, state.critOp.id);
      return { id: o.id, x: o.x, y: o.y, controlledBy: ctrl.controlledBy };
    }),
    aiFaction: state.enemy.roster.name,
    aiCp: state.enemy.cp,
    aiMaterialisedThisTurn: state.enemy.materialisedThisTurn ?? 0,
    aiReserveUids: reserveAi.map((r) => ({ uid: r.uid, name: r.template.shortName })),
    aiOperatives: actorSummaries,
    playerSummary: playerOps.map((p) => ({
      uid: p.uid,
      name: p.template.shortName,
      x: p.x,
      y: p.y,
      hp: `${p.hp}/${p.maxHp}`,
      order: p.order,
      nearestAiDist:
        onBoardAi.length > 0
          ? Math.round(Math.min(...onBoardAi.map((a) => edgeDistance(a, p))) * 10) / 10
          : 99,
    })),
  };
}

/**
 * Returns true for OpenAI reasoning / GPT-5 / o-series models that reject
 * legacy `max_tokens` (and often custom `temperature` values).
 */
export function usesCompletionTokensParam(model: string): boolean {
  const m = model.trim().toLowerCase();
  const base = m.includes('/') ? m.split('/').pop()! : m;
  return /^(o\d+|gpt-(?:[5-9]|\d{2,}))(-|$|\.)/.test(base);
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

/**
 * Sends a Chat Completions request with automatic compatibility handling for
 * both legacy (`max_tokens` + `temperature`) and newer (`max_completion_tokens`,
 * default temperature) OpenAI-compatible endpoints.
 */
async function postChatCompletionWithCompat(
  endpoint: string,
  headers: Record<string, string>,
  model: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  opts: { legacyMaxTokens: number; completionMaxTokens: number; temperature: number },
  signal: AbortSignal
): Promise<ChatCompletionResponse> {
  let useCompletionTokens = usesCompletionTokensParam(model);
  let omitTemperature = useCompletionTokens;

  const makeBody = () => {
    const body: Record<string, unknown> = {
      model,
      messages,
    };
    if (!omitTemperature) {
      body.temperature = opts.temperature;
    }
    if (useCompletionTokens) {
      body.max_completion_tokens = opts.completionMaxTokens;
    } else {
      body.max_tokens = opts.legacyMaxTokens;
    }
    return JSON.stringify(body);
  };

  // Up to 2 automatic retries for unknown-model providers that reject max_tokens or temperature
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await apiClient.requestExternalJson<ChatCompletionResponse>(endpoint, {
        method: 'POST',
        headers,
        signal,
        body: makeBody(),
      });
    } catch (err) {
      if (attempt < 2 && err instanceof ExternalHttpError && err.status === 400) {
        const errJson =
          err.responseJson && typeof err.responseJson === 'object'
            ? (err.responseJson as { error?: { message?: string } })
            : null;
        const errText = errJson?.error?.message ?? err.responseText ?? '';
        const lower = errText.toLowerCase();
        let changed = false;
        if (lower.includes('max_completion_tokens') && !useCompletionTokens) {
          useCompletionTokens = true;
          changed = true;
        }
        if (lower.includes('temperature') && !omitTemperature) {
          omitTemperature = true;
          changed = true;
        }
        if (changed) {
          continue;
        }
      }
      throw err;
    }
  }

  throw new Error('Chat completion retry loop terminated unexpectedly');
}

/**
 * Calls an OpenAI-compatible LLM endpoint to pick the next tactical move for the red AI side.
 * Returns null on timeout/error/missing config so callers fall back seamlessly to the built-in AI.
 */
export async function requestLlmTacticalDecision(
  state: GameState,
  config: LlmAiConfig,
  timeoutMs = 12000
): Promise<LlmAiDecision | null> {
  if (!config.enabled || !config.baseUrl.trim() || !config.model.trim()) {
    return null;
  }

  const snapshot = serializeBoardForLlm(state);
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const systemPrompt = [
    '你是《Warhammer 40,000: Kill Team (哈米吉多顿 2026)》的红方 AI 指挥官。',
    '严禁对不在 legalShootTargets 列表中的隐蔽/掩体目标开枪！',
    '优先抢占目标点 A/B/C 完成主任务（Signal Pulse / Sequence Code 等），合理利用加固碉堡 1F（减1穿甲）、弹药屁精掩体隐蔽与咒缚军团预备队显现降临。',
    '只输出严格 JSON（不要 markdown 代码块）：',
    '{"actorUid":"...","order":"conceal|engage","action":"shoot|objective|advance|hold|materialise","targetUid":"可选","objectiveId":"A|B|C可选","reason":"一句话中文战术解说（<=28字）"}',
  ].join('\n');

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }

    const data = await postChatCompletionWithCompat(
      endpoint,
      headers,
      config.model.trim(),
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(snapshot) },
      ],
      {
        legacyMaxTokens: 180,
        completionMaxTokens: 1024,
        temperature: 0.35,
      },
      controller.signal
    );

    const rawText = data.choices?.[0]?.message?.content?.trim();
    if (!rawText) return null;

    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as LlmAiDecision;
    if (!parsed || typeof parsed.reason !== 'string') return null;

    // Strict legality sanitization: never allow illegal actor or illegal shoot target!
    const validActor = state.operatives.find(
      (o) =>
        o.uid === parsed.actorUid &&
        o.side === 'enemy' &&
        o.hp > 0 &&
        !o.activatedThisTurn
    );
    if (parsed.action === 'shoot' && validActor && parsed.targetUid) {
      const target = state.operatives.find((o) => o.uid === parsed.targetUid);
      const ranged = validActor.template.weapons.find((w) => w.type === 'ranged');
      if (
        !target ||
        !ranged ||
        !evaluateShootingTarget(
          { ...validActor, order: ranged.rules.includes('silent') ? validActor.order : 'engage' },
          target,
          ranged,
          state.killzone,
          state.operatives,
          state.zoneTokens
        ).valid
      ) {
        return {
          ...parsed,
          action: 'advance',
          targetUid: undefined,
          reason: `${parsed.reason}（目标受隐蔽保护，改为推进）`,
        };
      }
    }

    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface LlmConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

/**
 * Sends a lightweight probe to the configured OpenAI-compatible endpoint so players
 * can confirm their API URL, key, model name, and browser CORS reachability before playing.
 */
export async function testLlmConnection(
  config: LlmAiConfig,
  timeoutMs = 15000
): Promise<LlmConnectionTestResult> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const model = config.model.trim();
  if (!baseUrl || !model) {
    return {
      ok: false,
      latencyMs: 0,
      message: '请先填写 API Base URL 与模型名称 (Model)。',
    };
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const startedAt = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }
    const data = await postChatCompletionWithCompat(
      endpoint,
      headers,
      model,
      [{ role: 'user', content: '请只回复 OK' }],
      {
        legacyMaxTokens: 16,
        completionMaxTokens: 256,
        temperature: 0,
      },
      controller.signal
    );
    const latencyMs = Math.round(performance.now() - startedAt);
    const reply = data.choices?.[0]?.message?.content?.trim() || '(空响应)';
    return {
      ok: true,
      latencyMs,
      message: `连接成功 (${latencyMs}ms) · 模型回复：${reply.slice(0, 40)}`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - startedAt);
    if (err instanceof ExternalHttpError) {
      const errJson =
        err.responseJson && typeof err.responseJson === 'object'
          ? (err.responseJson as { error?: { message?: string } })
          : null;
      const detail = errJson?.error?.message ? ` · ${errJson.error.message}` : '';
      return {
        ok: false,
        latencyMs,
        message: `HTTP ${err.status} 请求失败${detail}`,
      };
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      latencyMs,
      message: isAbort
        ? `连接超时 (>${timeoutMs / 1000}s)，请检查网络或接口地址。`
        : '网络/CORS 错误：若使用本地 Ollama，请设置 OLLAMA_ORIGINS=*；若为云端 API，请检查域名是否允许浏览器直连。',
    };
  } finally {
    clearTimeout(timer);
  }
}

