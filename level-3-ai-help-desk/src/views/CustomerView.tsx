import { useState } from 'react';
import { ChatPanel } from '../components/ChatPanel';
import { MyTickets } from '../components/MyTickets';

interface CustomerViewProps {
  username: string;
}

export function CustomerView({ username }: CustomerViewProps) {
  const [tab, setTab] = useState<'chat' | 'tickets'>('chat');

  return (
    <div className="customer-view">
      <nav className="tab-nav">
        <button className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
          AI Chat
        </button>
        <button className={tab === 'tickets' ? 'active' : ''} onClick={() => setTab('tickets')}>
          My Tickets
        </button>
      </nav>

      <div className="tab-content">
        {tab === 'chat' && <ChatPanel username={username} />}
        {tab === 'tickets' && <MyTickets />}
      </div>
    </div>
  );
}
