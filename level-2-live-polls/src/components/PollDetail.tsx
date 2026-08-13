import React, { useState, useEffect, useCallback } from 'react';
import { api } from 'aws-blocks';
import { useAuth } from '../hooks/useAuth';
import { useRealtime } from '../hooks/useRealtime';
import type { Poll } from '../types';
import { ConnectionIndicator } from './ConnectionIndicator';
import { LiveResults } from './LiveResults';

interface PollDetailProps {
  pollId: string;
  onBack: () => void;
}

export function PollDetail({ pollId, onBack }: PollDetailProps) {
  const { user } = useAuth();
  const [poll, setPoll] = useState<Poll | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [voting, setVoting] = useState(false);
  const [hasVoted, setHasVoted] = useState(false);
  const [closing, setClosing] = useState(false);

  const { snapshot, connectionStatus } = useRealtime(pollId);

  // Load initial poll state
  const loadPoll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.getPoll(pollId);
      setPoll(result as Poll);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load poll');
    } finally {
      setLoading(false);
    }
  }, [pollId]);

  useEffect(() => {
    loadPoll();
  }, [loadPoll]);

  // Update poll from realtime snapshot
  useEffect(() => {
    if (snapshot && snapshot.pollId === pollId) {
      setPoll((prev) => {
        if (!prev) return prev;
        // Only update if revision is higher (optimistic concurrency)
        if (snapshot.revision > prev.revision) {
          return {
            ...prev,
            votes: snapshot.votes,
            totalVotes: snapshot.totalVotes,
            status: snapshot.status,
            revision: snapshot.revision,
            summary: snapshot.summary,
          };
        }
        return prev;
      });
    }
  }, [snapshot, pollId]);

  const handleVote = async (optionIndex: number) => {
    setVoteError(null);
    setVoting(true);
    try {
      await api.vote({ pollId, optionIndex });
      setHasVoted(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to vote';
      if (msg.includes('already voted')) {
        setHasVoted(true);
      }
      setVoteError(msg);
    } finally {
      setVoting(false);
    }
  };

  const handleClose = async () => {
    setClosing(true);
    try {
      await api.closePoll(pollId);
    } catch (err: unknown) {
      setVoteError(err instanceof Error ? err.message : 'Failed to close poll');
    } finally {
      setClosing(false);
    }
  };

  if (loading) {
    return <p className="loading-msg">Loading poll...</p>;
  }

  if (error) {
    return (
      <div>
        <button className="back-btn" onClick={onBack}>&larr; Back to Polls</button>
        <p className="error-msg">{error}</p>
      </div>
    );
  }

  if (!poll) return null;

  const isCreator = user?.username === poll.creatorId;
  const isClosed = poll.status === 'closed';
  const showVoteButtons = !isClosed && !hasVoted;

  return (
    <div>
      <button className="back-btn" onClick={onBack}>&larr; Back to Polls</button>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h2>{poll.question}</h2>
            <div style={{ fontSize: '0.85rem', color: '#666', marginBottom: '8px' }}>
              Created by {poll.creatorId} &middot;{' '}
              <span className={`poll-status ${poll.status}`}>{poll.status}</span>
            </div>
          </div>
          <ConnectionIndicator status={connectionStatus} />
        </div>

        {/* Vote buttons (only if poll is open and user hasn't voted) */}
        {showVoteButtons && (
          <div className="vote-options">
            <h3>Cast your vote:</h3>
            {poll.options.map((option, idx) => (
              <button
                key={idx}
                className="vote-btn"
                onClick={() => handleVote(idx)}
                disabled={voting}
              >
                {option}
              </button>
            ))}
          </div>
        )}

        {hasVoted && !isClosed && (
          <p style={{ color: '#1a7a1a', fontStyle: 'italic', marginTop: '12px' }}>
            You have voted. Watching results live...
          </p>
        )}

        {voteError && <p className="error-msg">{voteError}</p>}

        {/* Live Results */}
        <LiveResults poll={poll} />

        {/* Summary (after close + async job) */}
        {poll.summary && <div className="summary-box">{poll.summary}</div>}

        {/* Close button for creator */}
        {isCreator && !isClosed && (
          <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #eee' }}>
            <button
              className="btn btn-danger"
              onClick={handleClose}
              disabled={closing}
            >
              {closing ? 'Closing...' : 'Close Poll'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
