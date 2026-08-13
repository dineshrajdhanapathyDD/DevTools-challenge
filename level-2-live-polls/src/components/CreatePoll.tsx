import React, { useState } from 'react';
import { api } from 'aws-blocks';

interface CreatePollProps {
  onCreated: (pollId: string) => void;
  onCancel: () => void;
}

export function CreatePoll({ onCreated, onCancel }: CreatePollProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const addOption = () => {
    if (options.length < 10) {
      setOptions([...options, '']);
    }
  };

  const removeOption = (idx: number) => {
    if (options.length > 2) {
      setOptions(options.filter((_, i) => i !== idx));
    }
  };

  const updateOption = (idx: number, value: string) => {
    const updated = [...options];
    updated[idx] = value;
    setOptions(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedQuestion = question.trim();
    const trimmedOptions = options.map((o) => o.trim()).filter((o) => o.length > 0);

    if (!trimmedQuestion) {
      setError('Question is required');
      return;
    }
    if (trimmedOptions.length < 2) {
      setError('At least 2 non-empty options are required');
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.createPoll({
        question: trimmedQuestion,
        options: trimmedOptions,
      });
      onCreated(result.pollId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create poll');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card">
      <button className="back-btn" onClick={onCancel}>
        &larr; Back to Polls
      </button>
      <h2>Create a New Poll</h2>

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="question">Question</label>
          <input
            id="question"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="What do you want to ask?"
            disabled={submitting}
          />
        </div>

        <div className="form-group">
          <label>Options</label>
          <div className="options-list">
            {options.map((opt, idx) => (
              <div key={idx} className="option-row">
                <input
                  type="text"
                  value={opt}
                  onChange={(e) => updateOption(idx, e.target.value)}
                  placeholder={`Option ${idx + 1}`}
                  disabled={submitting}
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    className="btn-remove-option"
                    onClick={() => removeOption(idx)}
                    disabled={submitting}
                    aria-label={`Remove option ${idx + 1}`}
                  >
                    &times;
                  </button>
                )}
              </div>
            ))}
            {options.length < 10 && (
              <button
                type="button"
                className="btn-add-option"
                onClick={addOption}
                disabled={submitting}
              >
                + Add Option
              </button>
            )}
          </div>
        </div>

        {error && <p className="error-msg">{error}</p>}

        <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Creating...' : 'Create Poll'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
