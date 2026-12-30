import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import {
  bindUsuarioAutorizadoUid,
  findUsuarioAutorizadoByEmail,
  setCurrentActorInfo,
  syncAdminRecordForAuthorizedUser,
} from '../services/firestoreService';
import type { PapelAcesso, PermissaoSistema } from '../types';

export const ALL_PERMISSOES: PermissaoSistema[] = [
  'painel',
  'intersticios',
  'distribuicao',
  'calendario',
  'inscricao',
  'cadastros',
  'relatorios',
  'controle_acesso',
];

export interface AccessProfile {
  isBootstrap: boolean;
  papel: PapelAcesso;
  permissoes: PermissaoSistema[];
  autorizacaoId?: string;
  servidorId?: string;
  servidorQra?: string;
  servidorMatricula?: string;
  servidorNome?: string;
}

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  isAdmin: boolean;
  accessProfile: AccessProfile | null;
  hasPermission: (perm: PermissaoSistema) => boolean;
  canManageAccess: boolean;
  signingIn: boolean;
  authError: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [accessProfile, setAccessProfile] = useState<AccessProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIsAdmin(false);
        setAccessProfile(null);
        setCurrentActorInfo(null);
        setAuthReady(true);
        return;
      }

      const emailLower = (nextUser.email ?? '').trim().toLowerCase();
      const isBootstrapAdmin =
        nextUser.emailVerified && emailLower === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

      if (isBootstrapAdmin) {
        const profile: AccessProfile = {
          isBootstrap: true,
          papel: 'administrador',
          permissoes: ALL_PERMISSOES,
          servidorNome: nextUser.displayName || 'Administrador Principal',
        };
        setIsAdmin(true);
        setAccessProfile(profile);
        setCurrentActorInfo({
          uid: nextUser.uid,
          email: emailLower,
          servidorId: '',
          qra: 'ADMIN',
          matricula: '',
          nome: nextUser.displayName || 'Administrador Principal',
        });
        setAuthReady(true);
        return;
      }

      try {
        if (nextUser.emailVerified && emailLower) {
          const authDoc = await findUsuarioAutorizadoByEmail(emailLower);
          if (authDoc && authDoc.ativo) {
            if (authDoc.uid !== nextUser.uid) {
              try {
                await bindUsuarioAutorizadoUid(authDoc.id, nextUser.uid);
              } catch (bindErr) {
                console.warn('Não foi possível vincular UID automaticamente:', bindErr);
              }
            }
            try {
              await syncAdminRecordForAuthorizedUser({
                uid: nextUser.uid,
                email: emailLower,
                nome: authDoc.servidorNome || nextUser.displayName || emailLower,
                autorizacaoId: authDoc.id,
              });
            } catch (syncErr) {
              console.warn('Falha ao sincronizar registro admin:', syncErr);
            }

            const profile: AccessProfile = {
              isBootstrap: false,
              papel: authDoc.papel,
              permissoes: authDoc.permissoes,
              autorizacaoId: authDoc.id,
              servidorId: authDoc.servidorId,
              servidorQra: authDoc.servidorQra,
              servidorMatricula: authDoc.servidorMatricula,
              servidorNome: authDoc.servidorNome,
            };
            setIsAdmin(true);
            setAccessProfile(profile);
            setCurrentActorInfo({
              uid: nextUser.uid,
              email: emailLower,
              servidorId: authDoc.servidorId,
              qra: authDoc.servidorQra,
              matricula: authDoc.servidorMatricula,
              nome: authDoc.servidorNome,
            });
            return;
          }
        }

        const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
        if (adminSnap.exists()) {
          const data = adminSnap.data() as { nome?: string; autorizacaoId?: string };
          if (data.autorizacaoId) {
            // Admin vinculado a usuariosAutorizados que foi suspenso ou removido
            setIsAdmin(false);
            setAccessProfile(null);
            setCurrentActorInfo(null);
            return;
          }
          setIsAdmin(true);
          setAccessProfile({
            isBootstrap: false,
            papel: 'administrador',
            permissoes: ALL_PERMISSOES.filter((p) => p !== 'controle_acesso'),
            servidorNome: data.nome || nextUser.displayName || emailLower,
          });
          setCurrentActorInfo({
            uid: nextUser.uid,
            email: emailLower,
            servidorId: '',
            qra: '',
            matricula: '',
            nome: data.nome || nextUser.displayName || emailLower,
          });
        } else {
          setIsAdmin(false);
          setAccessProfile(null);
          setCurrentActorInfo(null);
        }
      } catch {
        setIsAdmin(false);
        setAccessProfile(null);
        setCurrentActorInfo(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  const hasPermission = (perm: PermissaoSistema): boolean => {
    if (!isAdmin || !accessProfile) return false;
    if (accessProfile.isBootstrap) return true;
    return accessProfile.permissoes.includes(perm);
  };

  const canManageAccess =
    Boolean(isAdmin && accessProfile) &&
    (accessProfile!.isBootstrap ||
      (accessProfile!.papel === 'administrador' &&
        accessProfile!.permissoes.includes('controle_acesso')));

  const signIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao entrar com Google.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    setAuthError(null);
    setCurrentActorInfo(null);
    await signOutUser();
  };

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        isAdmin,
        accessProfile,
        hasPermission,
        canManageAccess,
        signingIn,
        authError,
        signIn,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider');
  }
  return ctx;
}
