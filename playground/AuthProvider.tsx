// Root Firebase Auth context and compact Account / Sign-in toolbar control with embedded-iframe fallback (playground-only).
import { onAuthStateChanged, type User } from 'firebase/auth'
import { ExternalLink, LogIn, LogOut } from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { auth, getStandaloneBrowserUrl, signInWithGoogle, signOutUser } from './firebase.js'

export interface WorkspaceAuthContextValue {
  readonly user: User | null
  readonly authReady: boolean
  readonly signInBusy: boolean
  readonly needsExternalBrowser: boolean
  readonly standaloneUrl: string
  readonly ensureSignedIn: () => Promise<User | null>
  readonly signOut: () => Promise<void>
}

const WorkspaceAuthContext = createContext<WorkspaceAuthContextValue>({
  user: null,
  authReady: false,
  signInBusy: false,
  needsExternalBrowser: false,
  standaloneUrl: '',
  ensureSignedIn: async () => null,
  signOut: async () => {}
})

export function WorkspaceAuthProvider({ children }: { readonly children: ReactNode }): ReactNode {
  const [user, setUser] = useState<User | null>(auth.currentUser)
  const [authReady, setAuthReady] = useState(false)
  const [signInBusy, setSignInBusy] = useState(false)
  const [needsExternalBrowser, setNeedsExternalBrowser] = useState(false)
  const [standaloneUrl, setStandaloneUrl] = useState(() =>
    typeof window !== 'undefined' ? getStandaloneBrowserUrl() : ''
  )

  useEffect(() => {
    let settled = false
    const fallbackTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true
        setAuthReady(true)
      }
    }, 1500)
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      settled = true
      window.clearTimeout(fallbackTimer)
      setUser(nextUser)
      setAuthReady(true)
      if (nextUser) {
        setNeedsExternalBrowser(false)
      }
    })
    return () => {
      window.clearTimeout(fallbackTimer)
      unsub()
    }
  }, [])

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser
    setSignInBusy(true)
    try {
      const result = await signInWithGoogle()
      setStandaloneUrl(result.standaloneUrl)
      setNeedsExternalBrowser(result.needsExternalBrowser)
      return result.user
    } finally {
      setSignInBusy(false)
    }
  }, [])

  const handleSignOut = useCallback(async () => {
    await signOutUser()
  }, [])

  const value = useMemo<WorkspaceAuthContextValue>(
    () => ({
      user,
      authReady,
      signInBusy,
      needsExternalBrowser,
      standaloneUrl,
      ensureSignedIn,
      signOut: handleSignOut
    }),
    [
      authReady,
      ensureSignedIn,
      handleSignOut,
      needsExternalBrowser,
      signInBusy,
      standaloneUrl,
      user
    ]
  )

  return <WorkspaceAuthContext value={value}>{children}</WorkspaceAuthContext>
}

export function useWorkspaceAuth(): WorkspaceAuthContextValue {
  return useContext(WorkspaceAuthContext)
}

export function AccountStatusButton({
  compact = false,
  size = 'sm',
  rounded = 'md',
  language = 'zh-CN'
}: {
  readonly compact?: boolean
  readonly size?: 'sm' | 'md'
  readonly rounded?: 'md' | 'full'
  readonly language?: 'zh-CN' | 'en-US'
}): ReactNode {
  const { user, signInBusy, needsExternalBrowser, standaloneUrl, ensureSignedIn, signOut } =
    useWorkspaceAuth()
  const isZh = language === 'zh-CN'

  const heightClass = size === 'md' ? 'h-8' : 'h-7'
  const iconBtnSizeClass = size === 'md' ? 'h-8 w-8' : 'h-7 w-7'
  const radiusClass = rounded === 'full' ? 'rounded-full' : 'rounded-kumi-md'
  const textClass = size === 'md' ? 'text-xs' : 'text-[11.5px]'

  if (needsExternalBrowser) {
    return (
      <a
        href={standaloneUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex ${heightClass} items-center gap-1.5 ${radiusClass} border border-kumi-ring/45 bg-kumi-ring/10 px-2.5 ${textClass} font-medium text-kumi-ring no-underline transition-colors hover:bg-kumi-ring/18`}
      >
        <ExternalLink size={12} aria-hidden="true" />
        <span className="hidden sm:inline">
          {isZh ? '在独立浏览器中打开以登录' : 'Open in Browser to Sign In'}
        </span>
        <span className="sm:hidden">{isZh ? '登录' : 'Sign In'}</span>
      </a>
    )
  }

  if (user) {
    const label = user.displayName || user.email || (isZh ? '已登录' : 'Signed in')
    const initials = label.slice(0, 1).toUpperCase()
    const signOutLabel = isZh ? '退出登录' : 'Sign out'
    return (
      <div className="inline-flex items-center gap-1">
        <span
          title={label}
          className={`inline-flex ${heightClass} items-center gap-1.5 ${radiusClass} border border-kumi-border bg-kumi-surface px-2 ${textClass} font-medium text-kumi-fg`}
        >
          <span className="inline-flex h-4.5 w-4.5 flex-shrink-0 items-center justify-center rounded-full bg-kumi-accent text-[10px] font-semibold text-kumi-accent-fg">
            {initials}
          </span>
          {!compact ? (
            <span className="hidden max-w-[96px] truncate sm:inline">{label}</span>
          ) : null}
        </span>
        <button
          type="button"
          onClick={() => {
            void signOut()
          }}
          title={signOutLabel}
          aria-label={signOutLabel}
          className={`inline-flex ${iconBtnSizeClass} items-center justify-center ${radiusClass} text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg`}
        >
          <LogOut size={13} aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      disabled={signInBusy}
      onClick={() => {
        void ensureSignedIn()
      }}
      title={isZh ? '登录 Google 账号以跨设备同步' : 'Sign in with Google to sync across devices'}
      className={`inline-flex ${heightClass} flex-shrink-0 items-center gap-1.5 ${radiusClass} border border-kumi-border bg-kumi-surface px-2 ${textClass} font-medium text-kumi-fg transition-colors hover:border-kumi-border-strong hover:bg-kumi-surface-hover disabled:opacity-50`}
    >
      <LogIn size={12.5} aria-hidden="true" />
      {signInBusy ? (
        <span>{isZh ? '登录中…' : 'Signing in…'}</span>
      ) : compact ? (
        <span>{isZh ? '登录' : 'Sign in'}</span>
      ) : (
        <>
          <span className="hidden sm:inline">{isZh ? 'Google 登录' : 'Sign in with Google'}</span>
          <span className="sm:hidden">{isZh ? '登录' : 'Sign in'}</span>
        </>
      )}
    </button>
  )
}
