import {
  getAdditionalUserInfo,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  EmailAuthProvider,
  reauthenticateWithCredential,
  verifyBeforeUpdateEmail,
  type User as FirebaseUser
} from "firebase/auth";
import { auth, db, functions } from "../firebase";
import { httpsCallable } from "firebase/functions";
import { withCorrelationId } from "../utils/correlationId";
import { doc, getDoc, setDoc, updateDoc, increment, onSnapshot } from "firebase/firestore";
import type { User } from "../types";
import { referralService } from "./referralService";
import { logger } from '../utils/logger';
import { pickNameOnSync } from '@shared/displayName';
import { cleanProfileName, cleanProfilePicture } from '@shared/profileFields';

import { measure } from '../analytics';

const googleProvider = new GoogleAuthProvider();

const REFERRAL_STORAGE_KEY = 'march_melee_ref';

// Map Firebase User to our App User type
const mapUser = (firebaseUser: FirebaseUser | null): User | null => {
  if (!firebaseUser) return null;

  let method: 'google' | 'email' | 'unknown' = 'unknown';
  if (firebaseUser.providerData.length > 0) {
    const providerId = firebaseUser.providerData[0].providerId;
    if (providerId === 'google.com') method = 'google';
    else if (providerId === 'password') method = 'email';
  }

  return {
    id: firebaseUser.uid,
    // Cleaned here because firestore.rules refuses a profile write whose name or
    // picture it cannot store, and a refused write fails the whole sign-in.
    name: cleanProfileName(firebaseUser.displayName) || cleanProfileName(firebaseUser.email?.split('@')[0]) || "Unknown User",
    email: firebaseUser.email || "",
    picture: cleanProfilePicture(firebaseUser.photoURL), // FIX: Use null, not undefined
    registrationMethod: method,
    role: 'MEMBER', // Default, will be overwritten by Firestore data if exists
    provider: method === 'email' ? 'password' : 'google',
    referralCode: firebaseUser.uid, // Use UID as referral code
    emailVerified: firebaseUser.emailVerified
  };
};

// Sync user to Firestore 'users' collection
interface SyncOptions {
  /**
   * True only from `register`: the person just typed their name, so it beats
   * whatever a server Auth-create trigger pre-wrote (often the email prefix,
   * because that trigger runs before `updateProfile`). Every other caller is a
   * sign-in, where the STORED profile name is the one to keep.
   */
  typedAtRegistration?: boolean;
}

const syncUserToFirestore = async (user: User, opts: SyncOptions = {}): Promise<User> => {
  const userRef = doc(db, 'users', user.id);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    // NEW USER - Create document
    const referralToken = localStorage.getItem(REFERRAL_STORAGE_KEY);
    let referredBy = null;
    if (referralToken) {
        referredBy = await referralService.parseReferralToken(referralToken);
    }

    const newUserData: Record<string, unknown> = {
      id: user.id,
      email: user.email,
      name: user.name,
      picture: user.picture || null,
      registrationMethod: user.registrationMethod,
      referralCode: user.id,
      referralCount: 0,
      createdAt: Date.now(),
      role: user.role,
      provider: user.provider
    };

    if (referredBy && referredBy !== user.id) {
      newUserData.referredBy = referredBy;
      // Increment referrer's count
      try {
        const referrerRef = doc(db, 'users', referredBy);
        await updateDoc(referrerRef, { referralCount: increment(1) });
      } catch (e) {
        logger.warn('Could not increment referrer count:', e);
      }
    }

    // MERGE, never replace. The Auth trigger `onUserCreated` (userSync.ts;
    // until 2026-09-11 a second one, `createParticipantProfile`, raced it too)
    // creates this same document server-side the instant the account exists,
    // and the `getDoc` above can miss it by milliseconds. A plain `setDoc` here
    // then wiped its fields (searchName / searchEmail / lastLogin); a merge
    // keeps both writers' work.
    await setDoc(userRef, newUserData, { merge: true });
    localStorage.removeItem(REFERRAL_STORAGE_KEY); // Clear after use

    // The welcome email is sent by the server trigger `onUserCreated`.
    return { ...user, ...newUserData };
  } else {
    // EXISTING USER - Merge updates (name, picture)
    const existingData = userSnap.data() as User;

    // 🛑 THE STORED PROFILE NAME WINS OVER THE AUTH `displayName` (2026-09-10).
    // `user.name` here is Auth's `displayName` (or the email prefix). /profile
    // and the super-admin Members tab write `users/{uid}.name` ONLY, so every
    // sign-in used to put the OLD Auth name back — and `onUserNameChanged`
    // would then push that revert into every pool. A real stored name is kept;
    // Auth's name only fills a missing or placeholder one — except at
    // registration, where the typed name wins over a pre-created email prefix
    // (shared/displayName.ts `pickNameOnSync`).
    const name = pickNameOnSync(existingData.name, user.name, opts.typedAtRegistration === true) || "Unknown";

    await setDoc(userRef, {
      name,
      picture: user.picture ?? null,
      emailVerified: user.emailVerified ?? false // Sync Verification Status
    }, { merge: true });

    return {
      ...existingData,
      name,
      picture: user.picture,
      role: existingData.role || 'MEMBER',
      provider: existingData.provider || 'password',
      emailVerified: user.emailVerified
    };
  }
};

export const authService = {
  // Get current user synchronously
  getCurrentUser: (): User | null => {
    return mapUser(auth.currentUser);
  },

  // Get user data from Firestore (for referral stats)
  getUserData: async (uid: string): Promise<User | null> => {
    try {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        return userSnap.data() as User;
      }
      return null;
    } catch (e) {
      logger.error('Error fetching user data:', e);
      return null;
    }
  },

  // Login with Google
  loginWithGoogle: async (): Promise<User | null> => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = mapUser(result.user);
      if (user) {
        const synced = await syncUserToFirestore(user);
        try {
          if (getAdditionalUserInfo(result)?.isNewUser) measure('sign_up');
        } catch { /* missing provider metadata must not affect login */ }
        return synced;
      }
      return null;
    } catch (error: unknown) {
      const firebaseError = error as { code?: string };
      logger.error("Google Sign-In Popup Error", error);
      // Fallback to redirect if popup is blocked or closed
      if (firebaseError.code === 'auth/popup-closed-by-user' || firebaseError.code === 'auth/popup-blocked') {
        const { signInWithRedirect } = await import('firebase/auth');
        await signInWithRedirect(auth, googleProvider);
        return null; // The page will redirect
      }
      throw error;
    }
  },

  // Register with Email/Password
  register: async (name: string, email: string, password: string): Promise<User> => {
    try {
      const result = await createUserWithEmailAndPassword(auth, email, password);
      // Update the user profile with their name
      await updateProfile(result.user, { displayName: name });

      // Not awaited, and a failure does not fail the sign-up: the account exists
      // by now, and the page header offers "resend" until the address is confirmed.
      authService.sendVerificationEmail(result.user).catch(() => { /* logged there */ });

      const user = mapUser({ ...result.user, displayName: name }) as User;
      const synced = await syncUserToFirestore(user, { typedAtRegistration: true });
      measure('sign_up');
      return synced;
    } catch (error) {
      logger.error("Registration Error", error);
      throw error;
    }
  },

  sendVerificationEmail: async (user: FirebaseUser) => {
    try {
      // Our own template, sent by the server.
      await httpsCallable(functions, 'sendVerificationEmail')(withCorrelationId({}));
      return;
    } catch (e) {
      logger.error("Branded verification email failed:", e);
      // Firebase's plain email is better than no email, but ONLY when the server
      // said that nothing went out. A lost connection or a timeout can hide an
      // email that was sent, and a second link can cancel the first one.
      const code = (e as { code?: unknown } | null)?.code;
      if (code !== 'functions/unavailable' && code !== 'functions/not-found') throw e;
    }
    try {
      const { sendEmailVerification } = await import('firebase/auth');
      await sendEmailVerification(user);
    } catch (e) {
      logger.error("Error sending verification email:", e);
      throw e;
    }
  },

  resendVerification: async () => {
    if (auth.currentUser) {
      await authService.sendVerificationEmail(auth.currentUser);
    } else {
      throw new Error("No user logged in");
    }
  },

  // Login with Email/Password
  login: async (email: string, password?: string): Promise<User> => {
    if (!password) throw new Error("Password required");

    try {
      const result = await signInWithEmailAndPassword(auth, email, password);
      const user = mapUser(result.user) as User;
      return await syncUserToFirestore(user);
    } catch (error) {
      logger.error("Login Error", error);
      throw error;
    }
  },

  // Reset Password
  resetPassword: async (email: string): Promise<void> => {
    try {
      const { sendPasswordResetEmail } = await import('firebase/auth');
      await sendPasswordResetEmail(auth, email);
    } catch (error) {
      logger.error("[AuthService] Reset Password Error", error);
      throw error;
    }
  },

  // Request Email Update
  requestEmailUpdate: async (newEmail: string, currentPassword?: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error("No authenticated user found.");
    }

    try {
      // Re-authenticate if password is provided and user is using email/password
      if (currentPassword && user.providerData.some(p => p.providerId === 'password')) {
        if (!user.email) throw new Error("Current email not found on user object.");
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
      }

      // Start the email update verification flow
      await verifyBeforeUpdateEmail(user, newEmail);

      // (We don't update our Firestore user doc's email right away, 
      // because verifyBeforeUpdateEmail requires the user to click 
      // the link in the new email before the change takes effect. 
      // The auth state listener will catch the updated email automatically 
      // once they log back in or when their token refreshes post-verification.)

      logger.log(`Email update verification sent to ${newEmail}`);
    } catch (error) {
      logger.error("[AuthService] Request Email Update Error", error);
      throw error;
    }
  },

  // Logout
  logout: async () => {
    try {
      await signOut(auth);
      window.location.reload();
    } catch (error) {
      logger.error("Logout Error", error);
    }
  },

  onAuthStateChanged: (callback: (user: User | null) => void) => {
    let firestoreUnsubscribe: (() => void) | null = null;

    const authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firestoreUnsubscribe) {
        firestoreUnsubscribe();
        firestoreUnsubscribe = null;
      }

      if (firebaseUser) {
        const user = mapUser(firebaseUser);
        if (user) {
          // Sync to Firestore (will create if new)
          try {
            const syncedUser = await syncUserToFirestore(user);
            callback(syncedUser);

            // Set up real-time listener for user document changes (e.g. email verified in another tab)
            firestoreUnsubscribe = onSnapshot(doc(db, 'users', user.id), (docSnap) => {
              if (docSnap.exists()) {
                callback({ ...syncedUser, ...(docSnap.data() as User) });
              }
            });
          } catch (err) {
            logger.error("Auth Sync Failed", err);
            // Fallback: Proceed with basic user data so they aren't stuck "logged out"
            callback(user);
          }
        } else {
          callback(null);
        }
      } else {
        callback(null);
      }
    });

    return () => {
      authUnsubscribe();
      if (firestoreUnsubscribe) {
        firestoreUnsubscribe();
      }
    };
  },

  // Update Profile (Name/Photo)
  updateProfile: async (name: string, photoURL?: string) => {
    try {
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, {
          displayName: name,
          photoURL: photoURL
        });
        // Also update Firestore
        const userRef = doc(db, 'users', auth.currentUser.uid);
        await setDoc(userRef, { name, picture: photoURL || null }, { merge: true });
      }
    } catch (error) {
      logger.error("Update Profile Error", error);
      throw error;
    }
  },

  // Store referral code from URL
  storeReferralCode: (code: string) => {
    if (code) {
      localStorage.setItem(REFERRAL_STORAGE_KEY, code);
    }
  },

  syncUserToFirestore: syncUserToFirestore
};