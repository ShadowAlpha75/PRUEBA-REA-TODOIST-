import { deleteApp, getApps, initializeApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import type { Auth, User } from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export interface FirebaseConfigState {
  configured: boolean;
  app: FirebaseApp | null;
  auth: Auth | null;
  db: Firestore | null;
  databaseId?: string;
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId,
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || firebaseAppletConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseAppletConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || firebaseAppletConfig.appId,
};

const envDatabaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim();
const firestoreDatabaseId =
  envDatabaseId ||
  (firebaseConfig.projectId === firebaseAppletConfig.projectId
    ? firebaseAppletConfig.firestoreDatabaseId
    : undefined) ||
  undefined;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

let cachedState: FirebaseConfigState | null = null;

export function getFirebaseServices(): FirebaseConfigState {
  if (cachedState) return cachedState;

  if (!isFirebaseConfigured()) {
    cachedState = { configured: false, app: null, auth: null, db: null };
    return cachedState;
  }

  const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  let db: Firestore;
  try {
    db = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      },
      firestoreDatabaseId
    );
  } catch {
    db = firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
  }

  cachedState = { configured: true, app, auth, db, databaseId: firestoreDatabaseId };
  return cachedState;
}

export type AppCloudErrorCode =
  | 'permission-denied'
  | 'auth'
  | 'validation'
  | 'network'
  | 'unknown';

export class AppCloudError extends Error {
  code: AppCloudErrorCode;
  userMessage: string;

  constructor(code: AppCloudErrorCode, userMessage: string, technicalDetail?: string) {
    super(userMessage);
    this.name = 'AppCloudError';
    this.code = code;
    this.userMessage = userMessage;
    if (import.meta.env.DEV && technicalDetail) {
      this.cause = technicalDetail;
    }
  }
}

export function isPermissionError(error: unknown): boolean {
  const code = getAuthErrorCode(error);
  if (code === 'permission-denied') return true;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('permission-denied')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = getFirebaseServices().auth?.currentUser;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const isDev = Boolean(import.meta.env.DEV);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
    operationType,
    path,
    authInfo: isDev
      ? {
          userId: u?.uid,
          email: u?.email,
          emailVerified: u?.emailVerified,
          isAnonymous: u?.isAnonymous,
          tenantId: u?.tenantId,
          providerInfo:
            u?.providerData?.map((p) => ({ providerId: p.providerId, email: p.email })) || [],
        }
      : {
          userId: u?.uid ? '[redacted]' : null,
          emailVerified: u?.emailVerified ?? null,
          isAnonymous: u?.isAnonymous ?? null,
        },
  };
  if (isDev) {
    console.error('Cloud sync error:', JSON.stringify(errInfo));
  }
  const userMessage =
    operationType === OperationType.GET || operationType === OperationType.LIST
      ? 'No se pudieron cargar tus datos sincronizados. Revisa tu sesión o inténtalo más tarde.'
      : 'No se pudo guardar un cambio en la nube. Revisa que los datos sean válidos e inténtalo de nuevo.';
  throw new AppCloudError(
    isPermissionError(error) ? 'permission-denied' : 'validation',
    userMessage,
    isDev ? JSON.stringify(errInfo) : undefined
  );
}

export function isEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : '';
  }
  return '';
}

export function isPopupFallbackError(error: unknown): boolean {
  const code = getAuthErrorCode(error);
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/unauthorized-domain' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    msg.includes('popup-blocked') ||
    msg.includes('unauthorized-domain')
  );
}

export function isAndroidDevice(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (
    /(FBAN|FBAV|FB_IAB|Instagram|Messenger|WhatsApp|Line\/|TikTok|BytedanceWebview|musical_ly|LinkedInApp|Twitter|Snapchat|MicroMessenger|GSA\/|;\s*wv\))/i.test(
      ua
    )
  ) {
    return true;
  }
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  if (
    isIos &&
    !isStandalone &&
    /AppleWebKit/i.test(ua) &&
    !/Safari\//i.test(ua) &&
    !/(CriOS|FxiOS|EdgiOS|OPiOS)/i.test(ua)
  ) {
    return true;
  }
  return false;
}

export function getAndroidChromeIntentUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return '#';
    }
    const cleanUrl = `${u.protocol}//${u.host}${u.pathname}`;
    const hostAndPath = `${u.host}${u.pathname}`;
    const scheme = u.protocol.replace(':', '');
    return `intent://${hostAndPath}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(
      cleanUrl
    )};end`;
  } catch {
    return '#';
  }
}

const authSubscribers = new Set<(user: User | null) => void>();
let activeAuthUnsub: (() => void) | null = null;

function ensureAuthListener(): void {
  if (activeAuthUnsub || authSubscribers.size === 0) return;
  const { auth } = getFirebaseServices();
  if (!auth) return;
  activeAuthUnsub = onAuthStateChanged(auth, (user) => {
    authSubscribers.forEach((listener) => listener(user));
  });
}

export async function clearFirestoreLocalCache(): Promise<void> {
  const prevState = cachedState;
  if (activeAuthUnsub) {
    activeAuthUnsub();
    activeAuthUnsub = null;
  }

  if (prevState?.db) {
    try {
      await terminate(prevState.db);
    } catch {
      // Silenciar si la instancia ya fue terminada
    }
    try {
      await clearIndexedDbPersistence(prevState.db);
    } catch {
      // Otra pestaña puede mantener abierta la base local
    }
  }

  if (prevState?.app) {
    try {
      await deleteApp(prevState.app);
    } catch {
      // Ignorar si la app ya se eliminó
    }
  }

  cachedState = null;

  if (authSubscribers.size > 0 && isFirebaseConfigured()) {
    getFirebaseServices();
    ensureAuthListener();
  }
}

export function subscribeToAuth(cb: (user: User | null) => void): () => void {
  const { auth } = getFirebaseServices();
  if (!auth) {
    cb(null);
    return () => {};
  }
  authSubscribers.add(cb);
  ensureAuthListener();
  return () => {
    authSubscribers.delete(cb);
    if (authSubscribers.size === 0 && activeAuthUnsub) {
      activeAuthUnsub();
      activeAuthUnsub = null;
    }
  };
}

export async function loginWithGoogle(): Promise<User | null> {
  if (typeof window !== 'undefined') {
    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
      window.location.replace(standaloneUrl.toString());
      return null;
    }
  }

  const { auth } = getFirebaseServices();
  if (!auth) {
    throw new Error('El inicio de sesión con Google no está disponible en este momento.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function logoutFirebase(): Promise<void> {
  const { auth } = getFirebaseServices();
  if (!auth) return;
  await signOut(auth);
}

export async function deleteCurrentFirebaseUser(): Promise<void> {
  const { auth } = getFirebaseServices();
  const user = auth?.currentUser;
  if (!user) return;
  try {
    await deleteUser(user);
  } catch (err) {
    const code = getAuthErrorCode(err);
    if (code === 'auth/requires-recent-login') {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await reauthenticateWithPopup(user, provider);
      await deleteUser(user);
      return;
    }
    throw err;
  }
}
