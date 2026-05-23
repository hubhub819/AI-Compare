const { app, BrowserWindow, ipcMain, session, webContents } = require('electron');
const path = require('path');

// 内存优化配置
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecoder');

let mainWindow;
global.webviewRegistry = new Map();

function createWindow() {
  const ses = session.fromPartition('persist:ai-aggregator');
  
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ['clipboard-read', 'clipboard-sanitized-write'];
    callback(allowed.includes(permission));
  });

  const platformOrigins = [
    'deepseek.com', 'doubao.com', 'tongyi.com', 'qwenlm.com',
    'kimi.moonshot.cn', 'yiyan.baidu.com', 'yuanbao.tencent.com',
    'claude.ai', 'gemini.google.com', 'coze.com', 'hunyuan.tencent.com'
  ];

  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    try {
      const url = new URL(details.url);
      if (platformOrigins.some(o => url.hostname.endsWith(o))) {
        if (headers['x-frame-options']) delete headers['x-frame-options'];
        if (headers['X-Frame-Options']) delete headers['X-Frame-Options'];
      }
    } catch (e) {}
    callback({ cancel: false, responseHeaders: headers });
  });

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#1a1a2e',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      partition: 'persist:ai-aggregator',
      webSecurity: true,
      allowRunningInsecureContent: true,
      sandbox: false
    },
    title: 'AI Platform Aggregator'
  });

  mainWindow.maximize();
  mainWindow.loadFile('index.html');

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.webContents.on('did-attach-webview', (event, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      require('electron').shell.openExternal(url);
      return { action: 'deny' };
    });
    wc.setBackgroundThrottling(true);
    wc.on('destroyed', () => {
      for (const [pid, id] of global.webviewRegistry) {
        if (id === wc.id) { global.webviewRegistry.delete(pid); break; }
      }
    });
  });

  ipcMain.on('register-webview', (event, { platformId, webContentsId }) => {
    global.webviewRegistry.set(platformId, webContentsId);
  });

  ipcMain.handle('clear-webview-data', async () => {
    try {
      const ses = session.fromPartition('persist:ai-aggregator');
      await ses.clearStorageData();
      await ses.clearCache();
      const cookies = await ses.cookies.get({});
      for (const cookie of cookies) {
        await ses.cookies.remove(cookie.domain, cookie.name);
      }
      console.log('=== Webview数据已清除 ===');
      return { success: true };
    } catch (error) {
      console.error('清除webview数据失败:', error);
      return { success: false, error: error.message };
    }
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

const platformSelectors = {
  deepseek: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], #chat-input textarea, [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-btn, [data-testid*="send"]' 
  },
  doubao: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-button' 
  },
  qwen: { 
    // 通义千问 - 使用更精确的选择器，避免找到隐藏的输入框
    input: '#chat-input textarea, textarea[id*="chat"], .chat-input textarea, [data-testid="chat-input"], textarea[placeholder*="消息"], textarea[placeholder*="输入"], textarea[class*="input"], .ant-input, [role="textbox"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .submit-btn, .send-btn, button[class*="send"], button[class*="submit"], .ant-btn-primary',
    // 特殊标记：需要等待更长时间让页面初始化
    needsExtraWait: true
  },
  kimi: { 
    // Kimi - ProseMirror编辑器，需要特殊处理
    input: '.ProseMirror, #chat-input .ProseMirror, [contenteditable="true"].ProseMirror, div[contenteditable="true"], textarea[placeholder*="消息"], textarea[placeholder*="输入"], [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-button, .submit-btn, button[class*="send"], button[class*="submit"]',
    // 特殊标记：使用ProseMirror编辑器
    isProseMirror: true
  },
  ernie: { 
    // 文心一言 - Quill编辑器
    input: '.ql-editor, [contenteditable="plaintext-only"], textarea[placeholder*="消息"], textarea[placeholder*="输入"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-btn, .submit, button[class*="send"]',
    // 特殊标记：使用Quill编辑器
    isQuill: true
  },
  yuanbao: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-button',
    needsExtraWait: true
  },
  claude: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], .ProseMirror, [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="Send"], [data-testid*="send"]' 
  },
  gemini: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], .ql-editor, [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="Send"], .send-button' 
  },
  coze: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-btn' 
  },
  hunyuan: { 
    input: 'textarea:not([hidden]), [contenteditable="true"], [data-testid*="input"]', 
    sendButton: 'button[type="submit"], [aria-label*="发送"], .send-btn' 
  }
};

ipcMain.handle('get-platforms', () => {
  return [
    { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com', enabled: true },
    { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat', enabled: true },
    { id: 'qwen', name: '通义千问', url: 'https://tongyi.aliyun.com/qianwen', enabled: true },
    { id: 'kimi', name: 'Kimi', url: 'https://kimi.moonshot.cn', enabled: true },
    { id: 'ernie', name: '文心一言', url: 'https://yiyan.baidu.com', enabled: true },
    { id: 'yuanbao', name: '腾讯元宝', url: 'https://yuanbao.tencent.com/chat', enabled: true },
    { id: 'claude', name: 'Claude', url: 'https://claude.ai', enabled: false },
    { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com', enabled: false },
    { id: 'coze', name: 'Coze', url: 'https://www.coze.cn', enabled: false },
    { id: 'hunyuan', name: '腾讯混元', url: 'https://hunyuan.tencent.com', enabled: false }
  ];
});

ipcMain.handle('send-to-webview', async (event, { webContentsId, prompt, platformId }) => {
  try {
    console.log(`[Send] START processing ${platformId} (webContentsId: ${webContentsId})`);
    
    const wc = webContents.fromId(webContentsId);
    if (!wc || wc.isDestroyed()) {
      console.log(`[Send] ERROR: WebContents ${webContentsId} unavailable or destroyed`);
      return { success: false, error: 'WebContents unavailable' };
    }

    if (wc.isLoading()) {
      console.log(`[Send] INFO: Page still loading, waiting...`);
      await new Promise(resolve => {
        const stopWaiting = setTimeout(() => {
          console.log(`[Send] WARNING: Timeout waiting for page to stop loading`);
          resolve();
        }, 10000);
        
        wc.once('did-stop-loading', () => {
          clearTimeout(stopWaiting);
          console.log(`[Send] INFO: Page loading completed`);
          resolve();
        });
      });
    }
    
    // 根据平台特性调整等待时间
    const selectors = platformSelectors[platformId] || platformSelectors.deepseek;
    // 不同平台需要不同的等待时间以确保页面完全加载
    let waitTime = 1500; // 默认等待时间
    if (selectors.needsExtraWait) {
      waitTime = 4000; // 通义千问等需要更长时间的平台
      console.log(`[Send] INFO: Platform ${platformId} needs extra wait time`);
    } else if (selectors.isProseMirror || selectors.isQuill) {
      waitTime = 3000; // Kimi (ProseMirror) 和 文心一言 (Quill) 需要额外时间
      console.log(`[Send] INFO: Platform ${platformId} uses rich editor, waiting longer`);
    }
    
    console.log(`[Send] INFO: Waiting ${waitTime}ms for page to be ready (${platformId})...`);
    await new Promise(resolve => setTimeout(resolve, waitTime));

    console.log(`[Send] INFO: Using selectors for ${platformId}: input="${selectors.input}", sendButton="${selectors.sendButton}"`);
    
    const script = buildScript(prompt, selectors, platformId);
    console.log(`[Send] INFO: Executing script in webContents ${webContentsId} for platform ${platformId}`);
    
    const result = await wc.executeJavaScript(script, true);
    
    console.log(`[Send] RESULT ${platformId}:`, result);
    return result || { success: false, error: 'No result returned from script' };
  } catch (error) {
    console.error(`[Send] FATAL ERROR ${platformId} (webContentsId: ${webContentsId}):`, error.message, error.stack);
    return { success: false, error: `Exception: ${error.message}` };
  }
});

function buildScript(prompt, selectors, platformId) {
  return `
  (function() {
    try {
      console.log('[AI] ========== SCRIPT START for ${platformId} ==========');
      console.log('[AI] Platform ID:', '${platformId}');
      console.log('[AI] Prompt length:', ${JSON.stringify(prompt)}.length);
      console.log('[AI] Selectors config:', ${JSON.stringify(selectors)});
      console.log('[AI] Document readyState:', document.readyState);
      console.log('[AI] Looking for input with selectors:', ${JSON.stringify(selectors.input)});
      
      // 平台特定的预处理
      var isProseMirror = ${selectors.isProseMirror || false};
      var isQuill = ${selectors.isQuill || false};
      var needsExtraWait = ${selectors.needsExtraWait || false};
      
      if (isProseMirror) {
        console.log('[AI] DETECTED: This platform uses ProseMirror editor');
      }
      if (isQuill) {
        console.log('[AI] DETECTED: This platform uses Quill editor');
      }
      if (needsExtraWait) {
        console.log('[AI] DETECTED: This platform needs extra wait time');
      }
      
      var input = null;
      var sels = ${JSON.stringify(selectors.input)}.split(',').map(function(s){return s.trim();});
      
      console.log('[AI] Total platform-specific selectors to try:', sels.length);
      
      // First, try the platform-specific selectors
      for (var i = 0; i < sels.length; i++) {
        var sel = sels[i];
        console.log('[AI] Trying selector [' + (i+1) + '/' + sels.length + ']:', sel);
        var el = document.querySelector(sel);
        if (el) {
          console.log('[AI] Element found but checking visibility...');
          if (visible(el)) {
            input = el;
            console.log('[AI] ✓ FOUND input via platform selector:', sel);
            console.log('[AI]   -> Tag:', el.tagName);
            console.log('[AI]   -> Class:', el.className || 'no-class');
            console.log('[AI]   -> ID:', el.id || 'no-id');
            console.log('[AI]   -> ContentEditable:', el.isContentEditable);
            break;
          } else {
            console.log('[AI] ✗ Element not visible');
          }
        } else {
          console.log('[AI] ✗ No element found');
        }
      }
      
      // If not found, try common fallback selectors
      if (!input) {
        console.log('[AI] Platform-specific selectors failed, trying fallback selectors...');
        var fallbackSelectors = [
          'textarea:not([hidden]):not([disabled])',
          '[contenteditable="true"]:not([disabled])',
          '[contenteditable="plaintext-only"]:not([disabled])',
          '[role="textbox"]:not([disabled])',
          '.ql-editor:not([disabled])',
          '.ProseMirror:not([disabled])',
          '[data-testid*="input"]:not([disabled])',
          '[data-testid*="textarea"]:not([disabled])',
          '[data-cy*="input"]:not([disabled])',
          '[data-test*="input"]:not([disabled])'
        ];
        console.log('[AI] Total fallback selectors:', fallbackSelectors.length);
        
        for (var j = 0; j < fallbackSelectors.length; j++) {
          console.log('[AI] Trying fallback [' + (j+1) + '/' + fallbackSelectors.length + ']:', fallbackSelectors[j]);
          var el2 = document.querySelector(fallbackSelectors[j]);
          if (el2) {
            if (visible(el2)) {
              input = el2;
              console.log('[AI] ✓ FOUND via fallback:', fallbackSelectors[j]);
              console.log('[AI]   -> Tag:', el2.tagName, ', Class:', el2.className || 'no-class');
              break;
            } else {
              console.log('[AI] ✗ Element exists but not visible');
            }
          } else {
            console.log('[AI] ✗ No element found');
          }
        }
      }
      
      // If still not found, try ANY input element
      if (!input) {
        console.log('[AI] All specific selectors failed, scanning ALL inputs...');
        var allInputs = document.querySelectorAll('textarea, input, [contenteditable]');
        console.log('[AI] Found', allInputs.length, 'potential input elements');
        for (var k = 0; k < allInputs.length; k++) {
          var candidate = allInputs[k];
          console.log('[AI] Checking input', k+1, '/', allInputs.length, ':', candidate.tagName, candidate.className || '');
          if (visible(candidate) && !candidate.disabled) {
            input = candidate;
            console.log('[AI] ✓ USING this input as fallback');
            console.log('[AI]   -> Tag:', candidate.tagName);
            console.log('[AI]   -> Value length:', (candidate.value || '').length);
            break;
          } else {
            console.log('[AI] ✗ Not suitable (hidden or disabled)');
          }
        }
      }
      
      if (!input) {
        console.error('[AI] CRITICAL: Input element not found for ${platformId}');
        debugInfo();
        return { success: false, error: 'Input element not found', details: 'No suitable input element found' };
      }
      
      // For ProseMirror platforms, try to find the actual ProseMirror element inside
      if (isProseMirror && input && !input.classList.contains('ProseMirror')) {
        console.log('[AI] Platform is ProseMirror but selected element is not, searching inside...');
        var pmElement = input.querySelector('.ProseMirror');
        if (pmElement) {
          console.log('[AI] Found inner ProseMirror element!');
          input = pmElement;
        } else {
          // Try to find any contenteditable child (even if it's the same element)
          var ceElement = input.querySelector('[contenteditable="true"]');
          if (ceElement) {
            console.log('[AI] Found contentEditable element (may be self)');
            // Use the found element or keep the original
            input = ceElement;
          }
        }
        console.log('[AI] Final input for Kimi:', input.className || input.tagName);
      }
      
      console.log('[AI] SELECTED INPUT:', input.tagName, '.', input.className || input.id || 'no-class-or-id', 'type:', input.type || 'no-type', 'placeholder:', input.placeholder || 'no-placeholder');
      console.log('[AI] Input isContentEditable:', input.isContentEditable);
      console.log('[AI] Input disabled:', input.disabled);
      
      // Scroll into view and focus
      try {
        input.scrollIntoView({block: 'center', behavior: 'smooth'});
        console.log('[AI] Scrolled input into view');
      } catch(e) {
        console.warn('[AI] Could not scrollIntoView:', e.message);
      }
      input.focus();
      console.log('[AI] Focused input element');
      input.select && input.select(); // Select all text for replacement
      
      // Set the value based on element type
      console.log('[AI] Setting prompt value (length:', ${JSON.stringify(prompt)}.length, ')...');
      // Platform-specific handling for Yuanbao
      var isYuanbaoPlatform = ('${platformId}' === 'yuanbao');
      
      if (isYuanbaoPlatform) {
        console.log('[AI] YUANBAO SPECIAL HANDLING: Starting special processing');
        
        // Step 1: Find the input element with multiple strategies
        var yuanbaoInput = null;
        
        // Strategy A: Look for specific Yuanbao input selectors
        var yuanbaoSelectors = [
          '[contenteditable="true"]',
          '[contenteditable="plaintext-only"]',
          '.ql-editor',
          'div[role="textbox"]',
          'textarea'
        ];
        
        for (var ys = 0; ys < yuanbaoSelectors.length; ys++) {
          var elements = document.querySelectorAll(yuanbaoSelectors[ys]);
          console.log('[AI] YUANBAO Strategy A - Trying selector:', yuanbaoSelectors[ys], '- Found:', elements.length, 'elements');
          
          for (var ye = 0; ye < elements.length; ye++) {
            var el = elements[ye];
            if (visible(el) && !el.disabled) {
              yuanbaoInput = el;
              console.log('[AI] YUANBAO ✓ Found usable input at index', ye);
              console.log('[AI] YUANBAO   -> Tag:', el.tagName, ', Class:', el.className || '');
              console.log('[AI] YUANBAO   -> ContentEditable:', el.isContentEditable);
              break;
            }
          }
          
          if (yuanbaoInput) break;
        }
        
        if (!yuanbaoInput) {
          console.error('[AI] YUANBAO ✗ FAILED: Could not find any input element');
          return { success: false, error: 'Yuanbao input not found' };
        }
        
        // Step 2: Focus and clear the input
        console.log('[AI] YUANBAO Focusing input...');
        yuanbaoInput.focus();
        yuanbaoInput.click();
        
        // Wait a bit then clear
        setTimeout(function() {
          try {
            // Clear using selectAll + delete
            document.execCommand('selectAll', false, null);
            document.execCommand('delete', false, null);
            console.log('[AI] YUANBAO Cleared existing content');
          } catch(e) {
            console.warn('[AI] YUANBAO Clear failed:', e.message);
          }
        }, 100);
        
        // Step 3: Insert text using multiple methods
        setTimeout(function() {
          console.log('[AI] YUANBAO Inserting text...');
          var promptText = ${JSON.stringify(prompt)};
          
          // Method 1: Try execCommand insertText
          try {
            var result = document.execCommand('insertText', false, promptText);
            if (result) {
              console.log('[AI] YUANBAO ✓ Text inserted via execCommand');
            } else {
              console.warn('[AI] YUANBAO execCommand returned false');
            }
          } catch(e) {
            console.warn('[AI] YUANBAO execCommand failed:', e.message);
          }
          
          // Method 2: Also set textContent as backup
          try {
            if (yuanbaoInput.textContent === '') {
              yuanbaoInput.textContent = promptText;
              console.log('[AI] YUANBAO ✓ Text set via textContent');
            }
          } catch(e) {
            console.warn('[AI] YUANBAO textContent failed:', e.message);
          }
          
          // Step 4: Dispatch events
          console.log('[AI] YUANBAO Dispatching events...');
          try {
            yuanbaoInput.dispatchEvent(new Event('input', { bubbles: true }));
            yuanbaoInput.dispatchEvent(new Event('change', { bubbles: true }));
            yuanbaoInput.dispatchEvent(new CompositionEvent('compositionend', { 
              bubbles: true, 
              data: promptText 
            }));
            console.log('[AI] YUANBAO ✓ Events dispatched');
          } catch(e) {
            console.warn('[AI] YUANBAO Event dispatch failed:', e.message);
          }
          
          // Step 5: Find and click send button
          setTimeout(function() {
            console.log('[AI] YUANBAO Looking for send button...');
            var sendBtn = null;
            
            // Try multiple send button selectors
            var btnSels = [
              'button[type="submit"]',
              '[aria-label*="发送"]',
              '[title*="发送"]',
              '.send-btn',
              'button[class*="send"]'
            ];
            
            for (var bs = 0; bs < btnSels.length; bs++) {
              var btn = document.querySelector(btnSels[bs]);
              if (btn && visible(btn) && !btn.disabled) {
                sendBtn = btn;
                console.log('[AI] YUANBAO ✓ Found send button:', btnSels[bs]);
                break;
              }
            }
            
            if (sendBtn) {
              console.log('[AI] YUANBAO Clicking send button...');
              sendBtn.scrollIntoView({block: 'center'});
              
              // Multiple clicks
              sendBtn.click();
              setTimeout(function() { sendBtn.click(); }, 100);
              setTimeout(function() { sendBtn.click(); }, 200);
              
              console.log('[AI] YUANBAO ✓ SUCCESS: Send button clicked');
            } else {
              console.log('[AI] YUANBAO ✗ No send button found, trying Enter key');
              
              // Simulate Enter key
              var enterDown = new KeyboardEvent('keydown', {
                key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
                bubbles: true, cancelable: true
              });
              var enterPress = new KeyboardEvent('keypress', {
                key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
                bubbles: true, cancelable: true
              });
              var enterUp = new KeyboardEvent('keyup', {
                key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
                bubbles: true, cancelable: true
              });
              
              yuanbaoInput.dispatchEvent(enterDown);
              yuanbaoInput.dispatchEvent(enterPress);
              yuanbaoInput.dispatchEvent(enterUp);
              
              console.log('[AI] YUANBAO ✓ SUCCESS: Enter key simulated');
            }
          }, 500);
        }, 300);
        
        console.log('[AI] YUANBAO Special handling initiated, returning early');
        return { 
          success: true, 
          message: 'Yuanbao special handling in progress', 
          platform: '${platformId}'
        };
      }
      
      // Non-Yuanbao platforms continue with normal flow
      console.log('[AI] Non-Yuanbao platform, using standard processing');
      
      // For other platforms, use the original logic below
      if (input.tagName === 'TEXTAREA' || input.tagName === 'INPUT') {
        // For regular inputs, use the native setter to bypass React/Vue interceptors
        console.log('[AI] Detected as TEXTAREA/INPUT element');
        var descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value') || 
                        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (descriptor && descriptor.set) {
          descriptor.set.call(input, ${JSON.stringify(prompt)});
          console.log('[AI] ✓ SET input value via native setter');
        } else {
          input.value = ${JSON.stringify(prompt)};
          console.log('[AI] ✓ SET input value via property');
        }
        console.log('[AI] Current input.value length:', (input.value || '').length);
      } else if (input.classList && input.classList.contains('ql-editor')) {
        // Quill editor - yuanbao/ernie
        console.log('[AI] Detected as Quill editor');
        var quillSet = false;
        
        // Method 1: Clear existing content first
        try {
          input.innerHTML = '';
          input.textContent = '';
          console.log('[AI] Cleared existing content');
        } catch(e) {
          console.warn('[AI] Clear content failed:', e.message);
        }
        
        // Method 2: Try to find and use Quill instance
        try {
          var quillEl = input;
          var quillInstance = null;
          
          // Check common property names for Quill instance on the element itself
          for (var key in quillEl) {
            if (key.indexOf('__quill') !== -1 || key.indexOf('Quill') !== -1) {
              quillInstance = quillEl[key];
              console.log('[AI] Found Quill instance via property:', key);
              break;
            }
          }
          
          // Also check parent elements up to 5 levels
          if (!quillInstance) {
            var parent = quillEl.parentElement;
            var depth = 0;
            while (parent && !quillInstance && depth < 5) {
              for (var key2 in parent) {
                if (key2.indexOf('__quill') !== -1 || key2.indexOf('Quill') !== -1) {
                  quillInstance = parent[key2];
                  console.log('[AI] Found Quill instance via parent at depth', depth);
                  break;
                }
              }
              parent = parent.parentElement;
              depth++;
            }
          }
          
          if (quillInstance && quillInstance.setText) {
            console.log('[AI] Using Quill API to set text');
            quillInstance.setText(${JSON.stringify(prompt)});
            quillSet = true;
            console.log('[AI] ✓ SET Quill content via Quill API');
          }
        } catch(quillErr) {
          console.warn('[AI] Quill API failed:', quillErr.message);
        }
        
        // Method 3: Fallback to execCommand with range
        if (!quillSet) {
          try {
            input.focus();
            // For contentEditable, we need to clear selection first
            var sel = window.getSelection();
            if (sel.rangeCount > 0) {
              sel.removeAllRanges();
            }
            
            // Create a new range at the beginning of the element
            var range = document.createRange();
            range.selectNodeContents(input);
            range.collapse(true);
            sel.addRange(range);
            
            // Now insert the text
            document.execCommand('insertText', false, ${JSON.stringify(prompt)});
            console.log('[AI] ✓ SET Quill content via execCommand with range');
          } catch(execErr) {
            console.warn('[AI] execCommand failed:', execErr.message);
            // Last resort: direct HTML manipulation
            var escapedPrompt = ${JSON.stringify(prompt)}.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            input.innerHTML = '<p>' + escapedPrompt + '</p>';
            console.log('[AI] ✓ SET via innerHTML as last resort');
          }
        }
      } else if (input.classList && input.classList.contains('ProseMirror')) {
        // ProseMirror editor - Kimi
        console.log('[AI] Detected as ProseMirror editor');
        // Use execCommand for ProseMirror
        try {
          input.focus();
          document.execCommand('selectAll', false, null);
          document.execCommand('insertText', false, ${JSON.stringify(prompt)});
          console.log('[AI] ✓ SET ProseMirror content via execCommand');
        } catch(execErr) {
          console.warn('[AI] ProseMirror execCommand failed:', execErr.message);
          input.textContent = ${JSON.stringify(prompt)};
          input.innerHTML = '<p>' + ${JSON.stringify(prompt)} + '</p>';
        }
      } else if (input.isContentEditable) {
        // Generic content editable (including Kimi's chat-input-editor and yuanbao's ql-editor)
        console.log('[AI] Detected as generic contentEditable');
        
        // For Yuanbao, clear first then set
        try {
          input.innerHTML = '';
          input.textContent = '';
          console.log('[AI] Cleared contentEditable content');
        } catch(e) {
          console.warn('[AI] Clear failed:', e.message);
        }
        
        // Method 1: Try using document.execCommand (most reliable for contentEditable)
        try {
          input.focus();
          
          // Select all and delete
          document.execCommand('selectAll', false, null);
          document.execCommand('delete', false, null);
          
          // Insert the new text
          var success = document.execCommand('insertText', false, ${JSON.stringify(prompt)});
          if (success) {
            console.log('[AI] ✓ SET content via execCommand');
          } else {
            console.warn('[AI] execCommand returned false, trying fallback');
            throw new Error('execCommand returned false');
          }
        } catch(execErr) {
          console.warn('[AI] execCommand failed:', execErr.message);
          
          // Method 2: Fallback to direct manipulation
          try {
            input.textContent = ${JSON.stringify(prompt)};
            console.log('[AI] ✓ SET via textContent fallback');
          } catch(e2) {
            input.innerHTML = '<p>' + ${JSON.stringify(prompt)} + '</p>';
            console.log('[AI] ✓ SET via innerHTML fallback');
          }
        }
      } else {
        // Fallback
        console.log('[AI] Using fallback method to set value');
        input.value = ${JSON.stringify(prompt)};
        console.log('[AI] ✓ SET fallback value');
      }
      
      // Trigger events to notify the framework
      console.log('[AI] Dispatching events...');
      
      // Check if this is a rich text editor or contentEditable element
      var isRichEditor = input.classList && (input.classList.contains('ql-editor') || input.classList.contains('ProseMirror'));
      var isContentEditableElement = input.isContentEditable;
      
      // For rich text editors OR any contentEditable elements, dispatch composition + keyboard events
      if (isRichEditor || isContentEditableElement) {
        console.log('[AI] Rich/ContentEditable editor detected, dispatching full events');
        
        // Additional wait for Quill editor to stabilize
        if (isRichEditor && input.classList.contains('ql-editor')) {
          console.log('[AI] Quill editor detected, adding stabilization delay');
          // Small delay to let Quill process the content change
        }
        
        try {
          input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
          input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: ${JSON.stringify(prompt)} }));
          console.log('[AI]   -> Composition events dispatched');
        } catch(e) { console.warn('[AI] Composition event failed:', e.message); }
        
        try {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
          console.log('[AI]   -> Keyboard events dispatched');
        } catch(e) { console.warn('[AI] Keyboard event failed:', e.message); }
      }
      
      // Always dispatch input and change events for all elements
      try {
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        // For React/Vue apps, also dispatch these with different phases
        input.dispatchEvent(new Event('beforeinput', { bubbles: true }));
        console.log('[AI]   -> Input/Change events dispatched');
      } catch(e) { console.warn('[AI] Input/Change event failed:', e.message); }
      
      console.log('[AI] All events dispatched');
      
      // Longer delay for Quill editors and Yuanbao to ensure content is fully processed
      var clickDelay = 1500; // Default longer delay for contentEditable
      if (input.classList && input.classList.contains('ql-editor')) {
        clickDelay = 2000; // Even longer for Quill
        console.log('[AI] Quill editor detected, using 2000ms delay');
      } else if (${JSON.stringify(platformId)} === 'yuanbao') {
        clickDelay = 2000; // Longer delay for Yuanbao
        console.log('[AI] Yuanbao platform detected, using 2000ms delay');
      } else {
        console.log('[AI] Using', clickDelay, 'ms delay before clicking send button...');
      }
      
      setTimeout(function() {
        // Find and click the send button
        console.log('[AI] === PHASE 2: Finding send button ===');
        var sendBtn = null;
        var btnSelectors = ${JSON.stringify(selectors.sendButton)}.split(',').map(function(s){return s.trim();});
        
        console.log('[AI] Platform-specific send selectors:', btnSelectors.length);
        
        // First try the platform-specific selectors
        for (var b = 0; b < btnSelectors.length; b++) {
          var btnSel = btnSelectors[b];
          console.log('[AI] Trying send button selector [' + (b+1) + '/' + btnSelectors.length + ']:', btnSel);
          var btnEl = document.querySelector(btnSel);
          if (btnEl) {
            console.log('[AI]   -> Element found, checking visibility...');
            if (visible(btnEl) && !btnEl.disabled) {
              sendBtn = btnEl;
              console.log('[AI] ✓ FOUND send button:', btnSel);
              console.log('[AI]   -> Tag:', btnEl.tagName);
              console.log('[AI]   -> Class:', btnEl.className || 'no-class');
              console.log('[AI]   -> Text:', (btnEl.textContent || '').substring(0, 30));
              break;
            } else {
              console.log('[AI]   -> Element not visible or disabled');
            }
          } else {
            console.log('[AI]   -> No element found');
          }
        }
        
        // Then try common send button selectors
        if (!sendBtn) {
          console.log('[AI] Platform-specific selectors failed, trying common selectors...');
          var commonBtnSelectors = [
            'button[type="submit"]:not([disabled])',
            '[aria-label*="发送" i]:not([disabled])',
            '[aria-label*="Send" i]:not([disabled])',
            '[title*="发送" i]:not([disabled])',
            '[title*="Send" i]:not([disabled])',
            '.send-btn:not([disabled])',
            '.send-button:not([disabled])',
            '.submit-btn:not([disabled])',
            '.submit-button:not([disabled])',
            'button[class*="send" i]:not([disabled])',
            'button[class*="submit" i]:not([disabled])',
            'button:not([disabled])[class*="send" i]',
            'button:not([disabled])[class*="submit" i]'
          ];
          
          console.log('[AI] Total common selectors:', commonBtnSelectors.length);
          
          for (var cb = 0; cb < commonBtnSelectors.length; cb++) {
            console.log('[AI] Trying common selector [' + (cb+1) + '/' + commonBtnSelectors.length + ']:', commonBtnSelectors[cb]);
            var btnEl2 = document.querySelector(commonBtnSelectors[cb]);
            if (btnEl2) {
              console.log('[AI]   -> Element found, checking...');
              if (visible(btnEl2) && !btnEl2.disabled) {
                sendBtn = btnEl2;
                console.log('[AI] ✓ FOUND via common selector:', commonBtnSelectors[cb]);
                break;
              } else {
                console.log('[AI]   -> Not visible or disabled');
              }
            } else {
              console.log('[AI]   -> No element found');
            }
          }
        }
        
        if (sendBtn) {
          console.log('[AI] ✓ Send button found! Clicking...');
          console.log('[AI] Button details - Tag:', sendBtn.tagName, ', Class:', sendBtn.className || '');
          
          // Click multiple times to ensure it registers
          sendBtn.click();
          setTimeout(function() { sendBtn.click(); }, 100);
          setTimeout(function() { sendBtn.click(); }, 200);
          
          console.log('[AI] ✓ SUCCESS: Send button clicked (with retries) for ${platformId}');
        } else {
          console.log('[AI] ✗ No send button found, falling back to Enter key simulation');
          // Simulate Enter key press if no button found
          console.log('[AI] Simulating Enter key press on input element...');
          
          // Multiple Enter events with delays
          function simulateEnter() {
            var enterEvent = new KeyboardEvent('keydown', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true
            });
            var enterEvent2 = new KeyboardEvent('keypress', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true
            });
            var enterEvent3 = new KeyboardEvent('keyup', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true
            });
            
            input.dispatchEvent(enterEvent);
            input.dispatchEvent(enterEvent2);
            input.dispatchEvent(enterEvent3);
          }
          
          // Try Enter key multiple times
          simulateEnter();
          setTimeout(simulateEnter, 200);
          setTimeout(simulateEnter, 400);
          
          console.log('[AI] ✓ SUCCESS: Enter key simulated (with retries) for ${platformId}');
        }
      }, clickDelay);
      
      // Collect debug info for return
      var debugInfo = {
        inputTag: input.tagName,
        inputClass: input.className || '',
        inputId: input.id || '',
        isContentEditable: input.isContentEditable,
        valueAfterSet: (input.value || '').substring(0, 50),
        textContentAfterSet: (input.textContent || '').substring(0, 50)
      };
      
      console.log('[AI] ========== SCRIPT COMPLETED for ${platformId} ==========');
      console.log('[AI] Debug info:', JSON.stringify(debugInfo));
      return { 
        success: true, 
        message: 'Script executed', 
        platform: '${platformId}',
        debug: debugInfo
      };
    } catch(e) {
      console.error('[AI] ========== SCRIPT ERROR in ${platformId} ==========');
      console.error('[AI] Error message:', e.message);
      console.error('[AI] Error stack:', e.stack);
      return { success: false, error: e.message, platform: '${platformId}' };
    }
  })();
  
  function visible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    var visible = (r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0);
    var computedStyle = window.getComputedStyle(el);
    var styleVisible = (computedStyle.visibility !== 'hidden' && computedStyle.display !== 'none');
    return visible && styleVisible;
  }
  
  function debugInfo() {
    var inputs = document.querySelectorAll('textarea, input, [contenteditable]');
    var buttons = document.querySelectorAll('button, [role="button"]');
    var forms = document.querySelectorAll('form');
    
    console.log('[AI] DEBUG - Page elements summary:');
    console.log('  - Text inputs found:', inputs.length);
    console.log('  - Buttons found:', buttons.length);
    console.log('  - Forms found:', forms.length);
    
    console.log('[AI] DEBUG - First 5 inputs:');
    for (var i = 0; i < Math.min(inputs.length, 5); i++) {
      var inp = inputs[i];
      console.log('  ' + i + ': ' + inp.tagName + '.' + (inp.className || inp.id || 'no-class-id') + 
                  ' type:' + (inp.type || 'n/a') + 
                  ' placeholder:"' + (inp.placeholder || 'n/a').substring(0, 20) + '..." ' +
                  ' value-len:' + (inp.value || '').length);
    }
    
    console.log('[AI] DEBUG - First 5 buttons:');
    for (var j = 0; j < Math.min(buttons.length, 5); j++) {
      var btn = buttons[j];
      console.log('  ' + j + ': ' + btn.tagName + '.' + (btn.className || btn.id || 'no-class-id') + 
                  ' text:"' + btn.textContent.substring(0, 20) + '..." ' +
                  ' aria-label:"' + (btn.getAttribute('aria-label') || 'n/a').substring(0, 20) + '..."');
    }
  }
  `;
}
