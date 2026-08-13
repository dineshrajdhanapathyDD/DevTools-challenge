import React, { useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { PollList } from './components/PollList';
import { CreatePoll } from './components/CreatePoll';
import { PollDetail } from './components/PollDetail';
import type { View } from './types';

export function App() {
  const [view, setView] = useState<View>('list');
  const [selectedPollId, setSelectedPollId] = useState<string | null>(null);

  const handleSelectPoll = (pollId: string) => {
    setSelectedPollId(pollId);
    setView('detail');
  };

  const handleCreatePoll = () => {
    setView('create');
  };

  const handlePollCreated = (pollId: string) => {
    setSelectedPollId(pollId);
    setView('detail');
  };

  const handleBack = () => {
    setSelectedPollId(null);
    setView('list');
  };

  return (
    <AuthGate>
      {view === 'list' && (
        <PollList onSelectPoll={handleSelectPoll} onCreatePoll={handleCreatePoll} />
      )}
      {view === 'create' && (
        <CreatePoll onCreated={handlePollCreated} onCancel={handleBack} />
      )}
      {view === 'detail' && selectedPollId && (
        <PollDetail pollId={selectedPollId} onBack={handleBack} />
      )}
    </AuthGate>
  );
}
