import React, { useEffect, useRef } from 'react';
import { authApi } from 'aws-blocks';
import { Authenticator, AccountMenuBar } from '@aws-blocks/blocks/ui';
import { useAuth } from '../hooks/useAuth';

interface AuthGateProps {
  children: React.ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const { user, loading } = useAuth();
  const menuBarRef = useRef<HTMLDivElement>(null);
  const authRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (menuBarRef.current && !mountedRef.current) {
      mountedRef.current = true;
      menuBarRef.current.appendChild(AccountMenuBar(authApi));
    }
  }, []);

  useEffect(() => {
    if (!user && !loading && authRef.current) {
      // Clear previous authenticator
      authRef.current.innerHTML = '';
      authRef.current.appendChild(Authenticator(authApi));
    }
  }, [user, loading]);

  if (loading) {
    return <p className="loading-msg">Loading...</p>;
  }

  return (
    <>
      <div className="header">
        <div>
          <h1>Live Polls</h1>
          <p className="subtitle">Create polls, vote in real-time, see results live.</p>
        </div>
        <div ref={menuBarRef} className="auth-bar" />
      </div>

      {!user ? (
        <div>
          <p className="sign-in-prompt">Sign in to create and participate in polls.</p>
          <div ref={authRef} />
        </div>
      ) : (
        children
      )}
    </>
  );
}
