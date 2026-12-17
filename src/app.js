(() => {
  const OP_SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' };
  const STORAGE_HISTORY_KEY = 'mtsl_history_v1';
  const STORAGE_THEME_KEY = 'mtsl_theme_v3';
  const STORAGE_STATE_KEY = 'mtsl_state_v1';

  const displayEl = document.getElementById('displayValue');
  const exprEl = document.getElementById('expressionText');
  const livePreviewEl = document.getElementById('livePreview');
  const rawHintEl = document.getElementById('rawHint');
  const historyListEl = document.getElementById('historyList');
  const toastEl = document.getElementById('toast');
  const themeToggleEl = document.getElementById('themeToggle');
  const themeIconEl = document.getElementById('themeIcon');
  const historyToggleEl = document.getElementById('historyToggle');
  const appShellEl = document.querySelector('.app-shell');

  const isNumberToken = (t) => /^-?\d+(\.\d*)?$/.test(t);
  const isOpToken = (t) => t === '+' || t === '-' || t === '*' || t === '/';

  const savedState = loadState();
  let tokens = savedState.tokens;
  let justEvaluated = savedState.justEvaluated;
  let lastExpression = savedState.lastExpression;
  let history = loadHistory();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_STATE_KEY);
      if (!raw) return { tokens: ['0'], justEvaluated: false, lastExpression: '' };
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.tokens) && parsed.tokens.length > 0) {
        const loadedTokens = parsed.tokens.map(String);
        const evaluated = Boolean(parsed.justEvaluated);
        if (evaluated && loadedTokens.length === 1 && isNumberToken(loadedTokens[0])) {
          loadedTokens[0] = cleanNumber(parseFloat(loadedTokens[0]));
        }
        return {
          tokens: loadedTokens,
          justEvaluated: evaluated,
          lastExpression: typeof parsed.lastExpression === 'string' ? parsed.lastExpression : '',
        };
      }
    } catch {
      // Ignore invalid state
    }
    return { tokens: ['0'], justEvaluated: false, lastExpression: '' };
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_STATE_KEY,
        JSON.stringify({ tokens, justEvaluated, lastExpression }),
      );
    } catch {
      // Ignore quota issues
    }
  }

  function formatDisplayNumber(rawStr) {
    if (rawStr === 'Lỗi chia 0' || rawStr === 'Lỗi cú pháp' || rawStr === 'Lỗi') return rawStr;
    const str = String(rawStr);
    const isNeg = str.startsWith('-');
    const unsigned = isNeg ? str.slice(1) : str;
    const parts = unsigned.split('.');
    const intPart = parts[0] || '0';
    const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const prefix = isNeg ? '-' : '';
    if (parts.length > 1) {
      return `${prefix}${groupedInt},${parts[1]}`;
    }
    return `${prefix}${groupedInt}`;
  }

  function formatExpressionTokens(tokList) {
    return tokList
      .map((t) => {
        if (isOpToken(t)) return ` ${OP_SYMBOL[t]} `;
        if (t === '(' || t === ')') return t;
        return formatDisplayNumber(t);
      })
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeNumberToken(numStr) {
    return numStr.replace(/^(-?)0+(\d)/, '$1$2');
  }

  function parseExpressionToTokens(exprStr) {
    const cleaned = String(exprStr || '')
      .replace(/=$/, '')
      .replace(/\s+/g, '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-');
    if (!cleaned) return ['0'];
    const matches = cleaned.match(/-?\d[\d.]*(?:,\d*)?|\d[\d.]*(?:,\d*)?|[()+\-*/]/g);
    if (!matches || !matches.length) return ['0'];
    const result = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      if (m === '(' || m === ')' || isOpToken(m)) {
        result.push(m);
      } else {
        // Handle negative token right after a number or ')' as binary '-' + positive number
        if (
          m.startsWith('-') &&
          result.length > 0 &&
          (isNumberToken(result[result.length - 1]) || result[result.length - 1] === ')')
        ) {
          result.push('-');
          result.push(normalizeNumberToken(m.slice(1).replace(/\./g, '').replace(',', '.')));
        } else {
          result.push(normalizeNumberToken(m.replace(/\./g, '').replace(',', '.')));
        }
      }
    }
    return result.length ? result : ['0'];
  }

  function cleanNumber(num) {
    if (!Number.isFinite(num)) return 'Lỗi';
    const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }

  function evaluateTokens(tokList) {
    if (!tokList.length) return { ok: false, error: 'Lỗi' };
    const normalized = [...tokList];
    let balance = 0;
    for (const t of normalized) {
      if (t === '(') balance++;
      else if (t === ')') balance--;
      if (balance < 0) return { ok: false, error: 'Lỗi cú pháp' };
    }
    while (balance > 0) {
      normalized.push(')');
      balance--;
    }

    let pos = 0;

    function parseExpr() {
      let left = parseTerm();
      while (pos < normalized.length && (normalized[pos] === '+' || normalized[pos] === '-')) {
        const op = normalized[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parseFactor();
      while (pos < normalized.length && (normalized[pos] === '*' || normalized[pos] === '/')) {
        const op = normalized[pos++];
        const right = parseFactor();
        if (op === '/') {
          if (right === 0) throw new Error('DIV_ZERO');
          left = left / right;
        } else {
          left = left * right;
        }
      }
      return left;
    }

    function parseFactor() {
      const tok = normalized[pos];
      if (tok === undefined) throw new Error('SYNTAX');
      if (tok === '(') {
        pos++;
        const val = parseExpr();
        if (normalized[pos] !== ')') throw new Error('SYNTAX');
        pos++;
        return val;
      }
      if (tok === '-') {
        pos++;
        return -parseFactor();
      }
      if (isNumberToken(tok)) {
        pos++;
        return parseFloat(tok);
      }
      throw new Error('SYNTAX');
    }

    try {
      const result = parseExpr();
      if (pos !== normalized.length) return { ok: false, error: 'Lỗi cú pháp' };
      return { ok: true, value: result };
    } catch (err) {
      if (err && err.message === 'DIV_ZERO') return { ok: false, error: 'Lỗi chia 0' };
      return { ok: false, error: 'Lỗi cú pháp' };
    }
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  function getActiveResultString() {
    if (tokens.length === 1 && isNumberToken(tokens[0])) {
      return tokens[0];
    }
    const res = evaluateTokens(tokens);
    return res.ok ? cleanNumber(res.value) : null;
  }

  function isSignificantChar(ch) {
    return /[0-9,+\-*/×÷−()]/.test(ch);
  }

  function countSignificantBefore(str, index) {
    let count = 0;
    for (let i = 0; i < Math.min(index, str.length); i++) {
      if (isSignificantChar(str[i])) count++;
    }
    return count;
  }

  function findIndexAfterSignificant(str, targetCount) {
    if (targetCount <= 0) return 0;
    let count = 0;
    for (let i = 0; i < str.length; i++) {
      if (isSignificantChar(str[i])) {
        count++;
        if (count >= targetCount) return i + 1;
      }
    }
    return str.length;
  }

  function autoResizeDisplay() {
    displayEl.style.height = 'auto';
    displayEl.style.height = `${displayEl.scrollHeight}px`;
  }

  function render(preserveCaretCount = null) {
    const formattedText =
      tokens.length === 1 && !isNumberToken(tokens[0]) && tokens[0] !== '('
        ? tokens[0]
        : formatExpressionTokens(tokens);

    const nextText = formattedText || '0';
    displayEl.value = nextText;
    displayEl.classList.toggle('compact', nextText.length > 12 && nextText.length <= 18);
    displayEl.classList.toggle('tiny', nextText.length > 18);
    autoResizeDisplay();

    if (preserveCaretCount !== null && document.activeElement === displayEl) {
      if (nextText === '0' && tokens.length === 1 && tokens[0] === '0') {
        displayEl.setSelectionRange(1, 1);
      } else {
        const pos = findIndexAfterSignificant(nextText, preserveCaretCount);
        displayEl.setSelectionRange(pos, pos);
      }
    }

    exprEl.textContent = justEvaluated ? lastExpression : '';

    if (tokens.length === 1 && isNumberToken(tokens[0])) {
      livePreviewEl.textContent = '';
      rawHintEl.textContent = `Số thô: ${tokens[0].replace('.', ',')}`;
    } else if (tokens.length > 1) {
      const preview = evaluateTokens(tokens);
      if (preview.ok) {
        const previewFormatted = formatDisplayNumber(cleanNumber(preview.value));
        livePreviewEl.textContent = justEvaluated ? '' : `= ${previewFormatted}`;
        rawHintEl.textContent = `Tạm tính: ${previewFormatted}`;
      } else {
        livePreviewEl.textContent = '';
        rawHintEl.textContent = 'Đang nhập biểu thức...';
      }
    } else {
      livePreviewEl.textContent = '';
      rawHintEl.textContent = 'Số thô: 0';
    }

    saveState();
  }

  function focusEnd() {
    displayEl.focus();
    const len = displayEl.value.length;
    displayEl.setSelectionRange(len, len);
  }

  function resetIfError() {
    if (tokens.length === 1 && !isNumberToken(tokens[0]) && tokens[0] !== '(' && tokens[0] !== ')') {
      tokens = ['0'];
      justEvaluated = false;
      render();
      focusEnd();
    }
  }

  /**
   * Insert text at the current cursor/selection inside the display textarea,
   * re-format thousands separators, and keep the blinking cursor right after the inserted text.
   */
  function insertAtCursor(insertStr, replaceIfEvaluated = false) {
    resetIfError();
    if (document.activeElement !== displayEl) {
      focusEnd();
    }

    if (justEvaluated && replaceIfEvaluated) {
      tokens = ['0'];
      displayEl.value = '0';
      displayEl.setSelectionRange(0, 1);
      justEvaluated = false;
      lastExpression = '';
    } else if (justEvaluated) {
      justEvaluated = false;
      lastExpression = '';
    }

    const start = displayEl.selectionStart ?? displayEl.value.length;
    const end = displayEl.selectionEnd ?? displayEl.value.length;
    const current = displayEl.value;

    // Replace initial "0" cleanly when typing digits or "(" regardless of caret at 0 or 1
    let nextRaw;
    let caretSigCount;
    if (current === '0' && /^[0-9(]+$/.test(insertStr)) {
      nextRaw = insertStr;
      caretSigCount = countSignificantBefore(insertStr, insertStr.length);
    } else {
      const before = current.slice(0, start);
      const after = current.slice(end);
      nextRaw = before + insertStr + after;
      caretSigCount = countSignificantBefore(before + insertStr, (before + insertStr).length);
    }

    tokens = parseExpressionToTokens(nextRaw);
    render(caretSigCount);
  }

  function backspaceAtCursor() {
    resetIfError();
    if (document.activeElement !== displayEl) {
      focusEnd();
    }
    if (justEvaluated) {
      justEvaluated = false;
      lastExpression = '';
    }

    const start = displayEl.selectionStart ?? displayEl.value.length;
    const end = displayEl.selectionEnd ?? displayEl.value.length;
    const current = displayEl.value;

    let nextRaw;
    let caretSigCount;
    if (start !== end) {
      nextRaw = current.slice(0, start) + current.slice(end);
      caretSigCount = countSignificantBefore(current, start);
    } else if (start > 0) {
      let delIdx = start - 1;
      // Skip formatting spaces or thousands dots when backspacing
      while (delIdx > 0 && (current[delIdx] === ' ' || current[delIdx] === '.')) {
        delIdx--;
      }
      nextRaw = current.slice(0, delIdx) + current.slice(delIdx + 1);
      caretSigCount = countSignificantBefore(current, delIdx);
    } else {
      return;
    }

    tokens = parseExpressionToTokens(nextRaw);
    render(caretSigCount);
  }

  function appendDigit(digit) {
    insertAtCursor(digit, true);
  }

  function appendZeros(zeros) {
    insertAtCursor(zeros, false);
  }

  function appendDecimal() {
    insertAtCursor(',', true);
  }

  function appendOperator(op) {
    insertAtCursor(OP_SYMBOL[op] || op, false);
  }

  function appendParen(paren) {
    insertAtCursor(paren, paren === '(');
  }

  function toggleNegate() {
    resetIfError();
    justEvaluated = false;
    const last = tokens[tokens.length - 1];
    if (isNumberToken(last) && last !== '0') {
      tokens[tokens.length - 1] = last.startsWith('-') ? last.slice(1) : `-${last}`;
      render();
      focusEnd();
    }
  }

  function applyPercent() {
    resetIfError();
    const last = tokens[tokens.length - 1];
    if (!isNumberToken(last)) return;
    const val = parseFloat(last);
    if (Number.isNaN(val)) return;

    if (tokens.length >= 3) {
      const prevOp = tokens[tokens.length - 2];
      if (prevOp === '+' || prevOp === '-') {
        const leftEval = evaluateTokens(tokens.slice(0, -2));
        if (leftEval.ok) {
          tokens[tokens.length - 1] = cleanNumber((leftEval.value * val) / 100);
          justEvaluated = false;
          render();
          focusEnd();
          return;
        }
      }
    }

    tokens[tokens.length - 1] = cleanNumber(val / 100);
    justEvaluated = false;
    render();
    focusEnd();
  }

  function calculateEquals() {
    if (tokens.length === 1 && isNumberToken(tokens[0])) return;
    const evalList = [...tokens];
    while (evalList.length > 0 && isOpToken(evalList[evalList.length - 1])) {
      evalList.pop();
    }
    if (!evalList.length) return;

    const exprFormatted = `${formatExpressionTokens(evalList)} =`;
    const res = evaluateTokens(evalList);
    if (!res.ok) {
      tokens = [res.error];
      lastExpression = exprFormatted;
      justEvaluated = true;
      render();
      focusEnd();
      return;
    }

    const cleanRes = cleanNumber(res.value);
    tokens = [cleanRes];
    lastExpression = exprFormatted;
    justEvaluated = true;
    addHistory(exprFormatted, cleanRes, evalList);
    render();
    focusEnd();
  }

  function clearAll() {
    tokens = ['0'];
    justEvaluated = false;
    lastExpression = '';
    render();
    focusEnd();
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      return list.map((item) => {
        const num = parseFloat(item.rawResult);
        return {
          ...item,
          rawResult: Number.isFinite(num) ? cleanNumber(num) : item.rawResult,
        };
      });
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(history));
    } catch {
      // Ignore quota issues
    }
  }

  function addHistory(expression, rawResult, exprTokens) {
    history.unshift({
      expression,
      rawResult,
      tokens: Array.isArray(exprTokens) ? [...exprTokens] : parseExpressionToTokens(expression),
    });
    if (history.length > 30) history.pop();
    saveHistory();
    renderHistory();
  }

  function renderHistory() {
    if (!history.length) {
      historyListEl.innerHTML = '<li class="history-empty">Chưa có phép tính nào</li>';
      return;
    }
    historyListEl.innerHTML = '';
    history.forEach((item, index) => {
      const li = document.createElement('li');
      li.className = 'history-item';

      const topRow = document.createElement('div');
      topRow.className = 'history-item-top';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'mini-btn history-edit-btn';
      editBtn.textContent = '✏️ Sửa phép tính';
      editBtn.title = 'Nạp lại toàn bộ biểu thức để chỉnh sửa';
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const restored =
          Array.isArray(item.tokens) && item.tokens.length
            ? [...item.tokens]
            : parseExpressionToTokens(item.expression);
        tokens = restored;
        justEvaluated = false;
        lastExpression = '';
        render();
        focusEnd();
        showToast('Đã nạp phép tính — bấm vào chỗ cần sửa');
      });

      const exprDiv = document.createElement('div');
      exprDiv.className = 'history-expr';
      exprDiv.textContent = item.expression;

      topRow.appendChild(editBtn);
      topRow.appendChild(exprDiv);

      const bottomRow = document.createElement('div');
      bottomRow.className = 'history-item-bottom';

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'mini-btn history-del-btn';
      deleteBtn.textContent = '🗑️ Xóa';
      deleteBtn.title = 'Xóa dòng lịch sử này';
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        history.splice(index, 1);
        saveHistory();
        renderHistory();
        showToast('Đã xóa dòng lịch sử');
      });

      const resDiv = document.createElement('div');
      resDiv.className = 'history-res';
      resDiv.textContent = formatDisplayNumber(item.rawResult);

      bottomRow.appendChild(deleteBtn);
      bottomRow.appendChild(resDiv);

      li.appendChild(topRow);
      li.appendChild(bottomRow);

      li.addEventListener('click', () => {
        if (tokens.length === 1 && tokens[0] === '0') {
          tokens = [item.rawResult];
        } else if (isOpToken(tokens[tokens.length - 1]) || tokens[tokens.length - 1] === '(') {
          tokens.push(item.rawResult);
        } else {
          tokens = [item.rawResult];
        }
        justEvaluated = false;
        render();
        focusEnd();
        showToast('Đã nạp kết quả từ lịch sử');
      });
      historyListEl.appendChild(li);
    });
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        showToast(`Đã copy ${label}: ${text}`);
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(helper);
      showToast(ok ? `Đã copy ${label}: ${text}` : 'Không thể copy tự động');
    } catch {
      showToast('Không thể copy tự động');
    }
  }

  const MOON_ICON_SVG =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  const SUN_ICON_SVG =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeIconEl.innerHTML = theme === 'full-dark' ? SUN_ICON_SVG : MOON_ICON_SVG;
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore
    }
  }

  // Handle direct typing inside the display textarea (with blinking caret)
  displayEl.addEventListener('input', () => {
    const raw = displayEl.value;
    const caretSig = countSignificantBefore(raw, displayEl.selectionStart ?? raw.length);
    justEvaluated = false;
    lastExpression = '';
    tokens = parseExpressionToTokens(raw);
    render(caretSig);
  });

  displayEl.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      calculateEquals();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      clearAll();
    } else if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      appendZeros('000');
    } else if (e.key === '%') {
      e.preventDefault();
      applyPercent();
    } else if (e.key === '.') {
      e.preventDefault();
      appendDecimal();
    }
  });

  // Prevent keypad buttons from stealing focus/caret from the display textarea
  document.querySelector('.keypad').addEventListener('mousedown', (e) => {
    if (e.target.closest('button.key')) {
      e.preventDefault();
    }
  });

  document.querySelector('.keypad').addEventListener('click', (e) => {
    const btn = e.target.closest('button.key');
    if (!btn) return;
    if (btn.dataset.digit !== undefined) appendDigit(btn.dataset.digit);
    else if (btn.dataset.zeros) appendZeros(btn.dataset.zeros);
    else if (btn.dataset.op) appendOperator(btn.dataset.op);
    else if (btn.dataset.paren) appendParen(btn.dataset.paren);
    else if (btn.dataset.action === 'decimal') appendDecimal();
    else if (btn.dataset.action === 'percent') applyPercent();
    else if (btn.dataset.action === 'negate') toggleNegate();
    else if (btn.dataset.action === 'equals') calculateEquals();
    else if (btn.dataset.action === 'backspace') backspaceAtCursor();
    else if (btn.dataset.action === 'clear') clearAll();
  });

  document.getElementById('copyFormattedBtn').addEventListener('click', () => {
    const val = getActiveResultString();
    if (val === null) {
      showToast('Hãy hoàn tất phép tính trước khi copy');
      return;
    }
    copyText(formatDisplayNumber(val), 'số có dấu chấm');
  });

  document.getElementById('copyRawBtn').addEventListener('click', () => {
    const val = getActiveResultString();
    if (val === null) {
      showToast('Hãy hoàn tất phép tính trước khi copy');
      return;
    }
    copyText(val.replace('.', ','), 'số thô');
  });

  document.getElementById('clearHistoryBtn').addEventListener('click', () => {
    history = [];
    saveHistory();
    renderHistory();
  });

  themeToggleEl.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    setTheme(current === 'full-dark' ? 'light' : 'full-dark');
  });

  historyToggleEl.addEventListener('click', () => {
    appShellEl.classList.toggle('phone-only');
  });

  // Global keyboard shortcuts when focus is outside the display textarea
  window.addEventListener('keydown', (e) => {
    if (e.target === displayEl) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key >= '0' && e.key <= '9') {
      appendDigit(e.key);
    } else if (e.key === 'k' || e.key === 'K') {
      appendZeros('000');
    } else if (e.key === '(' || e.key === ')') {
      appendParen(e.key);
    } else if (e.key === '.' || e.key === ',') {
      appendDecimal();
    } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
      appendOperator(e.key);
    } else if (e.key === '%') {
      applyPercent();
    } else if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      calculateEquals();
    } else if (e.key === 'Backspace') {
      backspaceAtCursor();
    } else if (e.key === 'Escape' || e.key === 'Delete') {
      clearAll();
    }
  });

  try {
    const savedTheme = localStorage.getItem(STORAGE_THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'full-dark') setTheme(savedTheme);
    else setTheme('light');
  } catch {
    setTheme('light');
  }

  renderHistory();
  render();
  focusEnd();

  // --- Native macOS App Auto-Updater ---
  const updaterBridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.appUpdater;
  if (updaterBridge) {
    document.body.classList.add('native-window');
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, textarea, input, select, a, .history-item, .key, .mini-btn, .icon-btn, .update-pill')) {
        return;
      }
      if (e.clientY <= 44 || e.target.closest('.card-header, .history-header, .brand')) {
        updaterBridge.postMessage({ action: 'startDrag' });
      }
    });
    const updateBannerBtn = document.getElementById('updateBannerBtn');
    const updateBannerLabel = document.getElementById('updateBannerLabel');
    const updateModal = document.getElementById('updateModal');
    const updateModalTitle = document.getElementById('updateModalTitle');
    const updateModalNotes = document.getElementById('updateModalNotes');
    const updateProgressWrap = document.getElementById('updateProgressWrap');
    const updateProgressFill = document.getElementById('updateProgressFill');
    const updateStatusText = document.getElementById('updateStatusText');
    const updateModalActions = document.getElementById('updateModalActions');
    const updateLaterBtn = document.getElementById('updateLaterBtn');
    const updateNowBtn = document.getElementById('updateNowBtn');

    let latestUpdateInfo = null;
    let notifiedVersion = null;

    window.__onUpdateCheckResult = (res) => {
      if (!res || !res.ok || !res.hasUpdate) return;
      latestUpdateInfo = res;
      updateBannerLabel.textContent = `✨ Bản mới v${res.latestVersion}`;
      updateBannerBtn.hidden = false;
      updateModalTitle.textContent = `Cập nhật lên v${res.latestVersion}`;
      updateModalNotes.textContent = res.notes || `Phiên bản hiện tại: v${res.currentVersion}`;
      if (notifiedVersion !== res.latestVersion) {
        notifiedVersion = res.latestVersion;
        showToast(`Có bản cập nhật mới v${res.latestVersion} — bấm nút ở góc trên để cập nhật`);
      }
    };

    window.__onUpdateProgress = (data) => {
      updateProgressWrap.hidden = false;
      updateModalActions.hidden = true;
      updateProgressFill.style.width = `${data.percent || 0}%`;
      updateStatusText.textContent = data.status || 'Đang cập nhật...';
    };

    window.__onUpdateError = (data) => {
      updateProgressWrap.hidden = true;
      updateModalActions.hidden = false;
      showToast((data && data.message) ? `Lỗi cập nhật: ${data.message}` : 'Cập nhật thất bại');
    };

    updateBannerBtn.addEventListener('click', () => {
      if (!latestUpdateInfo) return;
      updateProgressWrap.hidden = true;
      updateModalActions.hidden = false;
      updateModal.hidden = false;
    });

    updateLaterBtn.addEventListener('click', () => {
      updateModal.hidden = true;
    });

    updateNowBtn.addEventListener('click', () => {
      if (!latestUpdateInfo || !latestUpdateInfo.zipUrl) return;
      updateProgressFill.style.width = '5%';
      updateProgressWrap.hidden = false;
      updateModalActions.hidden = true;
      updaterBridge.postMessage({
        action: 'startUpdate',
        zipUrl: latestUpdateInfo.zipUrl,
        version: latestUpdateInfo.latestVersion
      });
    });

    setTimeout(() => {
      updaterBridge.postMessage({ action: 'checkUpdate' });
    }, 600);
    setInterval(() => {
      updaterBridge.postMessage({ action: 'checkUpdate' });
    }, 5 * 60 * 1000);
    window.addEventListener('focus', () => {
      updaterBridge.postMessage({ action: 'checkUpdate' });
    });
  }
})();
