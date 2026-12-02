import {
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User
} from 'firebase/auth';

import { getFirebaseApp } from './firebase';

// Inicio de sesión opcional con Google: solo sirve para ver "Salas activas" en todos tus dispositivos.
let auth: Auth | null = null;

const getAuthInstance = (): Auth => {
  auth ??= getAuth(getFirebaseApp());
  return auth;
};

export const watchUser = (callback: (user: User | null) => void): (() => void) =>
  onAuthStateChanged(getAuthInstance(), callback);

// Espera a que Firebase sepa si hay una sesión guardada (la primera vez tarda un instante).
export const getCurrentUser = (): Promise<User | null> =>
  new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(getAuthInstance(), (user) => {
      unsubscribe();
      resolve(user);
    });
  });

export const signInWithGoogle = async (): Promise<void> => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    await signInWithPopup(getAuthInstance(), provider, browserPopupRedirectResolver);
  } catch (err) {
    // Si el navegador bloquea la ventana emergente, se hace con redirección.
    if (err instanceof Error && 'code' in err && err.code === 'auth/popup-blocked') {
      await signInWithRedirect(getAuthInstance(), provider, browserPopupRedirectResolver);
      return;
    }
    throw err;
  }
};

export const signOutUser = (): Promise<void> => signOut(getAuthInstance());
