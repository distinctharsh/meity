import { useEffect, useState } from 'react';

export default function ReportForm({ initial, onCancel, onSaved }) {
  const [form, setForm] = useState({
    title: '',
    type: 'pdf',
    year: '',
    file_url: '',
    nav_item_id: null,
    nav_link: '',
    display_order: '',
    status: 1, // 1 = Active, 2 = Archived, 0 = Deleted
    publish_date: '', 
  });
  const [navOptions, setNavOptions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [attachedFiles, setAttachedFiles] = useState([]); // for group
  const [pendingAttach, setPendingAttach] = useState([]); // buffer uploaded files before save
  const [fileTitles, setFileTitles] = useState({}); // store custom file titles by file_url
  const [fileDates, setFileDates] = useState({});

  useEffect(() => {
    if (initial) {
      // Validate ID before proceeding
      if (!initial.id || initial.id === null || initial.id === undefined || isNaN(initial.id)) {
        console.error('Invalid report ID:', initial.id);
        alert('Invalid report ID. Please refresh the page and try again.');
        onCancel();
        return;
      }

      setForm({
        title: initial.title || '',
        type: initial.type || 'pdf',
        year: initial.year || '',
        file_url: initial.file_url || '',
        nav_item_id: initial.nav_item_id ?? null,
        nav_link: initial.nav_link || '',
        display_order: initial.display_order ?? '',
        status: initial.is_active === 2 ? 2 : (initial.is_active === 0 ? 0 : 1), // Convert to new status system
        publish_date: initial.publish_date ? String(initial.publish_date).slice(0, 10) : '',
      });
      // Load existing files for group if editing
      if (initial.type === 'group') {
        (async () => {
          try {
            setLoadingFiles(true);
            const res = await fetch(`/api/adm/reports/${initial.id}/files`);
            if (!res.ok) {
              console.error('Failed to load files:', res.status);
              setAttachedFiles([]);
              return;
            }
            const data = await res.json();
            setAttachedFiles(data || []);
            // Initialize file titles with existing original_name values
            const titles = {};
            const dates = {};

            (data || []).forEach(f => {
              if (f.file_url) {
                titles[f.file_url] = f.original_name || '';
                dates[f.file_url] = f.publish_date
                  ? String(f.publish_date).slice(0, 10)
                  : '';
              }
            });

            setFileTitles(titles);
            setFileDates(dates);
          } catch (e) {
            console.error('Failed to load files:', e);
            setAttachedFiles([]);
          } finally {
            setLoadingFiles(false);
          }
        })();
      }
    } else {
      const y = new Date().getFullYear();
      setForm((p) => ({ ...p, year: String(y) }));
    }
  }, [initial, onCancel]);

  // Load navigation options for nav_link selector
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/adm/navigation');
        if (!res.ok) return;
        const items = await res.json();

        // Build byId map to walk parent chain
        const byId = new Map(items.map(i => [i.id, i]));
        const labelFor = (it) => {
          let label = it.name || '';
          let p = it.parent_id ? byId.get(it.parent_id) : null;
          const parts = [label];
          while (p) {
            parts.unshift(p.name || '');
            p = p.parent_id ? byId.get(p.parent_id) : null;
          }
          return parts.filter(Boolean).join(' / ');
        };

        // Find Documents parent by link '/documents' or name 'Documents'
        const documentsParent = items.find(it => (it.link === '/documents' || String(it.name).toLowerCase() === 'documents'));
        let filtered = [];
        if (documentsParent) {
          // Only immediate children of Documents
          filtered = items.filter(it => it.parent_id === documentsParent.id && it.is_active !== false && it.link && it.link.trim() !== '');
        } else {
          // Fallback: any active nav items whose link begins with /documents
          filtered = items.filter(it => it.is_active !== false && it.link && String(it.link).startsWith('/documents'));
        }

        const options = filtered.map(it => ({
          id: it.id,
          value: it.id,
          link: it.link,
          label: `${labelFor(it)} — ${it.link.startsWith('/') ? it.link : '/' + it.link}`
        }));
        if (mounted) setNavOptions(options);

        // If editing an existing item that only has nav_link, try to resolve to nav_item_id
        if (initial && initial.nav_item_id == null && initial.nav_link) {
          const match = options.find(o => (o.link === initial.nav_link) || ('/' + String(o.link).replace(/^\//, '') === initial.nav_link) || (o.link === '/' + String(initial.nav_link).replace(/^\//, '')));
          if (match) setForm(p => ({ ...p, nav_item_id: match.id }));
        }
      } catch (e) {
        console.error('Load navigation for report form failed', e);
      }
    })();
    return () => { mounted = false; };
  }, []);

  const update = (k, v) => {
    setForm((p) => {
      const next = { ...p, [k]: v };
      if (k === 'file_url') {
        const u = (v || '').toLowerCase();
        if (u.endsWith('.pdf')) next.type = 'pdf';
        else if (u) next.type = 'link';
      }
      return next;
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      // For non-group: if no file_url yet but user has selected files, try uploading first
      if (form.type !== 'group' && !form.file_url && selectedFiles.length) {
        await uploadFiles(selectedFiles);
      }
      // Basic guard: need title, and for non-group a file_url or a non-empty external link
      if (!form.title) {
        alert('Title is required');
        return;
      }
      if (!form.nav_item_id) {
        alert('Please select a navigation link');
        return;
      }
      if (form.type !== 'group' && !form.file_url) {
        alert('Please upload a file or provide a link URL for this report.');
        return;
      }
      const payload = {
        ...form,
        publish_date: form.publish_date || new Date().toISOString().slice(0, 10),
        year: form.year ? Number(form.year) : null,
        display_order: form.display_order === '' ? null : Number(form.display_order),
        is_active: form.status === 1, 
        is_archived: form.status === 2,
      };
      const url = initial ? `/api/adm/reports/${initial.id}` : '/api/adm/reports';
      const method = 'POST';
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, action: 'update' }) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.message || 'Save failed');
        return;
      }
      // Resolve report id for attaching files
      let reportId = initial?.id;
      if (!reportId) {
        const j = await res.json().catch(() => ({}));
        reportId = j?.id;
      }
      // If group type and we have freshly uploaded files buffered, attach them
      if (form.type === 'group' && pendingAttach.length) {
        await fetch(`/api/adm/reports/${reportId}/files`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: pendingAttach.map(f => ({
              original_name: fileTitles[f.file_path] || f.original_name || f.filename || 'file',
              file_url: f.file_path,
              file_type: f.file_type,
              file_size: f.file_size,
              publish_date: fileDates[f.file_path] || null,
            }))
          })
        });
      }
      // If group type, update existing file titles and status if changed
      if (form.type === 'group' && initial?.id) {
        for (const f of attachedFiles) {
          if (f.id && f.id !== 0) {
            const customTitle = fileTitles[f.file_url];
            const currentStatus = f.is_active === 2 ? 'archived' : (f.is_active === 0 ? 'deleted' : 'active');
            
            // Check if title changed
            const titleChanged = customTitle && customTitle !== f.original_name;
            
            const customDate = fileDates[f.file_url];
            const dateChanged = customDate !== undefined && customDate !== (f.publish_date ? String(f.publish_date).slice(0, 10) : '');
            if (titleChanged || dateChanged || customTitle || customDate) {
              try {
                await fetch(`/api/adm/reports/${initial.id}/files/${f.id}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ original_name: customTitle || f.original_name, status: currentStatus, publish_date: customDate ?? null })
                });
              } catch (e) {
                console.error('Failed to update file title/status', e);
              }
            }
          }
        }
      }
      await onSaved();
    } catch (e) {
      console.error(e);
      alert('Save failed');
    } finally {
      setSaving(false);
    }
  };

  const onChooseFiles = (e) => {
    const files = Array.from(e.target.files || []);
    setSelectedFiles(files);
    // Auto-fill title from first file name if empty
    if (files[0] && !form.title) {
      const base = files[0].name.replace(/\.[^.]+$/, '');
      setForm((p) => ({ ...p, title: base }));
    }
    // For non-group, auto-upload immediately to populate file_url
    if (files.length && form.type !== 'group') {
      // Upload chosen files directly to avoid state timing issues
      uploadFiles(files);
    }
  };

  const uploadFiles = async (filesArg) => {
    const toUpload = Array.isArray(filesArg) ? filesArg : selectedFiles;
    if (!toUpload.length) return;
    setUploading(true);
    try {
      const fd = new FormData();
      toUpload.forEach(f => fd.append('files', f));
      const resp = await fetch('/api/adm/media/upload', { method: 'POST', body: fd });
      if (!resp.ok) {
        const j = await resp.json().catch(() => ({}));
        alert(j.message || 'Upload failed');
        return;
      }
      const j = await resp.json();
      const up = j.files || [];
      if (form.type === 'group') {
        setPendingAttach(prev => [...prev, ...up]);
        const newFiles = up.map(x => ({
          id: 0,
          original_name: x.original_name,
          file_url: x.file_path,
          file_type: x.file_type,
          file_size: x.file_size,
          is_active: 1,
        }));
        setAttachedFiles(prev => [...prev, ...newFiles]);
        // Initialize file titles with original filename as default
        const newTitles = {};
        const newDates = {};
        newFiles.forEach(f => {
          if (f.file_url) {
            newTitles[f.file_url] = f.original_name || '';
            newDates[f.file_url] = new Date().toISOString().slice(0, 10);
          }
        });
        setFileTitles(prev => ({ ...prev, ...newTitles }));
        setFileDates(prev => ({ ...prev, ...newDates }));
      } else {
        // For single report, delete old file before setting new one
        if (up[0]?.file_path && form.file_url && initial?.id) {
          try {
            await fetch(`/api/adm/reports/${initial.id}/delete-file`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ file_url: form.file_url })
            });
          } catch (e) {
            console.error('Failed to delete old file:', e);
          }
        }
        // Set the new file URL
        if (up[0]?.file_path) {setForm(p => ({ ...p, file_url: up[0].file_path, publish_date: p.publish_date || new Date().toISOString().slice(0, 10) }));}
      }
      setSelectedFiles([]);
    } catch (err) {
      console.error('Upload error', err);
      alert('Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const updateFileStatus = async (file, newStatus) => {
    if (!file.id || file.id === 0 || !initial?.id) return;
    
    try {
      const res = await fetch(
        `/api/adm/reports/${initial.id}/files/${file.id}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: newStatus })
        }
      );
      
      if (res.ok) {
        setAttachedFiles(prev => prev.map(f => 
          f.id === file.id 
            ? { ...f, is_active: newStatus === 'archived' ? 2 : (newStatus === 'deleted' ? 0 : 1) }
            : f
        ));
      } else {
        alert('Failed to update file status');
      }
    } catch (e) {
      console.error('Failed to update file status', e);
      alert('Failed to update file status');
    }
  };

  const removeAttachedFile = async (file, index) => {
    
    // First remove from UI
    setAttachedFiles(prev => prev.filter((_, i) => i !== index));
    setPendingAttach(prev =>
      prev.filter(p => p.file_path !== file.file_url)
    );
    // Remove file title
    setFileTitles(prev => {
      const next = { ...prev };
      delete next[file.file_url];
      return next;
    });
    
    // Then delete from database if it's an existing file
    if (file.id && file.id !== 0 && initial?.id) {
      try {
        const res = await fetch(
          `/api/adm/reports/${initial.id}/files`,
          { 
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileId: file.id, action: 'delete' })
          }
        );
        
        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          console.error('Failed to delete file from server:', errorData);
          alert(`Failed to delete file: ${errorData.message || 'Unknown error'}`);
          // Reload files to restore the file in UI if deletion failed
          const reloadRes = await fetch(`/api/adm/reports/${initial.id}/files`);
          if (reloadRes.ok) {
            const reloadedData = await reloadRes.json();
            setAttachedFiles(reloadedData || []);
          }
        } else {
          const responseData = await res.json().catch(() => ({}));
          
          if (!responseData.physicalFileDeleted) {
            console.warn('Physical file was not deleted from server');
            alert('File deleted from database but physical file could not be deleted. Please contact administrator.');
          }
        }
      } catch (e) {
        console.error('Failed to delete file', e);
        alert('Failed to delete file. Please try again.');
        // Reload files to restore the file in UI if deletion failed
        try {
          const reloadRes = await fetch(`/api/adm/reports/${initial.id}/files`);
          if (reloadRes.ok) {
            const reloadedData = await reloadRes.json();
            setAttachedFiles(reloadedData || []);
          }
        } catch (reloadError) {
          console.error('Failed to reload files:', reloadError);
        }
      }
    } else {
      console.log('File ID is invalid or initial ID is missing, skipping database deletion');
    }
  };

  const removeSingleFile = async () => {
    const current = form.file_url;
    // Clear UI immediately
    setForm(p => ({ ...p, file_url: '' }));
    setSelectedFiles([]);
    // Remove from pending attachments buffer if present
    setPendingAttach(prev => prev.filter(p => ((p.file_path || p.file_url) !== current)));

    // If editing an existing report, update the report record to clear file_url
    if (initial?.id) {
      try {
        await fetch(`/api/adm/reports/${initial.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_url: null })
        });
      } catch (e) {
        console.error('Failed to clear report file_url on server', e);
      }
    }
  };


  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700">Title</label>
          <input value={form.title} onChange={(e) => update('title', e.target.value)} required className="mt-1 w-full border rounded px-3 py-2" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Type</label>
          <select value={form.type} onChange={(e) => update('type', e.target.value)} className="mt-1 w-full border rounded px-3 py-2">
            <option value="pdf">PDF</option>
            <option value="group">Group</option>
            <option value="link">Link</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Year</label>
          <input type="number" value={form.year} onChange={(e) => update('year', e.target.value)} className="mt-1 w-full border rounded px-3 py-2" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">
            Nav Link <span className="text-red-500">*</span>
          </label>
          <select
            value={form.nav_item_id || ''}
            onChange={(e) => update('nav_item_id', e.target.value ? Number(e.target.value) : null)}
            className="mt-1 w-full border rounded px-3 py-2"
            required
          >
            <option value="">Select navigation link</option>
            {navOptions.map(opt => (
              <option key={opt.id} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        {form.type !== 'group' && (
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-gray-700">File/Link URL</label>
            <input value={form.file_url} onChange={(e) => update('file_url', e.target.value)} className="mt-1 w-full border rounded px-3 py-2" placeholder="/uploads/report.pdf or https://..." />
            {form.file_url ? (
              <div className="mt-2 flex items-center justify-between">
                <a href={form.file_url} target="_blank" rel="noreferrer" className="text-xs text-blue-600 underline truncate">{form.file_url}</a>
                <button type="button" onClick={removeSingleFile} className="text-red-600 hover:text-red-800 text-sm font-bold">✕</button>
              </div>
            ) : null}
          </div>
        )}

        {form.type !== 'group' && (
          <div>
            <label className="block text-sm font-medium text-gray-700">Published Date</label>
            <input
              type="date"
              value={form.publish_date}
              onChange={(e) => update('publish_date', e.target.value)}
              className="mt-1 w-full border rounded px-3 py-2"
            />
          </div>
        )}

        {/* Inline upload like Media Library */}
        <div className={form.type === 'group' ? 'md:col-span-2' : ''}>
          <label className="block text-sm font-medium text-gray-700">Upload {form.type === 'group' ? 'Files (multiple for group)' : 'File'}</label>
          <input type="file" multiple={form.type === 'group'} onChange={onChooseFiles} accept="image/*,.pdf,.doc,.docx,.txt" className="mt-1 block w-full text-sm" />
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={uploadFiles} disabled={uploading || selectedFiles.length === 0} className="px-3 py-1.5 bg-blue-600 text-white rounded disabled:opacity-50">{uploading ? 'Uploading...' : 'Upload'}</button>
            {selectedFiles.length > 0 && <span className="text-xs text-gray-500">{selectedFiles.length} file(s) selected</span>}
          </div>
        </div>

        {form.type === 'group' && (
          <div className="md:col-span-2">
            <div className="flex items-center justify-between mb-3">
              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Attached Files
                </label>
                <p className="text-xs text-gray-500 mt-1">
                  {attachedFiles.length} file(s) attached
                </p>
              </div>
            </div>

            {loadingFiles ? (
              <div className="text-sm text-gray-500 py-4">
                Loading files...
              </div>
            ) : attachedFiles.length === 0 ? (
              <div className="text-sm text-gray-500 border rounded-md p-4">
                No files attached yet. Upload files above.
              </div>
            ) : (
              <div className="border border-gray-200 rounded-md overflow-hidden">
                {/* Table Header */}
                <div className="hidden md:grid grid-cols-[1.5fr_1.2fr_1fr_100px] gap-3 bg-slate-50 px-3 py-2 border-b text-xs font-semibold text-slate-600">
                  <div>File Title</div>
                  <div>Status / Size</div>
                  <div>Published Date</div>
                  <div className="text-center">Actions</div>
                </div>

                {/* File Rows */}
                <div className="max-h-[500px] overflow-y-auto">
                  {attachedFiles.map((f, idx) => (
                    <div
                      key={f.id || f.file_url || idx}
                      className="grid grid-cols-1 md:grid-cols-[1.5fr_1.2fr_1fr_100px] gap-2 md:gap-3 items-center px-3 py-2 border-b last:border-b-0 hover:bg-slate-50"
                    >
                      {/* File Title */}
                      <div className="min-w-0">
                        <label className="md:hidden text-xs text-gray-500">
                          File Title
                        </label>
                        <input
                          type="text"
                          value={fileTitles[f.file_url] || ''}
                          onChange={(e) =>
                            setFileTitles(prev => ({
                              ...prev,
                              [f.file_url]: e.target.value
                            }))
                          }
                          className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm"
                          placeholder="Enter file title"
                        />
                      </div>
                      
                      {/* File Status & Size */}
                      <div className="flex items-center gap-2 min-w-0">
                        <select
                          value={
                            f.is_active === 2
                              ? 'archived'
                              : f.is_active === 0
                              ? 'deleted'
                              : 'active'
                          }
                          onChange={(e) => updateFileStatus(f, e.target.value)}
                          className="w-[95px] border rounded px-1.5 py-1.5 text-xs"
                        >
                          <option value="active">Active</option>
                          <option value="archived">Archived</option>
                          <option value="deleted">Deleted</option>
                        </select>

                        <span className="text-xs text-gray-500 whitespace-nowrap">
                          {f.file_size || 'Unknown'}
                        </span>
                      </div>


                      {/* Published Date */}
                      <div>
                        <label className="md:hidden text-xs text-gray-500">
                          Published Date
                        </label>
                        <input
                          type="date"
                          value={fileDates[f.file_url] || ''}
                          onChange={(e) =>
                            setFileDates(prev => ({
                              ...prev,
                              [f.file_url]: e.target.value
                            }))
                          }
                          className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm"
                        />
                      </div>

                      {/* Actions */}
                      <div className="flex items-center justify-start md:justify-center gap-2">
                        <a
                          href={f.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="View File"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="17"
                            height="17"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/>
                            <circle cx="12" cy="12" r="3"/>
                          </svg>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700">Display Order</label>
          <input type="number" value={form.display_order} onChange={(e) => update('display_order', e.target.value)} className="mt-1 w-full border rounded px-3 py-2" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Status</label>
          <select
            value={form.status}
            onChange={(e) => update('status', Number(e.target.value))}
            className="mt-1 w-full border rounded px-3 py-2"
          >
            <option value={1}>Active</option>
            <option value={2}>Archived</option>
            <option value={0}>Deleted (Soft Delete)</option>
          </select>
        </div>
      </div>
      <div className="sticky bottom-0 z-20 bg-white border-t border-gray-200 py-3 px-2 mt-4 flex justify-end gap-3 shadow-[0_-4px_10px_rgba(0,0,0,0.05)]">
        <button
          type="button"
          onClick={onCancel}
          className="px-5 py-2 border border-gray-300 rounded-md text-gray-700 bg-white hover:bg-gray-50"
        >
          Cancel
        </button>

        <button
          type="submit"
          disabled={saving || uploading}
          className="px-5 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60"
        >
          {saving ? 'Saving...' : (initial ? 'Update' : 'Create')}
        </button>
      </div>

    </form>
  );
}
