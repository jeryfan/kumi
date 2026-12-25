// Resolves BYOK encrypted provider configs and ambient env keys into official @earendil-works/pi-ai Models.

import {
  createModels,
  createProvider,
  InMemoryCredentialStore,
  type Api,
  type Model,
  type Models,
  type Provider,
  type ProviderStreams
} from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy'
import { mistralConversationsApi } from '@earendil-works/pi-ai/api/mistral-conversations.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic'
import { googleProvider } from '@earendil-works/pi-ai/providers/google'
import { mistralProvider } from '@earendil-works/pi-ai/providers/mistral'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter'
import type { BackendConfig } from '../config.js'
import { decryptSecret } from '../crypto.js'
import type { WorkspaceStore } from '../store.js'
import type {
  ProviderConfig,
  ProviderModelSpec,
  ProviderType,
  PublicProviderConfig
} from '../types.js'

export const NEEDS_API_KEY_MESSAGE =
  '尚未配置大模型 API Key，请先在左下角「模型与密钥」中配置 OpenAI / Anthropic / Gemini / DeepSeek 或自定义兼容接口。'

export class NeedsApiKeyError extends Error {
  readonly code = 'NEEDS_API_KEY' as const

  constructor(message: string = NEEDS_API_KEY_MESSAGE) {
    super(message)
    this.name = 'NeedsApiKeyError'
  }
}

export interface ResolvedModelRuntime {
  models: Models
  model: Model<Api>
  providerId: string
  providerName: string
  source: 'byok' | 'env' | 'override'
}

export interface RuntimeModelOverride {
  models: Models
  model: Model<Api>
  providerName?: string
}

export const DEFAULT_PROVIDER_MODELS: Record<ProviderType, ProviderModelSpec[]> = {
  openai: [
    {
      id: 'gpt-4o',
      name: 'GPT-4o',
      api: 'openai-responses',
      contextWindow: 128_000,
      maxTokens: 16_384,
      reasoning: false
    },
    {
      id: 'gpt-4o-mini',
      name: 'GPT-4o mini',
      api: 'openai-responses',
      contextWindow: 128_000,
      maxTokens: 16_384,
      reasoning: false
    },
    {
      id: 'o3-mini',
      name: 'o3-mini',
      api: 'openai-responses',
      contextWindow: 200_000,
      maxTokens: 32_768,
      reasoning: true
    }
  ],
  anthropic: [
    {
      id: 'claude-sonnet-4-20250514',
      name: 'Claude Sonnet 4',
      api: 'anthropic-messages',
      contextWindow: 200_000,
      maxTokens: 16_384,
      reasoning: true
    },
    {
      id: 'claude-3-5-haiku-latest',
      name: 'Claude 3.5 Haiku',
      api: 'anthropic-messages',
      contextWindow: 200_000,
      maxTokens: 8_192,
      reasoning: false
    }
  ],
  google: [
    {
      id: 'gemini-2.5-flash',
      name: 'Gemini 2.5 Flash',
      api: 'google-generative-ai',
      contextWindow: 1_000_000,
      maxTokens: 16_384,
      reasoning: true
    },
    {
      id: 'gemini-2.5-pro',
      name: 'Gemini 2.5 Pro',
      api: 'google-generative-ai',
      contextWindow: 1_000_000,
      maxTokens: 16_384,
      reasoning: true
    }
  ],
  mistral: [
    {
      id: 'mistral-large-latest',
      name: 'Mistral Large',
      api: 'mistral-conversations',
      contextWindow: 128_000,
      maxTokens: 8_192,
      reasoning: false
    }
  ],
  openrouter: [
    {
      id: 'anthropic/claude-sonnet-4',
      name: 'Claude Sonnet 4 (OpenRouter)',
      api: 'openai-completions',
      contextWindow: 200_000,
      maxTokens: 16_384,
      reasoning: true
    },
    {
      id: 'openai/gpt-4o',
      name: 'GPT-4o (OpenRouter)',
      api: 'openai-completions',
      contextWindow: 128_000,
      maxTokens: 16_384,
      reasoning: false
    }
  ],
  'openai-compatible': [
    {
      id: 'deepseek-chat',
      name: 'DeepSeek Chat',
      api: 'openai-completions',
      contextWindow: 128_000,
      maxTokens: 8_192,
      reasoning: false
    },
    {
      id: 'deepseek-reasoner',
      name: 'DeepSeek Reasoner',
      api: 'openai-completions',
      contextWindow: 128_000,
      maxTokens: 8_192,
      reasoning: true
    }
  ]
}

export const DEFAULT_PROVIDER_BASE_URLS: Record<ProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com',
  google: 'https://generativelanguage.googleapis.com',
  mistral: 'https://api.mistral.ai',
  openrouter: 'https://openrouter.ai/api/v1',
  'openai-compatible': 'https://api.deepseek.com/v1'
}

export function toPublicProvider(provider: ProviderConfig): PublicProviderConfig {
  const { encryptedApiKey: _hidden, ...rest } = provider
  return rest
}

export function detectEnvProviders(): string[] {
  const found: string[] = []
  if (process.env.OPENAI_API_KEY) found.push('openai')
  if (process.env.ANTHROPIC_API_KEY) found.push('anthropic')
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) found.push('google')
  if (process.env.MISTRAL_API_KEY) found.push('mistral')
  if (process.env.OPENROUTER_API_KEY) found.push('openrouter')
  return found
}

function defaultApiForProviderType(providerType: ProviderType): Api {
  switch (providerType) {
    case 'openai':
      return 'openai-responses'
    case 'anthropic':
      return 'anthropic-messages'
    case 'google':
      return 'google-generative-ai'
    case 'mistral':
      return 'mistral-conversations'
    case 'openrouter':
    case 'openai-compatible':
      return 'openai-completions'
  }
}

function buildApiStreamMap(): Record<string, ProviderStreams> {
  return {
    'openai-completions': openAICompletionsApi(),
    'openai-responses': openAIResponsesApi(),
    'anthropic-messages': anthropicMessagesApi(),
    'google-generative-ai': googleGenerativeAIApi(),
    'mistral-conversations': mistralConversationsApi()
  }
}

function buildPiModelsFromSpec(
  providerConfig: ProviderConfig,
  fallbackBaseUrl: string
): Model<Api>[] {
  const specs =
    providerConfig.models.length > 0
      ? providerConfig.models
      : DEFAULT_PROVIDER_MODELS[providerConfig.providerType]
  const baseUrl = providerConfig.baseUrl.trim() || fallbackBaseUrl
  const fallbackApi = defaultApiForProviderType(providerConfig.providerType)

  return specs.map((spec) => ({
    id: spec.id,
    name: spec.name || spec.id,
    api: (spec.api || fallbackApi) as Api, // Why: ProviderModelSpec.api is a validated API string compatible with pi-ai Api union.
    provider: providerConfig.id,
    baseUrl,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: Boolean(spec.reasoning),
    contextWindow: spec.contextWindow > 0 ? spec.contextWindow : 128_000,
    maxTokens: spec.maxTokens > 0 ? spec.maxTokens : 8_192
  }))
}

function createByokProvider(providerConfig: ProviderConfig): Provider<Api> {
  const defaultBaseUrl = DEFAULT_PROVIDER_BASE_URLS[providerConfig.providerType]
  const baseUrl = providerConfig.baseUrl.trim() || defaultBaseUrl
  const customModels = buildPiModelsFromSpec(providerConfig, defaultBaseUrl)

  // Merge built-in catalog models if provider uses standard endpoint and matching type.
  let baselineModels: Model<Api>[] = customModels
  const isStandardUrl =
    !providerConfig.baseUrl.trim() ||
    providerConfig.baseUrl.trim().replace(/\/+$/, '') === defaultBaseUrl.replace(/\/+$/, '')

  if (isStandardUrl && providerConfig.providerType !== 'openai-compatible') {
    const builtin = getBuiltinProvider(providerConfig.providerType)
    if (builtin) {
      const seen = new Set(customModels.map((m) => m.id))
      const extra = builtin
        .getModels()
        .filter((m) => !seen.has(m.id))
        .map((m) => ({
          ...m,
          provider: providerConfig.id,
          baseUrl
        }))
      baselineModels = [...customModels, ...extra]
    }
  }

  return createProvider({
    id: providerConfig.id,
    name: providerConfig.name,
    baseUrl,
    auth: {
      apiKey: {
        name: `${providerConfig.name} API key`,
        async resolve({ credential }) {
          const key = credential?.key
          if (!key) {
            return undefined
          }
          return {
            auth: { apiKey: key, baseUrl },
            source: providerConfig.name
          }
        }
      }
    },
    models: baselineModels,
    api: buildApiStreamMap()
  })
}

function getBuiltinProvider(providerType: ProviderType): Provider<Api> | null {
  switch (providerType) {
    case 'openai':
      return openaiProvider()
    case 'anthropic':
      return anthropicProvider()
    case 'google':
      return googleProvider()
    case 'mistral':
      return mistralProvider()
    case 'openrouter':
      return openrouterProvider()
    case 'openai-compatible':
      return null
  }
}

function findMatchingModel(
  modelsList: readonly Model<Api>[],
  requestedModelId?: string | null
): Model<Api> | null {
  if (modelsList.length === 0) {
    return null
  }
  if (requestedModelId && requestedModelId.trim().length > 0) {
    const exact = modelsList.find((m) => m.id === requestedModelId.trim())
    if (exact) {
      return exact
    }
    const lower = requestedModelId.trim().toLowerCase()
    const loose = modelsList.find((m) => m.id.toLowerCase().includes(lower))
    if (loose) {
      return loose
    }
  }
  return modelsList[0] ?? null
}

export async function resolveRuntimeModel(params: {
  store: WorkspaceStore
  config: BackendConfig
  ownerId: string
  requestedModelId?: string | null
  override?: RuntimeModelOverride | null
}): Promise<ResolvedModelRuntime> {
  if (params.override) {
    return {
      models: params.override.models,
      model: params.override.model,
      providerId: params.override.model.provider,
      providerName: params.override.providerName ?? params.override.model.provider,
      source: 'override'
    }
  }

  const configuredProviders = await params.store.list<ProviderConfig>(
    'os_providers',
    params.ownerId
  )
  const activeProviders = configuredProviders
    .filter((p) => p.enabled && p.hasApiKey && Boolean(p.encryptedApiKey))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))

  if (activeProviders.length > 0) {
    const credentials = new InMemoryCredentialStore()
    const models = createModels({ credentials })
    const providerModelMap = new Map<
      string,
      { config: ProviderConfig; list: readonly Model<Api>[] }
    >()

    for (const providerConfig of activeProviders) {
      if (!providerConfig.encryptedApiKey) {
        continue
      }
      const rawKey = decryptSecret(providerConfig.encryptedApiKey, params.config.encryptionSecret)
      await credentials.modify(providerConfig.id, async () => ({
        type: 'api_key',
        key: rawKey
      }))
      const piProvider = createByokProvider(providerConfig)
      models.setProvider(piProvider)
      providerModelMap.set(providerConfig.id, {
        config: providerConfig,
        list: piProvider.getModels()
      })
    }

    const requested = params.requestedModelId?.trim()
    if (requested) {
      for (const entry of providerModelMap.values()) {
        const matched = entry.list.find((m) => m.id === requested)
        if (matched) {
          return {
            models,
            model: matched,
            providerId: entry.config.id,
            providerName: entry.config.name,
            source: 'byok'
          }
        }
      }
    }

    const primary = activeProviders[0]
    if (primary) {
      const entry = providerModelMap.get(primary.id)
      const selected = findMatchingModel(entry?.list ?? [], requested)
      if (selected) {
        return {
          models,
          model: selected,
          providerId: primary.id,
          providerName: primary.name,
          source: 'byok'
        }
      }
    }
  }

  // Fallback to server environment API keys (real providers only, never fake!).
  const envEntries: Array<{ type: ProviderType; envKey: string | undefined }> = [
    { type: 'openai', envKey: process.env.OPENAI_API_KEY },
    { type: 'anthropic', envKey: process.env.ANTHROPIC_API_KEY },
    { type: 'google', envKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY },
    { type: 'mistral', envKey: process.env.MISTRAL_API_KEY },
    { type: 'openrouter', envKey: process.env.OPENROUTER_API_KEY }
  ]

  const availableEnv = envEntries.filter((e) => Boolean(e.envKey && e.envKey.trim().length > 0))
  if (availableEnv.length > 0) {
    const credentials = new InMemoryCredentialStore()
    const models = createModels({ credentials })
    const builtProviders: Provider<Api>[] = []

    for (const item of availableEnv) {
      const provider = getBuiltinProvider(item.type)
      if (!provider || !item.envKey) {
        continue
      }
      await credentials.modify(provider.id, async () => ({
        type: 'api_key',
        key: item.envKey
      }))
      models.setProvider(provider)
      builtProviders.push(provider)
    }

    const requested = params.requestedModelId?.trim()
    if (requested) {
      for (const provider of builtProviders) {
        const matched = provider.getModels().find((m) => m.id === requested)
        if (matched) {
          return {
            models,
            model: matched,
            providerId: provider.id,
            providerName: provider.name,
            source: 'env'
          }
        }
      }
    }

    const firstProvider = builtProviders[0]
    if (firstProvider) {
      const preferred =
        findMatchingModel(firstProvider.getModels(), requested) ??
        findMatchingModel(
          firstProvider.getModels(),
          DEFAULT_PROVIDER_MODELS[availableEnv[0]?.type ?? 'openai'][0]?.id
        )
      if (preferred) {
        return {
          models,
          model: preferred,
          providerId: firstProvider.id,
          providerName: firstProvider.name,
          source: 'env'
        }
      }
    }
  }

  throw new NeedsApiKeyError()
}

export interface ProviderTestResult {
  ok: boolean
  latencyMs: number
  modelId: string
  message: string
}

export async function testProviderConnection(
  providerConfig: ProviderConfig,
  config: BackendConfig,
  override?: RuntimeModelOverride | null
): Promise<ProviderTestResult> {
  const startedAt = Date.now()
  if (override) {
    const reply = await override.models.completeSimple(
      override.model,
      {
        systemPrompt: 'Reply with OK.',
        messages: [{ role: 'user', content: 'ping', timestamp: Date.now() }]
      },
      { maxTokens: 16, timeoutMs: 15_000 }
    )
    const latencyMs = Date.now() - startedAt
    if (reply.stopReason === 'error') {
      return {
        ok: false,
        latencyMs,
        modelId: override.model.id,
        message: reply.errorMessage || 'Provider returned an error.'
      }
    }
    return {
      ok: true,
      latencyMs,
      modelId: override.model.id,
      message: `Connected to ${override.model.id} in ${latencyMs}ms.`
    }
  }

  if (!providerConfig.hasApiKey || !providerConfig.encryptedApiKey) {
    return {
      ok: false,
      latencyMs: 0,
      modelId: providerConfig.models[0]?.id ?? '',
      message: '未配置 API Key，请先保存有效密钥后再测试连接。'
    }
  }

  const rawKey = decryptSecret(providerConfig.encryptedApiKey, config.encryptionSecret)
  const credentials = new InMemoryCredentialStore()
  await credentials.modify(providerConfig.id, async () => ({
    type: 'api_key',
    key: rawKey
  }))

  const models = createModels({ credentials })
  const piProvider = createByokProvider(providerConfig)
  models.setProvider(piProvider)
  const model = piProvider.getModels()[0]
  if (!model) {
    return {
      ok: false,
      latencyMs: 0,
      modelId: '',
      message: '当前供应商未配置可用模型列表。'
    }
  }

  try {
    const reply = await models.completeSimple(
      model,
      {
        systemPrompt: 'Reply briefly with OK.',
        messages: [{ role: 'user', content: 'ping', timestamp: Date.now() }]
      },
      { maxTokens: 16, timeoutMs: 15_000 }
    )
    const latencyMs = Date.now() - startedAt
    if (reply.stopReason === 'error') {
      return {
        ok: false,
        latencyMs,
        modelId: model.id,
        message: reply.errorMessage || '模型接口返回错误，请检查密钥、Base URL 与模型名称。'
      }
    }
    return {
      ok: true,
      latencyMs,
      modelId: model.id,
      message: `连接成功（模型 ${model.id}，延迟 ${latencyMs}ms）`
    }
  } catch (err) {
    const latencyMs = Date.now() - startedAt
    const message = err instanceof Error ? err.message : '连接测试失败'
    return {
      ok: false,
      latencyMs,
      modelId: model.id,
      message
    }
  }
}
