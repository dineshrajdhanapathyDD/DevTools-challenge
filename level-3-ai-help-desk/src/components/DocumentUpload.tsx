import { useState, useEffect } from 'react';
import { api } from 'aws-blocks';

interface UploadedFile {
  path: string;
  size: number;
}

export function DocumentUpload() {
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Upload form state
  const [filename, setFilename] = useState('');
  const [content, setContent] = useState('');
  const [uploading, setUploading] = useState(false);

  const loadFiles = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listDocuments();
      setFiles(result);
    } catch (e: unknown) {
      setError((e as Error).message || 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFiles();
  }, []);

  const handleUpload = async () => {
    if (!filename.trim() || !content.trim()) return;

    setUploading(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await api.uploadDocument({ filename: filename.trim(), content });
      setSuccess(`Uploaded ${result.path} (${result.size} bytes)`);
      setFilename('');
      setContent('');
      await loadFiles();
    } catch (e: unknown) {
      setError((e as Error).message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (path: string) => {
    setError(null);
    try {
      await api.deleteDocument(path);
      await loadFiles();
    } catch (e: unknown) {
      setError((e as Error).message || 'Delete failed');
    }
  };

  const validateFilename = (name: string): string | null => {
    if (!name) return null;
    if (name.includes('..') || name.includes('/') || name.includes('\\')) {
      return 'No path separators allowed';
    }
    const ext = name.substring(name.lastIndexOf('.'));
    if (!['.md', '.txt'].includes(ext.toLowerCase())) {
      return 'Only .md and .txt files allowed';
    }
    return null;
  };

  const filenameError = validateFilename(filename);

  return (
    <div className="document-upload">
      <h2>Upload Help Documents</h2>
      <p className="upload-description">
        Upload .md or .txt documents to the help staging area. These can be reviewed and added to the knowledge base.
      </p>

      <div className="upload-form">
        <div className="form-field">
          <label htmlFor="filename">Filename</label>
          <input
            id="filename"
            type="text"
            placeholder="e.g. new-feature-guide.md"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            disabled={uploading}
          />
          {filenameError && <span className="field-error">{filenameError}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="content">Content</label>
          <textarea
            id="content"
            placeholder="Document content..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={8}
            disabled={uploading}
          />
          <span className="field-hint">
            {content.length > 0 ? `${content.length} characters` : ''}
            {content.length > 5 * 1024 * 1024 ? ' (exceeds 5MB limit)' : ''}
          </span>
        </div>

        <button
          className="btn-primary"
          onClick={handleUpload}
          disabled={uploading || !filename.trim() || !content.trim() || filenameError !== null}
        >
          {uploading ? 'Uploading...' : 'Upload Document'}
        </button>
      </div>

      {error && <div className="error-message">{error}</div>}
      {success && <div className="success-message">{success}</div>}

      <h3>Staged Documents</h3>
      {loading ? (
        <div className="loading-state">Loading documents...</div>
      ) : files.length === 0 ? (
        <div className="empty-state">No documents staged yet.</div>
      ) : (
        <div className="files-list">
          {files.map((file) => (
            <div key={file.path} className="file-card">
              <span className="file-name">{file.path.replace('help-staging/', '')}</span>
              <span className="file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button className="btn-danger" onClick={() => handleDelete(file.path)}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
