import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from 'aws-blocks';
import type { RealtimeSubscription } from '@aws-blocks/blocks';
import type { RealtimeSnapshot, ConnectionStatus } from '../types';

export function useRealtime(pollId: string | null) {
  const [snapshot, setSnapshot] = useState<RealtimeSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const subscriptionRef = useRef<RealtimeSubscription | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connect = useCallback(async () => {
    if (!pollId) return;

    setConnectionStatus('connecting');
    try {
      // Get channel from backend (auto-hydrated by middleware)
      const channel = await api.subscribe(pollId);

      // Subscribe to channel messages
      const sub = (channel as any).subscribe({
        onMessage: (data: RealtimeSnapshot) => {
          setSnapshot(data);
        },
        onDisconnect: (reason: string) => {
          if (reason !== 'client') {
            setConnectionStatus('disconnected');
            // Auto-reconnect after 3 seconds
            reconnectRef.current = setTimeout(() => {
              connect();
            }, 3000);
          }
        },
      });

      subscriptionRef.current = sub;
      await sub.established;
      setConnectionStatus('connected');
    } catch {
      setConnectionStatus('disconnected');
      // Retry after 5 seconds
      reconnectRef.current = setTimeout(() => {
        connect();
      }, 5000);
    }
  }, [pollId]);

  useEffect(() => {
    if (pollId) {
      connect();
    }

    return () => {
      if (subscriptionRef.current) {
        subscriptionRef.current.unsubscribe();
        subscriptionRef.current = null;
      }
      if (reconnectRef.current) {
        clearTimeout(reconnectRef.current);
        reconnectRef.current = null;
      }
    };
  }, [pollId, connect]);

  // Recover state after reconnect by fetching latest poll state
  const recoverState = useCallback(async () => {
    if (!pollId) return;
    try {
      const poll = await api.getPoll(pollId);
      setSnapshot({
        pollId: poll.pollId,
        question: poll.question,
        options: poll.options,
        votes: poll.votes,
        totalVotes: poll.totalVotes,
        status: poll.status,
        revision: poll.revision,
        summary: poll.summary,
      });
    } catch {
      // ignore recovery failure
    }
  }, [pollId]);

  // Recover state when connection status changes to connected
  useEffect(() => {
    if (connectionStatus === 'connected' && pollId) {
      recoverState();
    }
  }, [connectionStatus, pollId, recoverState]);

  return { snapshot, connectionStatus };
}
