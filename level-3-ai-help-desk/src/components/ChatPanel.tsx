import { useState, useRef, useEffect } from 'react';
import { api } from 'aws-blocks';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sources?: Array<{ text: string; source: string }>;
  ticketCreated?: { ticketId: string };
}

interface ChatPanelProps {
  username: string;
}

export function ChatPanel({ username }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || loading) return;

    const userMessage = input.trim();
    setInput('');
    setError(null);
    setMessages((prev) => [...prev, { role: 'user', content: userMessage }]);
    setLoading(true);

    try {
      const result = await api.chatWithAgent({ message: userMessage, conversationId });

      if (!conversationId) {
        setConversationId(result.conversationId);
      }

      // Parse response for ticket creation confirmations
      const ticketMatch = result.response.match(/ticket.*?([0-9a-f-]{36})/i);
      const ticketCreated = ticketMatch ? { ticketId: ticketMatch[1] } : undefined;

      // Parse source citations from response
      const sourceRegex = /source[:\s]+([^\n]+)/gi;
      const sources: Array<{ text: string; source: string }> = [];
      let match: RegExpExecArray | null;
      while ((match = sourceRegex.exec(result.response)) !== null) {
        sources.push({ text: '', source: match[1].trim() });
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: result.response,
          sources: sources.length > 0 ? sources : undefined,
          ticketCreated,
        },
      ]);
    } catch (e: unknown) {
      const errorMsg = (e as Error).message || 'Failed to get response';
      setError(errorMsg);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `Error: ${errorMsg}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="chat-panel">
      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-empty">
            <h3>Welcome to AI Help Desk</h3>
            <p>Ask me anything about our services. I can search our documentation and create support tickets if needed.</p>
          </div>
        )}
        {messages.map((msg, idx) => (
          <div key={idx} className={`chat-message ${msg.role}`}>
            <div className="message-header">
              {msg.role === 'user' ? username : 'AI Assistant'}
            </div>
            <div className="message-content">{msg.content}</div>
            {msg.sources && msg.sources.length > 0 && (
              <div className="message-sources">
                <strong>Sources:</strong>
                {msg.sources.map((s, i) => (
                  <span key={i} className="source-tag">{s.source}</span>
                ))}
              </div>
            )}
            {msg.ticketCreated && (
              <div className="ticket-confirmation">
                Ticket created: <code>{msg.ticketCreated.ticketId}</code>
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="chat-message assistant">
            <div className="message-header">AI Assistant</div>
            <div className="message-content loading">Thinking...</div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {error && <div className="chat-error">{error}</div>}

      <div className="chat-input-container">
        <textarea
          className="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type your question..."
          rows={2}
          disabled={loading}
        />
        <button className="btn-send" onClick={handleSend} disabled={loading || !input.trim()}>
          Send
        </button>
      </div>
    </div>
  );
}
