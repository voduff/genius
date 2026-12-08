import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError, qk } from './api';

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err, query) => {
      // Session expired while using the app → treat as logged out (RequireAuth redirects).
      if (err instanceof ApiError && err.status === 401 && query.queryKey[0] !== qk.me[0]) {
        queryClient.setQueryData(qk.me, null);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});
