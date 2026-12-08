import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { User } from '../types';
import { authService, userService } from '../services/api';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** A token is stored but /users/me could not be reached and there is no cached user to show. */
  serverUnreachable: boolean;
  /** Re-runs the start-up session check (the "Try again" button). */
  retryAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, name: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** The cached user, or null if missing or corrupt. A corrupt value is removed; with a token,
 *  initAuth re-fetches /users/me, otherwise the app starts signed out. */
function readCachedUser(): User | null {
  const cached = localStorage.getItem('tdo_user');
  if (!cached) return null;
  try {
    const parsed: unknown = JSON.parse(cached);
    if (parsed && typeof parsed === 'object') return parsed as User;
  } catch {
    // fall through
  }
  localStorage.removeItem('tdo_user');
  return null;
}

/** Land on Today: after logout, so the next login (maybe another user's) doesn't open the last page,
 *  and after login/register. Dispatching hashchange synchronously updates useHashRoute in the same render. */
function goToToday() {
  if (window.location.hash === '#today') return;
  const { pathname, search } = window.location;
  window.history.replaceState(null, '', `${pathname}${search}#today`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Only these mean the session itself is bad; network errors, timeouts and 5xx are not. */
function isAuthRejection(err: unknown): boolean {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  return status === 401 || status === 403;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(readCachedUser);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('tdo_token'));
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [serverUnreachable, setServerUnreachable] = useState<boolean>(false);

  const logout = useCallback(() => {
    localStorage.removeItem('tdo_token');
    localStorage.removeItem('tdo_user');
    setUser(null);
    setToken(null);
    setServerUnreachable(false);
    goToToday();
  }, []);

  const initAuth = useCallback(async () => {
    const storedToken = localStorage.getItem('tdo_token');
    if (storedToken) {
      try {
        const res = await userService.getProfile();
        setUser(res.data);
        localStorage.setItem('tdo_user', JSON.stringify(res.data));
        setServerUnreachable(false);
      } catch (err) {
        if (isAuthRejection(err)) {
          logout();
        } else {
          // Server unreachable (e.g. a cold start): stay signed in. With a cached user the pages
          // show their own "Cannot reach the server" + Retry; without one, App shows a full-page retry.
          setServerUnreachable(readCachedUser() === null);
        }
      }
    }
    setIsLoading(false);
  }, [logout]);

  const retryAuth = useCallback(async () => {
    setIsLoading(true);
    await initAuth();
  }, [initAuth]);

  useEffect(() => {
    const handleAuthReset = () => {
      setUser(null);
      setToken(null);
      setServerUnreachable(false);
    };

    window.addEventListener('tdo_auth_reset', handleAuthReset);
    initAuth();

    return () => {
      window.removeEventListener('tdo_auth_reset', handleAuthReset);
    };
  }, [initAuth]);

  const login = async (email: string, password: string) => {
    const res = await authService.login({ email, password });
    const { user: userData, token: tokenData } = res.data;
    localStorage.setItem('tdo_token', tokenData.access_token);
    localStorage.setItem('tdo_user', JSON.stringify(userData));
    setToken(tokenData.access_token);
    setUser(userData);
    setServerUnreachable(false);
    goToToday();
  };

  const register = async (email: string, name: string, password: string) => {
    const res = await authService.register({ email, name, password });
    const { user: userData, token: tokenData } = res.data;
    localStorage.setItem('tdo_token', tokenData.access_token);
    localStorage.setItem('tdo_user', JSON.stringify(userData));
    setToken(tokenData.access_token);
    setUser(userData);
    setServerUnreachable(false);
    goToToday();
  };

  const refreshUser = async () => {
    try {
      const res = await userService.getProfile();
      setUser(res.data);
      localStorage.setItem('tdo_user', JSON.stringify(res.data));
    } catch {
      // no-op if fails
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        isLoading,
        serverUnreachable,
        retryAuth,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
