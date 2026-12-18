window.TraderZ = window.TraderZ || {};

(function () {
  async function renderNotesView(container) {
    const { utils, toast, modal } = window.TraderZ;
    const { escapeHtml, debounce, formatDateTime, getMediaUrl } = utils;

    let notes = [];
    let selectedNoteId = null;
    let searchQuery = '';
    let isEditing = false;
    let activePasteHandler = null;

    function detachPasteHandler() {
      if (activePasteHandler) {
        document.removeEventListener('paste', activePasteHandler);
        activePasteHandler = null;
      }
    }

    async function fetchNotes() {
      notes = await window.api.notes.list(searchQuery);
      if (selectedNoteId && !notes.some((n) => n.id === selectedNoteId)) {
        selectedNoteId = notes[0]?.id || null;
        isEditing = false;
      } else if (!selectedNoteId && notes.length > 0 && !isEditing) {
        selectedNoteId = notes[0].id;
      }
      renderListAndDetail();
    }

    function openCreateOrEditForm(existing = null) {
      detachPasteHandler();
      isEditing = true;
      const detailPanel = container.querySelector('#noteDetailPanel');

      const formState = {
        title: existing ? existing.title : '',
        description: existing ? existing.description : '',
        imageAction: existing && existing.imagePath ? 'keep' : 'none',
        existingImagePath: existing ? existing.imagePath : null,
        newImage: null
      };

      function renderForm() {
        let previewHtml =
          '<span class="text-muted" style="font-size:12px;">No image attached. Upload a PNG, JPG, JPEG, or WebP file, or press Ctrl+V to paste an image from your clipboard.</span>';
        if (formState.newImage && formState.newImage.dataUrl) {
          previewHtml = `<img src="${formState.newImage.dataUrl}" alt="Note Image Preview" class="screenshot-preview-img" />`;
        } else if (formState.imageAction === 'keep' && formState.existingImagePath) {
          const src = getMediaUrl(formState.existingImagePath, Date.now());
          previewHtml = `<img src="${src}" alt="Existing Note Image" class="screenshot-preview-img" onerror="this.outerHTML='<div class=\\'text-muted\\' style=\\'font-size:12px;\\'>Existing image file is missing or unreadable.</div>'" />`;
        }

        const hasImage = Boolean(
          formState.newImage || (formState.imageAction === 'keep' && formState.existingImagePath)
        );

        detailPanel.innerHTML = `
          <div class="section-card">
            <h2 class="section-title">${existing ? 'Edit Note' : 'New Personal Note'}</h2>
            <div id="noteErrBox" class="form-error-inline" style="display:none;"></div>
            <form id="noteForm">
              <div class="form-group">
                <label class="form-label" for="noteTitleInput">Title *</label>
                <input id="noteTitleInput" type="text" class="form-input" value="${escapeHtml(
                  formState.title
                )}" placeholder="Enter note title..." required />
              </div>

              <div class="form-group">
                <label class="form-label">Image <span class="form-label-muted">(optional · PNG, JPG, JPEG, WebP · Upload or Ctrl+V paste)</span></label>
                <div class="screenshot-box">
                  <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="button" id="uploadNoteImageBtn" class="btn btn-secondary btn-sm">
                      ${hasImage ? 'Replace Image' : 'Upload Image'}
                    </button>
                    ${
                      hasImage
                        ? '<button type="button" id="removeNoteImageBtn" class="btn btn-ghost btn-sm text-danger">Remove Image</button>'
                        : ''
                    }
                  </div>
                  <div>${previewHtml}</div>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="noteDescInput">Description</label>
                <textarea id="noteDescInput" class="form-textarea" style="min-height:220px;" placeholder="Write trading observations, market lessons, or journal entries...">${escapeHtml(
                  formState.description
                )}</textarea>
              </div>
              <div style="display:flex; gap:10px; justify-content:flex-end;">
                <button type="button" id="cancelNoteBtn" class="btn btn-secondary">Cancel</button>
                <button type="submit" id="saveNoteBtn" class="btn btn-primary">${
                  existing ? 'Save Changes' : 'Create Note'
                }</button>
              </div>
            </form>
          </div>
        `;

        const titleInput = detailPanel.querySelector('#noteTitleInput');
        const descInput = detailPanel.querySelector('#noteDescInput');

        titleInput.addEventListener('input', (e) => {
          formState.title = e.target.value;
        });
        descInput.addEventListener('input', (e) => {
          formState.description = e.target.value;
        });

        detailPanel.querySelector('#uploadNoteImageBtn').addEventListener('click', async () => {
          try {
            const picked = await window.api.notes.pickImageFile();
            if (!picked) return;
            formState.newImage = picked;
            formState.imageAction = 'replace';
            renderForm();
          } catch (err) {
            toast.show(err.message || 'Failed to load image.', 'error');
          }
        });

        const removeBtn = detailPanel.querySelector('#removeNoteImageBtn');
        if (removeBtn) {
          removeBtn.addEventListener('click', () => {
            formState.newImage = null;
            formState.imageAction = existing ? 'remove' : 'none';
            renderForm();
          });
        }

        detailPanel.querySelector('#cancelNoteBtn').addEventListener('click', () => {
          detachPasteHandler();
          isEditing = false;
          renderListAndDetail();
        });

        detailPanel.querySelector('#noteForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const title = formState.title.trim();
          const description = formState.description;
          const errBox = detailPanel.querySelector('#noteErrBox');
          const saveBtn = detailPanel.querySelector('#saveNoteBtn');

          if (!title) {
            errBox.textContent = 'Note title cannot be empty.';
            errBox.style.display = 'block';
            return;
          }

          saveBtn.disabled = true;
          try {
            const saved = existing
              ? await window.api.notes.update(existing.id, {
                  title,
                  description,
                  imageAction: formState.imageAction,
                  image: formState.newImage
                })
              : await window.api.notes.create({
                  title,
                  description,
                  image: formState.newImage
                });
            detachPasteHandler();
            selectedNoteId = saved.id;
            isEditing = false;
            toast.show(existing ? 'Note updated.' : 'Note created.', 'success');
            await fetchNotes();
          } catch (err) {
            errBox.textContent = err.message || 'Failed to save note.';
            errBox.style.display = 'block';
            saveBtn.disabled = false;
          }
        });
      }

      activePasteHandler = (e) => {
        if (!isEditing) return;
        const items =
          e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
        const imageItem = items.find((it) => it.type && it.type.startsWith('image/'));
        if (!imageItem) return;

        const file = imageItem.getAsFile();
        if (!file) return;
        e.preventDefault();

        if (file.size > 15 * 1024 * 1024) {
          toast.show('Pasted image exceeds the 15 MB size limit.', 'error');
          return;
        }

        const reader = new FileReader();
        reader.onload = () => {
          const mimeType = file.type || 'image/png';
          const ext =
            mimeType === 'image/jpeg' ? '.jpg' : mimeType === 'image/webp' ? '.webp' : '.png';
          formState.newImage = {
            dataUrl: reader.result,
            mimeType,
            originalName: `clipboard${ext}`
          };
          formState.imageAction = 'replace';
          toast.show('Image pasted from clipboard.', 'success');
          renderForm();
        };
        reader.readAsDataURL(file);
      };

      document.addEventListener('paste', activePasteHandler);
      renderForm();
      const firstInput = detailPanel.querySelector('#noteTitleInput');
      if (firstInput) firstInput.focus();
    }

    function renderListAndDetail() {
      const listEl = container.querySelector('#notesListItems');
      const detailEl = container.querySelector('#noteDetailPanel');
      if (!listEl || !detailEl) return;

      if (notes.length === 0) {
        listEl.innerHTML = `<div class="text-muted" style="font-size:13px; padding:12px 4px;">No notes found.</div>`;
      } else {
        listEl.innerHTML = notes
          .map(
            (n) => `
          <button type="button" class="note-item-btn ${n.id === selectedNoteId ? 'active' : ''}" data-note-id="${n.id}">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
              <div class="note-item-title">${escapeHtml(n.title)}</div>
              ${n.imagePath ? '<span class="badge badge-neutral">Image</span>' : ''}
            </div>
            <div class="note-item-preview">${escapeHtml(n.description || 'No description')}</div>
            <div class="text-muted" style="font-size:11px; margin-top:4px;">${escapeHtml(
              formatDateTime(n.updatedAt)
            )}</div>
          </button>`
          )
          .join('');

        listEl.querySelectorAll('.note-item-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            detachPasteHandler();
            selectedNoteId = Number(btn.dataset.noteId);
            isEditing = false;
            renderListAndDetail();
          });
        });
      }

      if (isEditing) return;

      const selected = notes.find((n) => n.id === selectedNoteId);
      if (!selected) {
        detailEl.innerHTML = `
          <div class="empty-state">
            <h3>Select or create a note</h3>
            <p>Keep private trading reflections, session reviews, and chart screenshots here.</p>
            <button type="button" id="emptyNewNoteBtn" class="btn btn-primary">+ New Note</button>
          </div>
        `;
        detailEl
          .querySelector('#emptyNewNoteBtn')
          .addEventListener('click', () => openCreateOrEditForm(null));
        return;
      }

      const imageSectionHtml = selected.imagePath
        ? `<div style="margin-bottom:16px;">
             <img
               src="${getMediaUrl(selected.imagePath, selected.updatedAt)}"
               alt="${escapeHtml(selected.title)} image"
               class="screenshot-detail-img"
               onerror="this.outerHTML='<div class=\\'empty-state\\' style=\\'padding:18px;\\'>Note image file is missing or unreadable on disk.</div>'"
             />
           </div>`
        : '';

      detailEl.innerHTML = `
        <div class="section-card">
          <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:12px; margin-bottom:14px; padding-bottom:14px; border-bottom:1px solid var(--border-color);">
            <div>
              <h2 style="margin:0 0 4px;">${escapeHtml(selected.title)}</h2>
              <div class="text-muted" style="font-size:12px;">
                Created: ${escapeHtml(formatDateTime(selected.createdAt))} · Updated: ${escapeHtml(
        formatDateTime(selected.updatedAt)
      )}
              </div>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" id="editNoteBtn" class="btn btn-secondary btn-sm">Edit</button>
              <button type="button" id="deleteNoteBtn" class="btn btn-danger btn-sm">Delete</button>
            </div>
          </div>
          ${imageSectionHtml}
          <div style="white-space:pre-wrap; line-height:1.65; min-height:180px;">${
            selected.description
              ? escapeHtml(selected.description)
              : '<span class="text-muted">No description text.</span>'
          }</div>
        </div>
      `;

      detailEl
        .querySelector('#editNoteBtn')
        .addEventListener('click', () => openCreateOrEditForm(selected));
      detailEl.querySelector('#deleteNoteBtn').addEventListener('click', async () => {
        const ok = await modal.confirm({
          title: 'Delete Note',
          message: `Delete "${selected.title}" permanently?`,
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await window.api.notes.delete(selected.id);
          toast.show('Note deleted.', 'success');
          selectedNoteId = null;
          await fetchNotes();
        } catch (err) {
          toast.show(err.message || 'Failed to delete note.', 'error');
        }
      });
    }

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Personal Notes</h1>
          <p class="page-subtitle">Private notes and images scoped to your account</p>
        </div>
        <button type="button" id="newNoteBtn" class="btn btn-primary">+ New Note</button>
      </div>

      <div class="notes-layout">
        <div class="notes-list-panel">
          <input id="notesSearchInput" type="search" class="form-input" placeholder="Search notes..." />
          <div id="notesListItems" class="notes-items"></div>
        </div>
        <div id="noteDetailPanel"></div>
      </div>
    `;

    container
      .querySelector('#newNoteBtn')
      .addEventListener('click', () => openCreateOrEditForm(null));
    container.querySelector('#notesSearchInput').addEventListener(
      'input',
      debounce((e) => {
        searchQuery = e.target.value;
        fetchNotes();
      }, 200)
    );

    await fetchNotes();

    return () => {
      detachPasteHandler();
    };
  }

  window.TraderZ.notesView = { render: renderNotesView };
})();
