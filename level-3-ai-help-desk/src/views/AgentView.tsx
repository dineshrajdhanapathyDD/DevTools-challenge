import { useState } from 'react';
import { TicketQueue } from '../components/TicketQueue';
import { DocumentUpload } from '../components/DocumentUpload';

export function AgentView() {
  const [tab, setTab] = useState<'tickets' | 'uploads'>('tickets');

  return (
    <div className="agent-view">
      <nav className="tab-nav">
        <button className={tab === 'tickets' ? 'active' : ''} onClick={() => setTab('tickets')}>
          Ticket Queue
        </button>
        <button className={tab === 'uploads' ? 'active' : ''} onClick={() => setTab('uploads')}>
          Upload Documents
        </button>
      </nav>

      <div className="tab-content">
        {tab === 'tickets' && <TicketQueue />}
        {tab === 'uploads' && <DocumentUpload />}
      </div>
    </div>
  );
}
