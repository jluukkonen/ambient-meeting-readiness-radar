const api = window.ambientOrb;
const API_BASE = api.apiBase.replace(/\/+$/, '');

const orbWrap = document.getElementById('orb-wrap');
const orbEl = document.getElementById('orb');
const statusDot = document.getElementById('status-dot');
const whisperEl = document.getElementById('whisper');

const triageCard = document.getElementById('triage-card');
const triageFileBadge = document.getElementById('triage-file-badge');
const triageReason = document.getElementById('triage-reason');
const triageExcerpt = document.getElementById('triage-excerpt');
const triageTitleInput = document.getElementById('triage-title');
const triageProjectSelect = document.getElementById('triage-project');
const triageFolderInput = document.getElementById('triage-folder');
const triageSubmitBtn = document.getElementById('triage-submit');
const triageCancelBtn = document.getElementById('triage-cancel');
const triageCloseBtn = document.getElementById('triage-close');
const triageOpenAppBtn = document.getElementById('triage-open-app');

const askCard = document.getElementById('ask-card');
const askStatus = document.getElementById('ask-status');
const askForm = document.getElementById('ask-form');
const askInput = document.getElementById('ask-input');
const askSendBtn = document.getElementById('ask-send');
const askReply = document.getElementById('ask-reply');
const askCloseBtn = document.getElementById('ask-close');
const askOpenAppBtn = document.getElementById('ask-open-app');
const askQuitBtn = document.getElementById('ask-quit');

let cachedProjects = [];
let activeFilePayload = null;
let activeProposal = null;
let whisperTimer = null;
let orbStateTimer = null;

// ============================================================================
// Click-through hit-testing (transparent areas pass clicks right through!)
// ============================================================================
let currentlyIgnoring = true;
let isDraggingWindow = false;
let isDraggingFile = false;

function updateIgnoreMouse(ignore) {
  if (ignore === currentlyIgnoring) return;
  currentlyIgnoring = ignore;
  api.setIgnoreMouse(ignore);
}

window.addEventListener('pointermove', (e) => {
  if (isDraggingWindow || isDraggingFile) {
    updateIgnoreMouse(false);
    return;
  }
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const overInteractive = Boolean(el && el.closest('[data-interactive="true"]'));
  updateIgnoreMouse(!overInteractive);
});

window.addEventListener('blur', () => {
  if (!isDraggingFile) {
    updateIgnoreMouse(true);
  }
});

// ============================================================================
// Orb visual state & whisper helper
// ============================================================================
function setOrbState(state, autoResetMs = 0) {
  if (orbStateTimer) clearTimeout(orbStateTimer);
  orbWrap.classList.remove('drag-ready', 'thinking', 'done');
  if (state && state !== 'idle') {
    orbWrap.classList.add(state);
  }
  if (autoResetMs > 0) {
    orbStateTimer = setTimeout(() => {
      orbWrap.classList.remove('drag-ready', 'thinking', 'done');
    }, autoResetMs);
  }
}

function showWhisper(text, durationMs = 2800) {
  if (whisperTimer) clearTimeout(whisperTimer);
  whisperEl.textContent = text;
  whisperEl.classList.remove('hidden');
  if (durationMs > 0) {
    whisperTimer = setTimeout(() => {
      whisperEl.classList.add('hidden');
    }, durationMs);
  }
}

function hideWhisper() {
  if (whisperTimer) clearTimeout(whisperTimer);
  whisperEl.classList.add('hidden');
}

// ============================================================================
// Live Ambient Server & Ollama status check
// ============================================================================
async function refreshAmbientStatus() {
  try {
    const [aiRes, stateRes] = await Promise.all([
      fetch(`${API_BASE}/api/personal/ai-status`),
      fetch(`${API_BASE}/api/personal/state`),
    ]);
    if (aiRes.ok) {
      const status = await aiRes.json();
      statusDot.classList.remove('offline');
      statusDot.classList.add('online');
      askStatus.textContent = status.ollamaReachable
        ? `Connected · Ollama (${status.model || 'qwen3.5:4b'})`
        : 'Connected · Local Relate Engine';
    }
    if (stateRes.ok) {
      const state = await stateRes.json();
      cachedProjects = Array.isArray(state.projects) ? state.projects : [];
    }
  } catch {
    statusDot.classList.remove('online');
    statusDot.classList.add('offline');
    askStatus.textContent = 'Ambient server offline — run npm run dev';
  }
}

void refreshAmbientStatus();
setInterval(() => void refreshAmbientStatus(), 15_000);

// ============================================================================
// Drag Orb to Reposition OR Click to Toggle Quick Ask Popover
// ============================================================================
let pointerDownInfo = null;

orbEl.addEventListener('pointerdown', (e) => {
  if (e.button === 2) {
    // Right-click opens Quick Ask / Quit menu
    triageCard.classList.add('hidden');
    askCard.classList.remove('hidden');
    return;
  }
  if (e.button !== 0) return;
  isDraggingWindow = true;
  pointerDownInfo = {
    lastX: e.screenX,
    lastY: e.screenY,
    moved: false,
  };
  orbEl.setPointerCapture(e.pointerId);
});

orbEl.addEventListener('pointermove', (e) => {
  if (!isDraggingWindow || !pointerDownInfo) return;
  const dx = e.screenX - pointerDownInfo.lastX;
  const dy = e.screenY - pointerDownInfo.lastY;
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
    pointerDownInfo.moved = true;
    pointerDownInfo.lastX = e.screenX;
    pointerDownInfo.lastY = e.screenY;
    api.moveWindowBy(dx, dy);
  }
});

orbEl.addEventListener('pointerup', (e) => {
  if (!isDraggingWindow) return;
  const wasMoved = pointerDownInfo?.moved;
  isDraggingWindow = false;
  pointerDownInfo = null;
  try {
    orbEl.releasePointerCapture(e.pointerId);
  } catch {
    // ignore
  }
  if (!wasMoved) {
    triageCard.classList.add('hidden');
    askCard.classList.toggle('hidden');
    if (!askCard.classList.contains('hidden')) {
      void refreshAmbientStatus();
      setTimeout(() => askInput.focus(), 60);
    }
  }
});

// ============================================================================
// Drag-and-Drop Files from Finder / Desktop / Outlook straight onto the Orb!
// ============================================================================
function preventDefaults(e) {
  e.preventDefault();
  e.stopPropagation();
}

['dragenter', 'dragover'].forEach((evt) => {
  orbWrap.addEventListener(evt, (e) => {
    preventDefaults(e);
    isDraggingFile = true;
    updateIgnoreMouse(false);
    setOrbState('drag-ready');
  });
});

orbWrap.addEventListener('dragleave', (e) => {
  preventDefaults(e);
  isDraggingFile = false;
  setOrbState('idle');
});

orbWrap.addEventListener('drop', async (e) => {
  preventDefaults(e);
  isDraggingFile = false;

  const dropped = e.dataTransfer?.files?.[0];
  if (!dropped) {
    setOrbState('idle');
    return;
  }

  const filePath = api.getPathForFile(dropped);
  if (!filePath) {
    showWhisper('Could not read file path from drop.', 3200);
    setOrbState('idle');
    return;
  }

  askCard.classList.add('hidden');
  triageCard.classList.add('hidden');
  setOrbState('thinking');
  showWhisper(`Reading ${dropped.name}…`, 0);

  try {
    const [filePayload] = await Promise.all([
      api.readFile(filePath),
      refreshAmbientStatus(),
    ]);
    activeFilePayload = filePayload;

    const triageRes = await fetch(`${API_BASE}/api/personal/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: filePayload }),
    });
    if (!triageRes.ok) {
      const errBody = await triageRes.json().catch(() => ({}));
      throw new Error(errBody.error || `Server returned ${triageRes.status}`);
    }

    const proposal = await triageRes.json();
    activeProposal = proposal;
    hideWhisper();
    setOrbState('idle');
    populateTriageCard(filePayload, proposal);
  } catch (err) {
    setOrbState('idle');
    showWhisper(err instanceof Error ? err.message : 'Is Ambient running on :3000?', 4200);
  }
});

function populateTriageCard(filePayload, proposal) {
  triageFileBadge.textContent = filePayload.name;
  triageReason.textContent = proposal.reasoning || 'Ready to file into your local vault.';

  if (proposal.extractedPreview) {
    triageExcerpt.textContent = `Read: ${proposal.extractedPreview}`;
    triageExcerpt.classList.remove('hidden');
  } else {
    triageExcerpt.classList.add('hidden');
  }

  triageTitleInput.value = proposal.title || filePayload.name;
  triageFolderInput.value = proposal.suggestedFolder || 'Inbox';

  // Rebuild project selector
  triageProjectSelect.innerHTML = '';
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = 'Inbox (no project)';
  triageProjectSelect.appendChild(noneOpt);

  for (const proj of cachedProjects) {
    const opt = document.createElement('option');
    opt.value = proj.id;
    opt.textContent = proj.title;
    triageProjectSelect.appendChild(opt);
  }

  if (proposal.suggestedProjectId) {
    triageProjectSelect.value = proposal.suggestedProjectId;
  } else if (proposal.createNewProjectTitle) {
    const createOpt = document.createElement('option');
    createOpt.value = `__new__:${proposal.createNewProjectTitle}`;
    createOpt.textContent = `+ Create "${proposal.createNewProjectTitle}"`;
    triageProjectSelect.appendChild(createOpt);
    triageProjectSelect.value = createOpt.value;
  }

  triageCard.classList.remove('hidden');
}

triageProjectSelect.addEventListener('change', () => {
  const val = triageProjectSelect.value;
  if (!val) {
    triageFolderInput.value = 'Inbox';
    return;
  }
  if (val.startsWith('__new__:')) {
    const name = val.slice('__new__:'.length).replace(/[^\w\s-]/g, '').trim();
    if (name) triageFolderInput.value = `Projects/${name}`;
    return;
  }
  const matched = cachedProjects.find((p) => p.id === val);
  if (matched) {
    const safe = matched.title.replace(/[^\w\s-]/g, '').trim();
    if (safe) triageFolderInput.value = `Projects/${safe}`;
  }
});

function closeTriageCard() {
  triageCard.classList.add('hidden');
  activeFilePayload = null;
  activeProposal = null;
}

triageCloseBtn.addEventListener('click', closeTriageCard);
triageCancelBtn.addEventListener('click', closeTriageCard);
triageOpenAppBtn.addEventListener('click', () => void api.openApp());

triageCard.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeFilePayload || !activeProposal) return;
  triageSubmitBtn.disabled = true;
  setOrbState('thinking');
  showWhisper(`Filing into ${triageFolderInput.value || 'Inbox'}…`, 0);

  const selectedVal = triageProjectSelect.value;
  const isNewProj = selectedVal.startsWith('__new__:');

  try {
    const res = await fetch(`${API_BASE}/api/personal/commit-triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file: activeFilePayload,
        title: triageTitleInput.value.trim() || activeProposal.title,
        kind: activeProposal.kind || 'file',
        projectId: !isNewProj && selectedVal ? selectedVal : undefined,
        createNewProjectTitle: isNewProj ? selectedVal.slice('__new__:'.length) : undefined,
        eventId: activeProposal.suggestedEventId || undefined,
        vaultFolder: triageFolderInput.value.trim() || 'Inbox',
        tasksToCreate: Array.isArray(activeProposal.suggestedTasks)
          ? activeProposal.suggestedTasks.slice(0, 2)
          : [],
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || 'Could not file item.');
    }
    const result = await res.json();
    closeTriageCard();
    setOrbState('done', 1400);
    showWhisper(result.summary || 'Filed into ~/AmbientVault!', 3400);
    void refreshAmbientStatus();
  } catch (err) {
    setOrbState('idle');
    showWhisper(err instanceof Error ? err.message : 'Filing failed.', 3800);
  } finally {
    triageSubmitBtn.disabled = false;
  }
});

// ============================================================================
// Quick Ask / Quick Capture via Local qwen3.5:4b Agent
// ============================================================================
askCloseBtn.addEventListener('click', () => askCard.classList.add('hidden'));
askOpenAppBtn.addEventListener('click', () => void api.openApp());
askQuitBtn.addEventListener('click', () => api.quit());

askForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = askInput.value.trim();
  if (!q) return;

  askSendBtn.disabled = true;
  setOrbState('thinking');
  askReply.textContent = 'Thinking…';
  askReply.classList.remove('hidden');

  try {
    const res = await fetch(`${API_BASE}/api/personal/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, history: [] }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `Server returned ${res.status}`);
    }
    const data = await res.json();
    askInput.value = '';
    const qr = data.queryResult || {};
    askReply.innerHTML = '';

    const p = document.createElement('div');
    p.textContent = qr.answer || 'Done.';
    askReply.appendChild(p);

    if (Array.isArray(qr.actionsTaken) && qr.actionsTaken.length > 0) {
      for (const act of qr.actionsTaken) {
        const pill = document.createElement('div');
        pill.className = 'action-pill';
        pill.textContent = `✓ ${act}`;
        askReply.appendChild(pill);
      }
      setOrbState('done', 1400);
    } else {
      setOrbState('idle');
    }
    void refreshAmbientStatus();
  } catch (err) {
    setOrbState('idle');
    askReply.textContent =
      err instanceof Error ? err.message : 'Could not reach Ambient on localhost:3000.';
  } finally {
    askSendBtn.disabled = false;
  }
});
