import { useState, useEffect } from 'react';
import { api } from 'aws-blocks';

interface Ticket {
  ticketId: string;
  customerId: string;
  subject: string;
  description: string;
  status: 'open' | 'in-progress' | 'resolved' | 'closed';
  createdAt: number;
  updatedAt: number;
  version: number;
}

export function MyTickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create ticket form state
  const [showCreate, setShowCreate] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const loadTickets = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listMyTickets();
      setTickets(result);
    } catch (e: unknown) {
      setError((e as Error).message || 'Failed to load tickets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const handleCreate = async () => {
    if (!subject.trim() || !description.trim()) return;
    setCreating(true);
    setError(null);
    try {
      await api.createTicket({ subject: subject.trim(), description: description.trim() });
      setSubject('');
      setDescription('');
      setShowCreate(false);
      await loadTickets();
    } catch (e: unknown) {
      setError((e as Error).message || 'Failed to create ticket');
    } finally {
      setCreating(false);
    }
  };

  const getStatusClass = (status: string) => {
    switch (status) {
      case 'open': return 'status-open';
      case 'in-progress': return 'status-progress';
      case 'resolved': return 'status-resolved';
      case 'closed': return 'status-closed';
      default: return '';
    }
  };

  return (
    <div className="my-tickets">
      <div className="tickets-header">
        <h2>My Tickets</h2>
        <div className="tickets-actions">
          <button className="btn-refresh" onClick={loadTickets}>Refresh</button>
          <button className="btn-primary" onClick={() => setShowCreate(!showCreate)}>
            {showCreate ? 'Cancel' : 'Create Ticket'}
          </button>
        </div>
      </div>

      {showCreate && (
        <div className="create-ticket-form">
          <input
            type="text"
            placeholder="Subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            disabled={creating}
          />
          <textarea
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            disabled={creating}
          />
          <button className="btn-primary" onClick={handleCreate} disabled={creating || !subject.trim() || !description.trim()}>
            {creating ? 'Creating...' : 'Submit Ticket'}
          </button>
        </div>
      )}

      {error && <div className="error-message">{error}</div>}

      {loading ? (
        <div className="loading-state">Loading tickets...</div>
      ) : tickets.length === 0 ? (
        <div className="empty-state">No tickets yet. Create one if you need help!</div>
      ) : (
        <div className="tickets-list">
          {tickets.map((ticket) => (
            <div key={ticket.ticketId} className="ticket-card">
              <div className="ticket-header">
                <span className="ticket-subject">{ticket.subject}</span>
                <span className={`ticket-status ${getStatusClass(ticket.status)}`}>
                  {ticket.status}
                </span>
              </div>
              <p className="ticket-description">{ticket.description}</p>
              <div className="ticket-meta">
                <span>Created: {new Date(ticket.createdAt).toLocaleString()}</span>
                <span>Updated: {new Date(ticket.updatedAt).toLocaleString()}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
