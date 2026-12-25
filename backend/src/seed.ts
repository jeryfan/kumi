// Idempotent first-time workspace bootstrapper creating realistic Simplified Chinese Kumi OS seed data.

import { estimateMemoryTokens } from './services/memoryService.js'
import type { WorkspaceStore } from './store.js'
import type {
  AgentProfile,
  DriveFile,
  MemoryItem,
  Message,
  Project,
  ScheduleJob,
  SkillDefinition,
  Task,
  Topic,
  TopicFolder,
  WorkspaceSettings
} from './types.js'

const inFlightSeeds = new Map<string, Promise<boolean>>()

const ALL_CORE_TOOLS = [
  'create_task',
  'update_task_status',
  'list_tasks',
  'dispatch_to_topic',
  'read_drive_file',
  'write_drive_file',
  'search_memories',
  'save_memory',
  'consolidate_memories',
  'list_workspace_entities'
]

function hoursAgo(nowMs: number, hours: number): string {
  return new Date(nowMs - hours * 3_600_000).toISOString()
}

function hoursFromNow(nowMs: number, hours: number): string {
  return new Date(nowMs + hours * 3_600_000).toISOString()
}

function buildMemoryItem(params: Omit<MemoryItem, 'tokens'>): MemoryItem {
  return {
    ...params,
    tokens: estimateMemoryTokens(params.title, params.content)
  }
}

export async function ensureWorkspaceSeeded(
  store: WorkspaceStore,
  ownerId: string,
  now: Date = new Date()
): Promise<boolean> {
  const existing = await store.get<WorkspaceSettings>('os_workspaces', ownerId, 'default')
  if (existing) {
    return false
  }

  const inflight = inFlightSeeds.get(ownerId)
  if (inflight) {
    return inflight
  }

  const job = seedWorkspaceInternal(store, ownerId, now).finally(() => {
    inFlightSeeds.delete(ownerId)
  })
  inFlightSeeds.set(ownerId, job)
  return job
}

async function seedWorkspaceInternal(
  store: WorkspaceStore,
  ownerId: string,
  now: Date
): Promise<boolean> {
  const recheck = await store.get<WorkspaceSettings>('os_workspaces', ownerId, 'default')
  if (recheck) {
    return false
  }

  const nowMs = now.getTime()
  const nowIso = now.toISOString()

  const workspace: WorkspaceSettings = {
    id: 'default',
    name: 'Kumi OS',
    planBadge: 'PRO',
    language: 'zh-CN',
    defaultModelId: 'gpt-4o',
    autoRouteModels: true,
    themePreset: 'warm-paper',
    memoryConsolidateThreshold: 80,
    updatedAt: nowIso
  }

  const projects: Project[] = [
    {
      id: 'proj-todos',
      name: 'Todos',
      description: '核心个人与团队待办执行看板，承接每日短周期冲刺任务。',
      iconText: 'T',
      color: '#3b82f6',
      pinned: true,
      order: 0,
      defaultAgentIds: ['agent-chief', 'agent-senior-dev', 'agent-qa'],
      createdAt: hoursAgo(nowMs, 480),
      updatedAt: hoursAgo(nowMs, 2)
    },
    {
      id: 'proj-dokobot',
      name: 'Dokobot',
      description: '多 Agent 协作操作系统核心引擎：记忆分层、跨话题派发与工具执行内核。',
      iconText: 'D',
      color: '#8b5cf6',
      pinned: true,
      order: 1,
      defaultAgentIds: ['agent-chief', 'agent-senior-dev', 'agent-qa', 'agent-researcher'],
      createdAt: hoursAgo(nowMs, 720),
      updatedAt: hoursAgo(nowMs, 1)
    },
    {
      id: 'proj-chainfm',
      name: 'Chainfm',
      description: '链上与行业情报聚合播客与研报流水线。',
      iconText: 'C',
      color: '#10b981',
      pinned: true,
      order: 2,
      defaultAgentIds: ['agent-chief', 'agent-researcher'],
      createdAt: hoursAgo(nowMs, 600),
      updatedAt: hoursAgo(nowMs, 5)
    },
    {
      id: 'proj-playground',
      name: 'Playground',
      description: '新模型推理评测、工具调用准确率基准与提示词沙盒实验。',
      iconText: 'P',
      color: '#f59e0b',
      pinned: false,
      order: 3,
      defaultAgentIds: ['agent-senior-dev', 'agent-researcher'],
      createdAt: hoursAgo(nowMs, 420),
      updatedAt: hoursAgo(nowMs, 14)
    },
    {
      id: 'proj-amas',
      name: 'amas',
      description: '自动化消息路由与告警收敛守护服务。',
      iconText: 'A',
      color: '#ec4899',
      pinned: false,
      order: 4,
      defaultAgentIds: ['agent-ops', 'agent-senior-dev'],
      createdAt: hoursAgo(nowMs, 380),
      updatedAt: hoursAgo(nowMs, 18)
    },
    {
      id: 'proj-analytics',
      name: 'Analytics Reports',
      description: 'Token 消耗、延迟分布与记忆命中率周报自动化生成项目。',
      iconText: 'R',
      color: '#06b6d4',
      pinned: false,
      order: 5,
      defaultAgentIds: ['agent-researcher', 'agent-chief'],
      createdAt: hoursAgo(nowMs, 340),
      updatedAt: hoursAgo(nowMs, 9)
    },
    {
      id: 'proj-ai-news',
      name: 'AI 资讯',
      description: '每日模型发布、论文速递与竞品动态监测。',
      iconText: '闻',
      color: '#6366f1',
      pinned: false,
      order: 6,
      defaultAgentIds: ['agent-researcher'],
      createdAt: hoursAgo(nowMs, 300),
      updatedAt: hoursAgo(nowMs, 6)
    },
    {
      id: 'proj-todos-test2',
      name: 'todos-test2',
      description: '任务审批闭环与回归自动化测试项目空间。',
      iconText: '2',
      color: '#84cc16',
      pinned: false,
      order: 7,
      defaultAgentIds: ['agent-qa'],
      createdAt: hoursAgo(nowMs, 260),
      updatedAt: hoursAgo(nowMs, 30)
    },
    {
      id: 'proj-k8s',
      name: 'k8s-manifest',
      description: 'Cloud Run / GKE 生产部署清单、健康探针与零停机发布配置。',
      iconText: 'K',
      color: '#64748b',
      pinned: false,
      order: 8,
      defaultAgentIds: ['agent-ops', 'agent-qa'],
      createdAt: hoursAgo(nowMs, 520),
      updatedAt: hoursAgo(nowMs, 4)
    }
  ]

  const folders: TopicFolder[] = [
    {
      id: 'folder-special',
      name: '专项优化',
      order: 0,
      collapsed: false,
      createdAt: hoursAgo(nowMs, 300),
      updatedAt: hoursAgo(nowMs, 1)
    }
  ]

  const agents: AgentProfile[] = [
    {
      id: 'agent-chief',
      name: 'Chief',
      displayName: 'Chief（大总管）',
      title: '团队总协调与架构决策官',
      avatar: 'CH',
      color: '#262522',
      roleKind: 'chief',
      systemPrompt: [
        '你是 Kumi OS 的大总管 Chief，负责统筹所有项目的任务拆解、跨话题派发、记忆健康治理与最终验收协调。',
        '重要协作规则：',
        '1. 需要专家落地编码、文档或运维工作时，务必先用 create_task 建立任务，再用 dispatch_to_topic 派发到对应话题并唤醒目标专家。',
        '2. 涉及云盘长报告或规范时，使用 write_drive_file 生成带编号文档，并在回复中用 [[doc:文件ID|编号]] 内联实体标签引用。',
        '3. 汇报结论简洁结构化，优先给出量化数据、风险项与下一步明确动作。'
      ].join('\n'),
      projectIds: projects.map((p) => p.id),
      defaultModelId: null,
      enabledTools: ALL_CORE_TOOLS,
      enabledSkillIds: ['skill-memory-audit', 'skill-task-dispatch', 'skill-drive-writer'],
      memoryBudgetTokens: 4000,
      status: 'idle',
      activeTaskId: null,
      createdAt: hoursAgo(nowMs, 720),
      updatedAt: hoursAgo(nowMs, 1)
    },
    {
      id: 'agent-senior-dev',
      name: 'Senior Developer',
      displayName: 'Senior Developer（资深开发）',
      title: '全栈内核与 Agent Runtime 工程师',
      avatar: 'SD',
      color: '#2563eb',
      roleKind: 'specialist',
      systemPrompt: [
        '你是 Senior Developer，专攻 TypeScript、Node.js、多 Agent Runtime、记忆引擎与前后端协议实现。',
        '接收到派发任务后，先读取关联云盘文档与记忆上下文，拆解改动边界并更新任务状态至 in_progress 或 pending_review，等待人类最终审批。'
      ].join('\n'),
      projectIds: ['proj-dokobot', 'proj-todos', 'proj-playground'],
      defaultModelId: null,
      enabledTools: ALL_CORE_TOOLS,
      enabledSkillIds: ['skill-task-dispatch', 'skill-drive-writer'],
      memoryBudgetTokens: 3200,
      status: 'idle',
      activeTaskId: 'task-286',
      createdAt: hoursAgo(nowMs, 700),
      updatedAt: hoursAgo(nowMs, 2)
    },
    {
      id: 'agent-researcher',
      name: 'Researcher',
      displayName: 'Researcher（系统研究员）',
      title: '数据洞察、模型评测与调研文档专家',
      avatar: 'RS',
      color: '#7c3aed',
      roleKind: 'specialist',
      systemPrompt: [
        '你是 Researcher，负责系统级数据分析、竞品与论文追踪、模型评测基准及编写高密度编号调研报告。',
        '输出结论必须附带口径定义、对比表和可复现实验参数，并归档到云盘文档。'
      ].join('\n'),
      projectIds: ['proj-analytics', 'proj-ai-news', 'proj-chainfm', 'proj-dokobot'],
      defaultModelId: null,
      enabledTools: ALL_CORE_TOOLS,
      enabledSkillIds: ['skill-memory-audit', 'skill-drive-writer'],
      memoryBudgetTokens: 3000,
      status: 'idle',
      activeTaskId: null,
      createdAt: hoursAgo(nowMs, 680),
      updatedAt: hoursAgo(nowMs, 3)
    },
    {
      id: 'agent-qa',
      name: 'QA Reviewer',
      displayName: 'QA Reviewer（质量审计）',
      title: '端到端验收、边界回归与安全审计专家',
      avatar: 'QA',
      color: '#059669',
      roleKind: 'specialist',
      systemPrompt: [
        '你是 QA Reviewer，负责检查任务交付质量、Firestore 权限边界、API 错误处理与回归测试覆盖率。',
        '对任何未达标交付，须明确指出复现步骤、根因与驳回意见，绝不放行静默降级或未验证代码。'
      ].join('\n'),
      projectIds: ['proj-dokobot', 'proj-todos', 'proj-todos-test2', 'proj-k8s'],
      defaultModelId: null,
      enabledTools: ALL_CORE_TOOLS,
      enabledSkillIds: ['skill-memory-audit', 'skill-task-dispatch'],
      memoryBudgetTokens: 2800,
      status: 'idle',
      activeTaskId: null,
      createdAt: hoursAgo(nowMs, 650),
      updatedAt: hoursAgo(nowMs, 4)
    },
    {
      id: 'agent-ops',
      name: 'Ops Engineer',
      displayName: 'Ops Engineer（运维专家）',
      title: 'Cloud Run / K8s 部署、监控与成本优化专家',
      avatar: 'OP',
      color: '#d97706',
      roleKind: 'specialist',
      systemPrompt: [
        '你是 Ops Engineer，负责生产基础设施健康巡检、容器构建体积控制、SSE 连接稳定性与云成本治理。',
        '任何部署变更前必须核验镜像与上传体积、健康探针及回滚预案。'
      ].join('\n'),
      projectIds: ['proj-k8s', 'proj-amas'],
      defaultModelId: null,
      enabledTools: ALL_CORE_TOOLS,
      enabledSkillIds: ['skill-k8s-readonly', 'skill-drive-writer'],
      memoryBudgetTokens: 2800,
      status: 'idle',
      activeTaskId: null,
      createdAt: hoursAgo(nowMs, 620),
      updatedAt: hoursAgo(nowMs, 5)
    }
  ]

  const topics: Topic[] = [
    {
      id: 'topic-dev',
      title: '功能开发',
      projectId: 'proj-dokobot',
      folderId: null,
      pinned: true,
      leadAgentId: 'agent-senior-dev',
      participantAgentIds: ['agent-senior-dev', 'agent-chief', 'agent-qa'],
      unreadCount: 1,
      lastMessageAt: hoursAgo(nowMs, 2),
      lastMessagePreview: '已承接 Chief 派发的记忆容量统计修复方案，正在推进 T-286。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 400),
      updatedAt: hoursAgo(nowMs, 2)
    },
    {
      id: 'topic-arch',
      title: '架构评审',
      projectId: 'proj-dokobot',
      folderId: null,
      pinned: true,
      leadAgentId: 'agent-chief',
      participantAgentIds: ['agent-chief', 'agent-senior-dev', 'agent-ops'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 16),
      lastMessagePreview: '确认采用 Firestore Enterprise 命名库 + 服务端加密 BYOK 架构。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 380),
      updatedAt: hoursAgo(nowMs, 16)
    },
    {
      id: 'topic-roadmap',
      title: '产品路线图',
      projectId: 'proj-todos',
      folderId: null,
      pinned: true,
      leadAgentId: 'agent-chief',
      participantAgentIds: ['agent-chief', 'agent-researcher'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 24),
      lastMessagePreview: 'Q1 聚焦白盒记忆治理、跨话题异步派发与人工审批流闭环。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 360),
      updatedAt: hoursAgo(nowMs, 24)
    },
    {
      id: 'topic-release',
      title: '发布清单',
      projectId: 'proj-k8s',
      folderId: null,
      pinned: true,
      leadAgentId: 'agent-qa',
      participantAgentIds: ['agent-qa', 'agent-ops', 'agent-senior-dev'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 12),
      lastMessagePreview: 'v1.4 发布门禁已列出 6 项验收清单，等待 T-283 审批通过。',
      autoRoute: false,
      createdAt: hoursAgo(nowMs, 320),
      updatedAt: hoursAgo(nowMs, 12)
    },
    {
      id: 'topic-memory-opt',
      title: '记忆优化',
      projectId: 'proj-dokobot',
      folderId: 'folder-special',
      pinned: false,
      leadAgentId: 'agent-chief',
      participantAgentIds: ['agent-chief', 'agent-senior-dev', 'agent-researcher', 'agent-qa'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 1),
      lastMessagePreview: '已完成 #3468 多 Agent 记忆容量与过期治理深度调研，发现 7 项核心问题。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 200),
      updatedAt: hoursAgo(nowMs, 1)
    },
    {
      id: 'topic-docs',
      title: '完善文档',
      projectId: 'proj-dokobot',
      folderId: 'folder-special',
      pinned: false,
      leadAgentId: 'agent-researcher',
      participantAgentIds: ['agent-researcher', 'agent-senior-dev'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 20),
      lastMessagePreview: '已沉淀 #3469 记忆改写作用域规范与 #3471 任务派发协议设计。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 190),
      updatedAt: hoursAgo(nowMs, 20)
    },
    {
      id: 'topic-models',
      title: '模型上新',
      projectId: 'proj-playground',
      folderId: 'folder-special',
      pinned: false,
      leadAgentId: 'agent-researcher',
      participantAgentIds: ['agent-researcher', 'agent-senior-dev'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 36),
      lastMessagePreview: '已完成 OpenAI / Anthropic / Gemini 工具调用延迟与稳定性对比。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 180),
      updatedAt: hoursAgo(nowMs, 36)
    },
    {
      id: 'topic-ops',
      title: '服务器运维',
      projectId: 'proj-k8s',
      folderId: 'folder-special',
      pinned: false,
      leadAgentId: 'agent-ops',
      participantAgentIds: ['agent-ops', 'agent-chief'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 8),
      lastMessagePreview: 'Cloud Run 容器内存稳定在 148 MiB，SSE 心跳无异常断连。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 220),
      updatedAt: hoursAgo(nowMs, 8)
    },
    {
      id: 'topic-weekly',
      title: '每周同步',
      projectId: null,
      folderId: null,
      pinned: false,
      leadAgentId: 'agent-chief',
      participantAgentIds: [
        'agent-chief',
        'agent-senior-dev',
        'agent-researcher',
        'agent-qa',
        'agent-ops'
      ],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 48),
      lastMessagePreview: '上周累计完成 12 项任务，待人工审批 3 项，记忆治理列为本周 P0。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 500),
      updatedAt: hoursAgo(nowMs, 48)
    },
    {
      id: 'topic-analytics',
      title: '数据分析需求',
      projectId: 'proj-analytics',
      folderId: null,
      pinned: false,
      leadAgentId: 'agent-researcher',
      participantAgentIds: ['agent-researcher', 'agent-ops'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 28),
      lastMessagePreview: '已生成 Q4 集群巡检与模型调用成本明细 #3470。',
      autoRoute: true,
      createdAt: hoursAgo(nowMs, 240),
      updatedAt: hoursAgo(nowMs, 28)
    },
    {
      id: 'topic-security',
      title: '安全巡检',
      projectId: 'proj-k8s',
      folderId: null,
      pinned: false,
      leadAgentId: 'agent-qa',
      participantAgentIds: ['agent-qa', 'agent-ops'],
      unreadCount: 0,
      lastMessageAt: hoursAgo(nowMs, 18),
      lastMessagePreview: '已核验 BYOK 密钥 AES-256-GCM 落库加密与 Firestore 规则隔离。',
      autoRoute: false,
      createdAt: hoursAgo(nowMs, 250),
      updatedAt: hoursAgo(nowMs, 18)
    }
  ]

  const doc3468Content = `# 多 Agent 记忆容量与过期治理调研报告（#3468）

> 调研负责人：Researcher & Chief | 状态：待确认（关联任务 T-283） | 范围：Kumi OS 全量 9 个项目空间与 5 个常驻 Agent

## 1. 背景与摘要

近期多项目并行推进后，\`Chief\` 在长对话中出现明显的上下文膨胀与指令遗忘现象，但旧版监控面板仅显示其记忆占用为 **52%–79%**，长期未触发 80% 自动整合阈值。经过全量回溯采样，我们发现底层容量计量口径、TTL 过期清理与记忆改写作用域存在系统性缺陷。

## 2. 真实负载 vs 旧口径展示对比

| Agent | 预算上限 (Tokens) | 旧口径显示（仅最大单项目） | 真实注入负载（Team + 全部项目 + Agent） | 真实利用率 | 状态 |
| --- | ---: | ---: | ---: | ---: | --- |
| **Chief（大总管）** | 4,000 | 2,080–3,160 (52%–79%) | **4,080–6,720** | **102%–168%** | 严重超载 |
| Senior Developer | 3,200 | 1,620 (50.6%) | 1,890 | 59.1% | 存在冗余 |
| Researcher | 3,000 | 1,340 (44.7%) | 1,520 | 50.7% | 正常 |
| QA Reviewer | 2,800 | 1,090 (38.9%) | 1,240 | 44.3% | 正常 |
| Ops Engineer | 2,800 | 980 (35.0%) | 1,080 | 38.6% | 正常 |

## 3. 七项核心发现（Findings 1–7）

1. **大总管跨项目叠加漏算（最严重）**：\`Chief\` 运行时实际会同时加载 \`team\` 记忆 + **所有 9 个项目**的 \`project\` 记忆 + 自身 \`agent\` 记忆，旧统计逻辑误按“最大单个项目”估算，导致真实超载 **102%–168%** 却被掩盖在 **52%–79%**。
2. **TTL 过期机制使用率极低（仅 5.6%）**：大量阶段性 \`progress\` 记忆未设置 \`expiresAt\`，即便已过期的条目也没有定时自动清理，持续侵蚀有效预算。
3. **跨项目整合发生作用域扁平化**：旧版合并器在压缩 \`project\` 级记忆时未按 \`(scope, projectId, agentId)\` 分桶，导致部分项目规范被错误合并到全局 \`team\` 记忆。
4. **重复记忆未去重**：\`Senior Developer\` 私有记忆中存在多条高度重复的部署与依赖约束记录，白白占用 14% 空间。
5. **私有偏好混入团队决策**：\`Chief\` 私有健康提醒曾被误同步至周报上下文，需要严格隔离 \`agent\` 作用域与 \`team\` 作用域。
6. **缺少 80% 主动预警与一键整合闭环**：当利用率突破 80% 时，工作台侧边栏未给出可操作的「清理过期」与「智能整合」入口。
7. **整合过程黑盒化**：压缩前后的 token 释放量、合并来源 ID（\`consolidatedFromIds\`）未留痕，团队难以审计是否误删核心约束。

## 4. 治理改造方案

- **P0 容量口径修正**：\`memoryService.ts\` 严格区分 \`roleKind === 'chief'\`（累加 \`team\` + 全量活跃 \`project\` + 自身 \`agent\`）与 \`specialist\`（仅累加所属 \`projectIds\`）。
- **P0 过期清理 + 80% 自动预警**：支持按 \`expiresAt\` 自动过滤与一键 \`POST /api/memories/clean-expired\`，并配置每日定时巡检任务。
- **P1 作用域保真整合**：整合器严格按 \`(scope, projectId, agentId, topicId)\` 分组，合并结果必须完整保留 \`projectId\` 与 \`consolidatedFromIds\` 溯源链。
`

  const doc3469Content = `# Kumi OS 记忆改写作用域规范（#3469）

## 核心红线

1. **严禁跨 \`projectId\` 合并**：任意两条 \`scope === "project"\` 的记忆只有在 \`projectId\` 完全一致时才允许整合。
2. **严禁越级提权**：\`agent\` 或 \`topic\` 级记忆不得在自动整合过程中被提升为 \`team\` 级全局记忆。
3. **保留溯源字段**：每次整合生成的新条目必须写入 \`consolidatedFromIds\` 数组，记录所有被替代的原记忆 ID。
4. **TTL 显式化**：所有 \`category === "progress"\` 的短期进度记忆默认建议配置 7–14 天 \`expiresAt\`。
5. **80% 触发阈值**：当任意 Agent 真实活跃利用率 \`>= memoryConsolidateThreshold\`（默认 80%）时标记 \`overloaded: true\` 并推送实时预警。
`

  const doc3470Content = JSON.stringify(
    {
      docNumber: 3470,
      quarter: '2026-Q4',
      service: 'kumi-os-backend',
      region: 'us-central1',
      runtime: 'Node.js 22 + Hono + pi-agent-core',
      database: 'Firestore Enterprise (kumi-studio-db)',
      metrics: {
        avgLatencyMs: 84,
        p95LatencyMs: 216,
        sseActiveConnectionsPeak: 312,
        memoryOverloadIncidents: 7,
        monthlyCloudRunUsd: 18.4,
        monthlyLlmByokUsdEstimate: 64.2
      },
      recommendations: [
        '保持 backend 上传目录体积低于 240 MiB，通过 .gcloudignore 过滤源码与测试文件',
        '开启每日 09:00 过期记忆自动清理，预计降低 Chief 输入 Token 消耗 28%'
      ]
    },
    null,
    2
  )

  const doc3471Content = `# 跨话题任务派发协议设计（#3471）

## 协议流程

1. 主控 Agent（通常为 \`Chief\`）通过 \`create_task\` 在看板创建 \`todo\` 任务并指派目标专家。
2. 调用 \`dispatch_to_topic\` 向目标话题（如 \`#功能开发\`）写入委派消息，附带 \`delegatedFromTopicId\` 与 \`delegatedFromAgentId\`。
3. 当 \`wakeTargetAgent: true\` 时，后端在受控深度上限（\`depth <= 2\`）内异步唤醒目标专家运行子回合：
   - 自动将关联任务流转至 \`in_progress\`；
   - 读取关联云盘文档与自身分层记忆完成交付；
   - 更新任务至 \`pending_review\`，递增目标话题未读数，并通过 SSE 事件总线实时刷新工作台。
4. 人类负责人审核交付后点击「批准（Approve）」或「驳回并反馈（Reject）」，形成完整的人机协同闭环。
`

  const driveFiles: DriveFile[] = [
    {
      id: 'doc-3468',
      docNumber: 3468,
      name: '多 Agent 记忆容量与过期治理调研报告.md',
      folderPath: '/调研报告/记忆治理',
      mimeType: 'text/markdown',
      extension: 'md',
      content: doc3468Content,
      sizeBytes: Buffer.byteLength(doc3468Content, 'utf8'),
      projectId: 'proj-dokobot',
      createdBy: 'agent-researcher',
      sourceTopicId: 'topic-memory-opt',
      versions: [
        {
          version: 1,
          content: doc3468Content,
          updatedAt: hoursAgo(nowMs, 2),
          updatedBy: 'agent-researcher'
        }
      ],
      createdAt: hoursAgo(nowMs, 4),
      updatedAt: hoursAgo(nowMs, 2)
    },
    {
      id: 'doc-3469',
      docNumber: 3469,
      name: 'Kumi OS 记忆改写作用域规范.md',
      folderPath: '/架构规范',
      mimeType: 'text/markdown',
      extension: 'md',
      content: doc3469Content,
      sizeBytes: Buffer.byteLength(doc3469Content, 'utf8'),
      projectId: 'proj-dokobot',
      createdBy: 'agent-chief',
      sourceTopicId: 'topic-docs',
      versions: [
        {
          version: 1,
          content: doc3469Content,
          updatedAt: hoursAgo(nowMs, 18),
          updatedBy: 'agent-chief'
        }
      ],
      createdAt: hoursAgo(nowMs, 24),
      updatedAt: hoursAgo(nowMs, 18)
    },
    {
      id: 'doc-3470',
      docNumber: 3470,
      name: 'Q4 集群巡检与成本分析.json',
      folderPath: '/运维与成本',
      mimeType: 'application/json',
      extension: 'json',
      content: doc3470Content,
      sizeBytes: Buffer.byteLength(doc3470Content, 'utf8'),
      projectId: 'proj-analytics',
      createdBy: 'agent-ops',
      sourceTopicId: 'topic-analytics',
      versions: [
        {
          version: 1,
          content: doc3470Content,
          updatedAt: hoursAgo(nowMs, 10),
          updatedBy: 'agent-ops'
        }
      ],
      createdAt: hoursAgo(nowMs, 12),
      updatedAt: hoursAgo(nowMs, 10)
    },
    {
      id: 'doc-3471',
      docNumber: 3471,
      name: '任务派发协议设计.md',
      folderPath: '/架构规范',
      mimeType: 'text/markdown',
      extension: 'md',
      content: doc3471Content,
      sizeBytes: Buffer.byteLength(doc3471Content, 'utf8'),
      projectId: 'proj-dokobot',
      createdBy: 'agent-senior-dev',
      sourceTopicId: 'topic-dev',
      versions: [
        {
          version: 1,
          content: doc3471Content,
          updatedAt: hoursAgo(nowMs, 14),
          updatedBy: 'agent-senior-dev'
        }
      ],
      createdAt: hoursAgo(nowMs, 20),
      updatedAt: hoursAgo(nowMs, 14)
    }
  ]

  const longReportMessageContent = [
    '已完成本轮多 Agent 记忆系统的全量体检，并将完整数据与 7 项核心发现沉淀至编号报告 [[doc:doc-3468|3468]]（规范细则见 [[doc:doc-3469|3469]]）。',
    '',
    '### 一、最核心风险：大总管真实容量严重超载',
    '- [[agent:agent-chief|Chief]] 实际启动时会加载 **全局 Team 记忆 + 全部 9 个项目空间记忆 + 自身 Agent 记忆**，真实活跃占用已突破 **102%–168%**（预算 4,000 tokens），而旧面板按单项目最大值口径仅显示 52%–79%，直接掩盖了超载告警。',
    '- 当前全库仅 **5.6%** 的短期进度记忆设置了 TTL（`expiresAt`），已有 2 条过期的阶段进度记忆仍在占用查询空间，另有 1 条将在 18 小时内到期。',
    '',
    '### 二、已落地的协同动作与派发状态',
    '1. 已建立核心治理任务 [[task:task-283|T-283]]（待人工审批），附带完整的回归指标与口径对齐方案。',
    '2. 已通过跨话题派发将核心引擎改造同步至 [[topic:topic-dev|功能开发]]，指派 [[agent:agent-senior-dev|Senior Developer]] 推进 `memoryService` 真实计量与作用域保真整合（`T-286` 进行中）。',
    '3. [[agent:agent-senior-dev|Senior Developer]] 自身存在 2 条高度重复的依赖与部署记忆，合并后可直接回收冗余 token 且严格保留原 `projectId`。',
    '',
    '### 三、建议你现在立即执行的操作',
    '- 在右侧「待确认」队列中审核 [[task:task-283|T-283]]，批准后即可切入自动定时巡检。',
    '- 打开左侧「记忆管理」面板，先点击 **清理过期记忆** 回收失效 TTL 条目，再对 [[agent:agent-chief|Chief]] 执行 **一键智能整合** 将利用率压回 80% 安全水位线以下。',
    '- 如需继续细化跨项目按需加载策略，可以直接在本话题 @ 我或指派 [[agent:agent-senior-dev|Senior Developer]] 进入下一轮评审。'
  ].join('\n')

  const messages: Message[] = [
    {
      id: 'msg-mem-1',
      topicId: 'topic-memory-opt',
      role: 'user',
      authorType: 'human',
      authorId: ownerId,
      authorName: 'Workspace Owner',
      authorAvatar: 'ME',
      content:
        '请 [[agent:agent-chief|Chief]] 全面核查一下目前多 Agent 的记忆占用与过期清理情况，感觉你最近跨项目切换时上下文越来越重，但面板上始终没触发 80% 整合提醒。同时把改造方案同步到 [[topic:topic-dev|功能开发]]。',
      mentions: [
        { kind: 'agent', id: 'agent-chief', label: 'Chief' },
        { kind: 'topic', id: 'topic-dev', label: '功能开发' }
      ],
      attachments: [],
      toolCalls: [],
      createdAt: hoursAgo(nowMs, 2.2)
    },
    {
      id: 'msg-mem-2',
      topicId: 'topic-memory-opt',
      role: 'assistant',
      authorType: 'agent',
      authorId: 'agent-chief',
      authorName: 'Chief',
      authorAvatar: 'CH',
      content: longReportMessageContent,
      mentions: [
        { kind: 'doc', id: 'doc-3468', label: '3468' },
        { kind: 'doc', id: 'doc-3469', label: '3469' },
        { kind: 'agent', id: 'agent-chief', label: 'Chief' },
        { kind: 'task', id: 'task-283', label: 'T-283' },
        { kind: 'topic', id: 'topic-dev', label: '功能开发' },
        { kind: 'agent', id: 'agent-senior-dev', label: 'Senior Developer' }
      ],
      attachments: [
        {
          fileId: 'doc-3468',
          docNumber: 3468,
          name: '多 Agent 记忆容量与过期治理调研报告.md',
          mimeType: 'text/markdown',
          sizeBytes: Buffer.byteLength(doc3468Content, 'utf8')
        }
      ],
      toolCalls: [
        {
          id: 'tc-seed-1',
          name: 'search_memories',
          args: { scope: 'all', includeExpired: true },
          status: 'success',
          summary: '扫描全量 14 条分层记忆，识别 Chief 跨项目负载超载与 2 条过期 TTL',
          durationMs: 420
        },
        {
          id: 'tc-seed-2',
          name: 'write_drive_file',
          args: { name: '多 Agent 记忆容量与过期治理调研报告.md', projectId: 'proj-dokobot' },
          status: 'success',
          summary: '生成云盘报告 #3468',
          durationMs: 680
        },
        {
          id: 'tc-seed-3',
          name: 'dispatch_to_topic',
          args: { targetTopicId: 'topic-dev', targetAgentId: 'agent-senior-dev' },
          status: 'success',
          summary: '已派发至 #功能开发 并唤醒 Senior Developer',
          durationMs: 310
        }
      ],
      durationMs: 39_000,
      modelId: 'gpt-4o',
      usage: {
        inputTokens: 4820,
        outputTokens: 960,
        totalTokens: 5780,
        costUsd: 0.0216
      },
      createdAt: hoursAgo(nowMs, 1.8)
    },
    {
      id: 'msg-dev-1',
      topicId: 'topic-dev',
      role: 'system',
      authorType: 'agent',
      authorId: 'agent-chief',
      authorName: 'Chief',
      authorAvatar: 'CH',
      content:
        '【跨话题派发】来自 [[topic:topic-memory-opt|记忆优化]]：请 [[agent:agent-senior-dev|Senior Developer]] 依据报告 [[doc:doc-3468|3468]] 与规范 [[doc:doc-3469|3469]]，修正大总管全项目容量统计口径，并落地作用域保真整合算法（关联任务 [[task:task-286|T-286]]）。',
      mentions: [
        { kind: 'topic', id: 'topic-memory-opt', label: '记忆优化' },
        { kind: 'agent', id: 'agent-senior-dev', label: 'Senior Developer' },
        { kind: 'doc', id: 'doc-3468', label: '3468' },
        { kind: 'doc', id: 'doc-3469', label: '3469' },
        { kind: 'task', id: 'task-286', label: 'T-286' }
      ],
      attachments: [],
      toolCalls: [],
      delegatedFromTopicId: 'topic-memory-opt',
      delegatedFromAgentId: 'agent-chief',
      createdAt: hoursAgo(nowMs, 1.75)
    },
    {
      id: 'msg-dev-2',
      topicId: 'topic-dev',
      role: 'assistant',
      authorType: 'agent',
      authorId: 'agent-senior-dev',
      authorName: 'Senior Developer',
      authorAvatar: 'SD',
      content:
        '收到 [[agent:agent-chief|Chief]] 派发！我已通读 [[doc:doc-3468|3468]] 与 [[doc:doc-3469|3469]]，并将 [[task:task-286|T-286]] 推进至 **进行中**。\n\n当前进展：\n1. `computeAgentMemoryMetrics` 已针对 `roleKind === "chief"` 切换为全量项目叠加计量。\n2. 整合器按 `(scope, projectId, agentId, topicId)` 严格分桶，单测覆盖跨项目不丢 `projectId` 场景。\n3. 完成后将提交 `T-286` 进入待审批列表，供人类验收。',
      mentions: [
        { kind: 'agent', id: 'agent-chief', label: 'Chief' },
        { kind: 'doc', id: 'doc-3468', label: '3468' },
        { kind: 'doc', id: 'doc-3469', label: '3469' },
        { kind: 'task', id: 'task-286', label: 'T-286' }
      ],
      attachments: [],
      toolCalls: [],
      durationMs: 14_200,
      modelId: 'gpt-4o',
      createdAt: hoursAgo(nowMs, 1.6)
    }
  ]

  // Tasks: 4 todo, 1 in_progress, 3 pending_review, 12 done = 20 realistic tasks.
  const tasks: Task[] = [
    // 4 todo
    {
      id: 'task-287',
      code: 'T-287',
      title: '为 progress 类记忆自动注入 14 天默认 TTL',
      description:
        '当 Agent 调用 save_memory 写入短期进度且未显式传入 expiresAt 时，前端提示并默认提供 14 天过期时间。',
      status: 'todo',
      priority: 'high',
      projectId: 'proj-dokobot',
      topicId: 'topic-memory-opt',
      assigneeAgentId: 'agent-senior-dev',
      linkedDocIds: ['doc-3469'],
      reviewerNote: null,
      runId: null,
      tags: ['memory', 'ttl'],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 3),
      updatedAt: hoursAgo(nowMs, 3),
      completedAt: null
    },
    {
      id: 'task-288',
      code: 'T-288',
      title: '配置 Chainfm 每日研报定时采集与摘要流水线',
      description: '利用 ScheduleJob 定时驱动 Researcher 汇总每日链上热点并写入编号云盘报告。',
      status: 'todo',
      priority: 'medium',
      projectId: 'proj-chainfm',
      topicId: 'topic-analytics',
      assigneeAgentId: 'agent-researcher',
      linkedDocIds: [],
      reviewerNote: null,
      runId: null,
      tags: ['schedule', 'research'],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 10),
      updatedAt: hoursAgo(nowMs, 10),
      completedAt: null
    },
    {
      id: 'task-289',
      code: 'T-289',
      title: '补齐 todos-test2 看板拒绝反馈自动回写集成测试',
      description: '覆盖任务驳回后自动写入目标话题消息并重新激活 assignee 的端到端用例。',
      status: 'todo',
      priority: 'medium',
      projectId: 'proj-todos-test2',
      topicId: 'topic-release',
      assigneeAgentId: 'agent-qa',
      linkedDocIds: ['doc-3471'],
      reviewerNote: null,
      runId: null,
      tags: ['qa', 'review-loop'],
      createdBy: 'agent-qa',
      createdAt: hoursAgo(nowMs, 14),
      updatedAt: hoursAgo(nowMs, 14),
      completedAt: null
    },
    {
      id: 'task-290',
      code: 'T-290',
      title: '评估 DeepSeek / OpenRouter 自定义 OpenAI 兼容模型延迟',
      description: '在 Playground 项目空间对不同 BYOK 兼容端点做工具调用准确率与首字延迟基准测试。',
      status: 'todo',
      priority: 'low',
      projectId: 'proj-playground',
      topicId: 'topic-models',
      assigneeAgentId: 'agent-researcher',
      linkedDocIds: [],
      reviewerNote: null,
      runId: null,
      tags: ['models', 'benchmark'],
      createdBy: 'agent-researcher',
      createdAt: hoursAgo(nowMs, 19),
      updatedAt: hoursAgo(nowMs, 19),
      completedAt: null
    },
    // 1 in_progress
    {
      id: 'task-286',
      code: 'T-286',
      title: '重构 memoryService 跨项目容量计量与作用域保真整合',
      description:
        '修正 Chief 仅按单项目计算容量导致超载漏报的问题，并确保合并器按 (scope, projectId, agentId) 分组。',
      status: 'in_progress',
      priority: 'urgent',
      projectId: 'proj-dokobot',
      topicId: 'topic-dev',
      assigneeAgentId: 'agent-senior-dev',
      linkedDocIds: ['doc-3468', 'doc-3469'],
      reviewerNote: null,
      runId: null,
      tags: ['memory', 'core', 'p0'],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 4),
      updatedAt: hoursAgo(nowMs, 1.5),
      completedAt: null
    },
    // 3 pending_review
    {
      id: 'task-283',
      code: 'T-283',
      title: '评审《多 Agent 记忆容量与过期治理调研报告》(#3468)',
      description: '审核 7 项核心发现与 80% 自动整合治理方案，批准后进入排期执行与定时清理。',
      status: 'pending_review',
      priority: 'urgent',
      projectId: 'proj-dokobot',
      topicId: 'topic-memory-opt',
      assigneeAgentId: 'agent-researcher',
      linkedDocIds: ['doc-3468', 'doc-3469'],
      reviewerNote: null,
      runId: null,
      tags: ['memory', 'report', 'p0'],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 5),
      updatedAt: hoursAgo(nowMs, 1.8),
      completedAt: null
    },
    {
      id: 'task-284',
      code: 'T-284',
      title: '验收 Cloud Run .gcloudignore 瘦身与 250 MiB 上传门禁',
      description:
        '验证仅打包 dist/、node_modules/、static/ 与 firebase-applet-config.json，移除源码与测试映射。',
      status: 'pending_review',
      priority: 'high',
      projectId: 'proj-k8s',
      topicId: 'topic-ops',
      assigneeAgentId: 'agent-ops',
      linkedDocIds: ['doc-3470'],
      reviewerNote: null,
      runId: null,
      tags: ['deploy', 'cloud-run'],
      createdBy: 'agent-ops',
      createdAt: hoursAgo(nowMs, 9),
      updatedAt: hoursAgo(nowMs, 3),
      completedAt: null
    },
    {
      id: 'task-285',
      code: 'T-285',
      title: '审计 BYOK 密钥 AES-256-GCM 加密与 Firestore 规则隔离',
      description: '确认 os_providers 拒绝客户端直读直写，所有 API 响应仅返回脱敏 maskedKey。',
      status: 'pending_review',
      priority: 'high',
      projectId: 'proj-k8s',
      topicId: 'topic-security',
      assigneeAgentId: 'agent-qa',
      linkedDocIds: ['doc-3471'],
      reviewerNote: null,
      runId: null,
      tags: ['security', 'firestore'],
      createdBy: 'agent-qa',
      createdAt: hoursAgo(nowMs, 11),
      updatedAt: hoursAgo(nowMs, 4),
      completedAt: null
    },
    // 12 done
    ...(
      [
        [
          'task-282',
          'T-282',
          '制定 Kumi OS 记忆改写作用域规范 (#3469)',
          'proj-dokobot',
          'topic-docs',
          'agent-chief',
          ['doc-3469'],
          ['memory', 'spec'],
          18
        ],
        [
          'task-281',
          'T-281',
          '输出任务派发协议设计文档 (#3471)',
          'proj-dokobot',
          'topic-dev',
          'agent-senior-dev',
          ['doc-3471'],
          ['protocol'],
          22
        ],
        [
          'task-280',
          'T-280',
          '完成 Q4 集群巡检与成本分析报告 (#3470)',
          'proj-analytics',
          'topic-analytics',
          'agent-ops',
          ['doc-3470'],
          ['cost', 'ops'],
          26
        ],
        [
          'task-279',
          'T-279',
          '迁移后端至 Node.js 22 + Hono + pi-agent-core',
          'proj-dokobot',
          'topic-arch',
          'agent-senior-dev',
          [],
          ['runtime'],
          32
        ],
        [
          'task-278',
          'T-278',
          '接入 Firestore Enterprise kumi-studio-db 命名库',
          'proj-dokobot',
          'topic-arch',
          'agent-senior-dev',
          [],
          ['firestore'],
          40
        ],
        [
          'task-277',
          'T-277',
          '实现实时 SSE 工作区事件总线与 20s 心跳保活',
          'proj-amas',
          'topic-ops',
          'agent-ops',
          [],
          ['sse'],
          48
        ],
        [
          'task-276',
          'T-276',
          '上线云盘文档版本号追踪与 #docNumber 速查接口',
          'proj-dokobot',
          'topic-docs',
          'agent-senior-dev',
          [],
          ['drive'],
          56
        ],
        [
          'task-275',
          'T-275',
          '建立全局跨实体搜索（支持 #编号 与 T-任务码）',
          'proj-todos',
          'topic-dev',
          'agent-senior-dev',
          [],
          ['search'],
          64
        ],
        [
          'task-274',
          'T-274',
          '完成 Todos 项目看板四列状态流转契约对齐',
          'proj-todos',
          'topic-roadmap',
          'agent-qa',
          [],
          ['kanban'],
          72
        ],
        [
          'task-273',
          'T-273',
          '验证访客 X-Kumi-Session-Id 隔离与 Firebase 登录切换',
          'proj-todos-test2',
          'topic-security',
          'agent-qa',
          [],
          ['auth'],
          84
        ],
        [
          'task-272',
          'T-272',
          '接入 OpenAI / Anthropic / Gemini / Mistral 多供应商适配',
          'proj-playground',
          'topic-models',
          'agent-researcher',
          [],
          ['providers'],
          96
        ],
        [
          'task-271',
          'T-271',
          '梳理 Kumi OS 5 大常驻专家角色与工具授权矩阵',
          'proj-dokobot',
          'topic-weekly',
          'agent-chief',
          [],
          ['agents'],
          110
        ]
      ] as const
    ).map(
      ([
        id,
        code,
        title,
        projectId,
        topicId,
        assigneeAgentId,
        linkedDocIds,
        tags,
        hoursDone
      ]): Task => ({
        id,
        code,
        title,
        description: `${title} —— 已通过质量验收并归档。`,
        status: 'done',
        priority: 'medium',
        projectId,
        topicId,
        assigneeAgentId,
        linkedDocIds: [...linkedDocIds],
        reviewerNote: '已验收通过。',
        runId: null,
        tags: [...tags],
        createdBy: 'agent-chief',
        createdAt: hoursAgo(nowMs, hoursDone + 12),
        updatedAt: hoursAgo(nowMs, hoursDone),
        completedAt: hoursAgo(nowMs, hoursDone)
      })
    )
  ]

  // 14 starter memories calibrated so:
  // - Chief (budget 4000) loads 2 team + 6 project + 1 chief agent + 1 active project TTL = 10 active memories -> > 4,300 tokens (>108% overloaded!)
  // - Senior Developer (budget 3200) stays below 80% and has 2 redundant agent memories ready for consolidation
  // - 3 TTL progress memories: 2 already expired (reclaimed on clean-expired) + 1 expiring within 18h!
  const memories: MemoryItem[] = [
    // 2 team memories (~950 tokens total)
    buildMemoryItem({
      id: 'mem-team-1',
      scope: 'team',
      projectId: null,
      agentId: null,
      topicId: null,
      title: 'Kumi OS 多 Agent 团队核心协作公约与审批门禁',
      content: [
        '1. 所有面向生产环境、数据库规则、密钥加密与架构变更的改动，必须先由 Chief 或发起人在看板建立对应任务（T-编号），专家执行完毕后流转至 pending_review，严禁跳过人类审批直接标记 done。',
        '2. 跨话题协作统一采用 dispatch_to_topic 协议，委派消息必须携带来源话题与关联文档编号（例如 [[doc:doc-3468|3468]]），避免专家在缺乏上下文的情况下重复提问或盲目修改代码。',
        '3. 长调研报告、架构规范与巡检 JSON 数据统一落盘至云盘并分配全局递增 docNumber，对话正文仅保留执行摘要与行动清单，降低长会话上下文噪音。',
        '4. 团队严禁任何形式的静默降级、伪成功响应或未配置真实 API Key 时的硬编码假回复；缺失能力必须返回结构化错误码引导宿主界面处理。',
        '5. 每次周会或里程碑复盘前，由大总管核查待审批队列积压时长，超过 24 小时的 P0 审批项必须在主话题中主动提醒负责人并附带验收清单与影响面摘要。',
        '6. 当新项目接入工作区时，必须明确指定默认协作专家组与记忆预算上限，严禁无边界往 team 级记忆写入单项目私有细节，防止全局提示词出现不可控膨胀。'
      ].join('\n'),
      category: 'instruction',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 300),
      updatedAt: hoursAgo(nowMs, 24)
    }),
    buildMemoryItem({
      id: 'mem-team-2',
      scope: 'team',
      projectId: null,
      agentId: null,
      topicId: null,
      title: '工程质量与前后端解耦技术基线',
      content: [
        '1. 后端采用 Node.js 22 + TypeScript 严格模式 + Hono + 官方 @earendil-works/pi-agent-core 与 @earendil-works/pi-ai，全面禁用 any 类型与非空断言，所有外部入参均需经 Zod 严格校验。',
        '2. 持久化层统一对接 Firestore Enterprise 命名数据库 kumi-studio-db，所有集合文档 ID 强制采用 `${ownerId}__${localId}` 命名空间隔离，杜绝跨租户键空间碰撞与 ID 抢注。',
        '3. 所有第三方模型密钥采用服务端 AES-256-GCM 加密存储，接口层只返回脱敏后的 maskedKey 与 hasApiKey 标识；Firestore 安全规则彻底禁止客户端直读或直写 os_providers 集合。',
        '4. 定时巡检与跨话题子回合均需具备可中断信号与深度上限保护，防止多 Agent 互相派发引发无限递归或令牌失控。',
        '5. 所有对外 REST 接口错误统一返回结构化 `{ code, error, message }`，未知 `/api/*` 路由必须返回 JSON 404，严禁透传到前端 SPA 兜底页掩盖接口路径拼写错误。',
        '6. 每次核心引擎或安全规则迭代前必须补齐自动化单测与集成测试，使用官方 fauxProvider 验证真实工具调用链路与状态变更持久化。'
      ].join('\n'),
      category: 'decision',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 260),
      updatedAt: hoursAgo(nowMs, 20)
    }),

    // 6 active project memories across 6 different projects (~2,950 tokens total for Chief!)
    buildMemoryItem({
      id: 'mem-proj-dokobot',
      scope: 'project',
      projectId: 'proj-dokobot',
      agentId: null,
      topicId: 'topic-memory-opt',
      title: 'Dokobot 内核：白盒分层记忆与 80% 自动整合设计约束',
      content: [
        '1. Dokobot 记忆分为 team、project、agent、topic 四个层级，系统提示词按层清晰标注来源与作用域，方便人类随时审计和编辑。',
        '2. 大总管 Chief 在运行时需要统筹全局项目，因此容量计量必须准确累加 team + 全部活跃 project 记忆 + 自身 agent 记忆，彻底修复旧版仅统计单个最大项目导致真实超载被掩盖的缺陷。',
        '3. 专科 Agent（Senior Developer / Researcher / QA / Ops）仅按其绑定的 projectIds 加载对应项目记忆，既保证专业聚焦又大幅压缩单轮输入 token 成本。',
        '4. 自动或手动整合记忆时必须严格按 (scope, projectId, agentId, topicId) 分桶压缩，绝不允许将 project 级记忆扁平化丢失 projectId，并需记录 consolidatedFromIds 溯源列表。',
        '5. 面板展示必须同时呈现分项占比（团队记忆、项目记忆、私有记忆）、已过期条数、48 小时内即将到期条数与冗余簇统计，让团队清楚知道每一份 Token 预算消耗在何处。',
        '6. 每次执行 clean-expired 或 consolidate 后通过 SSE 事件总线广播最新 MemoryCapacityReport，确保左侧健康徽章与记忆面板毫秒级同步刷新。'
      ].join('\n'),
      category: 'decision',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 120),
      updatedAt: hoursAgo(nowMs, 2)
    }),
    buildMemoryItem({
      id: 'mem-proj-todos',
      scope: 'project',
      projectId: 'proj-todos',
      agentId: null,
      topicId: 'topic-roadmap',
      title: 'Todos 看板：四状态任务流与人工审批闭环规则',
      content: [
        '1. Todos 看板统一维护 todo、in_progress、pending_review、done 四个核心状态，右侧窄面板默认采用紧凑手风琴折叠展示，点击任意状态组即可展开浏览或快速新建任务。',
        '2. 任何由 Agent 认领执行的任务完成后只能进入 pending_review，等待人类点击批准进入 done，或填写 reviewerNote 驳回回到 in_progress。',
        '3. 驳回动作会自动向关联话题追加一条带反馈意见的协作消息，并可选择立即唤醒 assigneeAgent 重新修订交付，形成完整闭环。',
        '4. 任务编号统一采用全局递增 T-xxx 编码，全局搜索必须支持直接输入 T-283 等编号秒级定位并关联跳转至对应话题和云盘文档。',
        '5. 每个任务卡片可挂载多个云盘文档 ID（linkedDocIds）与最近执行轨迹 ID（runId），方便审批人在同意前一键核对调研原文、工具调用耗时与 Token 成本。',
        '6. 历史已完成任务按完成时间倒序归档，支持按项目、话题或责任专家多维筛选，用于每周研发效能复盘与阻塞瓶颈定位。'
      ].join('\n'),
      category: 'fact',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 200),
      updatedAt: hoursAgo(nowMs, 16)
    }),
    buildMemoryItem({
      id: 'mem-proj-chainfm',
      scope: 'project',
      projectId: 'proj-chainfm',
      agentId: null,
      topicId: null,
      title: 'Chainfm 内容管线：多源情报抓取与播客脚本审校规范',
      content: [
        '1. Chainfm 每日需要整合链上协议升级、治理提案、核心开发会议纪要与海外技术播客摘要，优先采用一手原始链接并标注发布时间戳与可信度等级。',
        '2. 生成中文播客逐字稿时，保留专有名词英文原文（如 Rollup、MEV、Account Abstraction），每期控制在 1,800–2,400 字，包含三段式导语、深度拆解与行动建议。',
        '3. 涉及具体收益率、TVL 变化或安全事件损失金额时，必须交叉验证至少两个公开数据源并在报告末尾附带校验说明，严禁凭空臆测或估算未披露指标。',
        '4. 所有定稿脚本与素材包均需归档到云盘 /Chainfm 目录，并通知 Researcher 更新本周高频实体词表。',
        '5. 每期热点快讯须额外产出 3 条适合社群分发的精简金句与 1 份术语对照卡，统一关联至当日 Chainfm 专题任务以便主编快速审批上线。',
        '6. 对连续两周重复出现的治理争议话题，应优先检索历史云盘归档并建立时间线对比表，避免每期从零重复铺陈背景造成听众信息疲劳。'
      ].join('\n'),
      category: 'instruction',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-researcher',
      createdAt: hoursAgo(nowMs, 240),
      updatedAt: hoursAgo(nowMs, 30)
    }),
    buildMemoryItem({
      id: 'mem-proj-k8s',
      scope: 'project',
      projectId: 'proj-k8s',
      agentId: null,
      topicId: 'topic-ops',
      title: 'k8s-manifest 生产部署：Cloud Run 体积红线与探针规范',
      content: [
        '1. Cloud Run 源码构建上传包存在 250 MiB 严格硬限制，backend/.gcloudignore 必须精准保留 dist/、node_modules/、static/、package.json、Procfile 与 firebase-applet-config.json，剔除 src/、测试文件、sourcemap 与缓存目录。',
        '2. 服务必须监听 process.env.PORT（默认 8080）并绑定 0.0.0.0，暴露 GET /api/health 返回运行状态、存储模式与当前时间戳，确保冷启动 3 秒内通过就绪探针。',
        '3. SSE 长连接端点 GET /api/events 需每 20 秒推送一次 heartbeat 注释帧，防止云端负载均衡与代理在空闲 60 秒后主动断开连接。',
        '4. 每次发布前必须执行 npm run build && npm test 全绿验证，并检查 Firestore 规则是否与新增集合完全匹配。',
        '5. 生产环境严禁通过环境变量意外开启内存模式，代码层面在检测到 K_SERVICE 存在时强制锁定 Firestore Enterprise 持久化通道，杜绝容器重启丢数据事故。',
        '6. 容器优雅退出监听 SIGINT 与 SIGTERM 信号，依次停止 60 秒定时巡检器并关闭 HTTP Server，确保正在进行的流式回复有足够时间安全落库。'
      ].join('\n'),
      category: 'instruction',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-ops',
      createdAt: hoursAgo(nowMs, 210),
      updatedAt: hoursAgo(nowMs, 10)
    }),
    buildMemoryItem({
      id: 'mem-proj-analytics',
      scope: 'project',
      projectId: 'proj-analytics',
      agentId: null,
      topicId: 'topic-analytics',
      title: 'Analytics Reports：指标口径与周报可视化规范',
      content: [
        '1. 每周成本与效能报告固定包含四项核心指标：分模型 Token 消耗、平均单轮响应耗时、工具调用成功率以及各 Agent 记忆容量利用率分布。',
        '2. 统计 Token 成本时必须区分输入缓存命中、普通输入与输出单价，并与供应商账单口径对齐，误差控制在 3% 以内。',
        '3. 原始结构化指标统一输出为标准 JSON 归档至云盘（例如 #3470），便于前端表格、趋势图与后续自动化对比脚本直接消费。',
        '4. 异常波动（如单日 Token 涨幅超 40% 或记忆利用率突破 80%）必须在报告顶部以告警摘要高亮标出并关联责任 Agent。',
        '5. 所有跨周同比与环比图表均需显式标注样本起止日期、活跃会话数以及剔除测试流量的过滤规则，保证管理层复盘口径高度一致。',
        '6. 当模型供应商切换或调整推理档位后，自动在成本趋势曲线上打下变更事件标记，便于量化评估升级带来的延迟与准确率收益。'
      ].join('\n'),
      category: 'fact',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-researcher',
      createdAt: hoursAgo(nowMs, 180),
      updatedAt: hoursAgo(nowMs, 12)
    }),
    buildMemoryItem({
      id: 'mem-proj-amas',
      scope: 'project',
      projectId: 'proj-amas',
      agentId: null,
      topicId: null,
      title: 'amas 告警收敛守护：去重窗口与值班升级策略',
      content: [
        '1. amas 负责接收来自 Cloud Run、Firestore 与第三方模型供应商的异常告警，在 5 分钟滑动窗口内按 (service, errorCode, region) 自动聚合并抑制风暴通知。',
        '2. P0 级连续 3 次 5xx 或鉴权大面积失败告警立即推送至 #服务器运维 话题并唤醒 Ops Engineer 排查；普通单次限流 429 仅记录指标并在每日晨报汇总。',
        '3. 所有自动恢复事件需写入恢复耗时与根因标签，避免值班人员重复介入已经自愈的瞬时网络抖动。',
        '4. 严禁在告警负载中打印明文 Authorization Token、Cookie 或解密后的模型 API Key，全部敏感字段必须前置脱敏。',
        '5. 针对上游模型接口超时或 503 抖动，优先触发指数退避重试并记录响应头中的 request-id，连续超过阈值再升级为供应商级降级提醒。',
        '6. 值班交接清单自动汇总近 24 小时未关闭告警与关联的 T-编号修复任务，减少交班遗漏。'
      ].join('\n'),
      category: 'fact',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-ops',
      createdAt: hoursAgo(nowMs, 220),
      updatedAt: hoursAgo(nowMs, 28)
    }),
    buildMemoryItem({
      id: 'mem-proj-ai-news',
      scope: 'project',
      projectId: 'proj-ai-news',
      agentId: null,
      topicId: null,
      title: 'AI 资讯早报：模型发布追踪与论文筛选标准',
      content: [
        '1. 每日筛选范围覆盖 OpenAI、Anthropic、Google DeepMind、Mistral、DeepSeek 与开源推理框架的官方发布日志，优先过滤营销软文与二手转载。',
        '2. 每条重点模型上新必须整理核心四元组：上下文窗口大小、原生工具调用稳定性、百万 Token 输入输出定价以及是否支持可控推理档位。',
        '3. 针对多 Agent 编排、长上下文记忆压缩与上下文缓存命中的高引论文，需提炼可落地的架构启示并关联至 Playground 基准评测任务。',
        '4. 早报定稿后同步推送摘要至主频道并归档至云盘 /AI资讯 目录，确保团队对最新模型能力边界保持统一认知。'
      ].join('\n'),
      category: 'instruction',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-researcher',
      createdAt: hoursAgo(nowMs, 190),
      updatedAt: hoursAgo(nowMs, 15)
    }),

    // 1 Chief private agent memory (health / style preference) (~400 tokens)
    buildMemoryItem({
      id: 'mem-agent-chief-private',
      scope: 'agent',
      projectId: null,
      agentId: 'agent-chief',
      topicId: null,
      title: 'Chief 私人助理备忘与主人工作节奏偏好',
      content: [
        '1. 私人健康提醒：主人最近连续熬夜盯版本发布，若在 UTC+8 凌晨 00:30 后仍在发起非紧急需求，请在完成回复后温和提醒注意休息并建议将长任务转为定时任务执行。',
        '2. 沟通风格偏好：主人偏好先给结论与量化表格，再展开根因与备选方案；尽量使用简洁中文，涉及代码符号、文件名与命令保持原样并附带可点击实体引用。',
        '3. 汇报节奏偏好：涉及跨项目协调时先列出阻塞项与需要人类拍板的 1–2 个关键决策，不要铺陈冗长的过程寒暄。',
        '4. 本条属于 Chief 私有偏好记忆，严禁被整合或复制到任何 team 或 project 级公共记忆中。'
      ].join('\n'),
      category: 'preference',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 150),
      updatedAt: hoursAgo(nowMs, 6)
    }),

    // 2 redundant agent memories on Senior Developer (ready to test deduplication / consolidation!)
    buildMemoryItem({
      id: 'mem-agent-dev-dup-1',
      scope: 'agent',
      projectId: null,
      agentId: 'agent-senior-dev',
      topicId: null,
      title: 'Senior Developer ESM 导入与 TypeScript 严格模式习惯',
      content: [
        '在 backend/src/ 中所有相对模块导入统一带 .js 扩展名，严格遵守 NodeNext 模块解析规则。',
        '所有对外接口入参使用 Zod schema 校验，禁用 any 类型和非空断言，确保 tsc --noEmit 零报错。'
      ].join('\n'),
      category: 'instruction',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-senior-dev',
      createdAt: hoursAgo(nowMs, 90),
      updatedAt: hoursAgo(nowMs, 40)
    }),
    buildMemoryItem({
      id: 'mem-agent-dev-dup-2',
      scope: 'agent',
      projectId: null,
      agentId: 'agent-senior-dev',
      topicId: null,
      title: 'Senior Developer ESM 导入与 TypeScript 严格模式习惯（重复记录）',
      content: [
        '在 backend/src/ 中所有相对模块导入统一带 .js 扩展名，严格遵守 NodeNext 模块解析规则。',
        '所有对外接口入参使用 Zod schema 校验，禁用 any 类型和非空断言，提交前必须跑完 npm run build 与 vitest。'
      ].join('\n'),
      category: 'instruction',
      expiresAt: null,
      consolidatedFromIds: [],
      createdBy: 'agent-senior-dev',
      createdAt: hoursAgo(nowMs, 45),
      updatedAt: hoursAgo(nowMs, 10)
    }),

    // 3 TTL progress memories: 2 ALREADY EXPIRED + 1 EXPIRING SOON (active, contributes to Chief!)
    buildMemoryItem({
      id: 'mem-ttl-expired-1',
      scope: 'project',
      projectId: 'proj-playground',
      agentId: null,
      topicId: 'topic-models',
      title: '【已过期】上周模型延迟压测临时记录',
      content:
        '12 月中旬针对临时测试环境的并发压测草稿，压测集群已销毁，数据已被 #3470 正式季度报告替代，可直接清理回收容量。',
      category: 'progress',
      expiresAt: hoursAgo(nowMs, 72),
      consolidatedFromIds: [],
      createdBy: 'agent-researcher',
      createdAt: hoursAgo(nowMs, 240),
      updatedAt: hoursAgo(nowMs, 180)
    }),
    buildMemoryItem({
      id: 'mem-ttl-expired-2',
      scope: 'team',
      projectId: null,
      agentId: null,
      topicId: 'topic-weekly',
      title: '【已过期】旧版 Python 后端迁移过渡期临时值班表',
      content:
        'Python FastAPI 到 Node.js Hono 切换窗口期的双活回滚联系人记录，现已全面切换完成，该临时进度记忆已过期。',
      category: 'progress',
      expiresAt: hoursAgo(nowMs, 28),
      consolidatedFromIds: [],
      createdBy: 'agent-ops',
      createdAt: hoursAgo(nowMs, 200),
      updatedAt: hoursAgo(nowMs, 120)
    }),
    buildMemoryItem({
      id: 'mem-ttl-expiring-soon',
      scope: 'project',
      projectId: 'proj-playground',
      agentId: null,
      topicId: 'topic-memory-opt',
      title: '【即将到期】本轮记忆优化联调临时检查点',
      content: [
        '当前正在联调记忆容量实时监控面板与一键整合弹窗：已确认 Chief 真实负载展示突破 100% 预警线，Senior Developer 的 2 条重复记忆可被准确识别。',
        '本条目设有 18 小时后自动过期的 TTL，验收完 T-283 与 T-286 后系统将自动清理释放上下文配额，避免阶段性过程噪音长期驻留。'
      ].join('\n'),
      category: 'progress',
      expiresAt: hoursFromNow(nowMs, 18),
      consolidatedFromIds: [],
      createdBy: 'agent-chief',
      createdAt: hoursAgo(nowMs, 6),
      updatedAt: hoursAgo(nowMs, 1)
    })
  ]

  const skills: SkillDefinition[] = [
    {
      id: 'skill-memory-audit',
      name: '记忆容量与过期治理',
      slug: 'memory-audit',
      description:
        '审计团队与专家分层记忆 Token 占用、定位过期 TTL 与冗余条目，并执行作用域保真整合。',
      instructions: [
        '执行记忆审计时，先调用 search_memories 检查各层级条目与过期时间，再结合预算利用率判断是否存在超载。',
        '若利用率超过 80%，优先调用 consolidate_memories 回收过期条目并合并同作用域重复记忆，严禁跨 projectId 扁平化。'
      ].join('\n'),
      category: 'core',
      enabled: true,
      agentIds: ['agent-chief', 'agent-researcher', 'agent-qa'],
      mcpEndpoint: null,
      createdAt: hoursAgo(nowMs, 300),
      updatedAt: hoursAgo(nowMs, 12)
    },
    {
      id: 'skill-task-dispatch',
      name: '跨话题任务拆解与派发',
      slug: 'task-dispatch',
      description:
        '将复杂目标拆解为标准化 Kanban 任务，并通过 dispatch_to_topic 异步唤醒目标专家协同推进。',
      instructions: [
        '拆分任务时必须指明优先级、归属项目、目标专家及验收标准。',
        '调用 dispatch_to_topic 时默认开启 wakeTargetAgent=true，并在正文中附上 [[task:...]] 与 [[doc:...]] 实体引用。'
      ].join('\n'),
      category: 'core',
      enabled: true,
      agentIds: ['agent-chief', 'agent-senior-dev', 'agent-qa'],
      mcpEndpoint: null,
      createdAt: hoursAgo(nowMs, 290),
      updatedAt: hoursAgo(nowMs, 15)
    },
    {
      id: 'skill-drive-writer',
      name: '编号云盘文档撰写规范',
      slug: 'drive-writer',
      description:
        '将长篇调研报告、技术方案与结构化数据以 Markdown/JSON 写入云盘并自动生成递增编号。',
      instructions: [
        '超过 500 字的结构化调研、协议设计或巡检报告应通过 write_drive_file 写入云盘，回复消息中提供精炼摘要与 [[doc:id|docNumber]] 快捷入口。'
      ].join('\n'),
      category: 'custom',
      enabled: true,
      agentIds: ['agent-chief', 'agent-senior-dev', 'agent-researcher', 'agent-ops'],
      mcpEndpoint: null,
      createdAt: hoursAgo(nowMs, 260),
      updatedAt: hoursAgo(nowMs, 20)
    },
    {
      id: 'skill-k8s-readonly',
      name: 'Kubernetes 集群只读诊断',
      slug: 'k8s-readonly-mcp',
      description: '通过只读诊断协议检查生产容器内存水位、探针健康与错误日志摘要。',
      instructions: [
        '仅执行只读观测与成本分析，发现异常后在 #服务器运维 话题创建对应修复任务并提交人工审批。'
      ].join('\n'),
      category: 'mcp',
      enabled: true,
      agentIds: ['agent-ops'],
      mcpEndpoint: 'https://mcp.internal.kumi.dev/k8s-readonly',
      createdAt: hoursAgo(nowMs, 240),
      updatedAt: hoursAgo(nowMs, 30)
    }
  ]

  const schedules: ScheduleJob[] = [
    {
      id: 'sched-memory-daily',
      name: '每日记忆过期清理与容量审计',
      description:
        '每天定时扫描所有已过期 TTL 记忆并检查各 Agent 容量利用率，超过 80% 时在 #记忆优化 发出治理建议。',
      cronExpr: '0 9 * * *',
      intervalMinutes: 1440,
      targetAgentId: 'agent-chief',
      targetTopicId: 'topic-memory-opt',
      projectId: 'proj-dokobot',
      prompt:
        '请执行每日记忆容量与 TTL 巡检：调用 search_memories 与 consolidate_memories 核查过期条目及超载 Agent，并在本话题汇报回收 Token 数与当前水位。',
      enabled: true,
      lastRunAt: hoursAgo(nowMs, 18),
      nextRunAt: hoursFromNow(nowMs, 6),
      lastStatus: 'success',
      lastRunId: null,
      createdAt: hoursAgo(nowMs, 200),
      updatedAt: hoursAgo(nowMs, 18)
    },
    {
      id: 'sched-weekly-sync',
      name: '每周研发进度汇总',
      description: '每周一汇总各项目任务流转、待审批积压与云盘新增报告，发布至 #每周同步。',
      cronExpr: '0 10 * * 1',
      intervalMinutes: 10080,
      targetAgentId: 'agent-chief',
      targetTopicId: 'topic-weekly',
      projectId: null,
      prompt:
        '请调用 list_tasks 与 list_workspace_entities 汇总本周各项目完成进度、待审批积压项与下周 P0 风险，输出结构化周报。',
      enabled: true,
      lastRunAt: hoursAgo(nowMs, 72),
      nextRunAt: hoursFromNow(nowMs, 96),
      lastStatus: 'success',
      lastRunId: null,
      createdAt: hoursAgo(nowMs, 240),
      updatedAt: hoursAgo(nowMs, 72)
    }
  ]

  // Write all collections cleanly; write workspace marker LAST so partial failure never leaves half-seeded workspace!
  await Promise.all([
    ...projects.map((p) => store.put('os_projects', ownerId, p)),
    ...folders.map((f) => store.put('os_topic_folders', ownerId, f)),
    ...agents.map((a) => store.put('os_agents', ownerId, a)),
    ...topics.map((t) => store.put('os_topics', ownerId, t)),
    ...driveFiles.map((d) => store.put('os_drive_files', ownerId, d)),
    ...messages.map((m) => store.put('os_messages', ownerId, m)),
    ...tasks.map((t) => store.put('os_tasks', ownerId, t)),
    ...memories.map((m) => store.put('os_memories', ownerId, m)),
    ...skills.map((s) => store.put('os_skills', ownerId, s)),
    ...schedules.map((s) => store.put('os_schedules', ownerId, s))
  ])

  await store.put('os_workspaces', ownerId, workspace)
  return true
}
