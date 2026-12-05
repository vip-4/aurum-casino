/* ==========================================================================
   AURUM CASINO — GAME LOGIC
   Pure vanilla JavaScript. No dependencies. All randomness uses crypto when
   available, otherwise Math.random. Balance persists in localStorage.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- Utilities ---------- */
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toLocaleString('zh-CN');

  const randomInt = (min, max) => {
    if (window.crypto && window.crypto.getRandomValues) {
      const range = max - min + 1;
      const buf = new Uint32Array(1);
      // Reject values that would bias the distribution
      const limit = Math.floor(0xFFFFFFFF / range) * range;
      do { window.crypto.getRandomValues(buf); } while (buf[0] >= limit);
      return min + (buf[0] % range);
    }
    return Math.floor(Math.random() * (max - min + 1)) + min;
  };

  /* ---------- State ---------- */
  const STORAGE_KEY = 'aurum-casino-v1';
  const state = { balance: 1000, best: 0 };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.balance === 'number' && parsed.balance >= 0) state.balance = parsed.balance;
        if (typeof parsed.best === 'number' && parsed.best >= 0) state.best = parsed.best;
      }
    } catch (_) { /* localStorage may be unavailable — fall back to memory */ }
    renderBalance();
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
    renderBalance();
  }

  function renderBalance() {
    const el = $('balanceValue');
    if (el) el.textContent = fmt(state.balance);
  }

  function setResult(el, message, kind) {
    el.textContent = message;
    el.classList.remove('result--win', 'result--loss');
    if (kind) el.classList.add(kind === 'win' ? 'result--win' : 'result--loss');
  }

  function validBet(input) {
    const v = parseInt(input.value, 10);
    if (!Number.isFinite(v) || v < 10 || v > 500) {
      input.focus();
      return null;
    }
    if (v > state.balance) {
      input.focus();
      return null;
    }
    return v;
  }

  function settle(bet, payout) {
    state.balance = state.balance - bet + payout;
    const profit = payout - bet;
    if (state.balance > state.best) state.best = state.balance;
    saveState();
    return profit;
  }

  /* ---------- Tabs ---------- */
  function initTabs() {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const select = (tab) => {
      tabs.forEach(t => {
        const active = t === tab;
        t.setAttribute('aria-selected', String(active));
        t.tabIndex = active ? 0 : -1;
        $(t.getAttribute('aria-controls')).hidden = !active;
      });
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (e) => {
        let next = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = tabs[(i + 1) % tabs.length];
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = tabs[(i - 1 + tabs.length) % tabs.length];
        if (e.key === 'Home') next = tabs[0];
        if (e.key === 'End') next = tabs[tabs.length - 1];
        if (next) { e.preventDefault(); select(next); next.focus(); }
      });
    });
  }

  /* ---------- Mobile nav ---------- */
  function initMobileNav() {
    const btn = $('menuToggle');
    const nav = $('mobileNav');
    if (!btn || !nav) return;
    btn.addEventListener('click', () => {
      const open = nav.hidden;
      nav.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });
  }

  /* ---------- Slot machine ---------- */
  const SLOT_SYMBOLS = [
    { symbol: '🍒', name: '樱桃', mult: 3 },
    { symbol: '💎', name: '钻石', mult: 20 },
    { symbol: '🔔', name: '铃铛', mult: 8 },
    { symbol: '⭐', name: '星星', mult: 5 },
    { symbol: '🍋', name: '柠檬', mult: 2 }
  ];
  let slotBusy = false;

  function initSlot() {
    const btn = $('slotSpin');
    const out = $('slotResult');
    const bet = $('slotBet');
    btn.addEventListener('click', () => {
      if (slotBusy) return;
      const amount = validBet(bet);
      if (!amount) { setResult(out, '下注金额无效或金币不足（10–500）。', 'loss'); return; }
      slotBusy = true;
      btn.disabled = true;
      setResult(out, '转轴旋转中…');

      const reels = [$('reel0'), $('reel1'), $('reel2')];
      reels.forEach(r => r.classList.add('is-spinning'));
      let ticks = 0;
      const timer = setInterval(() => {
        reels.forEach(r => { r.textContent = SLOT_SYMBOLS[randomInt(0, SLOT_SYMBOLS.length - 1)].symbol; });
        ticks++;
        if (ticks >= 14) {
          clearInterval(timer);
          reels.forEach(r => r.classList.remove('is-spinning'));
          const picks = [0, 1, 2].map(() => SLOT_SYMBOLS[randomInt(0, SLOT_SYMBOLS.length - 1)]);
          reels.forEach((r, i) => { r.textContent = picks[i].symbol; });

          const allSame = picks[0].symbol === picks[1].symbol && picks[1].symbol === picks[2].symbol;
          const payout = allSame ? Math.round(amount * picks[0].mult) : 0;
          const profit = settle(amount, payout);

          if (allSame) {
            setResult(out, `三个${picks[0].name}！赢得 ${fmt(payout)} 金币（净赚 ${fmt(profit)}）。`, 'win');
          } else {
            setResult(out, `未中奖，本次损失 ${fmt(amount)} 金币。再试一次！`, 'loss');
          }
          btn.disabled = false;
          slotBusy = false;
        }
      }, 80);
    });
  }

  /* ---------- Lucky wheel ---------- */
  const WHEEL_SEGMENTS = [0.5, 2, 1, 3, 0.5, 5, 1, 2]; // eight prize multipliers
  const WHEEL_COLORS = ['#2a2a37', '#20202b'];
  let wheelBusy = false;

  function initWheel() {
    const wheel = $('wheel');
    const out = $('wheelResult');
    const bet = $('wheelBet');
    const btn = $('wheelSpin');

    // Build conic-gradient wheel with labels
    const step = 360 / WHEEL_SEGMENTS.length;
    const stops = WHEEL_SEGMENTS.map((m, i) =>
      `${WHEEL_COLORS[i % 2]} ${i * step}deg ${(i + 1) * step}deg`).join(', ');
    wheel.style.background = `conic-gradient(${stops})`;
    wheel.style.display = 'grid';
    wheel.style.placeItems = 'center';
    wheel.innerHTML = WHEEL_SEGMENTS.map((m, i) => {
      const angle = (i * step) + step / 2;
      return `<span style="position:absolute;transform:rotate(${angle}deg) translateY(-108px) rotate(${-angle}deg);font-size:0.8rem;color:var(--color-gold);font-weight:700">${m}×</span>`;
    }).join('');

    let rotation = 0;
    btn.addEventListener('click', () => {
      if (wheelBusy) return;
      const amount = validBet(bet);
      if (!amount) { setResult(out, '下注金额无效或金币不足（10–500）。', 'loss'); return; }
      wheelBusy = true;
      btn.disabled = true;
      setResult(out, '转盘转动中…');

      const idx = randomInt(0, WHEEL_SEGMENTS.length - 1);
      // Accumulate five full turns, then align the chosen segment center with the top pointer.
      const align = ((360 - (idx * step + step / 2)) - (rotation % 360) + 360) % 360;
      rotation += 360 * 5 + align;
      wheel.style.transition = 'transform 4s cubic-bezier(0.22, 1, 0.36, 1)';
      wheel.style.transform = `rotate(${rotation}deg)`;

      setTimeout(() => {
        const mult = WHEEL_SEGMENTS[idx];
        const payout = Math.round(amount * mult);
        const profit = settle(amount, payout);
        if (profit > 0) setResult(out, `指针停在 ${mult}×！赢得 ${fmt(payout)} 金币（净赚 ${fmt(profit)}）。`, 'win');
        else if (profit === 0) setResult(out, `指针停在 ${mult}×，退还下注 ${fmt(amount)} 金币。`, 'win');
        else setResult(out, `指针停在 ${mult}×，损失 ${fmt(amount)} 金币。`, 'loss');
        btn.disabled = false;
        wheelBusy = false;
      }, 4100);
    });
  }

  /* ---------- Dice duel ---------- */
  const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  let diceChoice = 'low';
  let diceBusy = false;

  function initDice() {
    const out = $('diceResult');
    const bet = $('diceBet');
    const btn = $('diceRoll');
    const choices = Array.from(document.querySelectorAll('#diceChoices .choice'));

    choices.forEach(c => c.addEventListener('click', () => {
      diceChoice = c.dataset.choice;
      choices.forEach(x => x.setAttribute('aria-pressed', String(x === c)));
    }));

    btn.addEventListener('click', () => {
      if (diceBusy) return;
      const amount = validBet(bet);
      if (!amount) { setResult(out, '下注金额无效或金币不足（10–500）。', 'loss'); return; }
      diceBusy = true;
      btn.disabled = true;
      setResult(out, '骰子滚动中…');

      const d1 = randomInt(1, 6), d2 = randomInt(1, 6);
      const sum = d1 + d2;
      const dieEls = [$('die0'), $('die1')];
      dieEls.forEach(d => d.classList.add('is-rolling'));
      let ticks = 0;
      const timer = setInterval(() => {
        dieEls[0].textContent = DICE_FACES[randomInt(0, 5)];
        dieEls[1].textContent = DICE_FACES[randomInt(0, 5)];
        if (++ticks >= 10) {
          clearInterval(timer);
          dieEls.forEach(d => d.classList.remove('is-rolling'));
          dieEls[0].textContent = DICE_FACES[d1 - 1];
          dieEls[1].textContent = DICE_FACES[d2 - 1];

          const win = diceChoice === 'low' ? sum <= 6 : diceChoice === 'seven' ? sum === 7 : sum >= 8;
          const mult = diceChoice === 'seven' ? 3 : diceChoice === 'low' ? 2 : 2;
          const payout = win ? Math.round(amount * mult) : 0;
          const profit = settle(amount, payout);
          const label = diceChoice === 'low' ? '小 (2–6)' : diceChoice === 'seven' ? '7 点' : '大 (8–12)';

          if (win) setResult(out, `两骰之和为 ${sum}，预测「${label}」正确！赢得 ${fmt(payout)} 金币（净赚 ${fmt(profit)}）。`, 'win');
          else setResult(out, `两骰之和为 ${sum}，预测「${label}」未中，损失 ${fmt(amount)} 金币。`, 'loss');
          btn.disabled = false;
          diceBusy = false;
        }
      }, 80);
    });
  }

  /* ---------- Card clash ---------- */
  const RANKS = [
    { label: '2', value: 2 }, { label: '3', value: 3 }, { label: '4', value: 4 },
    { label: '5', value: 5 }, { label: '6', value: 6 }, { label: '7', value: 7 },
    { label: '8', value: 8 }, { label: '9', value: 9 }, { label: '10', value: 10 },
    { label: 'J', value: 11 }, { label: 'Q', value: 12 }, { label: 'K', value: 13 }, { label: 'A', value: 14 }
  ];
  const SUITS = [
    { symbol: '♠', red: false }, { symbol: '♥', red: true },
    { symbol: '♦', red: true }, { symbol: '♣', red: false }
  ];

  function renderCard(el, card) {
    el.classList.remove('playing-card--face-down', 'playing-card--red');
    if (!card) {
      el.classList.add('playing-card--face-down');
      el.innerHTML = '<span class="sr-only">卡牌背面</span>';
      return;
    }
    if (card.suit.red) el.classList.add('playing-card--red');
    el.innerHTML = `<span class="playing-card__rank">${card.rank.label}</span><span class="playing-card__suit" aria-hidden="true">${card.suit.symbol}</span>`;
    el.setAttribute('aria-label', `${card.suit.red ? '红' : '黑'}${card.suit.symbol} ${card.rank.label}`);
  }

  function drawCard() {
    return { rank: RANKS[randomInt(0, RANKS.length - 1)], suit: SUITS[randomInt(0, SUITS.length - 1)] };
  }

  function initCard() {
    const out = $('cardResult');
    const bet = $('cardBet');
    const btn = $('cardDraw');
    const reset = $('cardReset');
    const player = $('playerCard');
    const dealer = $('dealerCard');

    btn.addEventListener('click', () => {
      const amount = validBet(bet);
      if (!amount) { setResult(out, '下注金额无效或金币不足（10–500）。', 'loss'); return; }
      const p = drawCard(), d = drawCard();
      renderCard(player, p);
      renderCard(dealer, d);

      let payout, msg, kind;
      if (p.rank.value > d.rank.value) {
        payout = Math.round(amount * 2);
        msg = `你的 ${p.rank.label} 大于庄家的 ${d.rank.label}，赢得 ${fmt(payout)} 金币！`;
        kind = 'win';
      } else if (p.rank.value < d.rank.value) {
        payout = 0;
        msg = `你的 ${p.rank.label} 小于庄家的 ${d.rank.label}，损失 ${fmt(amount)} 金币。`;
        kind = 'loss';
      } else {
        payout = amount;
        msg = `双方都是 ${p.rank.label}，平局退还下注 ${fmt(amount)} 金币。`;
        kind = 'win';
      }
      settle(amount, payout);
      setResult(out, msg, kind);
    });

    reset.addEventListener('click', () => {
      renderCard(player, null);
      renderCard(dealer, null);
      setResult(out, '牌桌已重置，下注后点击「抽牌对决」。');
    });
  }

  /* ---------- Boot ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    loadState();
    initTabs();
    initMobileNav();
    initSlot();
    initWheel();
    initDice();
    initCard();
  });
})();
