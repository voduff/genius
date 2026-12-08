import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { User } from '@genius/shared';
import { api, ApiError, qk } from './api';

async function fetchMe(): Promise<User | null> {
  try {
    const { user } = await api.auth.me();
    return user;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

/** Current session. `user === null` → logged out; `undefined` while loading. */
export function useAuth() {
  const q = useQuery({ queryKey: qk.me, queryFn: fetchMe, staleTime: 5 * 60_000, retry: 1 });
  return {
    user: q.data ?? null,
    isLoading: q.isPending,
    isAuthenticated: !!q.data,
    error: q.error,
  };
}

/** Returns the signed-in user; only call inside <RequireAuth>. */
export function useUser(): User {
  const { user } = useAuth();
  return user as User;
}

export function useLogout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    try {
      await api.auth.logout();
    } catch {
      /* ignore — clear locally anyway */
    }
    qc.clear();
    qc.setQueryData(qk.me, null);
    navigate('/', { replace: true });
  };
}
