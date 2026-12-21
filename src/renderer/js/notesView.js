window.TraderZ = window.TraderZ || {};

(function () {
  async function renderNotesView(container) {
    const { utils, toast, modal } = window.TraderZ;
    const { escapeHtml, debounce, formatDateTime, getMediaUrl } = utils;

    let notes = [];
    let collections = [];
    let selectedNoteId = null;
    let searchQuery = '';
    let viewFilter = 'all'; // 'all' | 'standalone' | 'collections'
    let selectedCollectionFilter = ''; // '' | collectionId
    let isEditing = false;
    let activePasteHandler = null;

    function detachPasteHandler() {
      if (activePasteHandler) {
        document.removeEventListener('paste', activePasteHandler);
        activePasteHandler = null;
      }
    }

    async function fetchNotes() {
      let collectionIdParam = 'all';
      if (viewFilter === 'standalone') {
        collectionIdParam = 'standalone';
      } else if (viewFilter === 'collections') {
        collectionIdParam = selectedCollectionFilter ? Number(selectedCollectionFilter) : 'collections';
      } else if (selectedCollectionFilter) {
        collectionIdParam = Number(selectedCollectionFilter);
      }

      [collections, notes] = await Promise.all([
        window.api.notes.listCollections(),
        window.api.notes.list({ search: searchQuery, collectionId: collectionIdParam })
      ]);

      if (selectedNoteId && !notes.some((n) => n.id === selectedNoteId)) {
        selectedNoteId = notes[0]?.id || null;
        isEditing = false;
      } else if (!selectedNoteId && notes.length > 0 && !isEditing) {
        selectedNoteId = notes[0].id;
      }
      renderCollectionFilterDropdown();
      renderListAndDetail();
    }

    function renderCollectionFilterDropdown() {
      const sel = container.querySelector('#notesCollectionSelect');
      if (!sel) return;
      const show = viewFilter === 'collections' || viewFilter === 'all';
      sel.style.display = show ? 'block' : 'none';
      sel.innerHTML = `
        <option value="">All Collections</option>
        ${collections
          .map(
            (c) =>
              `<option value="${c.id}" ${
                String(selectedCollectionFilter) === String(c.id) ? 'selected' : ''
              }>${escapeHtml(c.name)}</option>`
          )
          .join('')}
      `;
    }

    function openCreateOrEditForm(existing = null) {
      detachPasteHandler();
      isEditing = true;
      const detailPanel = container.querySelector('#noteDetailPanel');

      const formState = {
        title: existing ? existing.title : '',
        description: existing ? existing.description : '',
        collectionId: existing && existing.collectionId ? String(existing.collectionId) : '',
        existingImages: existing
          ? Array.isArray(existing.images) && existing.images.length > 0
            ? [...existing.images]
            : existing.imagePath
              ? [{ id: null, imagePath: existing.imagePath }]
              : []
          : [],
        newImages: []
      };

      function renderForm() {
        const totalImages = formState.existingImages.length + formState.newImages.length;
        const galleryItems = [
          ...formState.existingImages.map((img, idx) => ({
            kind: 'existing',
            idx,
            src: getMediaUrl(img.imagePath, Date.now())
          })),
          ...formState.newImages.map((img, idx) => ({
            kind: 'new',
            idx,
            src: img.dataUrl
          }))
        ];

        const previewHtml =
          totalImages === 0
            ? '<span class="text-muted" style="font-size:12px;">No images attached. Upload one or more PNG, JPG, JPEG, or WebP files, or press Ctrl+V to paste images from your clipboard.</span>'
            : `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:10px;">
                ${galleryItems
                  .map(
                    (item) => `
                  <div style="position:relative; border:1px solid var(--border-color); border-radius:6px; overflow:hidden; background:var(--bg-surface);">
                    <img src="${item.src}" alt="Note Image" style="width:100%; height:110px; object-fit:cover; display:block;" />
                    <button type="button" class="btn btn-danger btn-xs remove-note-img-btn" data-kind="${item.kind}" data-idx="${item.idx}" style="position:absolute; top:4px; right:4px; padding:2px 6px;" title="Remove">✕</button>
                  </div>`
                  )
                  .join('')}
              </div>`;

        const hasImage = totalImages > 0;

        detailPanel.innerHTML = `
          <div class="section-card">
            <h2 class="section-title">${existing ? 'Edit Note' : 'New Personal Note'}</h2>
            <div id="noteErrBox" class="form-error-inline" style="display:none;"></div>
            <form id="noteForm">
              <div class="form-row-2">
                <div class="form-group">
                  <label class="form-label" for="noteTitleInput">Title *</label>
                  <input id="noteTitleInput" type="text" class="form-input" value="${escapeHtml(
                    formState.title
                  )}" placeholder="Enter note title..." required />
                </div>
                <div class="form-group">
                  <label class="form-label" for="noteCollectionInput">Collection <span class="form-label-muted">(optional)</span></label>
                  <select id="noteCollectionInput" class="form-select">
                    <option value="">Standalone / No Collection</option>
                    ${collections
                      .map(
                        (c) =>
                          `<option value="${c.id}" ${
                            String(formState.collectionId) === String(c.id) ? 'selected' : ''
                          }>${escapeHtml(c.name)}</option>`
                      )
                      .join('')}
                  </select>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">Images <span class="form-label-muted">(optional · PNG, JPG, JPEG, WebP · Upload multiple or Ctrl+V paste)</span></label>
                <div class="screenshot-box">
                  <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="button" id="uploadNoteImageBtn" class="btn btn-secondary btn-sm">
                      + Add Image(s)
                    </button>
                    ${
                      hasImage
                        ? '<button type="button" id="removeNoteImageBtn" class="btn btn-ghost btn-sm text-danger">Clear All</button>'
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
        detailPanel.querySelector('#noteCollectionInput').addEventListener('change', (e) => {
          formState.collectionId = e.target.value;
        });
        descInput.addEventListener('input', (e) => {
          formState.description = e.target.value;
        });

        detailPanel.querySelector('#uploadNoteImageBtn').addEventListener('click', async () => {
          try {
            const picked = await window.api.notes.pickImageFiles();
            if (!picked || picked.length === 0) return;
            formState.newImages.push(...picked);
            renderForm();
          } catch (err) {
            toast.show(err.message || 'Failed to load image(s).', 'error');
          }
        });

        const removeBtn = detailPanel.querySelector('#removeNoteImageBtn');
        if (removeBtn) {
          removeBtn.addEventListener('click', () => {
            formState.existingImages = [];
            formState.newImages = [];
            renderForm();
          });
        }

        detailPanel.querySelectorAll('.remove-note-img-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const kind = btn.dataset.kind;
            const idx = Number(btn.dataset.idx);
            if (kind === 'existing') formState.existingImages.splice(idx, 1);
            else formState.newImages.splice(idx, 1);
            renderForm();
          });
        });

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
                  collectionId: formState.collectionId ? Number(formState.collectionId) : null,
                  keptImageIds: formState.existingImages.filter((i) => i.id !== null).map((i) => i.id),
                  newImages: formState.newImages
                })
              : await window.api.notes.create({
                  title,
                  description,
                  collectionId: formState.collectionId ? Number(formState.collectionId) : null,
                  images: formState.newImages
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
          formState.newImages.push({
            dataUrl: reader.result,
            mimeType,
            originalName: `clipboard${ext}`
          });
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

      const noteImages =
        Array.isArray(selected.images) && selected.images.length > 0
          ? selected.images.map((i) => i.imagePath)
          : selected.imagePath
            ? [selected.imagePath]
            : [];

      const imageSectionHtml =
        noteImages.length > 0
          ? `<div style="display:flex; flex-direction:column; gap:12px; margin-bottom:16px;">
              ${noteImages
                .map(
                  (imgPath, idx) =>
                    `<img
                       src="${getMediaUrl(imgPath, selected.updatedAt)}"
                       alt="${escapeHtml(selected.title)} image ${idx + 1}"
                       class="screenshot-detail-img"
                       onerror="this.outerHTML='<div class=\\'empty-state\\' style=\\'padding:18px;\\'>Note image file is missing or unreadable on disk.</div>'"
                     />`
                )
                .join('')}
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
          <p class="page-subtitle">Standalone notes, collections, and images scoped to your account</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" id="newCollectionBtn" class="btn btn-secondary">+ New Collection</button>
          <button type="button" id="newNoteBtn" class="btn btn-primary">+ New Note</button>
        </div>
      </div>

      <div class="notes-layout">
        <div class="notes-list-panel">
          <div class="segmented-control" style="width:100%; justify-content:space-between;">
            <button type="button" class="segmented-btn notes-view-btn active" data-view="all" style="flex:1; padding:5px 8px; font-size:12px;">All Notes</button>
            <button type="button" class="segmented-btn notes-view-btn" data-view="standalone" style="flex:1; padding:5px 8px; font-size:12px;">Standalone</button>
            <button type="button" class="segmented-btn notes-view-btn" data-view="collections" style="flex:1; padding:5px 8px; font-size:12px;">Collections</button>
          </div>
          <select id="notesCollectionSelect" class="form-select"></select>
          <input id="notesSearchInput" type="search" class="form-input" placeholder="Search notes..." />
          <div id="notesListItems" class="notes-items"></div>
        </div>
        <div id="noteDetailPanel"></div>
      </div>
    `;

    container
      .querySelector('#newNoteBtn')
      .addEventListener('click', () => openCreateOrEditForm(null));

    container.querySelector('#newCollectionBtn').addEventListener('click', () => {
      const body = document.createElement('div');
      body.innerHTML = `
        <div id="colErrBox" class="form-error-inline" style="display:none;"></div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="newColNameInput">Collection Name</label>
          <input id="newColNameInput" type="text" class="form-input" placeholder="e.g. Playbook Setups, Psychology" />
        </div>
      `;
      const footer = document.createElement('div');
      footer.style.display = 'flex';
      footer.style.gap = '8px';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary';
      cancelBtn.textContent = 'Cancel';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-primary';
      saveBtn.textContent = 'Create';
      footer.appendChild(cancelBtn);
      footer.appendChild(saveBtn);

      const m = modal.open({ title: 'New Note Collection', bodyEl: body, footerEl: footer, size: 'sm' });
      const inp = body.querySelector('#newColNameInput');
      const errBox = body.querySelector('#colErrBox');
      setTimeout(() => inp.focus(), 20);

      const submit = async () => {
        const name = inp.value.trim();
        if (!name) {
          errBox.textContent = 'Collection name cannot be empty.';
          errBox.style.display = 'block';
          return;
        }
        saveBtn.disabled = true;
        try {
          await window.api.notes.createCollection(name);
          toast.show(`Collection "${name}" created.`, 'success');
          m.close();
          await fetchNotes();
        } catch (err) {
          errBox.textContent = err.message || 'Failed to create collection.';
          errBox.style.display = 'block';
          saveBtn.disabled = false;
        }
      };
      cancelBtn.addEventListener('click', () => m.close());
      saveBtn.addEventListener('click', submit);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      });
    });

    container.querySelectorAll('.notes-view-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.notes-view-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        viewFilter = btn.dataset.view;
        if (viewFilter === 'standalone') {
          selectedCollectionFilter = '';
        }
        fetchNotes();
      });
    });

    container.querySelector('#notesCollectionSelect').addEventListener('change', (e) => {
      selectedCollectionFilter = e.target.value;
      fetchNotes();
    });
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
