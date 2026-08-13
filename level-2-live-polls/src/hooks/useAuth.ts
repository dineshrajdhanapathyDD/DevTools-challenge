import { useState, useEffect, useCallback } from 'react';
import { authApi } from 'aws-blocks';
import { onAuthChange } from '@aws-blocks/blocks/ui';

interface AuthUser {
  username: string;
  userId: string;
}

export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const cleanup = onAuthChange(authApi, (authUser) => {
      setUser(authUser ? { username: authUser.username, userId: authUser.username } : null);
      setLoading(false);
    });
    return cleanup;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await (authApi as any).signOut();
      setUser(null);
    } catch {
      // ignore
    }
  }, []);

  return { user, loading, signOut };
}
