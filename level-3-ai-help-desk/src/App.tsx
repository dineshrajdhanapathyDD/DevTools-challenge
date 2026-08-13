import { useState, useEffect, useRef } from 'react';
import { Authenticator, onAuthChange } from '@aws-blocks/blocks/ui';
import { authApi } from 'aws-blocks';
import { CustomerView } from './views/CustomerView';
import { AgentView } from './views/AgentView';
import './styles.css';

interface AuthUser {
  username: string;
  groups?: string[];
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'customer' | 'agent'>('customer');
  const authRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = onAuthChange(authApi, (u) => {
      if (u) {
        setUser({ username: u.username, groups: (u as Record<string, unknown>).groups as string[] | undefined });
      } else {
        setUser(null);
      }
      setLoading(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!user && !loading && authRef.current) {
      authRef.current.innerHTML = '';
      authRef.current.appendChild(Authenticator(authApi));
    }
  }, [user, loading]);

  if (loading) {
    return (
      <div className="auth-container">
        <h1>AI Help Desk</h1>
        <p className="auth-subtitle">Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-container">
        <h1>AI Help Desk</h1>
        <p className="auth-subtitle">Sign in to get support or manage tickets</p>
        <div className="auth-form" ref={authRef} />
      </div>
    );
  }

  const isAgent = user.groups?.includes('agent') ?? false;

  return (
    <div className="app-container">
      <header className="app-header">
        <h1>AI Help Desk</h1>
        <div className="header-actions">
          {isAgent && (
            <div className="view-toggle">
              <button
                className={view === 'customer' ? 'active' : ''}
                onClick={() => setView('customer')}
              >
                Customer View
              </button>
              <button
                className={view === 'agent' ? 'active' : ''}
                onClick={() => setView('agent')}
              >
                Agent View
              </button>
            </div>
          )}
          <span className="user-info">
            {user.username} {isAgent && <span className="badge">Agent</span>}
          </span>
          <button className="btn-logout" onClick={() => authApi.setAuthState({ action: 'signOut' })}>
            Sign Out
          </button>
        </div>
      </header>

      <main className="app-main">
        {view === 'customer' ? (
          <CustomerView username={user.username} />
        ) : (
          <AgentView />
        )}
      </main>
    </div>
  );
}
