/* ============================================================
   AudioScrapper — Client-Side Logic
   ============================================================ */

(() => {
  'use strict';

  // ——— DOM References ———
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const audioZone    = $('#audioZone');
  const audioInput   = $('#audioInput');
  const audioChip    = $('#audioChip');

  const pdfZone      = $('#pdfZone');
  const pdfInput     = $('#pdfInput');
  const pdfChip      = $('#pdfChip');

  const transcribeBtn = $('#transcribeBtn');

  const progressSection = $('#progressSection');
  const progressSteps   = $$('.progress-step');
  const progressBar     = $('#progressBar');

  const resultSection   = $('#resultSection');
  const tabFormatted    = $('#tabFormatted');
  const tabRaw          = $('#tabRaw');
  const panelFormatted  = $('#panelFormatted');
  const panelRaw        = $('#panelRaw');

  const statTime     = $('#statTime');
  const statModel    = $('#statModel');
  const statDuration = $('#statDuration');

  const speakerSection = $('#speakerSection');
  const speakerGrid    = $('#speakerGrid');
  const speakerCount   = $('#speakerCount');

  const statusMessage = $('#statusMessage');
  const statusText    = $('#statusText');
  const statusClose   = $('#statusClose');

  // ——— State ———
  let audioFile = null;
  let pdfFile   = null;
  let isProcessing = false;

  // ——— Allowed Extensions ———
  const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a'];
  const PDF_EXTENSIONS   = ['.pdf'];

  // ============================================================
  //  Utility Helpers
  // ============================================================

  const getExtension = (filename) => {
    const idx = filename.lastIndexOf('.');
    return idx !== -1 ? filename.slice(idx).toLowerCase() : '';
  };

  const isValidFile = (file, allowedExtensions) => {
    return allowedExtensions.includes(getExtension(file.name));
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ============================================================
  //  Status Messages
  // ============================================================

  const showStatus = (message, type = 'info') => {
    statusMessage.className = `status-message status-message--${type} is-visible`;
    statusText.textContent = message;
  };

  const hideStatus = () => {
    statusMessage.classList.remove('is-visible');
  };

  statusClose.addEventListener('click', hideStatus);

  // ============================================================
  //  File Chip Rendering
  // ============================================================

  const renderChip = (container, fileName, onRemove) => {
    container.innerHTML = '';
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    chip.innerHTML = `
      <span class="file-chip__name" title="${fileName}">📎 ${fileName}</span>
      <button class="file-chip__remove" aria-label="Remove file">&times;</button>
    `;
    chip.querySelector('.file-chip__remove').addEventListener('click', (e) => {
      e.stopPropagation();
      onRemove();
    });
    container.appendChild(chip);
  };

  const clearChip = (container) => {
    container.innerHTML = '';
  };

  // ============================================================
  //  Button State
  // ============================================================

  const updateButtonState = () => {
    transcribeBtn.disabled = !audioFile || !pdfFile || isProcessing;
  };

  // ============================================================
  //  File Selection Handlers
  // ============================================================

  const handleAudioSelect = (file) => {
    if (!isValidFile(file, AUDIO_EXTENSIONS)) {
      showStatus(`Invalid file type. Please upload: ${AUDIO_EXTENSIONS.join(', ')}`, 'error');
      return;
    }
    audioFile = file;
    renderChip(audioChip, file.name, () => {
      audioFile = null;
      audioInput.value = '';
      clearChip(audioChip);
      updateButtonState();
    });
    hideStatus();
    updateButtonState();
  };

  const handlePdfSelect = (file) => {
    if (!isValidFile(file, PDF_EXTENSIONS)) {
      showStatus('Invalid file type. Please upload a .pdf file.', 'error');
      return;
    }
    pdfFile = file;
    renderChip(pdfChip, file.name, () => {
      pdfFile = null;
      pdfInput.value = '';
      clearChip(pdfChip);
      updateButtonState();
    });
    hideStatus();
    updateButtonState();
  };

  // Click to browse
  audioZone.addEventListener('click', () => audioInput.click());
  pdfZone.addEventListener('click', () => pdfInput.click());

  // Keyboard accessibility
  audioZone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); audioInput.click(); } });
  pdfZone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pdfInput.click(); } });

  // File input change
  audioInput.addEventListener('change', (e) => {
    if (e.target.files[0]) handleAudioSelect(e.target.files[0]);
  });

  pdfInput.addEventListener('change', (e) => {
    if (e.target.files[0]) handlePdfSelect(e.target.files[0]);
  });

  // ============================================================
  //  Drag & Drop
  // ============================================================

  const setupDropZone = (zone, inputEl, handler) => {
    const prevent = (e) => { e.preventDefault(); e.stopPropagation(); };

    zone.addEventListener('dragenter', (e) => {
      prevent(e);
      zone.classList.add('drag-over');
    });

    zone.addEventListener('dragover', (e) => {
      prevent(e);
      zone.classList.add('drag-over');
    });

    zone.addEventListener('dragleave', (e) => {
      prevent(e);
      // Only remove if we've actually left the zone
      if (!zone.contains(e.relatedTarget)) {
        zone.classList.remove('drag-over');
      }
    });

    zone.addEventListener('drop', (e) => {
      prevent(e);
      zone.classList.remove('drag-over');
      const files = e.dataTransfer.files;
      if (files.length > 0) {
        handler(files[0]);
      }
    });
  };

  setupDropZone(audioZone, audioInput, handleAudioSelect);
  setupDropZone(pdfZone, pdfInput, handlePdfSelect);

  // ============================================================
  //  Progress Management
  // ============================================================

  const resetProgress = () => {
    progressSteps.forEach((step) => {
      step.classList.remove('is-active', 'is-done');
      step.querySelector('.progress-step__icon').textContent = '⬜';
    });
    progressBar.style.width = '0%';
  };

  const advanceStep = (stepIndex) => {
    progressSteps.forEach((step, i) => {
      const icon = step.querySelector('.progress-step__icon');
      if (i < stepIndex) {
        step.classList.remove('is-active');
        step.classList.add('is-done');
        icon.textContent = '✅';
      } else if (i === stepIndex) {
        step.classList.add('is-active');
        step.classList.remove('is-done');
        icon.textContent = '🔄';
      } else {
        step.classList.remove('is-active', 'is-done');
        icon.textContent = '⬜';
      }
    });
    const percent = Math.min(((stepIndex + 1) / progressSteps.length) * 100, 100);
    progressBar.style.width = `${percent}%`;
  };

  const completeAllSteps = () => {
    progressSteps.forEach((step) => {
      step.classList.remove('is-active');
      step.classList.add('is-done');
      step.querySelector('.progress-step__icon').textContent = '✅';
    });
    progressBar.style.width = '100%';
  };

  // ============================================================
  //  Tab Switching
  // ============================================================

  const switchTab = (activeTab, activePanel, inactiveTab, inactivePanel) => {
    activeTab.classList.add('is-active');
    activeTab.setAttribute('aria-selected', 'true');
    activePanel.classList.remove('hidden');

    inactiveTab.classList.remove('is-active');
    inactiveTab.setAttribute('aria-selected', 'false');
    inactivePanel.classList.add('hidden');
  };

  tabFormatted.addEventListener('click', () => {
    switchTab(tabFormatted, panelFormatted, tabRaw, panelRaw);
  });

  tabRaw.addEventListener('click', () => {
    switchTab(tabRaw, panelRaw, tabFormatted, panelFormatted);
  });

  // ============================================================
  //  Speaker Analysis Rendering
  // ============================================================

  const getGenderIcon = (gender) => {
    const g = (gender || '').toUpperCase();
    if (g === 'MSV') return '♂️';
    if (g === 'FSV') return '♀️';
    return '❓';
  };

  const getGenderClass = (gender) => {
    const g = (gender || '').toUpperCase();
    if (g === 'MSV') return 'speaker-card__gender-badge--male';
    if (g === 'FSV') return 'speaker-card__gender-badge--female';
    return 'speaker-card__gender-badge--unknown';
  };

  const getGenderLabel = (gender) => {
    const g = (gender || '').toUpperCase();
    if (g === 'MSV') return 'MSV (Male)';
    if (g === 'FSV') return 'FSV (Female)';
    return 'Unknown';
  };

  const getNativityIcon = (nativity) => {
    const n = (nativity || '').toLowerCase();
    if (n === 'native') return '🏠';
    if (n === 'nonnative') return '🌍';
    if (n === 'tts') return '🤖';
    return '❓';
  };

  const getNativityClass = (nativity) => {
    const n = (nativity || '').toLowerCase();
    if (n === 'native') return 'speaker-card__nativity-badge--native';
    if (n === 'nonnative') return 'speaker-card__nativity-badge--nonnative';
    if (n === 'tts') return 'speaker-card__nativity-badge--tts';
    return 'speaker-card__nativity-badge--unknown';
  };

  const getAvatarEmoji = (index) => {
    const avatars = ['🧑', '👩', '👨', '🧔', '👱', '🧑‍💼', '👩‍💼', '👨‍💼'];
    return avatars[index % avatars.length];
  };

  const renderSpeakerAnalysis = (analysis) => {
    if (!analysis || !analysis.speakers || analysis.speakers.length === 0) {
      speakerSection.classList.remove('is-visible');
      return;
    }

    const total = analysis.total_speakers || analysis.speakers.length;
    speakerCount.textContent = `${total} Speaker${total !== 1 ? 's' : ''} Detected`;

    speakerGrid.innerHTML = '';
    analysis.speakers.forEach((speaker, idx) => {
      const card = document.createElement('div');
      card.className = 'speaker-card';
      card.style.animationDelay = `${idx * 0.1}s`;

      const genderClass = getGenderClass(speaker.gender);
      const genderIcon = getGenderIcon(speaker.gender);
      const genderLabel = getGenderLabel(speaker.gender);
      const nativityIcon = getNativityIcon(speaker.nativity);
      const nativityClass = getNativityClass(speaker.nativity);

      card.innerHTML = `
        <div class="speaker-card__header">
          <div class="speaker-card__avatar">${getAvatarEmoji(idx)}</div>
          <div class="speaker-card__name">${speaker.label || `Speaker ${idx + 1}`}</div>
        </div>
        <div class="speaker-card__detail">
          <span class="speaker-card__detail-label">Gender</span>
          <span class="speaker-card__gender-badge ${genderClass}">
            ${genderIcon} ${genderLabel}
          </span>
        </div>
        <div class="speaker-card__detail">
          <span class="speaker-card__detail-label">Nativity</span>
          <span class="speaker-card__nativity-badge ${nativityClass}">
            ${nativityIcon} ${speaker.nativity || 'Unknown'}
          </span>
        </div>
      `;
      speakerGrid.appendChild(card);
    });

    speakerSection.classList.add('is-visible');
    speakerSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ============================================================
  //  Result Rendering
  // ============================================================

  const renderResult = (data) => {
    // Formatted transcript
    const formatted = data.formatted_transcript || data.transcript || 'No transcript available.';
    panelFormatted.textContent = formatted;

    // Raw transcript
    const raw = data.raw_transcript || data.transcript || 'No raw transcript available.';
    panelRaw.textContent = raw;

    // Stats
    statTime.textContent = data.processing_time
      ? `${parseFloat(data.processing_time).toFixed(1)}s`
      : '—';
    statModel.textContent = data.model || 'Whisper';
    statDuration.textContent = data.audio_filename || '—';

    // Render speaker analysis
    renderSpeakerAnalysis(data.speaker_analysis);

    // Show result section
    resultSection.classList.add('is-visible');
    resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ============================================================
  //  Form Submission
  // ============================================================

  const startProcessing = () => {
    isProcessing = true;
    transcribeBtn.classList.add('is-loading');
    transcribeBtn.disabled = true;

    // Hide previous results / errors
    resultSection.classList.remove('is-visible');
    hideStatus();

    // Show & reset progress
    resetProgress();
    progressSection.classList.add('is-visible');
  };

  const stopProcessing = () => {
    isProcessing = false;
    transcribeBtn.classList.remove('is-loading');
    updateButtonState();
  };

  const simulateProgress = async (controller) => {
    const stepDelays = [800, 2500, 1500, 2000];
    for (let i = 0; i < stepDelays.length; i++) {
      if (controller.aborted) return;
      advanceStep(i);
      await sleep(stepDelays[i]);
    }
  };

  transcribeBtn.addEventListener('click', async () => {
    if (!audioFile || !pdfFile || isProcessing) return;

    startProcessing();
    const startTime = performance.now();
    const abortController = { aborted: false };

    // Kick off simulated progress (runs alongside the fetch)
    const progressPromise = simulateProgress(abortController);

    try {
      const formData = new FormData();
      formData.append('audio', audioFile);
      formData.append('pdf', pdfFile);

      const response = await fetch('/api/transcribe', {
        method: 'POST',
        body: formData,
      });

      // Abort simulated progress
      abortController.aborted = true;

      if (!response.ok) {
        let errorMsg = `Server error (${response.status})`;
        try {
          const errData = await response.json();
          errorMsg = errData.detail || errData.error || errData.message || errorMsg;
        } catch {
          // ignore JSON parse errors
        }
        throw new Error(errorMsg);
      }

      const data = await response.json();

      // Complete all steps
      completeAllSteps();
      await sleep(600);

      // Add processing time from client side if server doesn't provide it
      if (!data.processing_time) {
        data.processing_time = ((performance.now() - startTime) / 1000).toFixed(1);
      }

      renderResult(data);
      showStatus('Transcription completed successfully!', 'success');

    } catch (error) {
      abortController.aborted = true;

      if (error.name === 'TypeError' && error.message.includes('fetch')) {
        showStatus('Network error. Please check your connection and try again.', 'error');
      } else {
        showStatus(error.message || 'An unexpected error occurred.', 'error');
      }

      // Reset progress on error
      progressSection.classList.remove('is-visible');

    } finally {
      stopProcessing();
    }
  });

  // ============================================================
  //  Reset State (for new transcription)
  // ============================================================

  const resetAll = () => {
    audioFile = null;
    pdfFile = null;
    audioInput.value = '';
    pdfInput.value = '';
    clearChip(audioChip);
    clearChip(pdfChip);
    resetProgress();
    progressSection.classList.remove('is-visible');
    resultSection.classList.remove('is-visible');
    speakerSection.classList.remove('is-visible');
    speakerGrid.innerHTML = '';
    hideStatus();
    updateButtonState();
    switchTab(tabFormatted, panelFormatted, tabRaw, panelRaw);
  };

  // Expose for potential external use
  window.AudioScrapper = { resetAll };

})();
