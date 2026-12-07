/* =============================================================
 * GWJ2 OB 근태변경 신청 — 화면 로직
 *  - node server.js 로 열면: 서버에 저장 (여러 사람이 함께 사용)
 *  - index.html 을 바로 열면: 이 브라우저에만 저장 (미리보기)
 * ============================================================= */
(() => {
  'use strict';

  /* ---------------- 기본 설정 ---------------- */
  const TEAMS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const TYPES = [
    { code: 'A', label: '휴가A', desc: '연차, 오전·오후 반차', color: '#007AFF', icon: 'sun' },
    { code: 'B', label: '휴가B', desc: '보건휴가', color: '#FF2D55', icon: 'heart' },
    { code: 'C', label: '휴가C', desc: '병가', color: '#30B0C7', icon: 'cross' },
    { code: 'D', label: '휴가D', desc: '가족돌봄', color: '#34C759', icon: 'home' },
    { code: 'E', label: '휴가E', desc: '애사', color: '#8E8E93', icon: 'ribbon' },
    { code: 'F', label: '휴가F', desc: '경사', color: '#FF9500', icon: 'gift' },
    { code: 'G', label: '휴가G', desc: '출산휴가', color: '#AF52DE', icon: 'stroller' },
    { code: 'W', label: '휴근', desc: '휴무일 근무', color: '#5856D6', icon: 'bag' },
  ];
  const TYPE = Object.fromEntries(TYPES.map((t) => [t.code, t]));
  const SUBS = ['연차', '오전반차', '오후반차'];
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const STATUS = { pending: '승인 대기', approved: '승인 완료', rejected: '반려', cancelled: '취소됨' };
  const STATUS_SHORT = { pending: '대기', approved: '승인', rejected: '반려', cancelled: '취소' };
  const FILTERS = [['pending', '승인 대기', '대기'], ['approved', '승인 완료', '승인'], ['rejected', '반려', '반려'], ['cancelled', '취소', '취소'], ['all', '전체', '전체']];
  /** 처리 기록 종류: [표시 이름, 색 이름] */
  const ACTIONS = { approve: ['승인', 'approved'], reject: ['반려', 'rejected'], revert: ['되돌림', 'revert'], cancel: ['신청 취소', 'cancelled'] };
  const LOG_FILTERS = [['all', '전체'], ['approve', '승인'], ['reject', '반려'], ['revert', '되돌림'], ['cancel', '취소']];
  const ACTIVE = ['pending', 'approved']; // 중복 신청 검사 대상
  const VIEWS = ['apply', 'history', 'admin'];
  const REASON_MAX = 300;
  const MAX_DATES = 120;
  const NICK_MAX = 20;
  const POLL_MS = 15000;
  const ADMIN_ID_RE = /^[A-Za-z0-9가-힣_.-]{2,20}$/;
  /* 기본 관리자 (server.js의 DEFAULT_ADMINS와 같이 고치기). 비밀번호는 모두 0000 */
  const DEFAULT_ADMINS = [
    'caf', 'eugene', 'anton', 'giselle', 'justin', 'choie', 'van', 'aaron', 'garden', 'ralph',
    'woody', 'ford', 'leif', 'bennett', 'owen', 'wendy', 'lumi', 'leto', 'milo', 'seora',
    'benhur', 'jonny', 'steve', 'liam', 'jay', 'cloud', 'xenon', 'won', 'chris', 'stone',
    'jimi', 'sangyeong', 'david', 'pepsi', 'eric', 'jerry', 'ore', 'damian', 'sally',
  ];
  const DEFAULT_ADMIN_PW = '0000';
  const OLD_DEFAULT_PW = '0127';
  const SEED_VERSION = 2;

  /* ---------------- 공통 도구 ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const icon = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const nowIso = () => new Date().toISOString();
  const rid = () => (window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const fail = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status }, extra);
  /** 저장 공간을 막아 둔 브라우저에서도 화면 전체가 멈추지 않도록 */
  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* 무시 */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch { /* 무시 */ } },
  };
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isNarrow = () => matchMedia('(max-width: 1099px)').matches;
  const cssId = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'));

  /* ---------------- 날짜 ---------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const parts = (s) => s.split('-').map(Number);
  const toDate = (s) => { const [y, m, d] = parts(s); return new Date(y, m - 1, d); };
  const fromDate = (dt) => ymd(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  const addDays = (s, n) => { const dt = toDate(s); dt.setDate(dt.getDate() + n); return fromDate(dt); };
  const todayStr = () => fromDate(new Date());
  const dow = (s) => toDate(s).getDay();
  const md = (s) => { const [, m, d] = parts(s); return `${m}월 ${d}일`; };
  const mdw = (s) => `${md(s)} (${WEEK[dow(s)]})`;
  const fmtTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const fmtFull = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${fromDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  /** 연속된 날짜를 묶음으로: ['12-10','12-11','12-15'] → [{start,end,count}, …] */
  function runs(dates) {
    const out = [];
    for (const d of [...dates].sort()) {
      const last = out[out.length - 1];
      if (last && addDays(last.end, 1) === d) { last.end = d; last.count += 1; }
      else out.push({ start: d, end: d, count: 1 });
    }
    return out;
  }
  function runLabel(r) {
    if (r.count === 1) return mdw(r.start);
    const [ay, am] = parts(r.start);
    const [by, bm, bd] = parts(r.end);
    return `${md(r.start)} ~ ${ay === by && am === bm ? `${bd}일` : md(r.end)} (${r.count}일)`;
  }
  function datesLabel(dates) {
    const rs = runs(dates);
    if (rs.length <= 3) return rs.map(runLabel).join(', ');
    const shown = rs.slice(0, 2);
    const rest = dates.length - shown.reduce((n, r) => n + r.count, 0);
    return `${shown.map(runLabel).join(', ')} 외 ${rest}일`;
  }

  /* ---------------- 근태 문구 ---------------- */
  const fromText = (r) => (r.type === 'W' ? '휴무' : '근무');
  const toText = (r) => {
    const t = TYPE[r.type];
    if (!t) return '';
    return r.type === 'A' && r.sub && r.sub !== '연차' ? `${t.label}(${r.sub})` : t.label;
  };
  const lineText = (r) => `${r.team}조 ${r.name} ${fromText(r)} > ${toText(r)}`;
  const typeOrder = (code) => TYPES.findIndex((t) => t.code === code);
  const byTeamName = (a, b) => a.team.localeCompare(b.team)
    || a.name.localeCompare(b.name, 'ko')
    || typeOrder(a.type) - typeOrder(b.type);

  /** 날짜별로 묶기 (여러 날짜 신청은 날짜마다 한 줄씩) */
  function groupByDate(reqs) {
    const map = new Map();
    for (const r of reqs) {
      for (const d of r.dates) {
        if (!map.has(d)) map.set(d, []);
        map.get(d).push(r);
      }
    }
    return [...map.keys()].sort().map((date) => ({ date, items: map.get(date).sort(byTeamName) }));
  }
  /** 관리자 승인 문구 (복사용 텍스트) */
  const summaryText = (reqs) => groupByDate(reqs)
    .map((g) => [md(g.date), ...g.items.map(lineText)].join('\n'))
    .join('\n\n');

  /** 관리자 표시: 닉네임(아이디). 닉네임이 없으면 아이디만, 사원 본인이면 이름만 */
  const adminLabel = (id, name) => (id ? (name ? `${name}(${id})` : id) : (name || ''));
  const cleanNick = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ');

  /* ---------------- 중복 신청 ---------------- */
  /** 같은 사원(조+성함)이 같은 날짜에 이미 대기·승인된 신청이 있는지 */
  function findConflicts(list, p) {
    const want = new Set(p.dates);
    const out = [];
    for (const r of list) {
      if (r.team !== p.team || r.name !== p.name || !ACTIVE.includes(r.status)) continue;
      for (const d of r.dates) if (want.has(d)) out.push({ date: d, status: r.status, type: r.type, sub: r.sub, requestId: r.id });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  const conflictLine = (c) => `${mdw(c.date)}: ${c.type ? `${toText(c)} ` : ''}${STATUS[c.status]}`;
  function conflictText(cs, max = 5) {
    const lines = cs.slice(0, max).map(conflictLine);
    if (cs.length > max) lines.push(`외 ${cs.length - max}일`);
    return lines.join('\n');
  }
  /** 관리자 목록에서 서로 날짜가 겹치는 신청 id 모음 */
  function dupSet(list) {
    const seen = new Map();
    for (const r of list) {
      if (!ACTIVE.includes(r.status)) continue;
      for (const d of r.dates) {
        const k = `${r.team}|${r.name}|${d}`;
        if (!seen.has(k)) seen.set(k, new Set());
        seen.get(k).add(r.id);
      }
    }
    const out = new Set();
    for (const ids of seen.values()) if (ids.size > 1) ids.forEach((id) => out.add(id));
    return out;
  }

  /* ---------------- 신청 취소 키 (신청한 기기에만 보관) ---------------- */
  const Keys = {
    K: 'gwj2.keys',
    all() { try { return JSON.parse(localStorage.getItem(this.K) || '{}') || {}; } catch { return {}; } },
    get(id) { return this.all()[id] || ''; },
    items() { return Object.entries(this.all()).map(([id, key]) => ({ id, key })); },
    set(id, key) {
      try {
        const m = this.all();
        m[id] = key;
        const ids = Object.keys(m);
        if (ids.length > 400) ids.slice(0, ids.length - 400).forEach((x) => delete m[x]);
        localStorage.setItem(this.K, JSON.stringify(m));
      } catch { /* 저장 공간이 없으면 취소 기능만 빠짐 */ }
    },
    drop(id) {
      try { const m = this.all(); delete m[id]; localStorage.setItem(this.K, JSON.stringify(m)); } catch { /* 무시 */ }
    },
  };

  /* ---------------- 입력 검사 ---------------- */
  function normalize(p) {
    return {
      team: String(p.team || '').trim().toUpperCase(),
      name: String(p.name || '').trim().replace(/\s+/g, ' '),
      type: String(p.type || ''),
      sub: p.type === 'A' ? String(p.sub || '연차') : null,
      dates: [...new Set((p.dates || []).map(String))].sort(),
      reason: String(p.reason || '').trim(),
    };
  }
  function validate(p) {
    if (!TEAMS.includes(p.team)) return { field: 'info', message: '조를 선택해 주세요.' };
    if (p.name.length < 2 || p.name.length > 20) return { field: 'info', message: '성함을 2~20자로 입력해 주세요.' };
    if (!TYPE[p.type]) return { field: 'type', message: '근태 종류를 선택해 주세요.' };
    if (p.type === 'A' && !SUBS.includes(p.sub)) return { field: 'type', message: '휴가A의 세부 종류를 선택해 주세요.' };
    if (!p.dates.length) return { field: 'date', message: '날짜를 하나 이상 선택해 주세요.' };
    if (p.dates.length > MAX_DATES) return { field: 'date', message: `날짜는 한 번에 ${MAX_DATES}일까지 선택할 수 있어요.` };
    if (p.reason.length < 2) return { field: 'reason', message: '신청 사유를 2자 이상 적어 주세요.' };
    if (p.reason.length > REASON_MAX) return { field: 'reason', message: `신청 사유는 ${REASON_MAX}자까지 적을 수 있어요.` };
    return null;
  }
  function validateAdmin(id, pw) {
    if (!ADMIN_ID_RE.test(id)) return '아이디는 2~20자의 한글, 영문, 숫자로 만들어 주세요.';
    if (String(pw).length < 4 || String(pw).length > 64) return '비밀번호는 4자 이상으로 정해 주세요.';
    return null;
  }

  async function sha256(text) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 2166136261; // 미리보기 전용 대체 해시
    for (const ch of text) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return `fnv-${h.toString(16)}`;
  }

  /* =============================================================
   * 데이터 연결 — 서버 / 미리보기(이 브라우저) 두 가지
   * ============================================================= */
  const ServerApi = {
    mode: 'server',
    token: ss.get('gwj2.token') || '',
    setToken(t) {
      this.token = t;
      if (t) ss.set('gwj2.token', t);
      else ss.del('gwj2.token');
    },
    async call(method, url, body) {
      let res;
      try {
        res = await fetch(url, {
          method,
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch {
        throw fail('서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.', 0);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && url !== '/api/admin/login') this.setToken('');
        throw fail(data.error || '요청을 처리하지 못했어요.', res.status, { code: data.code, conflicts: data.conflicts });
      }
      return data;
    },
    async init() {},
    /** → { request, cancelKey } */
    submit(p, allowDuplicate = false) { return this.call('POST', '/api/requests', { ...p, allowDuplicate }); },
    async cancel(id, key) { return (await this.call('POST', '/api/requests/cancel', { id, key })).request; },
    /** 이 기기에서 보낸 신청 */
    async mine(items) { return (await this.call('POST', '/api/requests/mine', { items })).requests; },
    /** 관리자 전용: 조·성함으로 조회 */
    async lookup(team, name) { return (await this.call('POST', '/api/admin/lookup', { team, name })).requests; },
    async login(id, password) {
      const d = await this.call('POST', '/api/admin/login', { id, password });
      this.setToken(d.token);
      return d.admin;
    },
    async session() {
      if (!this.token) return null;
      try { return (await this.call('GET', '/api/admin/me')).admin; } catch { return null; }
    },
    async logout() {
      try { await this.call('POST', '/api/admin/logout'); } catch { /* 무시 */ }
      this.setToken('');
    },
    async list() { return (await this.call('GET', '/api/admin/requests')).requests; },
    approve(ids) { return this.call('POST', '/api/admin/approve', { ids }); },
    reject(ids, note) { return this.call('POST', '/api/admin/reject', { ids, note }); },
    revert(ids, note) { return this.call('POST', '/api/admin/revert', { ids, note }); },
    async logs() { return (await this.call('GET', '/api/admin/logs')).logs; },
    async setNickname(nickname) { return (await this.call('POST', '/api/admin/profile', { nickname })).admin; },
    async admins() { return (await this.call('GET', '/api/admin/admins')).admins; },
    async addAdmin(id, nickname, password) { return (await this.call('POST', '/api/admin/admins', { id, nickname, password })).admin; },
    removeAdmin(id) { return this.call('DELETE', `/api/admin/admins/${encodeURIComponent(id)}`); },
    changePassword(current, next) { return this.call('POST', '/api/admin/password', { current, next }); },
  };

  const LocalApi = {
    mode: 'local',
    KEY: 'gwj2.attendance.v1',
    SKEY: 'gwj2.local.admin',
    read() {
      try {
        const v = JSON.parse(localStorage.getItem(this.KEY) || 'null');
        if (v && Array.isArray(v.requests) && Array.isArray(v.admins)) {
          if (!Array.isArray(v.logs)) v.logs = [];
          return v;
        }
      } catch { /* 깨진 값은 새로 시작 */ }
      return { requests: [], admins: [], logs: [] };
    },
    write(db) { localStorage.setItem(this.KEY, JSON.stringify(db)); },
    hash(salt, pw) { return sha256(`${salt}:${pw}`); },
    find(db, id) { const k = String(id || '').trim().toLowerCase(); return db.admins.find((a) => a.id.toLowerCase() === k); },
    nameOf(db, id, fallback) { const a = db.admins.find((x) => x.id === id); return a ? a.nickname || '' : fallback || ''; },
    hist(db) {
      const m = new Map();
      for (const l of db.logs) {
        if (!m.has(l.requestId)) m.set(l.requestId, []);
        m.get(l.requestId).push(l);
      }
      return m;
    },
    pub(db, r, hist = this.hist(db)) {
      const { cancelHash, ...rest } = r;
      return {
        ...rest,
        processedByName: r.processedBy ? this.nameOf(db, r.processedBy, r.processedByName) : '',
        history: (hist.get(r.id) || []).map((l) => ({
          action: l.action, from: l.from, at: l.at, by: l.by, byName: l.by ? this.nameOf(db, l.by, l.byName) : l.byName, note: l.note,
        })),
      };
    },
    log(db, action, r, actor, note = '', from = null) {
      db.logs.push({
        id: rid(), at: nowIso(), action, from, by: actor.id || null, byName: actor.name || '', requestId: r.id,
        req: { team: r.team, name: r.name, type: r.type, sub: r.sub, dates: r.dates }, note: String(note || '').trim().slice(0, 200),
      });
    },
    actor(db) {
      const id = this.auth();
      const a = db.admins.find((x) => x.id === id);
      return { id, name: a ? a.nickname || '' : '' };
    },
    /** 기본 관리자 등록: 처음 열었거나, 저장 내용이 지워졌거나, 목록이 바뀐 뒤 한 번만 (있는 아이디는 그대로) */
    async ensureAdmin(db = this.read()) {
      if (db.admins.length && (db.seedVersion || 0) >= SEED_VERSION) return db;
      for (const id of DEFAULT_ADMINS) {
        const a = this.find(db, id);
        if (!a) {
          const salt = rid();
          db.admins.push({ id, nickname: '', salt, hash: await this.hash(salt, DEFAULT_ADMIN_PW), createdAt: nowIso(), createdBy: 'system' });
        } else if (a.hash === await this.hash(a.salt, OLD_DEFAULT_PW)) {
          a.salt = rid();
          a.hash = await this.hash(a.salt, DEFAULT_ADMIN_PW);
        }
      }
      db.seedVersion = SEED_VERSION;
      this.write(db);
      return db;
    },
    async init() { await this.ensureAdmin(); },
    me() {
      const id = ss.get(this.SKEY);
      return id && this.read().admins.some((a) => a.id === id) ? id : null;
    },
    auth() {
      const id = this.me();
      if (!id) throw fail('로그인이 필요해요.', 401);
      return id;
    },
    async submit(input, allowDuplicate = false) {
      const p = normalize(input);
      const err = validate(p);
      if (err) throw fail(err.message);
      const cancelKey = `${rid()}${rid()}`.replace(/-/g, '');
      const cancelHash = await sha256(cancelKey);
      const db = this.read();
      const conflicts = findConflicts(db.requests, p).map(({ date, status }) => ({ date, status }));
      if (conflicts.length && !allowDuplicate) throw fail('이미 신청한 날짜가 있어요.', 409, { code: 'duplicate', conflicts });
      const r = { id: rid(), ...p, status: 'pending', createdAt: nowIso(), processedBy: null, processedByName: '', processedAt: null, note: '', cancelHash };
      db.requests.push(r);
      this.write(db);
      return { request: this.pub(db, r, new Map()), cancelKey };
    },
    async cancel(id, key) {
      const hash = key ? await sha256(String(key)) : '';
      const db = this.read();
      const r = db.requests.find((x) => x.id === id);
      if (!r) throw fail('신청을 찾을 수 없어요.', 404);
      if (!r.cancelHash || hash !== r.cancelHash) throw fail('이 기기에서 신청한 건만 취소할 수 있어요. 관리자에게 말씀해 주세요.', 403);
      if (r.status === 'cancelled') throw fail('이미 취소된 신청이에요.', 409);
      if (r.status !== 'pending') throw fail('이미 처리된 신청은 취소할 수 없어요. 관리자에게 문의해 주세요.', 409);
      r.status = 'cancelled';
      r.cancelledAt = nowIso();
      this.log(db, 'cancel', r, { id: null, name: `${r.team}조 ${r.name}` });
      this.write(db);
      return this.pub(db, r);
    },
    async mine(items) {
      const want = new Map();
      for (const it of items.slice(0, 400)) want.set(it.id, await sha256(String(it.key)));
      const db = this.read();
      const hist = this.hist(db);
      return db.requests
        .filter((r) => r.cancelHash && want.get(r.id) === r.cancelHash)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => this.pub(db, r, hist));
    },
    async lookup(team, name) {
      this.auth();
      const n = String(name).trim().replace(/\s+/g, ' ');
      const db = this.read();
      const hist = this.hist(db);
      return db.requests
        .filter((r) => r.team === team && r.name === n)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => this.pub(db, r, hist));
    },
    async login(id, pw) {
      let db;
      try { db = await this.ensureAdmin(); } catch { throw fail('이 브라우저에서는 저장 공간을 쓸 수 없어 미리보기 모드로 로그인할 수 없어요. 서버 주소로 접속해 주세요.', 500); }
      const a = this.find(db, id);
      if (!a || (await this.hash(a.salt, pw)) !== a.hash) throw fail('아이디 또는 비밀번호가 맞지 않아요.', 401);
      ss.set(this.SKEY, a.id);
      return { id: a.id, nickname: a.nickname || '' };
    },
    async session() {
      const id = this.me();
      if (!id) return null;
      return { id, nickname: this.nameOf(this.read(), id) };
    },
    async logout() { ss.del(this.SKEY); },
    async list() {
      this.auth();
      const db = this.read();
      const hist = this.hist(db);
      return db.requests.map((r) => this.pub(db, r, hist));
    },
    async process(ids, status, note = '') {
      const db = this.read();
      const actor = this.actor(db);
      const at = nowIso();
      const done = [];
      const skipped = [];
      for (const id of new Set(ids)) {
        const r = db.requests.find((x) => x.id === id);
        if (!r) { skipped.push({ id, status: 'missing' }); continue; }
        if (r.status !== 'pending') { skipped.push({ id, status: r.status, by: r.processedBy }); continue; }
        Object.assign(r, {
          status, processedBy: actor.id, processedByName: actor.name, processedAt: at,
          note: status === 'rejected' ? String(note || '').trim().slice(0, 200) : '',
        });
        this.log(db, status === 'approved' ? 'approve' : 'reject', r, actor, r.note);
        done.push(r);
      }
      this.write(db);
      const hist = this.hist(db);
      return { done: done.map((r) => this.pub(db, r, hist)), skipped };
    },
    approve(ids) { return this.process(ids, 'approved'); },
    reject(ids, note) { return this.process(ids, 'rejected', note); },
    async revert(ids, note = '') {
      const db = this.read();
      const actor = this.actor(db);
      const done = [];
      const skipped = [];
      for (const id of new Set(ids)) {
        const r = db.requests.find((x) => x.id === id);
        if (!r || (r.status !== 'approved' && r.status !== 'rejected')) { skipped.push({ id, status: r ? r.status : 'missing' }); continue; }
        const from = r.status;
        Object.assign(r, { status: 'pending', processedBy: null, processedByName: '', processedAt: null, note: '' });
        this.log(db, 'revert', r, actor, note, from);
        done.push(r);
      }
      this.write(db);
      const hist = this.hist(db);
      return { done: done.map((r) => this.pub(db, r, hist)), skipped };
    },
    async logs() {
      this.auth();
      const db = this.read();
      return db.logs.slice(-3000).reverse().map((l) => ({ ...l, byName: l.by ? this.nameOf(db, l.by, l.byName) : l.byName }));
    },
    async setNickname(raw) {
      const db = this.read();
      const actor = this.actor(db);
      const nickname = cleanNick(raw);
      if (nickname.length > NICK_MAX) throw fail(`닉네임은 ${NICK_MAX}자까지 정할 수 있어요.`);
      const a = db.admins.find((x) => x.id === actor.id);
      a.nickname = nickname;
      this.write(db);
      return { id: a.id, nickname };
    },
    async admins() {
      this.auth();
      return this.read().admins.map(({ id, nickname, createdAt, createdBy }) => ({ id, nickname: nickname || '', createdAt, createdBy }));
    },
    async addAdmin(rawId, rawNick, pw) {
      const me = this.auth();
      const id = String(rawId).trim();
      const nickname = cleanNick(rawNick);
      const e = validateAdmin(id, pw) || (nickname.length > NICK_MAX ? `닉네임은 ${NICK_MAX}자까지 정할 수 있어요.` : null);
      if (e) throw fail(e);
      const db = this.read();
      if (this.find(db, id)) throw fail('이미 있는 아이디예요.');
      const salt = rid();
      db.admins.push({ id, nickname, salt, hash: await this.hash(salt, pw), createdAt: nowIso(), createdBy: me });
      this.write(db);
      return { id, nickname };
    },
    async removeAdmin(id) {
      const me = this.auth();
      if (id === me) throw fail('지금 로그인한 계정은 삭제할 수 없어요.');
      const db = this.read();
      if (db.admins.length <= 1) throw fail('관리자는 최소 1명 있어야 해요.');
      db.admins = db.admins.filter((a) => a.id !== id);
      this.write(db);
      return { ok: true };
    },
    async changePassword(current, next) {
      const me = this.auth();
      const db = this.read();
      const a = db.admins.find((x) => x.id === me);
      if ((await this.hash(a.salt, current)) !== a.hash) throw fail('현재 비밀번호가 맞지 않아요.');
      const e = validateAdmin(me, next);
      if (e) throw fail(e);
      a.salt = rid();
      a.hash = await this.hash(a.salt, next);
      this.write(db);
      return { ok: true };
    },
  };

  async function detectApi() {
    if (new URLSearchParams(location.search).has('demo') || !location.protocol.startsWith('http')) return LocalApi;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch('/api/health', { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok && (await res.json()).mode === 'server') return ServerApi;
    } catch { /* 서버 없음 → 미리보기 */ }
    return LocalApi;
  }

  /* =============================================================
   * 상태
   * ============================================================= */
  let api = LocalApi;
  const readSaved = () => { try { return JSON.parse(localStorage.getItem('gwj2.me') || 'null') || {}; } catch { return {}; } };
  const remember = (team, name) => { try { localStorage.setItem('gwj2.me', JSON.stringify({ team, name })); } catch { /* 무시 */ } };
  const saved = readSaved();
  const now = new Date();
  const freshAdmin = () => ({
    me: null, meName: '', page: 'requests',
    list: [], sig: '', filter: 'pending', q: '', team: '', selected: new Set(), done: null, panelOpen: false,
    logs: [], logSig: '', logsLoaded: false, logFilter: 'all', logActor: '', logQ: '',
  });

  const state = {
    view: '',
    // existing: 지금 입력한 조·성함으로 이미 들어간 신청 (중복 표시용)
    form: { team: saved.team || '', name: saved.name || '', type: '', sub: '연차', dates: new Set(), reason: '', existing: [], existingKey: '' },
    cal: { y: now.getFullYear(), m: now.getMonth() + 1, mode: 'single', anchor: null },
    lookup: { team: '', name: '', results: null }, // 관리자 전용 이름 조회
    mine: { list: null }, // 이 기기에서 보낸 신청
    admin: freshAdmin(),
  };

  /* =============================================================
   * 공통 UI: 토스트 / 시트 / 확인 창 / 복사
   * ============================================================= */
  let toastTimer = 0;
  function toast(message, kind = 'info') {
    const el = $('#toast');
    el.className = `toast toast-${kind}`;
    el.innerHTML = `${icon(kind === 'success' ? 'check' : kind === 'error' ? 'alert' : 'info')}<span>${esc(message)}</span>`;
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), kind === 'error' ? 3200 : 2600);
  }

  function openSheet({ title, body, onMount, focus }) {
    const prevFocus = document.activeElement;
    const root = document.createElement('div');
    root.className = 'sheet-root';
    root.innerHTML = `
      <div class="sheet-backdrop" data-close></div>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="sheet-grab" aria-hidden="true"></div>
        <header class="sheet-head"><h2>${esc(title)}</h2>
          <button type="button" class="sheet-close" data-close aria-label="닫기">${icon('x')}</button></header>
        <div class="sheet-body">${body}</div>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add('lock');
    const sheet = $('.sheet', root);
    const close = () => {
      if (!root.isConnected || root.classList.contains('closing')) return;
      root.classList.add('closing');
      root.classList.remove('open');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => {
        root.remove();
        if (!$('.sheet-root') && !(state.admin.panelOpen && isNarrow())) document.body.classList.remove('lock');
      }, 380);
      if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    root.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
    if (onMount) onMount(sheet, close);
    setTimeout(() => {
      const target = (focus && $(focus, sheet)) || $('.sheet-close', sheet);
      if (target) target.focus({ preventScroll: true });
    }, 60);
    return close;
  }

  /** iOS 알림 창. input을 주면 입력값(문자열)을, 취소하면 false를 돌려줍니다. */
  function confirmDialog({ title, message = '', confirm = '확인', cancel = '취소', destructive = false, input = '' }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const root = document.createElement('div');
      root.className = 'alert-root';
      root.innerHTML = `
        <div class="alert" role="alertdialog" aria-modal="true" aria-labelledby="alert-title"${message ? ' aria-describedby="alert-msg"' : ''}>
          <div class="alert-body">
            <h2 id="alert-title">${esc(title)}</h2>
            ${message ? `<p id="alert-msg">${esc(message)}</p>` : ''}
            ${input ? `<textarea class="alert-input" rows="3" maxlength="200" placeholder="${esc(input)}"></textarea>` : ''}
          </div>
          <div class="alert-actions">
            <button type="button" data-v="0">${esc(cancel)}</button>
            <button type="button" data-v="1" class="${destructive ? 'is-destructive' : 'is-default'}">${esc(confirm)}</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      requestAnimationFrame(() => root.classList.add('open'));
      const ta = $('.alert-input', root);
      (ta || $('[data-v="1"]', root)).focus();
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); done(false); }
      };
      function done(ok) {
        document.removeEventListener('keydown', onKey, true);
        root.classList.remove('open');
        setTimeout(() => root.remove(), 220);
        if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
        resolve(ok ? (input ? ta.value.trim() : true) : false);
      }
      document.addEventListener('keydown', onKey, true);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) done(b.dataset.v === '1');
      });
    });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* 아래 방식으로 */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  function setLoading(btn, on) {
    btn.disabled = on;
    btn.classList.toggle('is-loading', on);
    if (on && !$('.spinner', btn)) btn.insertAdjacentHTML('beforeend', '<span class="spinner" aria-hidden="true"></span>');
  }

  /** 조 · 성함 · 근태를 한 줄로 보여주는 표시 */
  function ticket(r) {
    const t = TYPE[r.type];
    return `<span class="ticket" style="--tc:${t ? t.color : '#8E8E93'}">`
      + `<span class="tk-team${r.team ? '' : ' is-empty'}">${r.team ? `${esc(r.team)}조` : '?조'}</span>`
      + `<span class="tk-name${r.name ? '' : ' is-empty'}">${r.name ? esc(r.name) : '성함'}</span>`
      + `<span class="tk-flow${t ? '' : ' is-empty'}"><span>${t ? fromText(r) : '근무'}</span>${icon('chevron-right', 'tk-arrow')}<b>${t ? esc(toText(r)) : '근태 종류'}</b></span>`
      + '</span>';
  }

  /* =============================================================
   * 화면 전환 + 탭 바
   * ============================================================= */
  function route() {
    const v = location.hash.replace('#', '');
    show(VIEWS.includes(v) ? v : 'apply');
  }

  function show(view) {
    const changed = state.view !== view;
    state.view = view;
    for (const v of VIEWS) $(`#view-${v}`).hidden = v !== view;
    const el = $(`#view-${view}`);
    if (changed && !reduceMotion()) {
      el.classList.remove('enter');
      void el.offsetWidth;
      el.classList.add('enter');
    }
    $$('.tab').forEach((t) => {
      if (t.dataset.view === view) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    moveLens(changed);
    document.body.dataset.view = view;
    $('#appbar-title').textContent = el.dataset.title;
    document.title = `${el.dataset.title} | GWJ2 OB`;
    if (changed) window.scrollTo(0, 0);
    onScroll();
    if (view === 'admin') enterAdmin();
    else stopPolling();
    if (view === 'history') {
      renderHistoryAccess();
      loadMine({ quiet: true });
    }
  }

  function moveLens(animate) {
    const lens = $('.tab-lens');
    const active = $('.tab[aria-current="page"]');
    if (!active) return;
    lens.style.width = `${active.offsetWidth}px`;
    lens.style.translate = `${active.offsetLeft}px 0`;
    if (animate && document.body.classList.contains('ready') && !reduceMotion()) {
      lens.classList.remove('squish');
      void lens.offsetWidth;
      lens.classList.add('squish');
    }
  }

  function onScroll() {
    $('#appbar').classList.toggle('is-scrolled', window.scrollY > 24);
  }

  function renderMode() {
    const b = $('#mode-badge');
    const local = api.mode === 'local';
    b.classList.toggle('is-local', local);
    b.classList.toggle('is-server', !local);
    $('.mode-text', b).textContent = local ? '미리보기 모드' : '서버 연결됨';
    b.setAttribute('aria-label', local ? '미리보기 모드: 이 브라우저에만 저장돼요. 자세히 보기' : '서버 연결됨: 모든 신청이 서버에 저장돼요. 자세히 보기');
  }

  function openModeInfo() {
    const local = api.mode === 'local';
    openSheet({
      title: local ? '미리보기 모드' : '서버에 연결됨',
      body: local
        ? `<p class="sheet-text">지금은 신청 내용이 <b>이 브라우저에만</b> 저장돼요. 다른 사람의 휴대폰에서 신청한 내용은 여기에 보이지 않아요.</p>
           <p class="sheet-text">여러 사람이 함께 쓰려면 PC에서 <b>start-server.bat</b>을 실행한 뒤, 창에 나오는 주소로 접속해 주세요.</p>`
        : `<p class="sheet-text">모든 신청과 승인 내역이 서버에 저장돼요. 같은 주소로 접속한 사원과 관리자가 모두 같은 내용을 봐요.</p>
           <p class="sheet-text">관리자 화면은 15초마다 새 신청을 자동으로 불러와요.</p>`,
    });
  }

  function renderTeamValues() {
    const set = (sel, v) => {
      const el = $(sel);
      el.textContent = v ? `${v}조` : '선택';
      el.classList.toggle('is-placeholder', !v);
    };
    set('#team-value', state.form.team);
    set('#lookup-team-value', state.lookup.team);
  }

  function pickTeam(target) {
    const current = target === 'lookup' ? state.lookup.team : state.form.team;
    openSheet({
      title: '조 선택',
      body: `<div class="team-grid">${TEAMS.map((t) => `<button type="button" class="team-btn${t === current ? ' is-on' : ''}" data-team="${t}" aria-pressed="${t === current}" aria-label="${t}조"><b>${t}</b><span>조</span></button>`).join('')}</div>`,
      focus: current ? '.team-btn.is-on' : '.team-btn',
      onMount(sheet, close) {
        sheet.addEventListener('click', (e) => {
          const b = e.target.closest('[data-team]');
          if (!b) return;
          if (target === 'lookup') {
            state.lookup.team = b.dataset.team;
          } else {
            state.form.team = b.dataset.team;
            clearInvalid('info');
            renderPreview();
            scheduleExisting(0);
          }
          renderTeamValues();
          close();
          if (target !== 'lookup' && !state.form.name.trim()) setTimeout(() => $('#name').focus(), 400);
        });
      },
    });
  }

  /* =============================================================
   * 1) 근태변경 신청
   * ============================================================= */
  let swipedAt = 0;

  function setupApply() {
    const f = state.form;
    $('#name').value = f.name;
    renderTypes();
    renderCalendar();
    renderChips();
    renderPreview();
    loadExisting();

    $('#name').addEventListener('input', (e) => {
      f.name = e.target.value;
      clearInvalid('info');
      renderCalendar();
      renderPreview();
      scheduleExisting();
    });
    $('#reason').addEventListener('input', (e) => {
      f.reason = e.target.value;
      $('#reason-count').textContent = e.target.value.length;
      clearInvalid('reason');
    });

    $('#type-list').addEventListener('click', (e) => {
      const sub = e.target.closest('[data-sub]');
      if (sub) {
        f.sub = sub.dataset.sub;
        updateTypes();
        renderPreview();
        return;
      }
      const row = e.target.closest('.type-row');
      if (!row) return;
      f.type = row.dataset.type;
      clearInvalid('type');
      updateTypes();
      renderPreview();
    });

    $('#calendar').addEventListener('click', (e) => {
      if (Date.now() - swipedAt < 400) return;
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.date) { pickDate(b.dataset.date); return; }
      const act = b.dataset.cal;
      if (act === 'prev') shiftMonth(-1);
      else if (act === 'next') shiftMonth(1);
      else if (act === 'today') {
        const t = new Date();
        const dir = Math.sign((t.getFullYear() * 12 + t.getMonth() + 1) - (state.cal.y * 12 + state.cal.m));
        state.cal.y = t.getFullYear();
        state.cal.m = t.getMonth() + 1;
        renderCalendar(dir);
      } else if (act === 'mode') {
        state.cal.mode = b.dataset.mode;
        state.cal.anchor = null;
        renderCalendar();
      }
    });

    // 휴대폰에서 좌우로 밀어 달 넘기기
    const grid = $('#cal-grid');
    let sx = null;
    let sy = null;
    grid.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      sx = e.clientX;
      sy = e.clientY;
    });
    grid.addEventListener('pointerup', (e) => {
      if (sx === null) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        swipedAt = Date.now();
        shiftMonth(dx < 0 ? 1 : -1);
      }
    });
    grid.addEventListener('pointercancel', () => { sx = null; });

    $('#date-chips').addEventListener('click', (e) => {
      const x = e.target.closest('.chip-x');
      if (!x) return;
      for (let d = x.dataset.start; d <= x.dataset.end; d = addDays(d, 1)) f.dates.delete(d);
      renderCalendar();
      renderChips();
      renderPreview();
    });

    $('#apply-form').addEventListener('submit', onSubmit);
  }

  function renderTypes() {
    $('#type-list').innerHTML = TYPES.map((t) => `
      <div class="type-item" data-type="${t.code}">
        <button type="button" class="row type-row" role="radio" aria-checked="false" data-type="${t.code}">
          <span class="tile" style="--tile:${t.color}">${icon(t.icon)}</span>
          <span class="row-main"><span class="row-title">${t.label}</span><span class="row-sub">${t.desc}</span></span>
          <span class="radio" aria-hidden="true">${icon('check')}</span>
        </button>
        ${t.code === 'A' ? `
        <div class="sub-wrap"><div class="sub-inner">
          <div class="seg seg-sub" style="--n:3" role="radiogroup" aria-label="휴가A 세부 종류">
            <span class="seg-thumb" aria-hidden="true"></span>
            ${SUBS.map((s) => `<button type="button" class="seg-btn" role="radio" data-sub="${s}" aria-checked="false">${s}</button>`).join('')}
          </div>
        </div></div>` : ''}
      </div>`).join('');
    updateTypes();
  }

  function updateTypes() {
    const f = state.form;
    $$('.type-item').forEach((el) => {
      const on = el.dataset.type === f.type;
      el.classList.toggle('is-on', on);
      $('.type-row', el).setAttribute('aria-checked', String(on));
    });
    const seg = $('.seg-sub');
    seg.style.setProperty('--i', SUBS.indexOf(f.sub));
    $$('.seg-btn', seg).forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.sub === f.sub));
      b.tabIndex = f.type === 'A' ? 0 : -1;
    });
  }

  function shiftMonth(delta) {
    let { y, m } = state.cal;
    m += delta;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    state.cal.y = y;
    state.cal.m = m;
    renderCalendar(delta);
  }

  function renderCalendar(dir = 0) {
    const { y, m, mode, anchor } = state.cal;
    const sel = state.form.dates;
    const today = todayStr();
    const first = new Date(y, m - 1, 1).getDay();
    const days = new Date(y, m, 0).getDate();
    const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.date : null;
    const marks = existingMarks();

    let html = '';
    for (let i = 0; i < first; i += 1) html += '<span class="day is-pad" aria-hidden="true"></span>';
    for (let d = 1; d <= days; d += 1) {
      const s = ymd(y, m, d);
      const w = (first + d - 1) % 7;
      const on = sel.has(s);
      const mk = marks.get(s);
      const cls = [
        'day',
        w === 0 && 'is-sun',
        w === 6 && 'is-sat',
        s === today && 'is-today',
        s < today && 'is-past',
        on && 'is-sel',
        on && w > 0 && sel.has(addDays(s, -1)) && 'jl',
        on && w < 6 && sel.has(addDays(s, 1)) && 'jr',
        s === anchor && 'is-anchor',
      ].filter(Boolean).join(' ');
      const mkLabel = mk ? `, 이미 신청함(${STATUS[mk]})` : '';
      html += `<button type="button" class="${cls}" data-date="${s}" aria-pressed="${on}" aria-label="${m}월 ${d}일 ${WEEK[w]}요일${s === today ? ', 오늘' : ''}${mkLabel}"><span class="n">${d}</span>${mk ? `<i class="mk mk-${mk}" aria-hidden="true"></i>` : ''}</button>`;
    }
    const legend = $('#cal-legend');
    if (legend) legend.hidden = marks.size === 0;

    $('#cal-title').textContent = `${y}년 ${m}월`;
    const grid = $('#cal-grid');
    grid.innerHTML = html;
    if (dir && !reduceMotion()) {
      grid.classList.remove('from-left', 'from-right');
      void grid.offsetWidth;
      grid.classList.add(dir > 0 ? 'from-right' : 'from-left');
    }
    if (focused) {
      const again = $(`[data-date="${focused}"]`, grid);
      if (again) again.focus({ preventScroll: true });
    }

    const seg = $('#cal-mode');
    seg.style.setProperty('--i', mode === 'single' ? 0 : 1);
    $$('.seg-btn', seg).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $('#cal-hint').textContent = mode === 'single'
      ? '날짜를 누를 때마다 선택하거나 해제해요.'
      : anchor
        ? `${mdw(anchor)}부터 마지막 날을 눌러 주세요.`
        : '시작일과 마지막 날을 차례로 눌러 주세요.';
  }

  function pickDate(s) {
    const f = state.form;
    const c = state.cal;
    if (c.mode === 'single') {
      if (f.dates.has(s)) f.dates.delete(s);
      else if (f.dates.size >= MAX_DATES) { toast(`날짜는 한 번에 ${MAX_DATES}일까지 고를 수 있어요.`, 'error'); return; }
      else f.dates.add(s);
    } else if (!c.anchor) {
      c.anchor = s;
    } else {
      const [a, b] = [c.anchor, s].sort();
      const add = [];
      for (let d = a; d <= b; d = addDays(d, 1)) add.push(d);
      c.anchor = null;
      if (new Set([...f.dates, ...add]).size > MAX_DATES) {
        toast(`날짜는 한 번에 ${MAX_DATES}일까지 고를 수 있어요.`, 'error');
        renderCalendar();
        return;
      }
      add.forEach((d) => f.dates.add(d));
    }
    clearInvalid('date');
    renderCalendar();
    renderChips();
    renderPreview();
  }

  function renderChips() {
    const ds = state.form.dates;
    const rs = runs([...ds]);
    $('#date-count').textContent = ds.size ? `${ds.size}일 선택` : '';
    $('#date-chips').innerHTML = rs.length
      ? rs.map((r) => `<span class="chip">${esc(runLabel(r))}<button type="button" class="chip-x" data-start="${r.start}" data-end="${r.end}" aria-label="${esc(runLabel(r))} 선택 해제">${icon('x')}</button></span>`).join('')
        + '<button type="button" class="text-btn" data-act="clear-dates">모두 지우기</button>'
      : '';
  }

  function renderPreview() {
    const f = state.form;
    const r = { team: f.team, name: f.name.trim(), type: f.type, sub: f.sub };
    const dates = [...f.dates].sort();
    const cs = currentConflicts();
    $('#preview').innerHTML = `
      <p class="preview-title">관리자에게 이렇게 전달돼요</p>
      ${ticket(r)}
      <p class="preview-dates">${icon('calendar')}<span>${dates.length ? esc(datesLabel(dates)) : '날짜를 골라 주세요'}</span></p>
      ${cs.length ? `
      <div class="preview-warn" role="status">
        ${icon('alert')}
        <div><b>이미 신청한 날짜가 있어요</b><span>${esc(conflictText(cs, 3)).replace(/\n/g, '<br>')}</span></div>
      </div>` : ''}`;
  }

  /* ---------- 중복 신청 확인 ---------- */
  const formKey = () => `${state.form.team}|${state.form.name.trim().replace(/\s+/g, ' ')}`;
  let existTimer = 0;
  let existSeq = 0;
  function scheduleExisting(delay = 450) {
    clearTimeout(existTimer);
    existTimer = setTimeout(loadExisting, delay);
  }
  async function loadExisting() {
    const f = state.form;
    const key = formKey();
    const [team, name] = key.split('|');
    const seq = ++existSeq;
    if (!team || name.length < 2) {
      if (f.existing.length) { f.existing = []; f.existingKey = ''; renderCalendar(); renderPreview(); }
      return;
    }
    try {
      // 사원은 이 기기에서 보낸 신청만 확인할 수 있음 (다른 기기에서 보낸 건은 신청할 때 서버가 다시 검사)
      let list;
      if (state.admin.me) list = await api.lookup(team, name);
      else {
        const items = Keys.items();
        list = items.length ? (await api.mine(items)).filter((r) => r.team === team && r.name === name) : [];
      }
      if (seq !== existSeq) return; // 그 사이 이름이 바뀜
      f.existing = list;
      f.existingKey = key;
      renderCalendar();
      renderPreview();
    } catch { /* 확인 못 해도 신청은 서버에서 다시 검사 */ }
  }
  /** 날짜 → 'approved' | 'pending' (승인이 우선) */
  function existingMarks() {
    const f = state.form;
    const m = new Map();
    if (f.existingKey !== formKey()) return m;
    for (const r of f.existing) {
      if (!ACTIVE.includes(r.status)) continue;
      for (const d of r.dates) if (m.get(d) !== 'approved') m.set(d, r.status);
    }
    return m;
  }
  function currentConflicts() {
    const f = state.form;
    if (!f.dates.size || f.existingKey !== formKey()) return [];
    const [team, name] = formKey().split('|');
    return findConflicts(f.existing, { team, name, dates: [...f.dates] });
  }

  function flagInvalid(field) {
    const el = $(`#grp-${field}`);
    if (!el) return;
    el.classList.add('is-invalid');
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    el.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
    if (field === 'info') (state.form.team ? $('#name') : $('[data-target="form"]')).focus({ preventScroll: true });
    if (field === 'reason') $('#reason').focus({ preventScroll: true });
  }
  function clearInvalid(field) {
    const el = $(`#grp-${field}`);
    if (el) el.classList.remove('is-invalid', 'shake');
  }

  async function onSubmit(e) {
    e.preventDefault();
    const btn = $('#submit-btn');
    if (btn.disabled) return;
    const f = state.form;
    const p = normalize({ team: f.team, name: f.name, type: f.type, sub: f.sub, dates: [...f.dates], reason: f.reason });
    const err = validate(p);
    if (err) {
      flagInvalid(err.field);
      toast(err.message, 'error');
      return;
    }
    setLoading(btn, true);
    try {
      let res;
      try {
        res = await api.submit(p);
      } catch (ex) {
        if (ex.code !== 'duplicate') throw ex;
        const go = await confirmDialog({
          title: '이미 신청한 날짜가 있어요',
          message: `${conflictText(ex.conflicts || [])}\n\n같은 날짜로 한 번 더 신청할까요?`,
          confirm: '그래도 신청',
          cancel: '돌아가기',
        });
        if (!go) return;
        res = await api.submit(p, true);
      }
      const saved = res.request;
      Keys.set(saved.id, res.cancelKey);
      remember(p.team, p.name);
      if (state.mine.list) state.mine.list = [saved, ...state.mine.list];
      const rect = btn.getBoundingClientRect();
      showSuccess(saved, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
      resetForm();
      scheduleExisting(0);
    } catch (ex) {
      toast(ex.message || '신청을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 'error');
    } finally {
      setLoading(btn, false);
    }
  }

  function resetForm() {
    const f = state.form;
    f.type = '';
    f.sub = '연차';
    f.dates.clear();
    f.reason = '';
    $('#reason').value = '';
    $('#reason-count').textContent = '0';
    state.cal.anchor = null;
    updateTypes();
    renderCalendar();
    renderChips();
    renderPreview();
  }

  /* ---------- 신청 완료 화면 ---------- */
  function showSuccess(r, origin) {
    const el = $('#success');
    $('#success-card').innerHTML = `${ticket(r)}<span class="success-dates">${esc(datesLabel(r.dates))}</span>`;
    el.style.setProperty('--ox', `${Math.round(origin.x)}px`);
    el.style.setProperty('--oy', `${Math.round(origin.y)}px`);
    el.classList.remove('play', 'leave');
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('play');
    document.body.classList.add('lock');
    if (navigator.vibrate) navigator.vibrate(18);
    setTimeout(() => $('#success-ok').focus({ preventScroll: true }), reduceMotion() ? 0 : 1100);
  }

  function closeSuccess(next) {
    const el = $('#success');
    el.classList.add('leave');
    setTimeout(() => {
      el.hidden = true;
      el.classList.remove('play', 'leave');
      if (!$('.sheet-root')) document.body.classList.remove('lock');
    }, reduceMotion() ? 0 : 340);
    if (next === 'history') {
      location.hash = 'history';
    } else {
      window.scrollTo(0, 0);
    }
  }

  /* =============================================================
   * 2) 신청 내역
   * ============================================================= */
  function setupHistory() {
    $('#lookup-name').value = state.lookup.name;
    $('#lookup-name').addEventListener('input', (e) => { state.lookup.name = e.target.value; });
    $('#lookup-form').addEventListener('submit', (e) => {
      e.preventDefault();
      runLookup(true);
    });
    for (const sel of ['#history-results', '#mine-results']) {
      $(sel).addEventListener('click', (e) => {
        const b = e.target.closest('[data-cancel]');
        if (b) cancelRequest(b.dataset.cancel, b);
      });
    }
  }

  /** 이름 조회는 관리자로 로그인했을 때만 보여 줌 */
  function renderHistoryAccess() {
    const on = !!state.admin.me;
    $('#admin-lookup').hidden = !on;
    if (!on && state.lookup.results) {
      state.lookup.results = null;
      renderLookup();
    }
  }

  /* ---------- 이 기기에서 보낸 신청 ---------- */
  let mineSeq = 0;
  async function loadMine({ quiet = false } = {}) {
    const m = state.mine;
    const items = Keys.items();
    if (!items.length) { m.list = []; renderMine(); return; }
    if (m.list === null) renderMine();
    const seq = ++mineSeq;
    try {
      const list = await api.mine(items);
      if (seq !== mineSeq) return;
      m.list = list;
      renderMine();
    } catch (ex) {
      if (!quiet) toast(ex.message, 'error');
      if (m.list === null) { m.list = []; renderMine(); }
    }
  }

  function histSummary(list) {
    const count = (s) => list.filter((r) => r.status === s).length;
    const bits = [`승인 완료 ${count('approved')}건`, `승인 대기 ${count('pending')}건`];
    if (count('rejected')) bits.push(`반려 ${count('rejected')}건`);
    if (count('cancelled')) bits.push(`취소 ${count('cancelled')}건`);
    return `<p class="hist-summary">${list.length}건 중 ${bits.join(', ')}</p>`;
  }

  function renderMine() {
    const box = $('#mine-results');
    const list = state.mine.list;
    if (list === null) {
      box.innerHTML = '<div class="empty"><span class="spinner" aria-hidden="true"></span><p>신청 내역을 불러오는 중이에요.</p></div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = `
        <div class="empty empty-card">
          <p class="empty-title">이 기기에서 보낸 신청이 없어요</p>
          <p>여기서 신청하면 승인 상태와 처리한 관리자를 바로 볼 수 있어요.</p>
          <a class="btn btn-tinted" href="#apply">근태변경 신청하기</a>
        </div>`;
      return;
    }
    box.innerHTML = `${histSummary(list)}<div class="hist-list">${list.map((r) => histCard(r)).join('')}</div>`;
  }

  /* ---------- 신청 취소 ---------- */
  async function cancelRequest(id, btn) {
    const r = [...(state.mine.list || []), ...(state.lookup.results || [])].find((x) => x.id === id);
    if (!r) return;
    const ok = await confirmDialog({
      title: '신청을 취소할까요?',
      message: `${runs(r.dates).map(runLabel).join(', ')}\n${toText(r)} 신청을 취소해요. 취소한 신청은 되살릴 수 없어요.`,
      confirm: '신청 취소',
      cancel: '닫기',
      destructive: true,
    });
    if (!ok) return;
    setLoading(btn, true);
    try {
      const updated = await api.cancel(id, Keys.get(id));
      const swap = (list) => list && list.map((x) => (x.id === id ? updated : x));
      state.mine.list = swap(state.mine.list);
      state.lookup.results = swap(state.lookup.results);
      renderMine();
      renderLookup();
      scheduleExisting(0);
      toast('신청을 취소했어요.', 'success');
    } catch (ex) {
      if (btn.isConnected) setLoading(btn, false);
      toast(ex.message, 'error');
      if (ex.status === 409) loadMine({ quiet: true }); // 그 사이 승인·반려됐으면 최신 상태로
    }
  }

  /* ---------- 관리자: 이름으로 조회 ---------- */
  async function runLookup(byUser = false) {
    const team = state.lookup.team;
    const name = $('#lookup-name').value.trim();
    if (!team || name.length < 2) {
      if (byUser) toast(!team ? '조를 선택해 주세요.' : '성함을 입력해 주세요.', 'error');
      return;
    }
    const btn = $('#lookup-btn');
    setLoading(btn, true);
    try {
      state.lookup.name = name;
      state.lookup.results = await api.lookup(team, name);
      renderLookup();
    } catch (ex) {
      if (ex.status === 401) handleAdminError(ex);
      else toast(ex.message, 'error');
    } finally {
      setLoading(btn, false);
    }
  }

  function renderLookup() {
    const box = $('#history-results');
    const list = state.lookup.results;
    if (!list) { box.innerHTML = ''; return; }
    if (!list.length) {
      box.innerHTML = `
        <div class="empty">
          <p class="empty-title">신청 내역이 없어요</p>
          <p>${esc(state.lookup.team)}조 ${esc(state.lookup.name)} 님 이름으로 접수된 신청이 아직 없어요.</p>
        </div>`;
      return;
    }
    box.innerHTML = `${histSummary(list)}<div class="hist-list">${list.map((r) => histCard(r, { admin: true })).join('')}</div>`;
  }

  const histNote = (kind, ic, html) => `<p class="hist-note${kind ? ` is-${kind}` : ''}">${icon(ic)}<span>${html}</span></p>`;

  function histCard(r, { admin = false } = {}) {
    const history = r.history || [];
    const last = history[history.length - 1];
    const who = adminLabel(r.processedBy, r.processedByName);
    const by = who ? `<b>${esc(who)}</b> 관리자가 ` : '';
    let note;
    if (r.status === 'approved') {
      note = histNote('ok', 'check', `${by}승인했어요. 쿠펀치에 상신해 주세요.`);
    } else if (r.status === 'rejected') {
      note = histNote('no', 'alert', `${by}반려했어요.${r.note ? ` 사유: ${esc(r.note)}` : ''}`);
    } else if (r.status === 'cancelled') {
      note = histNote('', 'minus', admin ? `사원이 ${fmtTime(r.cancelledAt)}에 직접 취소했어요.` : `${fmtTime(r.cancelledAt)}에 직접 취소한 신청이에요.`);
    } else if (last && last.action === 'revert') {
      const rv = adminLabel(last.by, last.byName);
      note = histNote('revert', 'undo', `<b>${esc(rv)}</b> 관리자가 ${last.from === 'approved' ? '승인' : '반려'}을 되돌려 다시 확인하고 있어요.`
        + `${last.note ? ` 사유: ${esc(last.note)}` : ''}${last.from === 'approved' ? ' 쿠펀치에 이미 상신했다면 관리자에게 알려 주세요.' : ''}`);
    } else {
      note = histNote('', 'clock', '관리자가 확인하고 있어요.');
    }

    let actions = '';
    if (r.status === 'pending' && Keys.get(r.id)) {
      actions = `<div class="hist-actions"><span>승인 전에는 직접 취소할 수 있어요.</span><button type="button" class="btn btn-sm btn-danger" data-cancel="${esc(r.id)}"><span>신청 취소</span></button></div>`;
    } else if (r.status === 'pending' && !admin) {
      actions = '<p class="hist-hint">취소하려면 관리자에게 말씀해 주세요.</p>';
    }

    const timeline = history.length
      ? `<ol class="timeline" aria-label="처리 이력">
          <li class="tl-submit"><span class="tl-text">신청</span><time>${fmtTime(r.createdAt)}</time></li>
          ${history.map((h) => {
    const [label, tone] = ACTIONS[h.action] || [h.action, ''];
    const actor = h.by ? adminLabel(h.by, h.byName) : '본인';
    return `<li class="tl-${tone}"><span class="tl-text">${label}<b>${esc(actor)}</b>${h.note && h.action !== 'reject' ? `<small>${esc(h.note)}</small>` : ''}</span><time>${fmtTime(h.at)}</time></li>`;
  }).join('')}
        </ol>`
      : `<p class="hist-meta">신청 ${fmtTime(r.createdAt)}</p>`;

    return `
      <article class="hist-card st-${r.status}">
        <div class="hist-top">${ticket(r)}<span class="pill pill-${r.status}">${STATUS[r.status]}</span></div>
        <p class="hist-dates">${icon('calendar')}<span>${esc(runs(r.dates).map(runLabel).join(', '))}</span></p>
        <p class="hist-reason">${esc(r.reason)}</p>
        ${note}
        ${actions}
        ${timeline}
      </article>`;
  }

  /* =============================================================
   * 3) 관리자
   * ============================================================= */
  let pollTimer = 0;
  function startPolling() {
    stopPolling();
    if (api.mode !== 'server') return;
    pollTimer = setInterval(() => { if (!document.hidden) refreshAdmin(); }, POLL_MS);
  }
  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = 0;
  }

  async function enterAdmin() {
    const a = state.admin;
    if (!a.me) {
      const me = await api.session();
      a.me = me ? me.id : null;
      a.meName = me ? me.nickname || '' : '';
    }
    if (state.view !== 'admin') return;
    if (!a.me) { renderLogin(); return; }
    if (!$('#req-list')) renderAdminShell();
    await refreshAdmin({ force: true });
    startPolling();
  }

  /** 지금 보고 있는 관리자 화면의 데이터를 다시 불러오기 */
  async function refreshAdmin(opts = {}) {
    await loadRequests(opts);
    if (state.admin.page === 'logs') await loadLogs(opts);
  }

  function renderLogin() {
    stopPolling();
    $('#view-admin').innerHTML = `
      <div class="login-wrap">
        <form class="login-card" id="login-form" novalidate>
          <span class="login-mark">${icon('lock')}</span>
          <h1>관리자 로그인</h1>
          <p class="lt-sub">근태변경 신청을 승인하는 관리자 전용 화면이에요.</p>
          <div class="list">
            <label class="row"><span class="row-label">아이디</span>
              <input class="row-input" name="uid" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="아이디"></label>
            <label class="row"><span class="row-label">비밀번호</span>
              <input class="row-input" name="upw" type="password" autocomplete="current-password" placeholder="비밀번호"></label>
          </div>
          <button type="submit" class="btn btn-primary btn-large btn-block" id="login-btn"><span>로그인</span></button>
        </form>
      </div>`;
    const form = $('#login-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = form.elements.uid.value.trim();
      const pw = form.elements.upw.value;
      if (!id || !pw) { toast('아이디와 비밀번호를 입력해 주세요.', 'error'); return; }
      const btn = $('#login-btn');
      setLoading(btn, true);
      try {
        const admin = await api.login(id, pw);
        state.admin = freshAdmin();
        state.admin.me = admin.id;
        state.admin.meName = admin.nickname || '';
        toast(`${adminLabel(admin.id, admin.nickname)} 님, 로그인했어요.`, 'success');
        renderHistoryAccess();
        renderAdminShell();
        await loadRequests({ force: true });
        startPolling();
      } catch (ex) {
        setLoading(btn, false);
        toast(ex.message, 'error');
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
        form.elements.upw.select();
      }
    });
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => form.elements.uid.focus({ preventScroll: true }), 60);
  }

  function renderAdminShell() {
    const a = state.admin;
    $('#view-admin').innerHTML = `
      <div class="admin-layout${a.page === 'logs' ? ' is-logs' : ''}">
        <div class="admin-main">
          <header class="largetitle lt-row">
            <div>
              <h1>관리자</h1>
              <p class="lt-sub" id="adm-me"></p>
            </div>
            <div class="lt-actions">
              <button type="button" class="pill-btn" data-act="adm-refresh" title="새로고침" aria-label="새로고침">${icon('refresh')}<span>새로고침</span></button>
              <button type="button" class="pill-btn" data-act="adm-csv" title="지금 보이는 목록을 엑셀(CSV)로 내보내기" aria-label="엑셀로 내보내기">${icon('download')}<span>엑셀로 내보내기</span></button>
              <button type="button" class="pill-btn" data-act="adm-admins" title="관리자 관리" aria-label="관리자 관리">${icon('people')}<span>관리자 관리</span></button>
              <button type="button" class="pill-btn" data-act="adm-logout" title="로그아웃" aria-label="로그아웃">${icon('logout')}<span>로그아웃</span></button>
            </div>
          </header>

          <div class="seg seg-page" id="adm-page" style="--n:2" role="tablist" aria-label="관리자 화면">
            <span class="seg-thumb" aria-hidden="true"></span>
            <button type="button" class="seg-btn" role="tab" data-page="requests" aria-selected="false">${icon('checklist')}<span>신청 목록</span></button>
            <button type="button" class="seg-btn" role="tab" data-page="logs" aria-selected="false">${icon('clock')}<span>처리 기록</span></button>
          </div>

          <section id="adm-requests" aria-label="신청 목록">
            <div class="toolbar">
              <div class="seg seg-filter" id="adm-filter" style="--n:${FILTERS.length}" role="tablist" aria-label="처리 상태">
                <span class="seg-thumb" aria-hidden="true"></span>
                ${FILTERS.map(([k, l, s]) => `<button type="button" class="seg-btn" role="tab" data-filter="${k}" aria-selected="false"><span class="fl-long">${l}</span><span class="fl-short">${s}</span><span class="count" data-count="${k}">0</span></button>`).join('')}
              </div>
              <div class="toolbar-tools">
                <label class="search">${icon('search')}<input id="adm-q" type="search" placeholder="이름, 사유 검색" aria-label="이름이나 사유로 검색" value="${esc(a.q)}"></label>
                <select id="adm-team" class="select" aria-label="조로 거르기">
                  <option value="">전체 조</option>
                  ${TEAMS.map((t) => `<option value="${t}"${a.team === t ? ' selected' : ''}>${t}조</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="req-card">
              <div class="req-head" id="req-head"></div>
              <div class="req-list" id="req-list"></div>
            </div>
          </section>

          <section id="adm-logs" aria-label="처리 기록" hidden>
            <div class="toolbar">
              <div class="seg seg-filter" id="log-filter" style="--n:${LOG_FILTERS.length}" role="tablist" aria-label="처리 종류">
                <span class="seg-thumb" aria-hidden="true"></span>
                ${LOG_FILTERS.map(([k, l]) => `<button type="button" class="seg-btn" role="tab" data-lf="${k}" aria-selected="false"><span>${l}</span><span class="count" data-lcount="${k}">0</span></button>`).join('')}
              </div>
              <div class="toolbar-tools">
                <label class="search">${icon('search')}<input id="log-q" type="search" placeholder="이름, 메모 검색" aria-label="이름이나 메모로 검색" value="${esc(a.logQ)}"></label>
                <select id="log-actor" class="select" aria-label="처리한 사람으로 거르기"><option value="">모든 사람</option></select>
              </div>
            </div>
            <div class="log-card"><div class="log-list" id="log-list"></div></div>
          </section>
        </div>
        <aside class="panel" id="panel" aria-label="승인 목록"></aside>
      </div>
      <div class="panel-backdrop" id="panel-backdrop"></div>
      <button type="button" class="selbar" id="selbar" hidden></button>`;

    renderMe();
    $('#adm-page').addEventListener('click', (e) => {
      const b = e.target.closest('[data-page]');
      if (b && b.dataset.page !== a.page) setPage(b.dataset.page);
    });
    $('#adm-filter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      a.filter = b.dataset.filter;
      renderFilter();
      renderList();
    });
    $('#adm-q').addEventListener('input', (e) => { a.q = e.target.value; renderList(); });
    $('#adm-team').addEventListener('change', (e) => { a.team = e.target.value; renderList(); });
    $('#req-list').addEventListener('click', (e) => {
      const rv = e.target.closest('[data-revert]');
      if (rv) { revertOne(rv.dataset.revert, rv); return; }
      const row = e.target.closest('.req[data-pending]');
      if (row) toggleSelect(row.dataset.id);
    });
    $('#req-list').addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && e.target.matches('.req[data-pending]')) {
        e.preventDefault();
        toggleSelect(e.target.dataset.id);
      }
    });
    $('#log-filter').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lf]');
      if (!b) return;
      a.logFilter = b.dataset.lf;
      renderLogs();
    });
    $('#log-q').addEventListener('input', (e) => { a.logQ = e.target.value; renderLogs(); });
    $('#log-actor').addEventListener('change', (e) => { a.logActor = e.target.value; renderLogs(); });
    $('#panel').addEventListener('click', onPanelClick);
    $('#selbar').addEventListener('click', () => openPanel(true));
    $('#panel-backdrop').addEventListener('click', () => openPanel(false));
    setPage(a.page, { load: false });
  }

  function renderMe() {
    const el = $('#adm-me');
    if (!el) return;
    const a = state.admin;
    el.innerHTML = `<b>${esc(adminLabel(a.me, a.meName))}</b> 님으로 로그인했어요`
      + (a.meName ? '' : ' <button type="button" class="text-btn text-btn-inline" data-act="adm-admins">닉네임 정하기</button>');
  }

  function setPage(page, { load = true } = {}) {
    const a = state.admin;
    a.page = page;
    $('#adm-requests').hidden = page !== 'requests';
    $('#adm-logs').hidden = page !== 'logs';
    $('#adm-page').style.setProperty('--i', page === 'logs' ? 1 : 0);
    $$('#adm-page [data-page]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.page === page)));
    $('.admin-layout').classList.toggle('is-logs', page === 'logs');
    if (page === 'logs') {
      if (a.panelOpen) openPanel(false);
      renderLogs();
      if (load) loadLogs({ force: true });
    }
    renderSelbar();
  }

  async function loadRequests({ force = false, quiet = false } = {}) {
    const a = state.admin;
    if (!a.me) return;
    try {
      const list = await api.list();
      if (state.admin !== a) return; // 그 사이 로그아웃됨
      let dropped = 0;
      for (const id of [...a.selected]) {
        const r = list.find((x) => x.id === id);
        if (!r || r.status !== 'pending') { a.selected.delete(id); dropped += 1; }
      }
      if (dropped && !quiet) toast(`다른 관리자가 먼저 처리했거나 취소된 ${dropped}건을 선택에서 뺐어요.`, 'info');
      const sig = list.map((r) => `${r.id}:${r.status}:${r.processedBy || ''}:${r.processedByName || ''}:${(r.history || []).length}`).join('|');
      const changed = sig !== a.sig || dropped > 0;
      a.sig = sig;
      a.list = list;
      if ((changed || force) && $('#req-list')) renderAdminData();
      updateTabBadge();
    } catch (ex) {
      handleAdminError(ex);
    }
  }

  function handleAdminError(ex) {
    if (ex.status === 401) {
      state.admin = freshAdmin();
      stopPolling();
      updateTabBadge();
      renderHistoryAccess();
      document.body.classList.remove('lock');
      if (state.view === 'admin') renderLogin();
      toast('로그인이 풀렸어요. 다시 로그인해 주세요.', 'error');
    } else {
      toast(ex.message || '요청을 처리하지 못했어요.', 'error');
    }
  }

  function updateTabBadge() {
    const b = $('.tab[data-view="admin"] .tab-badge');
    const n = state.admin.me ? state.admin.list.filter((r) => r.status === 'pending').length : 0;
    b.textContent = n > 99 ? '99+' : String(n);
    b.hidden = !n;
    const tab = $('.tab[data-view="admin"]');
    tab.setAttribute('aria-label', n ? `관리자, 승인 대기 ${n}건` : '관리자');
    requestAnimationFrame(() => moveLens(false));
  }

  function renderAdminData() {
    renderFilter();
    renderList();
    renderPanel();
    renderSelbar();
  }

  function renderFilter() {
    const a = state.admin;
    const c = { pending: 0, approved: 0, rejected: 0, cancelled: 0, all: a.list.length };
    a.list.forEach((r) => { if (r.status in c) c[r.status] += 1; });
    $$('[data-count]').forEach((el) => { el.textContent = c[el.dataset.count]; });
    $('#adm-filter').style.setProperty('--i', FILTERS.findIndex(([k]) => k === a.filter));
    $$('#adm-filter [data-filter]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.filter === a.filter)));
  }

  function visibleList() {
    const { list, filter, q, team } = state.admin;
    const k = q.trim().toLowerCase();
    const rs = list.filter((r) => (filter === 'all' || r.status === filter)
      && (!team || r.team === team)
      && (!k || `${r.team}조 ${r.name} ${r.reason} ${toText(r)} ${TYPE[r.type] ? TYPE[r.type].desc : ''}`.toLowerCase().includes(k)));
    if (filter === 'pending') rs.sort((x, y) => x.dates[0].localeCompare(y.dates[0]) || x.createdAt.localeCompare(y.createdAt));
    else if (filter === 'all') rs.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    else rs.sort((x, y) => (y.processedAt || y.cancelledAt || '').localeCompare(x.processedAt || x.cancelledAt || ''));
    return rs;
  }

  function renderList() {
    const box = $('#req-list');
    if (!box) return;
    const a = state.admin;
    const rs = visibleList();
    const focusedRow = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.req') : null;
    const focusedId = focusedRow ? focusedRow.dataset.id : null;
    if (!rs.length) {
      const filtered = a.q.trim() || a.team;
      const msg = filtered
        ? ['조건에 맞는 신청이 없어요', '검색어나 조 선택을 바꿔 보세요.']
        : {
          pending: ['처리할 신청이 없어요', '새 신청이 들어오면 여기에 바로 보여요.'],
          approved: ['승인한 신청이 아직 없어요', '승인 대기 목록에서 체크한 뒤 승인해 주세요.'],
          rejected: ['반려한 신청이 없어요', ''],
          cancelled: ['취소된 신청이 없어요', '사원이 승인 전에 직접 취소한 신청이 여기에 모여요.'],
          all: ['접수된 신청이 없어요', '사원이 신청하면 여기에 쌓여요.'],
        }[a.filter];
      box.innerHTML = `<div class="empty"><p class="empty-title">${msg[0]}</p>${msg[1] ? `<p>${msg[1]}</p>` : ''}</div>`;
    } else {
      const dups = dupSet(a.list);
      box.innerHTML = rs.map((r) => rowHtml(r, dups)).join('');
    }
    renderHead(rs);
    if (focusedId) {
      const again = $(`.req[data-id="${cssId(focusedId)}"]`, box);
      if (again) again.focus({ preventScroll: true });
    }
  }

  function renderHead(rs = visibleList()) {
    const pend = rs.filter((r) => r.status === 'pending');
    const sel = pend.filter((r) => state.admin.selected.has(r.id)).length;
    const all = pend.length > 0 && sel === pend.length;
    const some = sel > 0 && !all;
    $('#req-head').innerHTML = `
      <span class="req-check">${pend.length
    ? `<button type="button" class="cb${all ? ' on' : some ? ' some' : ''}" data-act="select-all" aria-label="보이는 대기 신청 모두 선택" aria-pressed="${all}">${icon(some ? 'minus' : 'check')}</button>`
    : ''}</span>
      <span>날짜</span><span>조 / 성함</span><span>변경 내용</span><span>신청 사유</span><span>신청 시각</span><span>상태 / 처리자</span><span class="h-act" aria-hidden="true"></span>
      <span class="h-mobile">${pend.length ? `대기 ${pend.length}건 모두 선택` : `${rs.length}건`}</span>`;
  }

  /** 상태 아래 작은 글씨: 누가 처리했는지 */
  function statusSub(r) {
    if (r.status === 'approved' || r.status === 'rejected') {
      const who = adminLabel(r.processedBy, r.processedByName);
      return who ? `<small class="by" title="${esc(`${who}, ${fmtFull(r.processedAt)}`)}">${esc(who)}</small>` : '';
    }
    if (r.status === 'cancelled') return '<small>사원 본인</small>';
    const h = r.history || [];
    const last = h[h.length - 1];
    if (last && last.action === 'revert') {
      return `<small class="by-revert" title="${esc(last.note ? `사유: ${last.note}` : '되돌린 신청')}">${icon('undo')}${esc(adminLabel(last.by, last.byName))}</small>`;
    }
    return '';
  }

  function rowHtml(r, dups = new Set()) {
    const pending = r.status === 'pending';
    const on = pending && state.admin.selected.has(r.id);
    const t = TYPE[r.type] || { color: '#8E8E93' };
    const rs = runs(r.dates);
    const n = r.dates.length;
    let more = '';
    if (n > 1) more = rs.length === 1 ? `~ ${md(r.dates[n - 1])}, ${n}일` : `외 ${n - 1}일 (총 ${n}일)`;
    const allDates = rs.map(runLabel).join(', ');
    const aria = pending ? ` role="checkbox" aria-checked="${on}" tabindex="0" aria-label="${esc(`${lineText(r)}, ${allDates}, ${r.reason}`)}"` : '';
    return `
      <div class="req st-${r.status}${on ? ' is-sel' : ''}" data-id="${esc(r.id)}"${pending ? ' data-pending' : ''}${aria}>
        <span class="req-check">${pending
    ? `<span class="cb${on ? ' on' : ''}">${icon('check')}</span>`
    : `<span class="mark mark-${r.status}" title="${STATUS[r.status]}">${icon(r.status === 'approved' ? 'check' : r.status === 'cancelled' ? 'minus' : 'x')}</span>`}</span>
        <span class="req-date" title="${esc(allDates)}"><b>${esc(mdw(r.dates[0]))}</b>${more ? `<small>${esc(more)}</small>` : ''}</span>
        <span class="req-who"><span class="team-badge">${esc(r.team)}</span><span class="req-name">${esc(r.name)}</span>${dups.has(r.id) ? '<span class="pill pill-dup" title="같은 날짜에 이 사원의 다른 대기·승인 신청이 있어요">중복</span>' : ''}</span>
        <span class="req-flow" style="--tc:${t.color}"><i class="dot"></i>${fromText(r)} &gt; <b>${esc(toText(r))}</b></span>
        <span class="req-reason" title="${esc(r.reason)}">${esc(r.reason)}</span>
        <span class="req-time">${fmtTime(r.createdAt)}</span>
        <span class="req-status"><span class="pill pill-${r.status}">${STATUS_SHORT[r.status]}</span>${statusSub(r)}</span>
        <span class="req-act">${r.status === 'approved' || r.status === 'rejected'
    ? `<button type="button" class="row-act" data-revert="${esc(r.id)}" aria-label="${esc(`${lineText(r)} ${STATUS[r.status]}을 승인 대기로 되돌리기`)}">${icon('undo')}<span>되돌리기</span></button>`
    : ''}</span>
      </div>`;
  }

  async function revertOne(id, btn) {
    const r = state.admin.list.find((x) => x.id === id);
    if (!r) return;
    const verb = r.status === 'approved' ? '승인' : '반려';
    const note = await confirmDialog({
      title: `${verb}을 되돌릴까요?`,
      message: `${lineText(r)}\n${runs(r.dates).map(runLabel).join(', ')}\n\n승인 대기로 돌아가고, 누가 언제 되돌렸는지 처리 기록에 남아요.`,
      confirm: '되돌리기',
      input: '되돌리는 이유 (선택)',
    });
    if (note === false) return;
    if (btn.isConnected) btn.disabled = true;
    try {
      const { done } = await api.revert([id], note);
      state.admin.logSig = '';
      await loadRequests({ force: true, quiet: true });
      toast(done.length ? `승인 대기로 되돌렸어요. ${lineText(r)}` : '이미 다른 관리자가 바꾼 신청이에요.', done.length ? 'success' : 'error');
    } catch (ex) {
      if (btn.isConnected) btn.disabled = false;
      handleAdminError(ex);
    }
  }

  /* ---------- 처리 기록 ---------- */
  async function loadLogs({ force = false } = {}) {
    const a = state.admin;
    if (!a.me) return;
    try {
      const logs = await api.logs();
      if (state.admin !== a) return;
      const sig = `${logs.length}:${logs[0] ? logs[0].id : ''}:${[...new Set(logs.map((l) => l.byName))].join(',')}`;
      const changed = sig !== a.logSig || !a.logsLoaded;
      a.logSig = sig;
      a.logs = logs;
      a.logsLoaded = true;
      if ((changed || force) && $('#log-list')) renderLogs();
    } catch (ex) {
      handleAdminError(ex);
    }
  }

  const logBy = (l) => (l.by ? adminLabel(l.by, l.byName) : '사원 본인');

  function logVisible() {
    const { logs, logFilter, logActor, logQ } = state.admin;
    const k = logQ.trim().toLowerCase();
    return logs.filter((l) => (logFilter === 'all' || l.action === logFilter)
      && (!logActor || (logActor === '@self' ? !l.by : l.by === logActor))
      && (!k || `${l.req.team}조 ${l.req.name} ${l.note || ''} ${logBy(l)}`.toLowerCase().includes(k)));
  }

  function renderLogs() {
    const box = $('#log-list');
    if (!box) return;
    const a = state.admin;

    // 종류별 개수 + 선택 표시
    const c = { all: a.logs.length, approve: 0, reject: 0, revert: 0, cancel: 0 };
    a.logs.forEach((l) => { if (l.action in c) c[l.action] += 1; });
    $$('[data-lcount]').forEach((el) => { el.textContent = c[el.dataset.lcount]; });
    $('#log-filter').style.setProperty('--i', LOG_FILTERS.findIndex(([k]) => k === a.logFilter));
    $$('#log-filter [data-lf]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.lf === a.logFilter)));

    // 처리한 사람 목록
    const actors = new Map();
    let self = false;
    for (const l of a.logs) {
      if (l.by) { if (!actors.has(l.by)) actors.set(l.by, adminLabel(l.by, l.byName)); } else self = true;
    }
    if (a.logActor && a.logActor !== '@self' && !actors.has(a.logActor)) a.logActor = '';
    $('#log-actor').innerHTML = `<option value="">모든 사람</option>${[...actors].sort((x, y) => x[1].localeCompare(y[1], 'ko'))
      .map(([id, label]) => `<option value="${esc(id)}"${a.logActor === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}${self ? `<option value="@self"${a.logActor === '@self' ? ' selected' : ''}>사원 본인 (취소)</option>` : ''}`;

    if (!a.logsLoaded) {
      box.innerHTML = '<div class="empty"><span class="spinner" aria-hidden="true"></span><p>처리 기록을 불러오는 중이에요.</p></div>';
      return;
    }
    const ls = logVisible();
    if (!ls.length) {
      box.innerHTML = a.logs.length
        ? '<div class="empty"><p class="empty-title">조건에 맞는 기록이 없어요</p><p>종류나 사람, 검색어를 바꿔 보세요.</p></div>'
        : '<div class="empty"><p class="empty-title">아직 처리 기록이 없어요</p><p>승인, 반려, 되돌리기, 사원의 신청 취소가 여기에 시간 순서로 남아요.</p></div>';
      return;
    }
    const days = new Map();
    for (const l of ls) {
      const d = fromDate(new Date(l.at));
      if (!days.has(d)) days.set(d, []);
      days.get(d).push(l);
    }
    const today = todayStr();
    const dayName = (d) => (d === today ? `오늘, ${mdw(d)}` : d === addDays(today, -1) ? `어제, ${mdw(d)}` : mdw(d));
    box.innerHTML = [...days].map(([d, items]) => `
      <section class="log-day">
        <h3 class="log-day-head"><span>${esc(dayName(d))}</span><span class="log-day-count">${items.length}건</span></h3>
        ${items.map(logRow).join('')}
      </section>`).join('');
  }

  function logRow(l) {
    const r = l.req || {};
    const t = TYPE[r.type] || { color: '#8E8E93' };
    const [label, tone] = ACTIONS[l.action] || [l.action, ''];
    const detail = l.action === 'revert' ? `${STATUS_SHORT[l.from] || ''} → 대기` : '';
    return `
      <div class="log">
        <time class="log-time" datetime="${esc(l.at)}" title="${esc(fmtFull(l.at))}">${hm(l.at)}</time>
        <span class="log-act"><span class="pill pill-${tone}">${label}</span>${detail ? `<small>${esc(detail)}</small>` : ''}</span>
        <span class="log-who"><span class="team-badge">${esc(r.team)}</span><span class="req-name">${esc(r.name)}</span></span>
        <span class="log-what"><span class="req-flow" style="--tc:${t.color}"><i class="dot"></i>${fromText(r)} &gt; <b>${esc(toText(r))}</b></span><small>${esc(datesLabel(r.dates || []))}</small></span>
        <span class="log-by${l.by ? '' : ' is-self'}">${icon(l.by ? 'shield' : 'people')}<span>${esc(logBy(l))}</span></span>
        <span class="log-note">${l.note ? esc(l.note) : ''}</span>
      </div>`;
  }

  function toggleSelect(id) {
    const a = state.admin;
    if (a.selected.has(id)) a.selected.delete(id);
    else a.selected.add(id);
    a.done = null;
    const row = $(`.req[data-id="${cssId(id)}"]`);
    if (row) {
      const on = a.selected.has(id);
      row.classList.toggle('is-sel', on);
      row.setAttribute('aria-checked', String(on));
      const cb = $('.cb', row);
      if (cb) cb.classList.toggle('on', on);
    }
    renderHead();
    renderPanel();
    renderSelbar();
  }

  function toggleAll() {
    const a = state.admin;
    const pend = visibleList().filter((r) => r.status === 'pending');
    const allOn = pend.length > 0 && pend.every((r) => a.selected.has(r.id));
    pend.forEach((r) => (allOn ? a.selected.delete(r.id) : a.selected.add(r.id)));
    a.done = null;
    renderList();
    renderPanel();
    renderSelbar();
  }

  const selectedReqs = () => state.admin.list.filter((r) => state.admin.selected.has(r.id) && r.status === 'pending');

  function summaryBlock(reqs) {
    return `<div class="summary" aria-label="승인 문구">${groupByDate(reqs).map((g) => `
      <div class="sum-day">
        <p class="sum-date">${md(g.date)}</p>
        ${g.items.map((r) => `<p class="sum-line"><i class="dot" style="--tc:${(TYPE[r.type] || {}).color}"></i>${esc(lineText(r))}</p>`).join('')}
      </div>`).join('')}</div>`;
  }

  function renderPanel() {
    const panel = $('#panel');
    if (!panel) return;
    const a = state.admin;
    const closeBtn = `<button type="button" class="panel-close" data-act="panel-close" aria-label="닫기">${icon('x')}</button>`;
    if (a.done) {
      const ok = a.done.kind === 'approved';
      panel.innerHTML = `
        <div class="panel-head"><h2>${ok ? '승인 완료' : '반려 완료'}</h2>${closeBtn}</div>
        <div class="panel-body">
          <p class="done-banner ${a.done.kind}">${icon(ok ? 'check' : 'x')}<span>${a.done.reqs.length}건을 ${ok ? '승인' : '반려'}했어요.</span></p>
          ${summaryBlock(a.done.reqs)}
        </div>
        <div class="panel-foot">
          <button type="button" class="btn btn-tinted btn-block" data-act="copy-summary">${icon('copy')}<span>문구 복사</span></button>
          <button type="button" class="btn btn-plain btn-block" data-act="done-clear"><span>확인</span></button>
        </div>`;
      return;
    }
    const sel = selectedReqs();
    if (!sel.length) {
      panel.innerHTML = `
        <div class="panel-head"><h2>승인 목록</h2>${closeBtn}</div>
        <div class="panel-empty">
          ${icon('checklist')}
          <p class="empty-title">선택한 신청이 없어요</p>
          <p>목록에서 승인할 신청을 체크하면 날짜별로 정리된 문구가 여기에 만들어져요.</p>
        </div>`;
      return;
    }
    panel.innerHTML = `
      <div class="panel-head">
        <h2>승인 목록<span class="count-badge">${sel.length}</span></h2>
        <div class="panel-tools"><button type="button" class="text-btn" data-act="sel-clear">선택 해제</button>${closeBtn}</div>
      </div>
      <div class="panel-body">${summaryBlock(sel)}</div>
      <div class="panel-foot">
        <button type="button" class="btn btn-primary btn-large btn-block" data-act="approve">${icon('check')}<span>관리자 승인</span></button>
        <div class="panel-foot-row">
          <button type="button" class="btn btn-tinted" data-act="copy-summary">${icon('copy')}<span>문구 복사</span></button>
          <button type="button" class="btn btn-danger" data-act="reject"><span>반려</span></button>
        </div>
      </div>`;
  }

  function renderSelbar() {
    const bar = $('#selbar');
    if (!bar) return;
    const a = state.admin;
    const n = selectedReqs().length;
    const show = (n > 0 || !!a.done) && !a.panelOpen && a.page === 'requests';
    bar.classList.toggle('is-done', !!a.done);
    if (a.done) {
      bar.innerHTML = `${icon('check')}<span>${a.done.reqs.length}건 ${a.done.kind === 'approved' ? '승인' : '반려'} 완료</span><b>문구 보기</b>`;
    } else {
      bar.innerHTML = `<span class="selbar-count">${n}</span><span>건 선택됨</span><b>승인 목록 보기</b>`;
    }
    bar.hidden = !show;
  }

  function openPanel(open) {
    const a = state.admin;
    a.panelOpen = open && isNarrow();
    const panel = $('#panel');
    if (!panel) return;
    panel.classList.toggle('is-open', a.panelOpen);
    $('#panel-backdrop').classList.toggle('is-open', a.panelOpen);
    document.body.classList.toggle('lock', a.panelOpen);
    renderSelbar();
    if (a.panelOpen) setTimeout(() => { const f = $('[data-act="approve"], [data-act="copy-summary"], .panel-close', panel); if (f) f.focus({ preventScroll: true }); }, 80);
  }

  async function onPanelClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = state.admin;
    switch (b.dataset.act) {
      case 'sel-clear':
        a.selected.clear();
        renderList();
        renderPanel();
        renderSelbar();
        if (isNarrow()) openPanel(false);
        break;
      case 'copy-summary': {
        const reqs = a.done ? a.done.reqs : selectedReqs();
        const ok = await copyText(summaryText(reqs));
        toast(ok ? '문구를 복사했어요. 메신저에 붙여 넣으세요.' : '복사하지 못했어요. 문구를 길게 눌러 직접 복사해 주세요.', ok ? 'success' : 'error');
        break;
      }
      case 'approve': approveSelected(); break;
      case 'reject': rejectSelected(); break;
      case 'done-clear':
        a.done = null;
        renderPanel();
        renderSelbar();
        if (isNarrow()) openPanel(false);
        break;
      case 'panel-close': openPanel(false); break;
      default: break;
    }
  }

  async function approveSelected() {
    const reqs = selectedReqs();
    if (!reqs.length) return;
    const ok = await confirmDialog({
      title: `${reqs.length}건을 승인할까요?`,
      message: '승인한 신청은 승인 완료로 바뀌고, 다른 관리자가 다시 승인할 수 없어요.',
      confirm: '승인',
    });
    if (!ok) return;
    await runProcess('approved', () => api.approve(reqs.map((r) => r.id)));
  }

  async function rejectSelected() {
    const reqs = selectedReqs();
    if (!reqs.length) return;
    const note = await confirmDialog({
      title: `${reqs.length}건을 반려할까요?`,
      message: '적어 둔 반려 사유는 사원이 신청 내역에서 볼 수 있어요.',
      confirm: '반려',
      destructive: true,
      input: '반려 사유 (선택)',
    });
    if (note === false) return;
    await runProcess('rejected', () => api.reject(reqs.map((r) => r.id), note));
  }

  async function runProcess(kind, fn) {
    const a = state.admin;
    const verb = kind === 'approved' ? '승인' : '반려';
    const btn = $(`#panel [data-act="${kind === 'approved' ? 'approve' : 'reject'}"]`);
    if (btn) setLoading(btn, true);
    try {
      const { done, skipped } = await fn();
      a.selected.clear();
      a.done = done.length ? { kind, reqs: done } : null;
      await loadRequests({ force: true, quiet: true });
      if (done.length && skipped.length) toast(`${done.length}건 ${verb} 완료. 이미 처리되거나 취소된 ${skipped.length}건은 뺐어요.`, 'success');
      else if (done.length) toast(`${done.length}건 ${verb} 완료`, 'success');
      else toast('선택한 신청은 이미 다른 관리자가 처리했거나 사원이 취소했어요.', 'error');
      if (done.length && isNarrow()) openPanel(true);
    } catch (ex) {
      if (btn && btn.isConnected) setLoading(btn, false);
      handleAdminError(ex);
    }
  }

  async function logout() {
    await api.logout();
    state.admin = freshAdmin();
    stopPolling();
    updateTabBadge();
    renderHistoryAccess();
    document.body.classList.remove('lock');
    renderLogin();
    toast('로그아웃했어요.', 'info');
  }

  function downloadCsv(head, rows, filename) {
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // 엑셀 수식으로 실행되지 않게
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv = `﻿${[head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`${rows.length}줄을 엑셀 파일로 내보냈어요.`, 'success');
  }

  function exportCsv() {
    if (state.admin.page === 'logs') { exportLogsCsv(); return; }
    const rs = visibleList();
    if (!rs.length) { toast('내보낼 신청이 없어요.', 'error'); return; }
    const head = ['날짜', '요일', '조', '성함', '변경 전', '변경 후', '세부 종류', '신청 사유', '상태', '처리한 관리자', '처리 일시', '신청 일시'];
    const rows = [];
    for (const r of rs) {
      for (const d of r.dates) {
        rows.push([d, WEEK[dow(d)], `${r.team}조`, r.name, fromText(r), toText(r),
          r.type === 'A' ? r.sub : (TYPE[r.type] || {}).desc, r.reason, STATUS[r.status],
          r.status === 'cancelled' ? '사원 본인' : adminLabel(r.processedBy, r.processedByName),
          fmtFull(r.processedAt || r.cancelledAt), fmtFull(r.createdAt)]);
      }
    }
    rows.sort((x, y) => x[0].localeCompare(y[0]) || x[2].localeCompare(y[2]) || x[3].localeCompare(y[3], 'ko'));
    const label = (FILTERS.find(([k]) => k === state.admin.filter) || [, '전체'])[1].replace(/\s/g, '');
    downloadCsv(head, rows, `근태변경_${label}_${todayStr()}.csv`);
  }

  function exportLogsCsv() {
    const ls = logVisible();
    if (!ls.length) { toast('내보낼 처리 기록이 없어요.', 'error'); return; }
    const head = ['처리 일시', '처리', '되돌리기 전', '조', '성함', '변경 내용', '날짜', '처리한 사람', '메모'];
    const rows = ls.map((l) => {
      const r = l.req || {};
      return [fmtFull(l.at), (ACTIONS[l.action] || [l.action])[0], l.from ? STATUS[l.from] : '',
        `${r.team}조`, r.name, `${fromText(r)} > ${toText(r)}`, (r.dates || []).join(', '), logBy(l), l.note || ''];
    });
    downloadCsv(head, rows, `근태변경_처리기록_${todayStr()}.csv`);
  }

  async function openAdminsSheet() {
    let admins;
    try { admins = await api.admins(); } catch (ex) { handleAdminError(ex); return; }
    const me = state.admin.me;
    const listHtml = () => admins.map((a) => `
      <div class="row">
        <span class="avatar" aria-hidden="true">${esc((a.nickname || a.id).slice(0, 1).toUpperCase())}</span>
        <span class="row-main">
          <span class="row-title">${esc(adminLabel(a.id, a.nickname))}${a.id === me ? '<span class="me-tag">나</span>' : ''}</span>
          <span class="row-sub">${a.createdBy === 'system' ? '기본 관리자' : `${esc(a.createdBy)} 님이 추가`}, ${esc(fmtFull(a.createdAt).slice(0, 10))}</span>
        </span>
        ${a.id !== me && admins.length > 1 ? `<button type="button" class="text-btn is-danger" data-del="${esc(a.id)}">삭제</button>` : ''}
      </div>`).join('');

    openSheet({
      title: '관리자 관리',
      body: `
        <form class="group" id="nick-form" novalidate autocomplete="off">
          <h3 class="group-title">내 닉네임</h3>
          <div class="list">
            <label class="row"><span class="row-label">닉네임</span><input class="row-input" name="nick" maxlength="${NICK_MAX}" placeholder="예: 베넷" value="${esc(state.admin.meName)}"></label>
          </div>
          <p class="group-foot">승인·반려하면 사원의 신청 내역에 <b>${esc(adminLabel(me, state.admin.meName || '닉네임'))}</b>처럼 보여요.</p>
          <button type="submit" class="btn btn-tinted btn-block"><span>닉네임 저장</span></button>
        </form>
        <section class="group">
          <h3 class="group-title">관리자 계정<span class="group-aside" id="adm-count">${admins.length}명</span></h3>
          <div class="list list-admins" id="admin-list">${listHtml()}</div>
        </section>
        <form class="group" id="add-admin-form" novalidate autocomplete="off">
          <h3 class="group-title">관리자 추가</h3>
          <div class="list">
            <label class="row"><span class="row-label">아이디</span><input class="row-input" name="nid" autocapitalize="off" spellcheck="false" placeholder="2~20자"></label>
            <label class="row"><span class="row-label">닉네임</span><input class="row-input" name="nnick" maxlength="${NICK_MAX}" placeholder="선택"></label>
            <label class="row"><span class="row-label">비밀번호</span><input class="row-input" name="npw" type="password" autocomplete="new-password" placeholder="4자 이상"></label>
          </div>
          <button type="submit" class="btn btn-primary btn-block"><span>관리자 추가</span></button>
        </form>
        <form class="group" id="pw-form" novalidate>
          <h3 class="group-title">내 비밀번호 바꾸기</h3>
          <div class="list">
            <label class="row"><span class="row-label">현재</span><input class="row-input" name="cur" type="password" autocomplete="current-password" placeholder="지금 비밀번호"></label>
            <label class="row"><span class="row-label">새 비밀번호</span><input class="row-input" name="next" type="password" autocomplete="new-password" placeholder="4자 이상"></label>
          </div>
          <button type="submit" class="btn btn-tinted btn-block"><span>비밀번호 바꾸기</span></button>
        </form>`,
      onMount(sheet) {
        const refresh = async () => {
          admins = await api.admins();
          $('#admin-list', sheet).innerHTML = listHtml();
          $('#adm-count', sheet).textContent = `${admins.length}명`;
        };
        sheet.addEventListener('click', async (e) => {
          const del = e.target.closest('[data-del]');
          if (!del) return;
          const id = del.dataset.del;
          const ok = await confirmDialog({ title: `${id} 관리자를 삭제할까요?`, message: '삭제하면 이 아이디로 더는 로그인할 수 없어요.', confirm: '삭제', destructive: true });
          if (!ok) return;
          try { await api.removeAdmin(id); await refresh(); toast(`${id} 관리자를 삭제했어요.`, 'success'); } catch (ex) { handleAdminError(ex); }
        });
        $('#add-admin-form', sheet).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const id = form.elements.nid.value.trim();
          const nick = cleanNick(form.elements.nnick.value);
          const pw = form.elements.npw.value;
          const err = validateAdmin(id, pw);
          if (err) { toast(err, 'error'); return; }
          try { await api.addAdmin(id, nick, pw); form.reset(); await refresh(); toast(`${adminLabel(id, nick)} 관리자를 추가했어요.`, 'success'); } catch (ex) { handleAdminError(ex); }
        });
        $('#nick-form', sheet).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const nick = cleanNick(form.elements.nick.value);
          if (nick.length > NICK_MAX) { toast(`닉네임은 ${NICK_MAX}자까지 정할 수 있어요.`, 'error'); return; }
          const btn = $('button[type="submit"]', form);
          setLoading(btn, true);
          try {
            const admin = await api.setNickname(nick);
            state.admin.meName = admin.nickname || '';
            form.elements.nick.value = state.admin.meName;
            $('.group-foot b', form).textContent = adminLabel(state.admin.me, state.admin.meName || '닉네임');
            renderMe();
            await refresh();
            state.admin.logSig = '';
            refreshAdmin({ force: true, quiet: true });
            toast(nick ? '닉네임을 저장했어요.' : '닉네임을 지웠어요.', 'success');
          } catch (ex) {
            handleAdminError(ex);
          } finally {
            if (btn.isConnected) setLoading(btn, false);
          }
        });
        $('#pw-form', sheet).addEventListener('submit', async (e) => {
          e.preventDefault();
          const form = e.target;
          const cur = form.elements.cur.value;
          const next = form.elements.next.value;
          if (!cur) { toast('지금 비밀번호를 입력해 주세요.', 'error'); return; }
          const err = validateAdmin(state.admin.me, next);
          if (err) { toast(err, 'error'); return; }
          try { await api.changePassword(cur, next); form.reset(); toast('비밀번호를 바꿨어요.', 'success'); } catch (ex) { handleAdminError(ex); }
        });
      },
    });
  }

  /* =============================================================
   * 시작
   * ============================================================= */
  function setupGlobal() {
    document.addEventListener('click', (e) => {
      const tab = e.target.closest('.tab');
      if (tab) {
        if (location.hash !== `#${tab.dataset.view}`) location.hash = tab.dataset.view;
        else show(tab.dataset.view);
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b || b.closest('#panel')) return;
      switch (b.dataset.act) {
        case 'pick-team': pickTeam(b.dataset.target); break;
        case 'mode-info': openModeInfo(); break;
        case 'clear-dates':
          state.form.dates.clear();
          state.cal.anchor = null;
          renderCalendar();
          renderChips();
          renderPreview();
          break;
        case 'success-done': closeSuccess('apply'); break;
        case 'success-history': closeSuccess('history'); break;
        case 'select-all': toggleAll(); break;
        case 'adm-refresh': refreshAdmin({ force: true }).then(() => toast('최신 내용을 불러왔어요.', 'info')); break;
        case 'adm-csv': exportCsv(); break;
        case 'adm-admins': openAdminsSheet(); break;
        case 'adm-logout': logout(); break;
        default: break;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.admin.panelOpen && !$('.sheet-root') && !$('.alert-root')) openPanel(false);
    });

    window.addEventListener('hashchange', route);
    window.addEventListener('scroll', onScroll, { passive: true });
    let rt = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(rt);
      rt = requestAnimationFrame(() => {
        moveLens(false);
        if (!isNarrow() && state.admin.panelOpen) openPanel(false);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.view === 'admin' && state.admin.me) refreshAdmin();
      if (!document.hidden && state.view === 'history') loadMine({ quiet: true });
    });
    window.addEventListener('storage', (e) => {
      if (api.mode === 'local' && e.key === LocalApi.KEY && state.admin.me) refreshAdmin();
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveLens(false));
  }

  async function boot() {
    api = await detectApi();
    try {
      await api.init();
    } catch {
      toast('이 브라우저에서는 저장 공간을 쓸 수 없어요. 서버 주소로 접속해 주세요.', 'error');
    }
    // 관리자 로그인이 살아 있으면 미리 알아 둠 (신청 내역의 이름 조회를 열지 정하려고)
    try {
      const me = await api.session();
      if (me) { state.admin.me = me.id; state.admin.meName = me.nickname || ''; }
    } catch { /* 로그인 안 된 상태로 시작 */ }
    renderMode();
    renderTeamValues();
    setupApply();
    setupHistory();
    setupGlobal();
    route();
    requestAnimationFrame(() => document.body.classList.add('ready'));
  }

  boot();
})();
