import React, { useState, useEffect, useCallback } from 'react';
import { api } from 'aws-blocks';
import type { Poll } from '../types';

interface PollListProps {
  onSelectPoll: (pollId: string) => void;
  onCreatePoll: () => void;
}

export function PollList({ onSelectPoll, onCreatePoll }: PollListProps) {
  const [polls, setPolls] = useState<Poll[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPolls = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listPolls();
      setPolls(result as Poll[]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load polls');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPolls();
  }, [loadPolls]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <h2>All Polls</h2>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-secondary btn-sm" onClick={loadPolls} disabled={loading}>
            Refresh
          </button>
          <button className="btn btn-primary btn-sm" onClick={onCreatePoll}>
            + New Poll
          </button>
        </div>
      </div>

      {loading && <p className="loading-msg">Loading polls...</p>}
      {error && <p className="error-msg">{error}</p>}

      {!loading && !error && polls.length === 0 && (
        <p className="empty-msg">No polls yet. Create the first one!</p>
      )}

      {!loading && polls.length > 0 && (
        <ul className="poll-list">
          {polls.map((poll) => (
            <li
              key={poll.pollId}
              className="poll-item"
              onClick={() => onSelectPoll(poll.pollId)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectPoll(poll.pollId);
              }}
            >
              <div className="poll-item-info">
                <div className="poll-item-question">{poll.question}</div>
                <div className="poll-item-meta">
                  {poll.options.length} options &middot; {poll.totalVotes} vote
                  {poll.totalVotes !== 1 ? 's' : ''} &middot; by {poll.creatorId}
                </div>
              </div>
              <span className={`poll-status ${poll.status}`}>{poll.status}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
