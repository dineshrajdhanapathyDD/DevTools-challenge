import { useState, useEffect, useCallback } from 'react';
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

export function TicketQueue() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.getAllTickets();
      setTickets(result);
    } catch (e: unknown) {
      setError((e as Error).message || 'Failed to load tickets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  // Subscribe to realtime ticket updates
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const subscribe = async () => {
      try {
        const channel = await api.subscribeTickets();
        const sub = channel.subscribe((ticket: Ticket) => {
          setTickets((prev) => {
            const idx = prev.findIndex(
              (t) => t.ticketId === ticket.ticketId && t.customerId === ticket.customerId
            );
            if (idx >= 0) {
              const updated = [...prev];
              updated[idx] = ticket;
              return updated;
            }
            return [ticket, ...prev];
          });
        });
        await sub.established;
        unsubscribe = sub.unsubscribe;
      } catch (e: unknown) {
        console.error('Realtime subscription failed:', (e as Error).message);
      }
    };

    subscribe();
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const handleStatusChange = async (ticket: Ticket, newStatus: 'open' | 'in-progress' | 'resolved' | 'closed') => {
    setUpdating(ticket.ticketId);
    setError(null);
    try {
      await api.updateTicketStatus({
        customerId: ticket.customerId,
        ticketId: ticket.ticketId,
        status: newStatus,
      });
    } catch (e: unknown) {
      setError((e as Error).message || 'Failed to update ticket');
    } finally {
      setUpdating(null);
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

  const statusOptions: Array<'open' | 'in-progress' | 'resolved' | 'closed'> = [
    'open', 'in-progress', 'resolved', 'closed',
  ];

  return (
    <div className="ticket-queue">
      <div className="tickets-header">
        <h2>Ticket Queue</h2>
        <button className="btn-refresh" onClick={loadTickets}>Reload State</button>
      </div>

      {error && <div className="error-message">{error}</div>}

      {loading ? (
        <div className="loading-state">Loading tickets...</div>
      ) : tickets.length === 0 ? (
        <div className="empty-state">No tickets in the queue.</div>
      ) : (
        <div className="tickets-list">
          {tickets.map((ticket) => (
            <div key={`${ticket.customerId}-${ticket.ticketId}`} className="ticket-card agent-card">
              <div className="ticket-header">
                <span className="ticket-subject">{ticket.subject}</span>
                <span className={`ticket-status ${getStatusClass(ticket.status)}`}>
                  {ticket.status}
                </span>
              </div>
              <p className="ticket-description">{ticket.description}</p>
              <div className="ticket-meta">
                <span>Customer: {ticket.customerId}</span>
                <span>Created: {new Date(ticket.createdAt).toLocaleString()}</span>
              </div>
              <div className="ticket-actions">
                <label>Change Status:</label>
                <select
                  value={ticket.status}
                  onChange={(e) => handleStatusChange(ticket, e.target.value as typeof ticket.status)}
                  disabled={updating === ticket.ticketId}
                >
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                {updating === ticket.ticketId && <span className="updating">Updating...</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
