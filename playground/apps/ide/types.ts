// Shared Code Studio data contracts for workspace files, panel params, search hits, and execution results (playground-only).
import type { ViewerResource } from '@jeryfan/kumi/viewer'

export type IdeRailSection = 'explorer' | 'search' | 'run'
export type PreviewTargetMode = 'app' | 'active-html' | 'active-mmd' | 'active-csv'

export interface CodeWorkspaceFile {
  readonly id: string
  readonly path: string
  readonly name: string
  readonly folder: string
  readonly language: string
  readonly content: string
  readonly isEntry: boolean
  readonly updatedAt: string
  readonly binaryResource?: ViewerResource
}

export interface StoredCodeFileDoc {
  readonly id: string
  readonly ownerId?: string
  readonly path?: string
  readonly name?: string
  readonly folder?: string
  readonly language?: string
  readonly content?: string
  readonly isEntry?: boolean
  readonly updatedAt?: string
}

export interface BootstrapCodeResponse {
  readonly bootstrapped: boolean
  readonly files: readonly StoredCodeFileDoc[]
}

export interface BackendSearchHit {
  readonly fileId: string
  readonly path: string
  readonly line: number
  readonly col: number
  readonly matchLength: number
  readonly preview: string
}

export interface BackendRunDiagnostic {
  readonly line?: number
  readonly col?: number
  readonly severity?: string
  readonly message?: string
}

export interface BackendRunLog {
  readonly id?: string
  readonly timestamp?: string
  readonly level?: string
  readonly source?: string
  readonly message?: string
}

export interface BackendCodeRunResponse {
  readonly command: string
  readonly language: string
  readonly filePath: string
  readonly status: 'passed' | 'failed'
  readonly exitCode: number
  readonly durationMs: number
  readonly logs: readonly BackendRunLog[]
  readonly diagnostics: readonly BackendRunDiagnostic[]
}

export interface IdePaneParams {
  readonly kind: 'file' | 'preview' | 'extracted'
  readonly fileId?: string
  readonly extension?: string
  readonly extractedId?: string
}

export interface IdePanelMap {
  editor: IdePaneParams
}

export interface ExplorerNodeMeta {
  readonly kind: 'folder' | 'file'
  readonly folderPath: string
  readonly fileId?: string
}

export interface PendingJumpTarget {
  readonly fileId: string
  readonly line: number
  readonly col: number
  readonly length: number
  readonly nonce: number
}

export interface SandboxRunRequest {
  readonly token: string
  readonly fileId: string
  readonly filePath: string
  readonly srcDoc: string
}

export type PendingDeleteTarget =
  | {
      readonly kind: 'file'
      readonly fileId: string
      readonly label: string
    }
  | {
      readonly kind: 'folder'
      readonly folderPath: string
      readonly label: string
      readonly fileCount: number
    }
