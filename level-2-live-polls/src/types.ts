export interface Poll {
  pollId: string;
  creatorId: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  totalVotes: number;
  status: 'open' | 'closed';
  revision: number;
  createdAt: number;
  closedAt?: number;
  summary?: string;
}

export interface RealtimeSnapshot {
  pollId: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  totalVotes: number;
  status: 'open' | 'closed';
  revision: number;
  summary?: string;
}

export type ConnectionStatus = 'connected' | 'disconnected' | 'connecting';

export type View = 'list' | 'create' | 'detail';
