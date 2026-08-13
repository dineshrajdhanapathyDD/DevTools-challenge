import React from 'react';
import type { ConnectionStatus } from '../types';

interface ConnectionIndicatorProps {
  status: ConnectionStatus;
}

export function ConnectionIndicator({ status }: ConnectionIndicatorProps) {
  const labels: Record<ConnectionStatus, string> = {
    connected: 'Live',
    disconnected: 'Offline',
    connecting: 'Connecting...',
  };

  return (
    <span className={`connection-status ${status}`}>
      <span className="status-dot" />
      {labels[status]}
    </span>
  );
}
