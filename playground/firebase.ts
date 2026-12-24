// Firebase Web SDK initialization, Google Sign-In helper, and structured Firestore error reporting (playground-only).
import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe
} from 'firebase/firestore'
import firebaseConfig from '../firebase-applet-config.json'

const app = initializeApp(firebaseConfig)

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId)
export const auth = getAuth(app)

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
} as const

export type OperationTypeValue = (typeof OperationType)[keyof typeof OperationType]

export interface FirestoreErrorInfo {
  readonly error: string
  readonly operationType: OperationTypeValue
  readonly path: string | null
  readonly authInfo: {
    readonly userId?: string | null
    readonly email?: string | null
    readonly emailVerified?: boolean | null
    readonly isAnonymous?: boolean | null
    readonly tenantId?: string | null
    readonly providerInfo: ReadonlyArray<{
      readonly providerId?: string | null
      readonly email?: string | null
    }>
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationTypeValue,
  path: string | null
): never {
  const u = auth.currentUser
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({ providerId: p.providerId, email: p.email })) ?? []
    }
  }
  console.error('Firestore Error:', JSON.stringify(errInfo))
  throw new Error(JSON.stringify(errInfo))
}

export interface SignInResult {
  readonly user: User | null
  readonly needsExternalBrowser: boolean
  readonly standaloneUrl: string
  readonly errorMessage: string | null
}

export function getStandaloneBrowserUrl(): string {
  const url = new URL(window.location.href)
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost'
  }
  return url.toString()
}

export async function signInWithGoogle(): Promise<SignInResult> {
  const standaloneUrl = new URL(window.location.href)
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost'
    window.location.replace(standaloneUrl.toString())
    return {
      user: null,
      needsExternalBrowser: false,
      standaloneUrl: standaloneUrl.toString(),
      errorMessage: null
    }
  }

  const isEmbedded = window.self !== window.top
  try {
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    const credential = await signInWithPopup(auth, provider)
    return {
      user: credential.user,
      needsExternalBrowser: false,
      standaloneUrl: standaloneUrl.toString(),
      errorMessage: null
    }
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
        ? err.code
        : ''
    const isPopupIssue =
      isEmbedded ||
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    return {
      user: null,
      needsExternalBrowser: isPopupIssue,
      standaloneUrl: standaloneUrl.toString(),
      errorMessage: err instanceof Error ? err.message : 'Sign-in could not be completed.'
    }
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth)
}

function toOwnedDocId(ownerId: string, localId: string): string {
  const sanitized = localId.replace(/\//g, '_')
  const prefix = `${ownerId}__`
  return sanitized.startsWith(prefix) ? sanitized : `${prefix}${sanitized}`
}

function fromOwnedDocId(ownerId: string, rawDocId: string): string {
  const prefix = `${ownerId}__`
  return rawDocId.startsWith(prefix) ? rawDocId.slice(prefix.length) : rawDocId
}

export function subscribeOwnedCollection<T extends { readonly id: string }>(
  collectionName: string,
  ownerId: string,
  onData: (items: readonly T[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, collectionName), where('ownerId', '==', ownerId))
  return onSnapshot(
    q,
    (snap) => {
      const items: T[] = []
      for (const d of snap.docs) {
        // Why: Firestore document payloads match collection schemas validated by firestore.rules.
        items.push({ ...(d.data() as Omit<T, 'id'>), id: fromOwnedDocId(ownerId, d.id) } as T)
      }
      onData(items)
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, collectionName)
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped)
        }
      }
    }
  )
}

export async function writeOwnedDocument(
  collectionName: string,
  docId: string,
  ownerId: string,
  data: Record<string, unknown>
): Promise<void> {
  const scopedId = toOwnedDocId(ownerId, docId)
  const path = `${collectionName}/${scopedId}`
  try {
    await setDoc(doc(db, collectionName, scopedId), { ...data, ownerId }, { merge: true })
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path)
  }
}

export async function deleteOwnedDocument(
  collectionName: string,
  docId: string,
  ownerId: string
): Promise<void> {
  const scopedId = toOwnedDocId(ownerId, docId)
  const path = `${collectionName}/${scopedId}`
  try {
    await deleteDoc(doc(db, collectionName, scopedId))
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path)
  }
}
