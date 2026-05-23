// AI Platform Aggregator - Main Application Logic

class AIPlatformAggregator {
  _lsGet(key) { try { return localStorage.getItem(key); } catch(e) { return null; } }
  _lsSet(key, val) { try { localStorage.setItem(key, val); } catch(e) {} }
  _lsDel(key) { try { localStorage.removeItem(key); } catch(e) {} }

  constructor() {
    this.platforms = [];
    this.enabledPlatforms = [];
    this.currentLayout = 'grid';
    this.isSending = false;
    this.zoomLevels = {};
    this.canvasScale = 1;
    this._draggingCard = null;
    this._gravityTimer = null;
    this._undoStack = [];
    this.layoutMode = 'custom';
    this._lastExpandTime = 0;
    this._webviewObserver = null;

    this.init();
  }

  async init() {
    console.log('=== init() 开始 ===');
    console.log('localStorage 内容:', JSON.stringify(localStorage));
    
    await this.loadPlatforms();
    this.loadZoomLevels();
    this.setupEventListeners();
    this.setupKeyboardShortcuts();
    this.setupCanvasZoom();
    this.setupResizeListener();
    this.setupWebviewObserver();
    this.renderPlatforms();
    this.renderPlatformToggles();

    const hasSavedLayout = !!this._lsGet('customLayoutSnapshot');
    const savedMode = this._lsGet('layoutMode');
    // 首次启动（无布局快照）强制使用自定义模式，忽略旧的 layoutMode
    const initialMode = hasSavedLayout ? (savedMode || 'custom') : 'custom';
    
    console.log('hasSavedLayout:', hasSavedLayout);
    console.log('savedMode:', savedMode);
    console.log('initialMode:', initialMode);
    
    // 立即应用布局模式
    setTimeout(() => {
      console.log('=== 准备调用 setLayoutMode ===');
      console.log('initialMode:', initialMode);
      this.setLayoutMode(initialMode, true);
      requestAnimationFrame(() => {
        if (this.layoutMode === 'custom' && hasSavedLayout) {
          this.ensurePositioned();
          this.triggerGravity();
        }
        this.expandCanvas();
      });
    }, 100);

    console.log('AI Platform Aggregator initialized');
  }

  triggerGravity() {
    this.gravityArrange(null);
    this.avoidOverlap(null);
  }

  screenToCanvas(clientX, clientY) {
    const viewport = document.querySelector('.canvas-viewport');
    const rect = viewport.getBoundingClientRect();
    return {
      x: (clientX - rect.left + viewport.scrollLeft) / this.canvasScale,
      y: (clientY - rect.top + viewport.scrollTop) / this.canvasScale
    };
  }

  setupCanvasZoom() {
    const viewport = document.querySelector('.canvas-viewport');
    const container = document.getElementById('platforms-container');

    window.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    }, true);

    viewport.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || this.layoutMode !== 'custom') return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.05 : 0.05;
      this.canvasScale = Math.max(0.2, Math.min(2, this.canvasScale + delta));
      container.style.transform = `scale(${this.canvasScale})`;
      container.style.transformOrigin = '0 0';
      this.expandCanvas();
    }, { passive: false });

    let lastMiddleClick = 0;
    viewport.addEventListener('mousedown', (e) => {
      if (e.button !== 1 || this.layoutMode !== 'custom') return;
      const now = Date.now();
      if (now - lastMiddleClick < 400) {
        this.resetCanvasZoom();
        lastMiddleClick = 0;
      } else {
        lastMiddleClick = now;
      }
    });
  }

  clampCardsToViewport() {
    const viewport = document.querySelector('.canvas-viewport');
    const maxW = viewport.clientWidth / this.canvasScale;
    const maxH = viewport.clientHeight / this.canvasScale;
    document.querySelectorAll('.platform-card').forEach(c => {
      const w = parseFloat(c.style.width) || c.offsetWidth;
      const h = parseFloat(c.style.height) || c.offsetHeight;
      if (w > maxW) c.style.width = maxW + 'px';
      if (h > maxH) c.style.height = maxH + 'px';
    });
  }

  resetCanvasZoom() {
    const viewport = document.querySelector('.canvas-viewport');
    const container = document.getElementById('platforms-container');
    const cards = document.querySelectorAll('.platform-card');
    if (cards.length === 0) {
      this.canvasScale = 1;
      container.style.transform = 'scale(1)';
      return;
    }
    let maxR = 0, maxB = 0;
    cards.forEach(c => {
      const r = (parseFloat(c.style.left) || 0) + (parseFloat(c.style.width) || c.offsetWidth);
      const b = (parseFloat(c.style.top) || 0) + (parseFloat(c.style.height) || c.offsetHeight);
      if (r > maxR) maxR = r;
      if (b > maxB) maxB = b;
    });
    const vpW = viewport.clientWidth;
    const vpH = viewport.clientHeight;
    const scaleX = maxR > 0 ? vpW / maxR : 1;
    const scaleY = maxB > 0 ? vpH / maxB : 1;
    this.canvasScale = Math.max(0.2, Math.min(1, Math.min(scaleX, scaleY)));
    container.style.transform = `scale(${this.canvasScale})`;
    container.style.transformOrigin = '0 0';
    this.expandCanvas();
  }

  fitAllCards() {
    const cards = document.querySelectorAll('.platform-card');
    if (cards.length === 0) return;
    let maxR = 0, maxB = 0;
    cards.forEach(c => {
      const l = parseFloat(c.style.left) || 0;
      const t = parseFloat(c.style.top) || 0;
      const w = parseFloat(c.style.width) || c.offsetWidth;
      const h = parseFloat(c.style.height) || c.offsetHeight;
      maxR = Math.max(maxR, l + w);
      maxB = Math.max(maxB, t + h);
    });
    const container = document.getElementById('platforms-container');
    container.style.width = (maxR + 20) + 'px';
    container.style.height = (maxB + 20) + 'px';
    const viewport = document.querySelector('.canvas-viewport');
    setTimeout(() => {
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
    }, 50);
  }

  expandCanvas() {
    const now = Date.now();
    if (now - this._lastExpandTime < 50) return;
    this._lastExpandTime = now;
    this._doExpandCanvas();
  }

  _doExpandCanvas() {
    const cards = document.querySelectorAll('.platform-card');
    const container = document.getElementById('platforms-container');
    let maxR = 0, maxB = 0;
    cards.forEach(c => {
      const l = parseFloat(c.style.left) || 0;
      const t = parseFloat(c.style.top) || 0;
      const w = parseFloat(c.style.width) || c.offsetWidth;
      const h = parseFloat(c.style.height) || c.offsetHeight;
      maxR = Math.max(maxR, l + w);
      maxB = Math.max(maxB, t + h);
    });
    const vp = document.querySelector('.canvas-viewport');
    const minW = vp.clientWidth / this.canvasScale;
    const minH = vp.clientHeight / this.canvasScale;
    container.style.width = Math.max(maxR + 40, minW) + 'px';
    container.style.height = Math.max(maxB + 40, minH) + 'px';
  }

  ensurePositioned() {
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')];
    if (cards.length === 0) return;

    const snapshot = [];
    cards.forEach(c => {
      snapshot.push({ card: c, left: c.offsetLeft, top: c.offsetTop, width: c.offsetWidth, height: c.offsetHeight });
    });

    container.style.display = 'block';
    container.style.gap = '0';
    container.style.padding = '0';

    snapshot.forEach(s => {
      s.card.style.position = 'absolute';
      s.card.style.left = s.left + 'px';
      s.card.style.top = s.top + 'px';
      if (s.width > 0) s.card.style.width = s.width + 'px';
      if (s.height > 0) s.card.style.height = s.height + 'px';
    });
  }

  gravityArrange(fixedCard) {
    const MARGIN = 8;
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')].filter(c => c !== fixedCard);
    if (cards.length === 0) return;

    const getBox = (c) => {
      const l = parseFloat(c.style.left) || 0;
      const t = parseFloat(c.style.top) || 0;
      const w = parseFloat(c.style.width) || c.offsetWidth;
      const h = parseFloat(c.style.height) || c.offsetHeight;
      return { l, t, r: l + w, b: t + h, w, h };
    };

    for (let iter = 0; iter < 3; iter++) {
      cards.sort((a, b) => {
        const ab = getBox(a), bb = getBox(b);
        if (Math.abs(ab.t - bb.t) > MARGIN) return ab.t - bb.t;
        return ab.l - bb.l;
      });

      for (const c of cards) {
        let box = getBox(c);
        let bestL = box.l, bestT = box.t;

        let minL = MARGIN;
        for (const other of cards) {
          if (other === c) continue;
          const ob = getBox(other);
          if (ob.t < box.b + MARGIN && ob.b > box.t - MARGIN && ob.r <= box.l + MARGIN) {
            minL = Math.max(minL, ob.r + MARGIN);
          }
        }
        bestL = Math.max(MARGIN, minL);

        let minT = MARGIN;
        for (const other of cards) {
          if (other === c) continue;
          const ob = getBox(other);
          if (ob.l < bestL + box.w + MARGIN && ob.r > bestL - MARGIN && ob.b <= box.t + MARGIN) {
            minT = Math.max(minT, ob.b + MARGIN);
          }
        }
        bestT = Math.max(MARGIN, minT);

        if (bestL !== box.l || bestT !== box.t) {
          c.style.left = bestL + 'px';
          c.style.top = bestT + 'px';
        }
      }
    }
  }

  avoidOverlap(activeCard) {
    const MARGIN = 8;
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')];

    const getBox = (c) => {
      const l = parseFloat(c.style.left) || 0;
      const t = parseFloat(c.style.top) || 0;
      const w = parseFloat(c.style.width) || c.offsetWidth;
      const h = parseFloat(c.style.height) || c.offsetHeight;
      return { l, t, r: l + w, b: t + h, w, h };
    };

    const overlap = (a, b) => {
      return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    };

    const clamp = (v) => Math.max(0, v);
    let changed = true;
    let maxIter = 80;
    while (changed && maxIter-- > 0) {
      changed = false;
      for (let i = 0; i < cards.length; i++) {
        for (let j = i + 1; j < cards.length; j++) {
          const a = cards[i], b = cards[j];
          const ab = getBox(a), bb = getBox(b);
          if (!overlap(ab, bb)) continue;

          const overlapX = Math.min(ab.r, bb.r) - Math.max(ab.l, bb.l);
          const overlapY = Math.min(ab.b, bb.b) - Math.max(ab.t, bb.t);

          let mover = (a === activeCard) ? b : (b === activeCard) ? a : null;
          if (!mover) {
            const acx = ab.l + ab.w / 2, acy = ab.t + ab.h / 2;
            const bcx = bb.l + bb.w / 2, bcy = bb.t + bb.h / 2;
            mover = (acy < bcy || (acy === bcy && acx < bcx)) ? b : a;
          }

          const mb = getBox(mover);
          if (overlapX <= overlapY) {
            mover.style.top = clamp(mb.t + overlapY + MARGIN) + 'px';
          } else {
            mover.style.left = clamp(mb.l + overlapX + MARGIN) + 'px';
          }
          changed = true;
        }
      }
    }

    cards.forEach(c => {
      if (c !== activeCard) {
        c.style.left = clamp(parseFloat(c.style.left) || 0) + 'px';
        c.style.top = clamp(parseFloat(c.style.top) || 0) + 'px';
      }
    });
  }

  async loadPlatforms() {
    try {
      if (window.electronAPI) {
        this.platforms = await window.electronAPI.getPlatforms();
      } else {
        this.platforms = [
          { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com', enabled: true, requiresBrowser: true },
          { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat', enabled: true, requiresBrowser: true },
          { id: 'qwen', name: '通义千问', url: 'https://tongyi.aliyun.com/qianwen', enabled: true, requiresBrowser: true },
          { id: 'kimi', name: 'Kimi', url: 'https://kimi.moonshot.cn', enabled: true, requiresBrowser: true },
          { id: 'ernie', name: '文心一言', url: 'https://yiyan.baidu.com', enabled: true, requiresBrowser: true },
          { id: 'yuanbao', name: '腾讯元宝', url: 'https://yuanbao.tencent.com/chat', enabled: true, requiresBrowser: true },
          { id: 'claude', name: 'Claude', url: 'https://claude.ai', enabled: false, requiresBrowser: true },
          { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com', enabled: false, requiresBrowser: true },
          { id: 'coze', name: 'Coze', url: 'https://www.coze.cn', enabled: false, requiresBrowser: true },
          { id: 'hunyuan', name: '腾讯混元', url: 'https://hunyuan.tencent.com', enabled: false, requiresBrowser: true }
        ];
      }

      const savedSettings = this._lsGet('platformSettings');
      if (savedSettings) {
        const settings = JSON.parse(savedSettings);
        this.platforms.forEach(platform => {
          if (settings[platform.id] !== undefined) {
            platform.enabled = settings[platform.id];
          }
        });
      }

      this.updateEnabledPlatforms();
    } catch (error) {
      console.error('Failed to load platforms:', error);
    }
  }

  updateEnabledPlatforms() {
    this.enabledPlatforms = this.platforms.filter(p => p.enabled);
  }

  setupEventListeners() {
    const sendBtn = document.getElementById('send-btn');
    sendBtn.addEventListener('click', () => this.sendToAll());

    const promptInput = document.getElementById('prompt-input');
    promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendToAll();
      }
    });

    const settingsBtn = document.getElementById('settings-btn');
    settingsBtn.addEventListener('click', () => this.openSettings());

    const helpBtn = document.getElementById('help-btn');
    helpBtn.addEventListener('click', () => this.openHelp());

    const closeHelp = document.getElementById('close-help');
    closeHelp.addEventListener('click', () => this.closeHelp());

    const closeSettings = document.getElementById('close-settings');
    closeSettings.addEventListener('click', () => this.closeSettings());

    const saveSettings = document.getElementById('save-settings');
    saveSettings.addEventListener('click', () => this.saveSettings());

    const resetSettings = document.getElementById('reset-settings');
    resetSettings.addEventListener('click', () => this.cancelSettings());

    const clearData = document.getElementById('clear-data');
    clearData.addEventListener('click', async () => {
      if (confirm('确定要清除所有数据吗？这会重置所有设置和布局，相当于首次启动！')) {
        console.log('=== 清除数据并重载 ===');
        console.log('清除前 localStorage:', JSON.stringify(localStorage));
        
        // 先清除webview数据（cookies、缓存等）
        if (window.electronAPI && window.electronAPI.clearWebviewData) {
          console.log('正在清除webview数据...');
          await window.electronAPI.clearWebviewData();
        }
        
        // 清除localStorage
        localStorage.clear();
        console.log('清除后 localStorage:', JSON.stringify(localStorage));
        
        // 确保清除完成后再重载
        setTimeout(() => {
          location.reload();
        }, 100);
      }
    });

    const overlay = document.getElementById('overlay');
    overlay.addEventListener('click', () => {
      this.closeHelp();
      if (this._settingsSnapshot) {
        const currentIds = this.enabledPlatforms.map(p => p.id).sort().join(',');
        const originalIds = [...this._settingsSnapshot].sort().join(',');
        if (currentIds === originalIds) {
          this.closeSettings();
        } else {
          const settingsPanel = document.getElementById('settings-panel');
          const saveBtn = document.getElementById('save-settings');
          const resetBtn = document.getElementById('reset-settings');
          
          settingsPanel.classList.add('flash');
          saveBtn.classList.add('flash');
          resetBtn.classList.add('flash');
          
          setTimeout(() => {
            settingsPanel.classList.remove('flash');
            saveBtn.classList.remove('flash');
            resetBtn.classList.remove('flash');
          }, 400);
        }
      } else {
        const settingsPanel = document.getElementById('settings-panel');
        if (settingsPanel.classList.contains('hidden')) return;
        this.closeSettings();
      }
    });

    const layoutSwitch = document.getElementById('layout-switch');
    if (layoutSwitch) {
      layoutSwitch.querySelectorAll('.layout-switch-option').forEach(opt => {
        opt.addEventListener('click', () => {
          const mode = opt.dataset.mode;
          this.setLayoutMode(mode);
        });
      });
    }

    const themeBtn = document.getElementById('theme-btn');
    themeBtn.addEventListener('click', () => this.toggleTheme());

    this.loadTheme();
  }

  setLayoutMode(mode, silent) {
    console.log('=== setLayoutMode 被调用 ===');
    console.log('mode:', mode);
    console.log('silent:', silent);
    const prevMode = this.layoutMode;
    this.layoutMode = mode;
    this._lsSet('layoutMode', mode);
    this._undoStack = [];

    const layoutSwitch = document.getElementById('layout-switch');
    if (layoutSwitch) {
      layoutSwitch.querySelectorAll('.layout-switch-option').forEach(opt => {
        opt.classList.toggle('active', opt.dataset.mode === mode);
      });
      layoutSwitch.className = 'layout-switch ' + mode;
      const slider = layoutSwitch.querySelector('.layout-switch-slider');
      const options = layoutSwitch.querySelectorAll('.layout-switch-option');
      const idx = Array.from(options).findIndex(o => o.dataset.mode === mode);
      if (slider && idx >= 0) {
        const optEl = options[idx];
        slider.style.width = optEl.offsetWidth + 'px';
        slider.style.transform = 'translateX(' + optEl.offsetLeft + 'px)';
      }
    }

    const container = document.getElementById('platforms-container');
    const isCustom = mode === 'custom';
    container.querySelectorAll('.resize-handle').forEach(h => {
      h.style.display = isCustom ? '' : 'none';
    });
    container.querySelectorAll('.platform-header').forEach(h => {
      h.style.cursor = isCustom ? 'move' : 'default';
    });

    if (!isCustom) {
      this.enabledPlatforms.forEach(p => {
        const card = document.querySelector(`[data-platform-id="${p.id}"]`);
        if (card) {
          const webview = card.querySelector('webview');
          if (webview && webview.setZoomLevel) webview.setZoomLevel(0);
        }
        const zoomDisplay = document.querySelector(`.zoom-level[data-platform-id="${p.id}"]`);
        if (zoomDisplay) zoomDisplay.textContent = '100%';
      });
    } else {
      this.enabledPlatforms.forEach(p => {
        const savedZoom = this.getZoomLevel(p.id);
        if (savedZoom !== 100) this.setZoomLevel(p.id, savedZoom);
      });
    }

    if (mode === 'custom') {
      if (!this._gravityTimer) {
        this._gravityTimer = setInterval(() => {
          if (!this._draggingCard) this.triggerGravity();
        }, 500);
      }
      this.applyCustomLayout(silent);
      if (!this._lsGet('customLayoutSnapshot')) {
        this.saveCustomLayoutSnapshot();
      }
    } else {
      if (this._gravityTimer) {
        clearInterval(this._gravityTimer);
        this._gravityTimer = null;
      }
      if (this.canvasScale !== 1) {
        this.canvasScale = 1;
        document.getElementById('platforms-container').style.transform = 'scale(1)';
      }
      if (prevMode === 'custom' && mode !== 'custom') {
        this.saveCustomLayoutSnapshot();
      }
      if (mode === 'normal') {
        this.applyNormalLayout();
      } else if (mode === 'compare') {
        this.applyCompareLayout();
      }
    }
  }

  saveCustomLayoutSnapshot() {
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')];
    const snapshot = {};
    cards.forEach(c => {
      snapshot[c.dataset.platformId] = {
        l: parseFloat(c.style.left) || 0,
        t: parseFloat(c.style.top) || 0,
        w: parseFloat(c.style.width) || c.offsetWidth,
        h: parseFloat(c.style.height) || c.offsetHeight
      };
    });
    this._lsSet('customLayoutSnapshot', JSON.stringify(snapshot));
  }

  applyCustomLayout(silent) {
    const saved = this._lsGet('customLayoutSnapshot');
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')];
    const viewport = document.querySelector('.canvas-viewport');
    const vpW = viewport.clientWidth / this.canvasScale;
    const vpH = viewport.clientHeight / this.canvasScale;
    const MARGIN = 8;
    // 精确计算卡片大小，考虑边距后正好占满整个屏幕
    const cols = 3;
    const rows = 2;
    const cardW = (vpW - MARGIN * (cols + 1)) / cols;
    const cardH = (vpH - MARGIN * (rows + 1)) / rows;
    
    if (!saved) {
      // 首次启动：按1/6屏幕大小布局，正好占满
      container.style.padding = MARGIN + 'px';
      container.style.gap = '0';
      cards.forEach((c, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        c.style.position = 'absolute';
        c.style.left = (col * (cardW + MARGIN)) + 'px';
        c.style.top = (row * (cardH + MARGIN)) + 'px';
        c.style.width = cardW + 'px';
        c.style.height = cardH + 'px';
      });
    } else {
      try {
        const snapshot = JSON.parse(saved);
        let fallbackIdx = 0;
        cards.forEach(c => {
          const s = snapshot[c.dataset.platformId];
          c.style.position = 'absolute';
          if (s) {
            c.style.left = s.l + 'px';
            c.style.top = s.t + 'px';
            c.style.width = s.w + 'px';
            c.style.height = s.h + 'px';
          } else {
            c.style.left = (MARGIN + fallbackIdx * (cardW + MARGIN)) + 'px';
            c.style.top = (vpH + MARGIN) + 'px';
            c.style.width = cardW + 'px';
            c.style.height = cardH + 'px';
            fallbackIdx++;
          }
        });
      } catch (e) {
        // 加载失败时按首次启动处理
        container.style.padding = MARGIN + 'px';
        container.style.gap = '0';
        cards.forEach((c, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          c.style.position = 'absolute';
          c.style.left = (col * (cardW + MARGIN)) + 'px';
          c.style.top = (row * (cardH + MARGIN)) + 'px';
          c.style.width = cardW + 'px';
          c.style.height = cardH + 'px';
        });
      }
    }
    
    container.style.display = 'block';
    container.style.gap = '0';
    this.expandCanvas();
  }

  applyNormalLayout() {
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')];
    if (cards.length === 0) return;

    const viewport = document.querySelector('.canvas-viewport');
    const vpW = viewport.clientWidth / this.canvasScale;
    const vpH = viewport.clientHeight / this.canvasScale;
    const MARGIN = 8;
    const cols = 3;
    const cardW = (vpW - MARGIN * (cols + 1)) / cols;
    const cardH = vpH - MARGIN * 2;

    console.log('=== applyNormalLayout ===');
    console.log('cards数量:', cards.length);
    console.log('viewport尺寸:', vpW, 'x', vpH);
    console.log('cols:', cols);
    console.log('cardW:', cardW, 'cardH:', cardH);
    console.log('MARGIN:', MARGIN);

    container.style.display = 'block';
    container.style.gap = '0';
    container.style.padding = '0';

    cards.forEach((c, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const left = MARGIN + col * (cardW + MARGIN);
      const top = row * (vpH + MARGIN);
      console.log(`卡片${i}: left=${left}, top=${top}, width=${cardW}, height=${cardH}`);
      c.style.position = 'absolute';
      c.style.left = left + 'px';
      c.style.top = top + 'px';
      c.style.width = cardW + 'px';
      c.style.height = cardH + 'px';
    });

    this.expandCanvas();
  }

  applyCompareLayout() {
    const container = document.getElementById('platforms-container');
    const cards = [...container.querySelectorAll('.platform-card')];
    if (cards.length === 0) return;

    const viewport = document.querySelector('.canvas-viewport');
    const vpW = viewport.clientWidth / this.canvasScale;
    const vpH = viewport.clientHeight / this.canvasScale;
    const MARGIN = 8;
    const n = cards.length;
    const cardW = (vpW - MARGIN * (n + 1)) / n;
    const cardH = vpH - MARGIN * 2;

    container.style.display = 'block';
    container.style.gap = '0';
    container.style.padding = '0';

    cards.forEach((c, i) => {
      c.style.position = 'absolute';
      c.style.left = (MARGIN + i * (cardW + MARGIN)) + 'px';
      c.style.top = MARGIN + 'px';
      c.style.width = Math.max(200, cardW) + 'px';
      c.style.height = Math.max(200, cardH) + 'px';
    });

    this.expandCanvas();
  }

  setupResizeListener() {
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (this.layoutMode === 'normal') this.applyNormalLayout();
        else if (this.layoutMode === 'compare') this.applyCompareLayout();
        else this.expandCanvas();
      }, 150);
    });
  }

  setupWebviewObserver() {
    const viewport = document.querySelector('.canvas-viewport');
    this._webviewObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach(entry => {
          const card = entry.target;
          const webview = card.querySelector('webview');
          if (!webview) return;
          
          if (entry.isIntersecting) {
            webview.style.visibility = 'visible';
            webview.style.opacity = '1';
            webview.setAttribute('aria-hidden', 'false');
          } else {
            webview.style.visibility = 'hidden';
            webview.style.opacity = '0';
            webview.setAttribute('aria-hidden', 'true');
          }
        });
      },
      {
        root: viewport,
        rootMargin: '100px',
        threshold: 0.1
      }
    );
  }

  renderPlatforms() {
    const container = document.getElementById('platforms-container');
    const enabledIds = new Set(this.enabledPlatforms.map(p => p.id));
    
    // 移除不再启用的卡片（不清空整个容器）
    container.querySelectorAll('.platform-card').forEach(card => {
      if (!enabledIds.has(card.dataset.platformId)) {
        if (this._webviewObserver) {
          this._webviewObserver.unobserve(card);
        }
        card.remove();
      }
    });
    
    // 添加缺失的卡片
    this.enabledPlatforms.forEach(platform => {
      const existingCard = container.querySelector(`[data-platform-id="${platform.id}"]`);
      if (!existingCard) {
        const card = this.createPlatformCard(platform);
        container.appendChild(card);
        if (this._webviewObserver) {
          this._webviewObserver.observe(card);
        }
      }
      
      const savedZoom = this.getZoomLevel(platform.id);
      if (savedZoom !== 100 && this.layoutMode === 'custom') {
        requestAnimationFrame(() => {
          this.setZoomLevel(platform.id, savedZoom);
        });
      }
    });
  }

  createPlatformCard(platform) {
    const card = document.createElement('div');
    card.className = 'platform-card';
    card.dataset.platformId = platform.id;
    // 默认设置 absolute 定位
    card.style.position = 'absolute';

    const iconColor = this.getPlatformColor(platform.id);

    card.innerHTML = `
      <div class="platform-header">
        <div class="platform-name">
          <div class="platform-icon" style="background: ${iconColor}">
            ${platform.name.charAt(0)}
          </div>
          <span>${platform.name}</span>
          <span class="zoom-level" data-platform-id="${platform.id}">100%</span>
          <span class="platform-status status-ready">就绪</span>
        </div>
        <div class="platform-actions">
          <button class="platform-action-btn" data-action="zoom-out" title="缩小">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
          </button>
          <button class="platform-action-btn" data-action="zoom-in" title="放大">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              <line x1="11" y1="8" x2="11" y2="14"></line>
              <line x1="8" y1="11" x2="14" y2="11"></line>
            </svg>
          </button>
          <button class="platform-action-btn" data-action="zoom-reset" title="重置缩放">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
              <path d="M3 3v5h5"></path>
            </svg>
          </button>
          <button class="platform-action-btn" data-action="refresh" title="刷新">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="23 4 23 10 17 10"></polyline>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
            </svg>
          </button>
          <button class="platform-action-btn" data-action="new-tab" title="新标签页打开">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
              <polyline points="15 3 21 3 21 9"></polyline>
              <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
          </button>
          <button class="platform-action-btn" data-action="close" title="关闭">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      </div>
      <div class="platform-body">
        ${this.createPlatformContent(platform)}
      </div>
      <div class="resize-handle resize-e"></div>
      <div class="resize-handle resize-s"></div>
      <div class="resize-handle resize-w"></div>
      <div class="resize-handle resize-se"></div>
      <div class="resize-handle resize-sw"></div>
    `;

    this.bindCardEvents(card, platform);

    const bindWebviewEvents = () => {
      const webview = card.querySelector('webview');
      if (!webview) return;
      webview.addEventListener('did-start-loading', () => {
        this.showStatus(card, 'loading', '加载中...');
      });
      webview.addEventListener('did-stop-loading', () => {
        this.showStatus(card, 'ready', '就绪');
      });
      webview.addEventListener('did-fail-load', (event) => {
        this.showStatus(card, 'error', `加载失败: ${event.errorDescription || '未知错误'}`);
      });
      webview.addEventListener('ipc-message', (e) => {
        if (this.layoutMode !== 'custom') return;
        if (e.channel === 'middle-dblclick') {
          this.resetCanvasZoom();
        } else if (e.channel === 'ctrl-wheel' && e.args && e.args[0]) {
          const delta = e.args[0] > 0 ? -0.05 : 0.05;
          const container = document.getElementById('platforms-container');
          this.canvasScale = Math.max(0.2, Math.min(2, this.canvasScale + delta));
          container.style.transform = `scale(${this.canvasScale})`;
          container.style.transformOrigin = '0 0';
          this.expandCanvas();
        }
      });
    };

    requestAnimationFrame(bindWebviewEvents);

    return card;
  }

  createPlatformContent(platform) {
    return `<webview 
      src="${platform.url}" 
      partition="persist:ai-aggregator" 
      preload="${location.href.replace('index.html', '') + 'webview-preload.js'}"
      style="width:100%;height:100%;" 
      allowpopups="true"
      plugins="true"
    ></webview>`;
  }

  getPlatformColor(platformId) {
    const colors = {
      deepseek: '#1e40af',
      doubao: '#059669',
      qwen: '#7c3aed',
      kimi: '#dc2626',
      ernie: '#2563eb',
      ant: '#f59e0b',
      yuanbao: '#0891b2',
      claude: '#da7741',
      gemini: '#4285f4'
    };
    return colors[platformId] || '#6b7280';
  }

  bindCardEvents(card, platform) {
    const actionBtns = card.querySelectorAll('.platform-action-btn');
    actionBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const action = e.currentTarget.dataset.action;
        this.handleCardAction(action, platform, card);
      });
    });

    const header = card.querySelector('.platform-header');
    this.makeDraggable(card, header);

    const resizeHandles = card.querySelectorAll('.resize-handle');
    resizeHandles.forEach(handle => {
      this.makeResizable(card, handle);
    });
  }

  handleCardAction(action, platform, card) {
    switch (action) {
      case 'zoom-in': this.zoomIn(platform, card); break;
      case 'zoom-out': this.zoomOut(platform, card); break;
      case 'zoom-reset': this.zoomReset(platform, card); break;
      case 'refresh': this.refreshPlatform(platform, card); break;
      case 'new-tab': window.open(platform.url, '_blank'); break;
      case 'close': this.closePlatform(card); break;
    }
  }

  refreshPlatform(platform, card) {
    const body = card.querySelector('.platform-body');
    const webview = body.querySelector('webview');
    if (webview) webview.reload();
    this.showStatus(card, 'loading', '加载中...');
  }

  getZoomLevel(platformId) {
    return this.zoomLevels[platformId] || 100;
  }

  setZoomLevel(platformId, level) {
    const clampedLevel = Math.min(300, Math.max(50, level));
    this.zoomLevels[platformId] = clampedLevel;
    const zoomDisplay = document.querySelector(`.zoom-level[data-platform-id="${platformId}"]`);
    if (zoomDisplay) zoomDisplay.textContent = `${clampedLevel}%`;
    const card = document.querySelector(`[data-platform-id="${platformId}"]`);
    if (card) {
      const webview = card.querySelector('webview');
      if (webview && webview.setZoomLevel) {
        const electronZoomLevel = Math.log2(clampedLevel / 100) * 10;
        webview.setZoomLevel(electronZoomLevel);
      }
    }
    this._lsSet('zoomLevels', JSON.stringify(this.zoomLevels));
  }

  zoomIn(platform, card) { this.setZoomLevel(platform.id, this.getZoomLevel(platform.id) + 10); }
  zoomOut(platform, card) { this.setZoomLevel(platform.id, this.getZoomLevel(platform.id) - 10); }
  zoomReset(platform, card) { this.setZoomLevel(platform.id, 100); }

  closePlatform(card) {
    const pid = card.dataset.platformId;
    const platform = this.platforms.find(p => p.id === pid);
    
    if (this._webviewObserver) {
      this._webviewObserver.unobserve(card);
    }
    
    card.style.opacity = '0';
    card.style.transform = 'scale(0.9)';
    setTimeout(() => {
      card.remove();
      if (pid && platform) {
        platform.enabled = false;
        this._lsSet('platformSettings', JSON.stringify(
          this.platforms.reduce((acc, p) => { acc[p.id] = p.enabled; return acc; }, {})
        ));
      }
      this.updateEnabledPlatforms();
      
      if (this.layoutMode === 'custom') {
        this.triggerGravity();
      } else if (this.layoutMode === 'normal') {
        this.applyNormalLayout();
      } else if (this.layoutMode === 'compare') {
        this.applyCompareLayout();
      }
    }, 200);
  }

  makeDraggable(card, handle) {
    handle.addEventListener('mousedown', (e) => {
      if (this.layoutMode !== 'custom') return;
      if (e.target.closest('.platform-action-btn')) return;
      e.preventDefault();

      const cp = this.screenToCanvas(e.clientX, e.clientY);
      const cardL = parseFloat(card.style.left) || 0;
      const cardT = parseFloat(card.style.top) || 0;
      const offsetX = cp.x - cardL;
      const offsetY = cp.y - cardT;

      const startX = e.clientX;
      const startY = e.clientY;
      let dragStarted = false;

      const container = document.getElementById('platforms-container');
      const allCards = [...container.querySelectorAll('.platform-card')];
      const otherCards = allCards.filter(c => c !== card);

      const beforeSnapshot = {};
      allCards.forEach(c => {
        beforeSnapshot[c.dataset.platformId] = {
          l: parseFloat(c.style.left) || 0,
          t: parseFloat(c.style.top) || 0,
          w: parseFloat(c.style.width) || c.offsetWidth,
          h: parseFloat(c.style.height) || c.offsetHeight
        };
      });

      const origPos = new Map();
      otherCards.forEach(c => {
        origPos.set(c, { l: parseFloat(c.style.left) || 0, t: parseFloat(c.style.top) || 0 });
      });

      const MARGIN2 = 8;

      const calcSlotLayouts = () => {
        const dragW = parseFloat(card.style.width) || card.offsetWidth;
        const dragH = parseFloat(card.style.height) || card.offsetHeight;
        const slots = [];

        const boxes = [];
        otherCards.forEach(c => {
          const o = origPos.get(c);
          if (!o) return;
          const w = parseFloat(c.style.width) || c.offsetWidth;
          const h = parseFloat(c.style.height) || c.offsetHeight;
          boxes.push({ c, l: o.l, t: o.t, r: o.l + w, b: o.t + h, w, h });
        });

        const baseLayout = new Map();
        otherCards.forEach(c => {
          const o = origPos.get(c);
          if (o) baseLayout.set(c, { l: o.l, t: o.t });
        });

        const aboveLayout = new Map();
        otherCards.forEach(c => {
          const o = origPos.get(c);
          if (o) aboveLayout.set(c, { l: o.l, t: o.t + dragH + MARGIN2 });
        });
        slots.push({ idx: slots.length, insertPos: { l: 0, t: 0 }, layout: aboveLayout, isAbove: true });

        const yEdges = new Set();
        yEdges.add(0);
        boxes.forEach(b => { yEdges.add(b.t); yEdges.add(b.b + MARGIN2); });
        const ySorted = [...yEdges].sort((a, b) => a - b);

        for (const ySlot of ySorted) {
          const rightOf = [];
          boxes.forEach(b => {
            if (b.t < ySlot + dragH + MARGIN2 && b.b > ySlot - MARGIN2) {
              rightOf.push(b.r + MARGIN2);
            }
          });
          rightOf.sort((a, b) => a - b);

          const xPositions = [0, ...rightOf];
          const seenX = new Set();
          const uniqueX = [];
          for (const x of xPositions) {
            if (!seenX.has(x)) { seenX.add(x); uniqueX.push(x); }
          }

          for (const xPos of uniqueX) {
            if (xPos > 0) {
              let hasCardAtLeft = false;
              for (const b of boxes) {
                if (Math.abs(b.r + MARGIN2 - xPos) < MARGIN2 && b.t < ySlot + dragH + MARGIN2 && b.b > ySlot - MARGIN2) {
                  hasCardAtLeft = true;
                  break;
                }
              }
              if (!hasCardAtLeft) continue;
            }

            const overlapCards = [];
            boxes.forEach(b => {
              if (b.l < xPos + dragW + MARGIN2 && b.r > xPos - MARGIN2 && b.t < ySlot + dragH + MARGIN2 && b.b > ySlot - MARGIN2) {
                overlapCards.push(b);
              }
            });

            const layout = new Map();
            otherCards.forEach(c => {
              const o = origPos.get(c);
              if (o) layout.set(c, { l: o.l, t: o.t });
            });

            if (overlapCards.length > 0) {
              const pushRight = overlapCards.some(b => b.l >= xPos - MARGIN2);
              if (pushRight) {
                boxes.forEach(b => {
                  if (b.l >= xPos - MARGIN2 && b.t < ySlot + dragH + MARGIN2 && b.b > ySlot - MARGIN2) {
                    layout.set(b.c, { l: b.l + dragW + MARGIN2, t: b.t });
                  }
                });
              } else {
                boxes.forEach(b => {
                  if (b.t >= ySlot - MARGIN2 && b.l < xPos + dragW + MARGIN2 && b.r > xPos - MARGIN2) {
                    layout.set(b.c, { l: b.l, t: b.t + dragH + MARGIN2 });
                  }
                });
              }
            }

            slots.push({ idx: slots.length, insertPos: { l: xPos, t: ySlot }, layout });
          }
        }

        let maxB = 0;
        otherCards.forEach(c => {
          const o = origPos.get(c);
          if (o) {
            const h = parseFloat(c.style.height) || c.offsetHeight;
            maxB = Math.max(maxB, o.t + h);
          }
        });

        const newRowLayout = new Map();
        otherCards.forEach(c => {
          const o = origPos.get(c);
          if (o) newRowLayout.set(c, { l: o.l, t: o.t });
        });
        slots.push({
          idx: slots.length,
          insertPos: { l: 0, t: maxB + MARGIN2 },
          layout: newRowLayout
        });

        return slots;
      };

      const ordered = [...otherCards].sort((a, b) => {
        const aO = origPos.get(a), bO = origPos.get(b);
        if (!aO || !bO) return 0;
        if (Math.abs(aO.t - bO.t) > MARGIN2 * 2) return aO.t - bO.t;
        return aO.l - bO.l;
      });

      const slotLayouts = calcSlotLayouts();

      const findSlot = (cx, cy) => {
        if (ordered.length === 0) return 0;

        const dragW2 = parseFloat(card.style.width) || card.offsetWidth;
        const dragH2 = parseFloat(card.style.height) || card.offsetHeight;

        let aboveSlotIdx = -1;
        for (let i = 0; i < slotLayouts.length; i++) {
          if (slotLayouts[i].isAbove) { aboveSlotIdx = i; break; }
        }

        if (aboveSlotIdx >= 0 && cy < dragH2 / 2) {
          return aboveSlotIdx;
        }

        let maxSlotR = 0;
        for (let i = 0; i < slotLayouts.length; i++) {
          const p = slotLayouts[i].insertPos;
          maxSlotR = Math.max(maxSlotR, p.l + dragW2);
        }

        const farRight = cx > maxSlotR + dragW2;

        let bestSlot = 0;
        let bestDist = Infinity;

        for (let i = 0; i < slotLayouts.length; i++) {
          const s = slotLayouts[i];
          if (s.isAbove) continue;
          const pos = s.insertPos;
          const refY = pos.t + dragH2 / 2;

          let dist;
          if (farRight) {
            dist = Math.abs(cy - refY) * 1.5;
          } else {
            const refX = pos.l + dragW2 / 2;
            dist = Math.abs(cx - refX) + Math.abs(cy - refY) * 1.5;
          }

          if (dist < bestDist) {
            bestDist = dist;
            bestSlot = i;
          }
        }

        if (bestDist === Infinity) {
          bestSlot = slotLayouts.length - 1;
        }

        return bestSlot;
      };

      const dragOrigL = parseFloat(card.style.left) || 0;
      const dragOrigT = parseFloat(card.style.top) || 0;
      const dragOrigCx = dragOrigL + (parseFloat(card.style.width) || card.offsetWidth) / 2;
      const dragOrigCy = dragOrigT + (parseFloat(card.style.height) || card.offsetHeight) / 2;
      let currentSlot = findSlot(dragOrigCx, dragOrigCy);

      const applySlot = (slotIdx) => {
        const slot = slotLayouts[slotIdx];
        otherCards.forEach(c => {
          const pos = slot.layout.get(c);
          const o = origPos.get(c);
          if (pos) {
            c.style.left = pos.l + 'px';
            c.style.top = pos.t + 'px';
          } else if (o) {
            c.style.left = o.l + 'px';
            c.style.top = o.t + 'px';
          }
        });
      };

      let autoScrollId = null;
      let lastMouseX = e.clientX, lastMouseY = e.clientY;

      const startAutoScroll = () => {
        if (autoScrollId) return;
        const viewport = document.querySelector('.canvas-viewport');
        const EDGE = 40;
        const SPEED = 8;
        autoScrollId = setInterval(() => {
          const r = viewport.getBoundingClientRect();
          let dx = 0, dy = 0;
          if (lastMouseX < r.left + EDGE) dx = -SPEED;
          else if (lastMouseX > r.right - EDGE) dx = SPEED;
          if (lastMouseY < r.top + EDGE) dy = -SPEED;
          else if (lastMouseY > r.bottom - EDGE) dy = SPEED;
          if (dx === 0 && dy === 0) { stopAutoScroll(); return; }
          viewport.scrollLeft += dx;
          viewport.scrollTop += dy;
        }, 30);
      };

      const stopAutoScroll = () => {
        if (autoScrollId) { clearInterval(autoScrollId); autoScrollId = null; }
      };

      const cleanup = () => {
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp, true);
        document.removeEventListener('keydown', onEsc);
        stopAutoScroll();
        card.classList.remove('dragging');
        card.style.zIndex = '';
        card.style.opacity = '';
        card.style.boxShadow = '';
        document.body.classList.remove('dragging-active');
        this._draggingCard = null;
      };

      const onEsc = (e) => {
        if (e.key === 'Escape' && dragStarted) {
          e.preventDefault();
          allCards.forEach(c => {
            const s = beforeSnapshot[c.dataset.platformId];
            if (s) {
              c.style.left = s.l + 'px';
              c.style.top = s.t + 'px';
            }
          });
          cleanup();
          this.expandCanvas();
        }
      };

      const onMouseMove = (ev) => {
        if (!dragStarted) {
          if (Math.abs(ev.clientX - startX) < 4 && Math.abs(ev.clientY - startY) < 4) return;
          dragStarted = true;
          this._draggingCard = card;
          card.classList.add('dragging');
          card.style.zIndex = '100';
          card.style.opacity = '0.8';
          document.body.classList.add('dragging-active');
          document.addEventListener('keydown', onEsc);
        }

        const cp = this.screenToCanvas(ev.clientX, ev.clientY);
        const newL = cp.x - offsetX;
        const newT = cp.y - offsetY;
        card.style.left = newL + 'px';
        card.style.top = newT + 'px';

        const cx = newL + (parseFloat(card.style.width) || card.offsetWidth) / 2;
        const cy = newT + (parseFloat(card.style.height) || card.offsetHeight) / 2;
        const slot = findSlot(cx, cy);

        if (slot !== currentSlot) {
          currentSlot = slot;
          applySlot(slot);
          card.style.left = newL + 'px';
          card.style.top = newT + 'px';
        }

        lastMouseX = ev.clientX;
        lastMouseY = ev.clientY;
        const viewport = document.querySelector('.canvas-viewport');
        const r = viewport.getBoundingClientRect();
        const EDGE = 40;
        if (ev.clientX < r.left + EDGE || ev.clientX > r.right - EDGE ||
            ev.clientY < r.top + EDGE || ev.clientY > r.bottom - EDGE) {
          startAutoScroll();
        } else {
          stopAutoScroll();
        }

        this.expandCanvas();
      };

      const onMouseUp = (ev) => {
        if (!dragStarted) {
          stopAutoScroll();
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp, true);
          return;
        }

        cleanup();

        if (currentSlot >= 0 && currentSlot < slotLayouts.length) {
          const slot = slotLayouts[currentSlot];
          const pos = slot.insertPos;
          card.style.left = Math.max(0, pos.l) + 'px';
          card.style.top = Math.max(0, pos.t) + 'px';
        } else {
          const cp = this.screenToCanvas(ev.clientX, ev.clientY);
          card.style.left = Math.max(0, cp.x - offsetX) + 'px';
          card.style.top = Math.max(0, cp.y - offsetY) + 'px';
        }

        otherCards.forEach(c => {
          c.style.left = Math.max(0, parseFloat(c.style.left) || 0) + 'px';
          c.style.top = Math.max(0, parseFloat(c.style.top) || 0) + 'px';
        });

        this.clampCardsToViewport();
        this.avoidOverlap(null);

        if (this._undoStack.length > 20) this._undoStack.shift();
        this._undoStack.push(beforeSnapshot);

        if (this.layoutMode === 'custom') {
          this.saveCustomLayoutSnapshot();
        }

        this.expandCanvas();
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp, true);
    });
  }

  makeResizable(card, handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (this.layoutMode !== 'custom') return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);

      const dir = handle.classList.contains('resize-e') ? 'e'
        : handle.classList.contains('resize-s') ? 's'
        : handle.classList.contains('resize-w') ? 'w'
        : handle.classList.contains('resize-se') ? 'se'
        : handle.classList.contains('resize-sw') ? 'sw' : 'se';

      const startL = parseFloat(card.style.left) || 0;
      const startT = parseFloat(card.style.top) || 0;
      const startW = parseFloat(card.style.width) || card.offsetWidth;
      const startH = parseFloat(card.style.height) || card.offsetHeight;
      const startX = e.clientX;
      const startY = e.clientY;

      const onPointerMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        let newL = startL, newT = startT, newW = startW, newH = startH;

        const viewport = document.querySelector('.canvas-viewport');
        const maxW = viewport.clientWidth / this.canvasScale;
        const maxH = viewport.clientHeight / this.canvasScale;

        if (dir.includes('e')) newW = Math.min(maxW, Math.max(300, startW + dx));
        if (dir.includes('s')) newH = Math.min(maxH, Math.max(200, startH + dy));
        if (dir.includes('w')) {
          newW = Math.min(maxW, Math.max(300, startW - dx));
          newL = startL + (startW - newW);
        }
        if (dir === 'sw') {
          newT = startT + startH - newH;
        }

        card.style.left = Math.max(0, newL) + 'px';
        card.style.top = Math.max(0, newT) + 'px';
        card.style.width = newW + 'px';
        card.style.height = newH + 'px';
        this.expandCanvas();
      };

      const onPointerUp = (ev) => {
        handle.removeEventListener('pointermove', onPointerMove);
        handle.removeEventListener('pointerup', onPointerUp);
        this.avoidOverlap(card);
        if (this.layoutMode === 'custom') {
          this.saveCustomLayoutSnapshot();
        }
        this.expandCanvas();
      };

      handle.addEventListener('pointermove', onPointerMove);
      handle.addEventListener('pointerup', onPointerUp);
    });
  }

  async sendToAll() {
    console.log('[APP] ========== SEND START ==========');
    const promptInput = document.getElementById('prompt-input');
    const prompt = promptInput.value.trim();

    if (!prompt) {
      this.showToast('请输入问题内容');
      return;
    }

    if (this.enabledPlatforms.length === 0) {
      this.showToast('请至少启用一个AI平台');
      return;
    }

    this.isSending = true;
    const sendBtn = document.getElementById('send-btn');
    sendBtn.disabled = true;

    const progressBar = document.getElementById('progress-bar');
    const progressFill = progressBar.querySelector('.progress-fill');
    const progressText = progressBar.querySelector('.progress-text');
    progressBar.classList.remove('hidden');

    const total = this.enabledPlatforms.length;
    let completed = 0;

    const promises = this.enabledPlatforms.map(async (platform) => {
      const card = document.querySelector(`[data-platform-id="${platform.id}"]`);
      if (!card) return;

      this.showStatus(card, 'loading', '发送中...');

      try {
        await this.sendToPlatform(platform, prompt, card);
        completed++;
        const percent = Math.round((completed / total) * 100);
        progressFill.style.width = percent + '%';
        progressText.textContent = `已发送: ${completed}/${total}`;
        this.showStatus(card, 'ready', '已发送');
      } catch (error) {
        console.error(`Failed to send to ${platform.name}:`, error);
        this.showStatus(card, 'error', '发送失败');
      }
    });

    await Promise.all(promises);

    progressText.textContent = `全部发送完成! (${completed}/${total})`;
    setTimeout(() => {
      progressBar.classList.add('hidden');
      progressFill.style.width = '0%';
      this.isSending = false;
      sendBtn.disabled = false;
    }, 2000);
  }

  async sendToPlatform(platform, prompt, card) {
    const body = card.querySelector('.platform-body');
    const webview = body.querySelector('webview');

    if (webview && window.electronAPI && window.electronAPI.sendToWebview) {
      await this.waitForWebviewReady(webview);
      const webContentsId = webview.getWebContentsId();
      const result = await window.electronAPI.sendToWebview({
        webContentsId,
        prompt,
        platformId: platform.id
      });
      if (!result.success) throw new Error(result.error || 'Unknown error');
      return result;
    }

    throw new Error('Webview not found or API not available');
  }

  waitForWebviewReady(webview, timeout = 15000) {
    return new Promise((resolve, reject) => {
      if (webview.getURL && webview.getURL() && webview.getURL() !== '') {
        if (webview.isLoading && webview.isLoading()) {
          const timer = setTimeout(() => reject(new Error('Webview load timeout')), timeout);
          webview.addEventListener('did-stop-loading', () => {
            clearTimeout(timer);
            setTimeout(resolve, 1000);
          }, { once: true });
        } else {
          resolve();
        }
      } else {
        const timer = setTimeout(() => reject(new Error('Webview navigation timeout')), timeout);
        webview.addEventListener('did-stop-loading', () => {
          clearTimeout(timer);
          setTimeout(resolve, 1000);
        }, { once: true });
      }
    });
  }

  showToast(message, duration = 3000) {
    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(0, 0, 0, 0.8);
      color: white;
      padding: 12px 24px;
      border-radius: 8px;
      z-index: 10000;
      font-size: 14px;
      animation: fadeInOut ${duration}ms ease;
    `;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), duration);
  }

  showStatus(card, status, text) {
    const statusEl = card.querySelector('.platform-status');
    if (statusEl) {
      statusEl.className = `platform-status status-${status}`;
      statusEl.textContent = text;
    }
  }

  openHelp() {
    document.getElementById('help-panel').classList.remove('hidden');
    document.getElementById('overlay').classList.remove('hidden');
  }

  closeHelp() {
    document.getElementById('help-panel').classList.add('hidden');
    document.getElementById('overlay').classList.add('hidden');
  }

  openSettings() {
    this._settingsSnapshot = this.enabledPlatforms.map(p => p.id);
    const container = document.getElementById('platforms-container');
    this._settingsCardStates = {};
    this._originalCards = {};
    container.querySelectorAll('.platform-card').forEach(c => {
      this._originalCards[c.dataset.platformId] = c;
      this._settingsCardStates[c.dataset.platformId] = {
        left: c.style.left, top: c.style.top,
        width: c.style.width, height: c.style.height,
        position: c.style.position
      };
    });
    this.renderPlatformToggles();
    document.getElementById('settings-panel').classList.remove('hidden');
    document.getElementById('overlay').classList.remove('hidden');
  }

  closeSettings() {
    if (this._settingsSnapshot) {
      const currentIds = this.enabledPlatforms.map(p => p.id).sort().join(',');
      const originalIds = [...this._settingsSnapshot].sort().join(',');
      if (currentIds !== originalIds) {
        const container = document.getElementById('platforms-container');
        this.platforms.forEach(p => { p.enabled = this._settingsSnapshot.includes(p.id); });
        const currentSet = new Set(this.enabledPlatforms.map(p => p.id));
        const originalSet = new Set(this._settingsSnapshot);
        
        // 移除预览时添加的卡片
        currentSet.forEach(id => {
          if (!originalSet.has(id)) {
            const cards = container.querySelectorAll(`[data-platform-id="${id}"]`);
            cards.forEach(card => card.remove());
          }
        });
        
        // 恢复预览时移除的卡片
        originalSet.forEach(id => {
          if (!currentSet.has(id)) {
            const existings = container.querySelectorAll(`[data-platform-id="${id}"]`);
            existings.forEach((card, i) => {
              if (i > 0) card.remove();
            });
            
            if (existings.length > 0) {
              existings[0].style.display = '';
              return;
            }
            
            if (this._originalCards && this._originalCards[id]) {
              this._originalCards[id].style.display = '';
              if (!container.contains(this._originalCards[id])) {
                container.appendChild(this._originalCards[id]);
              }
            } else {
              const platform = this.platforms.find(p => p.id === id);
              if (platform) {
                const card = this.createPlatformCard(platform);
                container.appendChild(card);
              }
            }
          }
        });
        
        // 确保所有原始卡片都是显示状态
        if (this._originalCards) {
          Object.keys(this._originalCards).forEach(id => {
            if (this._originalCards[id].style.display === 'none') {
              this._originalCards[id].style.display = '';
            }
          });
        }
        
        this.updateEnabledPlatforms();
        
        if (this.layoutMode === 'custom') {
          container.querySelectorAll('.platform-card').forEach(c => {
            const s = this._settingsCardStates[c.dataset.platformId];
            if (s) {
              c.style.left = s.left; c.style.top = s.top;
              c.style.width = s.width; c.style.height = s.height;
              c.style.position = s.position;
            }
          });
          this.expandCanvas();
        } else if (this.layoutMode === 'normal') {
          this.applyNormalLayout();
        } else if (this.layoutMode === 'compare') {
          this.applyCompareLayout();
        }
      }
      this.renderPlatformToggles();
      this._settingsSnapshot = null;
      this._settingsCardStates = null;
      this._originalCards = null;
    }
    document.getElementById('settings-panel').classList.add('hidden');
    document.getElementById('overlay').classList.add('hidden');
  }

  renderPlatformToggles() {
    const container = document.getElementById('platform-toggles');
    container.innerHTML = '';
    this.platforms.forEach(platform => {
      const item = document.createElement('div');
      item.className = 'platform-chip' + (platform.enabled ? ' active' : '');
      item.dataset.platformId = platform.id;
      item.textContent = platform.name;
      item.addEventListener('click', () => {
        item.classList.toggle('active');
        const nowActive = item.classList.contains('active');
        platform.enabled = nowActive;
        this._previewSettingsChange(platform, nowActive);
      });
      container.appendChild(item);
    });
  }

  _previewSettingsChange(platform, enable) {
    const container = document.getElementById('platforms-container');
    const existings = container.querySelectorAll(`[data-platform-id="${platform.id}"]`);
    let existing = existings.length > 0 ? existings[0] : null;
    const isHidden = existing && existing.style.display === 'none';
    
    // 先移除所有重复的卡片（如果有多个）
    for (let i = 1; i < existings.length; i++) {
      existings[i].remove();
    }
    
    if (enable && (!existing || isHidden)) {
      // 卡片不存在或者被隐藏，需要显示/创建
      if (isHidden) {
        // 显示被隐藏的原始卡片，保持在原位置
        existing.style.display = '';
      } else if (this._originalCards && this._originalCards[platform.id]) {
        // 先移除可能存在的卡片
        if (existing) {
          existing.remove();
        }
        // 恢复原始卡片，添加到末尾
        container.appendChild(this._originalCards[platform.id]);
        this._originalCards[platform.id].style.display = '';
      } else {
        // 创建新卡片前先检查是否已存在
        if (existing) {
          existing.remove();
        }
        const card = this.createPlatformCard(platform);
        // 在自定义模式下，设置默认大小为井字格大小（横向1/3，纵向1/2）
        if (this.layoutMode === 'custom') {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const cardW = vw / 3;
          const cardH = vh / 2;
          const MARGIN = 8;
          card.style.position = 'absolute';
          card.style.width = `${cardW}px`;
          card.style.height = `${cardH}px`;
          // 计算新位置：先尝试放在最右边，如果超出屏幕则换到下一行
          let maxRight = 0, maxBottom = 0;
          container.querySelectorAll('.platform-card').forEach(c => {
            const l = parseFloat(c.style.left) || 0;
            const t = parseFloat(c.style.top) || 0;
            const w = parseFloat(c.style.width) || c.offsetWidth;
            const h = parseFloat(c.style.height) || c.offsetHeight;
            maxRight = Math.max(maxRight, l + w + MARGIN);
            maxBottom = Math.max(maxBottom, t + h);
          });
          // 如果放在最右边超出屏幕，放到下一行
          if (maxRight + cardW > vw * 1.5) {
            card.style.left = `${MARGIN}px`;
            card.style.top = `${maxBottom + MARGIN}px`;
          } else {
            card.style.left = `${maxRight}px`;
            card.style.top = `${MARGIN}px`;
          }
        }
        // 添加到末尾
        container.appendChild(card);
      }
    } else if (!enable && existing && !isHidden) {
      // 如果是原始卡片，只是隐藏而不删除，以便后续恢复
      if (this._originalCards && this._originalCards[platform.id]) {
        existing.style.display = 'none';
      } else {
        existing.remove();
      }
    }
    this.updateEnabledPlatforms();
    if (this.layoutMode !== 'custom') {
      if (this.layoutMode === 'normal') {
        this.applyNormalLayout();
      } else if (this.layoutMode === 'compare') {
        this.applyCompareLayout();
      }
    } else {
      this.expandCanvas();
    }
  }

  cancelSettings() {
    this.closeSettings();
  }
  
  saveSettings() {
    const chips = document.querySelectorAll('#platform-toggles .platform-chip');
    const settings = {};
    chips.forEach(chip => { settings[chip.dataset.platformId] = chip.classList.contains('active'); });
    this._lsSet('platformSettings', JSON.stringify(settings));
    this.platforms.forEach(platform => {
      platform.enabled = settings[platform.id] !== undefined ? settings[platform.id] : platform.enabled;
    });

    this.updateEnabledPlatforms();
    
    const container = document.getElementById('platforms-container');
    const currentSet = new Set(this.enabledPlatforms.map(p => p.id));
    const previousSet = new Set(this._settingsSnapshot || []);
    
    // 先确保所有被隐藏的原始卡片都显示出来，并移到末尾
    if (this._originalCards) {
      Object.keys(this._originalCards).forEach(id => {
        if (this._originalCards[id].style.display === 'none') {
          this._originalCards[id].style.display = '';
          container.appendChild(this._originalCards[id]);
        }
      });
    }
    
    if (this.layoutMode === 'custom') {
      // 自定义模式：只添加/移除变化的卡片，保持其他卡片不变
      previousSet.forEach(id => {
        if (!currentSet.has(id)) {
          const cards = container.querySelectorAll(`[data-platform-id="${id}"]`);
          cards.forEach(card => card.remove());
        }
      });
      
      currentSet.forEach(id => {
        if (!previousSet.has(id)) {
          // 先检查是否已存在该卡片，删除重复的
          const existings = container.querySelectorAll(`[data-platform-id="${id}"]`);
          existings.forEach((card, i) => {
            if (i > 0) card.remove();
          });
          
          if (existings.length > 0) {
            // 已存在，不需要再添加
            return;
          }
          
          // 优先使用原始卡片
          if (this._originalCards && this._originalCards[id]) {
            if (!container.contains(this._originalCards[id])) {
              container.appendChild(this._originalCards[id]);
            }
          } else {
            const platform = this.platforms.find(p => p.id === id);
            if (platform) {
              const card = this.createPlatformCard(platform);
              // 设置默认大小为井字格大小（横向1/3，纵向1/2）
              const vw = window.innerWidth;
              const vh = window.innerHeight;
              card.style.position = 'absolute';
              card.style.width = `${vw / 3}px`;
              card.style.height = `${vh / 2}px`;
              container.appendChild(card);
            }
          }
        }
      });
      
      this.expandCanvas();
    } else {
      // 常规和对比模式：只添加/移除变化的卡片，保持其他卡片不变
      previousSet.forEach(id => {
        if (!currentSet.has(id)) {
          const cards = container.querySelectorAll(`[data-platform-id="${id}"]`);
          cards.forEach(card => card.remove());
        }
      });
      
      currentSet.forEach(id => {
        if (!previousSet.has(id)) {
          // 先检查是否已存在该卡片，删除重复的
          const existings = container.querySelectorAll(`[data-platform-id="${id}"]`);
          existings.forEach((card, i) => {
            if (i > 0) card.remove();
          });
          
          if (existings.length > 0) {
            // 已存在，不需要再添加
            return;
          }
          
          // 优先使用原始卡片
          if (this._originalCards && this._originalCards[id]) {
            if (!container.contains(this._originalCards[id])) {
              container.appendChild(this._originalCards[id]);
            }
          } else {
            const platform = this.platforms.find(p => p.id === id);
            if (platform) {
              const card = this.createPlatformCard(platform);
              container.appendChild(card);
            }
          }
        }
      });
      
      if (this.layoutMode === 'normal') {
        this.applyNormalLayout();
      } else if (this.layoutMode === 'compare') {
        this.applyCompareLayout();
      }
    }
    
    this._settingsSnapshot = null;
    this._originalCards = null;
    document.getElementById('settings-panel').classList.add('hidden');
    document.getElementById('overlay').classList.add('hidden');
  }

  resetSettings() {
    this.closeSettings();
  }

  toggleTheme() {
    const body = document.body;
    const isLight = body.classList.toggle('light-theme');
    const lightIcon = document.getElementById('theme-icon-light');
    const darkIcon = document.getElementById('theme-icon-dark');
    if (isLight) {
      lightIcon.style.display = 'none';
      darkIcon.style.display = 'block';
    } else {
      lightIcon.style.display = 'block';
      darkIcon.style.display = 'none';
    }
    this._lsSet('theme', isLight ? 'light' : 'dark');
  }

  loadTheme() {
    const savedTheme = this._lsGet('theme');
    if (savedTheme === 'light') {
      document.body.classList.add('light-theme');
      document.getElementById('theme-icon-light').style.display = 'none';
      document.getElementById('theme-icon-dark').style.display = 'block';
    }
  }

  loadZoomLevels() {
    const saved = this._lsGet('zoomLevels');
    if (saved) {
      try { this.zoomLevels = JSON.parse(saved); } catch (e) { this.zoomLevels = {}; }
    }
  }

  setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        this.resetCanvasZoom();
        return;
      }

      if (e.ctrlKey && e.key === 'z') {
        if (document.activeElement && document.activeElement.tagName === 'WEBVIEW') return;
        e.preventDefault();
        this.undoDrag();
        return;
      }

      if (!e.ctrlKey) return;
      const activeElement = document.activeElement;
      let card = null;
      if (activeElement && activeElement.tagName === 'WEBVIEW') {
        card = activeElement.closest('.platform-card');
      }
      if (!card) card = document.querySelector('.platform-card');
      if (!card) return;

      const platformId = card.dataset.platformId;
      const platform = this.platforms.find(p => p.id === platformId);
      if (!platform) return;

      if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoomIn(platform, card); }
      else if (e.key === '-') { e.preventDefault(); this.zoomOut(platform, card); }
      else if (e.key === '0') { e.preventDefault(); this.zoomReset(platform, card); }
    });
  }

  undoDrag() {
    if (this._undoStack.length === 0) return;
    const snapshot = this._undoStack.pop();
    const container = document.getElementById('platforms-container');
    const currentCards = [...container.querySelectorAll('.platform-card')];
    currentCards.forEach(c => {
      const s = snapshot[c.dataset.platformId];
      if (s) {
        c.style.left = s.l + 'px';
        c.style.top = s.t + 'px';
        c.style.width = s.w + 'px';
        c.style.height = s.h + 'px';
      }
    });
    this.expandCanvas();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new AIPlatformAggregator();
});
