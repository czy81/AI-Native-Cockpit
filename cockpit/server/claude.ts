// 本机后台调用大模型：两条通道，由 .env 决定走哪条
//   1) Claude 官方 SDK：结构化输出（json_schema）+ 服务端兜底，保证返回合法 JSON
//   2) OpenAI 兼容接口（DeepSeek / 通义千问等国产）：用 JSON 模式 + 把 schema 写进系统提示
// 服务器连不上 api.anthropic.com 时，在 .env 里设 LLM_PROVIDER=deepseek 切到第 2 条。
import Anthropic from '@anthropic-ai/sdk';
import type { LLM, LlmCall } from '../src/engine/types.ts';

// LLM_PROVIDER 留空=Claude 官方；deepseek / openai / qwen 等走 OpenAI 兼容接口
const PROVIDER = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
const USE_OPENAI = PROVIDER === 'deepseek' || PROVIDER === 'openai' || PROVIDER === 'qwen';

/** OpenAI 兼容接口的地址，末尾不带斜杠；DeepSeek 有默认值 */
function openaiBase(): string {
  const def = PROVIDER === 'deepseek' ? 'https://api.deepseek.com/v1' : '';
  return (process.env.LLM_BASE_URL || def).replace(/\/+$/, '');
}
/** 用哪个模型：LLM_MODEL 优先；DeepSeek 默认 deepseek-chat；否则沿用界面上选的 */
function openaiModel(getModel: () => string): string {
  return process.env.LLM_MODEL || (PROVIDER === 'deepseek' ? 'deepseek-chat' : getModel());
}
/** 个别模型会无视 JSON 模式包一层 ```json```，解析前剥掉 */
function stripFence(s: string): string {
  return s.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

/** 通道 2：OpenAI 兼容接口（DeepSeek 等）。只用全局 fetch，不加依赖 */
function openaiLLM(getModel: () => string): LLM {
  const base = openaiBase();
  const key = process.env.LLM_API_KEY || '';
  const maxTokens = Number(process.env.LLM_MAX_TOKENS) || 8000; // DeepSeek chat 上限 8K
  return {
    name: 'claude', // 语义：真实模型（区别于 sim）；LlmName 不含 deepseek，沿用 claude
    async call(c: LlmCall) {
      // JSON 模式要求提示里出现 "json" 字样；把目标 schema 一并交代清楚
      const sys =
        '你是一个只输出 JSON 的接口。只返回一个合法的 JSON 值，必须满足下面这个 JSON Schema，' +
        '不要输出任何解释、Markdown 或代码块标记。\nJSON Schema：\n' +
        JSON.stringify(c.schema);
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: openaiModel(getModel),
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: sys },
            { role: 'user', content: c.prompt },
          ],
        }),
      });
      if (!res.ok) throw new Error(`模型接口返回 ${res.status}：${(await res.text()).slice(0, 300)}`);
      const data = (await res.json()) as {
        choices?: { finish_reason?: string; message?: { content?: string } }[];
      };
      const choice = data.choices?.[0];
      if (choice?.finish_reason === 'length') throw new Error('回答太长被截断了');
      const text = stripFence(String(choice?.message?.content ?? ''));
      return JSON.parse(text);
    },
  };
}

/** 通道 1：Claude 官方 SDK。凭据来自环境变量 ANTHROPIC_API_KEY，代码里不写 Key */
function claudeOfficialLLM(getModel: () => string): LLM {
  const client = new Anthropic();
  return {
    name: 'claude',
    async call(c: LlmCall) {
      const model = getModel();
      // Opus / Sonnet / Fable 开启服务端兜底：被安全策略拒绝时自动换模型重试；Haiku 不支持
      const fallback = /opus|sonnet|fable/.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {};
      const res = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        output_config: { effort: c.effort, format: { type: 'json_schema', schema: c.schema } },
        messages: [{ role: 'user', content: c.prompt }],
        ...fallback,
      });
      if (res.stop_reason === 'refusal') throw new Error('Claude 拒绝了这次请求');
      if (res.stop_reason === 'max_tokens') throw new Error('回答太长被截断了');
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      return JSON.parse(text);
    },
  };
}

/** 对外入口：按 .env 选通道（index.ts 不用改） */
export function claudeLLM(getModel: () => string): LLM {
  return USE_OPENAI ? openaiLLM(getModel) : claudeOfficialLLM(getModel);
}

/** 启动时检查凭据是否可用（都不花钱：列模型 / GET /models） */
export async function claudeAvailable(): Promise<{ ok: boolean; reason?: string }> {
  if (USE_OPENAI) return openaiAvailable();
  try {
    const client = new Anthropic();
    await client.models.list({ limit: 1 });
    return { ok: true };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, reason: 'API Key 无效' };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, reason: '连不上 Claude（检查网络）' };
    if (e instanceof Anthropic.APIError) return { ok: false, reason: `Claude 返回 ${e.status}` };
    return { ok: false, reason: '没有找到 Claude 的 API Key' };
  }
}

async function openaiAvailable(): Promise<{ ok: boolean; reason?: string }> {
  const key = process.env.LLM_API_KEY;
  const base = openaiBase();
  if (!key) return { ok: false, reason: `没有配置 API Key（.env 里的 LLM_API_KEY）` };
  if (!base) return { ok: false, reason: '没有配置接口地址（.env 里的 LLM_BASE_URL）' };
  try {
    const res = await fetch(base + '/models', { headers: { authorization: `Bearer ${key}` } });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) return { ok: false, reason: 'API Key 无效' };
    return { ok: false, reason: `模型接口返回 ${res.status}` };
  } catch {
    return { ok: false, reason: '连不上模型接口（检查网络 / LLM_BASE_URL）' };
  }
}
