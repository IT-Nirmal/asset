import React, { useState, useEffect, useRef } from 'react';
import { Camera, Upload, Trash2, X, Image as ImageIcon, ZoomIn } from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../common/Toast';

const LABELS = ['Front View', 'Back View', 'Serial Sticker', 'Damage Proof', 'Handover', 'Return', 'Accessories', 'Condition'];

export default function AssetPhotoGallery({ assetId }) {
  const { isAdmin, isSuperAdmin } = useAuth();
  const canEdit = isAdmin || isSuperAdmin;
  const toast = useToast();
  const fileRef = useRef(null);

  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [label, setLabel] = useState('Condition');
  const [notes, setNotes] = useState('');
  const [previewPhoto, setPreviewPhoto] = useState(null);

  const loadPhotos = async () => {
    if (!assetId) return;
    setLoading(true);
    try {
      const res = await api.getAssetPhotos(assetId);
      setPhotos(res?.data || []);
    } catch {
      setPhotos([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPhotos();
  }, [assetId]);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, WEBP, GIF).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Image must be 8 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      setUploading(true);
      try {
        const res = await api.uploadAssetPhoto(assetId, {
          dataUrl: reader.result,
          fileName: file.name,
          label,
          stage: label === 'Handover' || label === 'Return' ? label : 'Inspection',
          notes,
        });
        setPhotos(res?.photos || []);
        setNotes('');
        toast.success('Photo saved to localpic storage!');
      } catch (err) {
        toast.error(err.message || 'Upload failed');
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDelete = async (photoId) => {
    if (!window.confirm('Delete this photo from localpic storage?')) return;
    try {
      const res = await api.deleteAssetPhoto(assetId, photoId);
      setPhotos(res?.photos || []);
      if (previewPhoto?.id === photoId) setPreviewPhoto(null);
      toast.success('Photo removed');
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
          <Camera size={16} color="var(--primary)" />
          <span>Asset Photos — localpic ({photos.length})</span>
        </div>
      </div>

      {canEdit && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.5rem',
            alignItems: 'center',
            padding: '0.65rem 0.75rem',
            borderRadius: '8px',
            backgroundColor: 'var(--bg-surface-raised)',
            border: '1px solid var(--border-default)',
          }}
        >
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="form-select"
            style={{ width: 'auto', fontSize: '0.78rem', padding: '0.3rem 0.5rem' }}
          >
            {LABELS.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Optional note (e.g. minor scratch on lid)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="form-control"
            style={{ flex: 1, minWidth: '160px', fontSize: '0.78rem', padding: '0.3rem 0.6rem' }}
          />
          <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} style={{ display: 'none' }} />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="btn btn-primary btn-xs"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <Upload size={13} />
            <span>{uploading ? 'Uploading...' : 'Upload Photo'}</span>
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Loading photos...</div>
      ) : photos.length === 0 ? (
        <div
          style={{
            padding: '1.25rem',
            borderRadius: '8px',
            border: '1px dashed var(--border-default)',
            textAlign: 'center',
            fontSize: '0.8rem',
            color: 'var(--text-muted)',
          }}
        >
          <ImageIcon size={22} style={{ margin: '0 auto 0.35rem', opacity: 0.45 }} />
          <div>No condition photos uploaded yet.</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '0.65rem' }}>
          {photos.map((p) => {
            const imgSrc = api.getLocalPicUrl(p.url);
            return (
              <div
                key={p.id}
                style={{
                  border: '1px solid var(--border-default)',
                  borderRadius: '8px',
                  overflow: 'hidden',
                  backgroundColor: 'var(--bg-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div
                  onClick={() => setPreviewPhoto({ ...p, imgSrc })}
                  style={{ position: 'relative', height: '104px', cursor: 'pointer', backgroundColor: '#0f172a10' }}
                >
                  <img
                    src={imgSrc}
                    alt={p.label}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      top: '6px',
                      left: '6px',
                      padding: '0.1rem 0.4rem',
                      borderRadius: '4px',
                      fontSize: '0.64rem',
                      fontWeight: 700,
                      backgroundColor: 'rgba(15,23,42,0.75)',
                      color: '#fff',
                    }}
                  >
                    {p.label}
                  </span>
                </div>
                <div style={{ padding: '0.4rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.25rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {p.notes || new Date(p.uploadedAt).toLocaleDateString('en-GB')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.15rem', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon btn-xs"
                      onClick={() => setPreviewPhoto({ ...p, imgSrc })}
                      title="Preview"
                    >
                      <ZoomIn size={12} />
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-xs"
                        style={{ color: '#ef4444' }}
                        onClick={() => handleDelete(p.id)}
                        title="Delete photo"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewPhoto && (
        <div
          className="modal-overlay"
          style={{ zIndex: 9999 }}
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '90vw',
              maxHeight: '90vh',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: '10px',
              overflow: 'hidden',
              boxShadow: '0 25px 50px rgba(0,0,0,0.45)',
            }}
          >
            <div style={{ padding: '0.65rem 1rem', borderBottom: '1px solid var(--border-default)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{previewPhoto.label}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Uploaded by {previewPhoto.uploadedBy} on {new Date(previewPhoto.uploadedAt).toLocaleString('en-IN')}
                  {previewPhoto.notes ? ` • ${previewPhoto.notes}` : ''}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-icon btn-xs" onClick={() => setPreviewPhoto(null)}>
                <X size={16} />
              </button>
            </div>
            <img
              src={previewPhoto.imgSrc}
              alt={previewPhoto.label}
              style={{ maxWidth: '88vw', maxHeight: '78vh', objectFit: 'contain', display: 'block', backgroundColor: '#090d16' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
