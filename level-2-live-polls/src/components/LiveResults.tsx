import React from 'react';
import type { Poll } from '../types';

interface LiveResultsProps {
  poll: Poll;
}

export function LiveResults({ poll }: LiveResultsProps) {
  const { options, votes, totalVotes } = poll;

  return (
    <div className="results-container">
      <h3>Results</h3>
      {options.map((option, idx) => {
        const count = votes[String(idx)] || 0;
        const pct = totalVotes > 0 ? (count / totalVotes) * 100 : 0;

        return (
          <div key={idx} className="result-row">
            <div className="result-label">
              <span className="result-option">{option}</span>
              <span className="result-count">
                {count} vote{count !== 1 ? 's' : ''}
              </span>
            </div>
            <div className="result-bar-bg">
              <div
                className="result-bar-fill"
                style={{ width: `${pct}%` }}
              />
              <span className="result-pct">{pct.toFixed(1)}%</span>
            </div>
          </div>
        );
      })}
      <p className="total-votes">
        Total: {totalVotes} vote{totalVotes !== 1 ? 's' : ''}
      </p>
    </div>
  );
}
