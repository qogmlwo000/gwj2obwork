'use strict';
/*
 * GWJ2 OB 근태변경 신청 서버
 * Node.js 기본 기능만 사용합니다 (따로 설치할 패키지 없음).
 *
 *   실행        : node server.js            → http://localhost:3000
 *   포트 변경   : set PORT=8080 && node server.js
 *   데이터 위치 : data/db.json  (이 파일을 복사해 두면 백업이 됩니다)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 관리자 로그인 유지 시간
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;

const TEAMS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const TYPES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'W']; // W = 휴근
const SUBS = ['연차', '오전반차', '오후반차'];
const MAX_DATES = 120;
const REASON_MAX = 300;
const NICK_MAX = 20;
const ADMIN_ID_RE = /^[A-Za-z0-9가-힣_.-]{2,20}$/;
const ACTIVE = new Set(['pending', 'approved']); // 중복 검사 대상 상태

/* 기본 관리자: 처음 실행할 때 비밀번호 0000으로 한꺼번에 등록 (로그인 후 각자 바꾸기)
   public/app.js의 DEFAULT_ADMINS와 같이 고쳐 주세요. */
const DEFAULT_ADMINS = [
  'caf', 'eugene', 'anton', 'giselle', 'justin', 'choie', 'van', 'aaron', 'garden', 'ralph',
  'woody', 'ford', 'leif', 'bennett', 'owen', 'wendy', 'lumi', 'leto', 'milo', 'seora',
  'benhur', 'jonny', 'steve', 'liam', 'jay', 'cloud', 'xenon', 'won', 'chris', 'stone',
  'jimi', 'sangyeong', 'david', 'pepsi', 'eric', 'jerry', 'ore', 'damian', 'sally',
];
const DEFAULT_ADMIN_PW = '0000';
const OLD_DEFAULT_PW = '0127'; // 예전 기본 비밀번호: 아직 그대로면 0000으로 맞춤
const SEED_VERSION = 2;

const nowIso = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const httpError = (status, message) => Object.assign(new Error(message), { status });
const log = (msg) => console.log(`[${new Date().toLocaleString('ko-KR')}] ${msg}`);

/* ---------------- 저장소 ---------------- */
let db = { requests: [], admins: [], logs: [] };

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(password), salt, 32).toString('hex') };
}

function passwordMatches(password, admin) {
  const a = Buffer.from(hashPassword(password, admin.salt).hash, 'hex');
  const b = Buffer.from(String(admin.hash), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (err) {
      console.error(`\n  ${DB_FILE} 파일을 읽을 수 없습니다: ${err.message}`);
      console.error('  파일을 고치거나 백업본으로 바꾼 뒤 다시 실행해 주세요.\n');
      process.exit(1);
    }
  }
  if (!Array.isArray(db.requests)) db.requests = [];
  if (!Array.isArray(db.admins)) db.admins = [];
  if (!Array.isArray(db.logs)) db.logs = [];
  seedAdmins();
  for (const a of db.admins) if (typeof a.nickname !== 'string') a.nickname = '';
  saveDb();
}

/** 기본 관리자 등록: 처음 실행했거나 목록이 바뀐 뒤 한 번만. 이미 있는 아이디는 건드리지 않음 */
function seedAdmins() {
  if (db.admins.length && (db.seedVersion || 0) >= SEED_VERSION) return;
  let added = 0;
  let reset = 0;
  for (const id of DEFAULT_ADMINS) {
    const a = findAdmin(id);
    if (!a) {
      db.admins.push({ id, nickname: '', ...hashPassword(DEFAULT_ADMIN_PW), createdAt: nowIso(), createdBy: 'system' });
      added += 1;
    } else if (passwordMatches(OLD_DEFAULT_PW, a)) {
      Object.assign(a, hashPassword(DEFAULT_ADMIN_PW));
      reset += 1;
    }
  }
  db.seedVersion = SEED_VERSION;
  if (added || reset) log(`기본 관리자 등록  추가 ${added}명, 비밀번호 0000으로 변경 ${reset}명`);
}

function saveDb() {
  const json = JSON.stringify(db, null, 2);
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, json, 'utf8');
  try {
    fs.renameSync(tmp, DB_FILE);
  } catch {
    fs.writeFileSync(DB_FILE, json, 'utf8');
    fs.rmSync(tmp, { force: true });
  }
}

/* ---------------- 입력 검사 ---------------- */
function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 2020 && y <= 2100 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function validateRequest(body) {
  const team = String(body.team || '').trim().toUpperCase();
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  const type = String(body.type || '');
  const sub = type === 'A' ? String(body.sub || '연차') : null;
  const reason = String(body.reason || '').trim();
  const dates = Array.isArray(body.dates) ? [...new Set(body.dates.map(String))].sort() : [];

  if (!TEAMS.includes(team)) return { error: '조를 선택해 주세요.' };
  if (name.length < 2 || name.length > 20) return { error: '성함을 2~20자로 입력해 주세요.' };
  if (!TYPES.includes(type)) return { error: '근태 종류를 선택해 주세요.' };
  if (type === 'A' && !SUBS.includes(sub)) return { error: '휴가A의 세부 종류를 선택해 주세요.' };
  if (dates.length === 0) return { error: '날짜를 하나 이상 선택해 주세요.' };
  if (dates.length > MAX_DATES) return { error: `날짜는 한 번에 ${MAX_DATES}일까지 선택할 수 있어요.` };
  if (!dates.every(isRealDate)) return { error: '날짜 형식이 올바르지 않아요.' };
  if (reason.length < 2) return { error: '신청 사유를 2자 이상 적어 주세요.' };
  if (reason.length > REASON_MAX) return { error: `신청 사유는 ${REASON_MAX}자까지 적을 수 있어요.` };
  return { value: { team, name, type, sub, dates, reason } };
}

function adminInputError(id, password) {
  if (!ADMIN_ID_RE.test(id)) return '아이디는 2~20자의 한글, 영문, 숫자로 만들어 주세요.';
  if (password.length < 4 || password.length > 64) return '비밀번호는 4자 이상으로 정해 주세요.';
  return null;
}

const cleanNickname = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ');
const nicknameError = (n) => (n.length > NICK_MAX ? `닉네임은 ${NICK_MAX}자까지 정할 수 있어요.` : null);

const publicAdmin = (a) => ({ id: a.id, nickname: a.nickname || '', createdAt: a.createdAt, createdBy: a.createdBy });
const findAdmin = (id) => db.admins.find((a) => a.id.toLowerCase() === String(id || '').trim().toLowerCase());

/** 관리자 닉네임: 계정이 남아 있으면 지금 닉네임, 삭제됐으면 처리 당시 닉네임 */
function adminName(id, fallback) {
  if (!id) return fallback || '';
  const a = db.admins.find((x) => x.id === id);
  return a ? a.nickname || '' : fallback || '';
}

/* ---------------- 처리 기록 ---------------- */
function addLog(action, r, actor, note = '', from = null) {
  db.logs.push({
    id: crypto.randomUUID(),
    at: nowIso(),
    action, // approve | reject | revert | cancel
    from, // 되돌리기 전 상태 (approved | rejected)
    by: actor.id || null, // 관리자 아이디 (사원 본인이면 null)
    byName: actor.name || '',
    requestId: r.id,
    req: { team: r.team, name: r.name, type: r.type, sub: r.sub, dates: r.dates },
    note: String(note || '').trim().slice(0, 200),
  });
}

function historyMap() {
  const m = new Map();
  for (const l of db.logs) {
    if (!m.has(l.requestId)) m.set(l.requestId, []);
    m.get(l.requestId).push(l);
  }
  return m;
}

const publicLog = (l) => ({ ...l, byName: l.by ? adminName(l.by, l.byName) : l.byName });

/** 화면으로 내보낼 신청 (취소 키는 빼고, 처리자 닉네임과 처리 이력을 붙임) */
function publicRequest(r, hist) {
  const { cancelHash, ...rest } = r;
  return {
    ...rest,
    processedByName: r.processedBy ? adminName(r.processedBy, r.processedByName) : '',
    history: (hist.get(r.id) || []).map((l) => ({
      action: l.action, from: l.from, at: l.at, by: l.by, byName: l.by ? adminName(l.by, l.byName) : l.byName, note: l.note,
    })),
  };
}

/** 같은 사원(조+성함)이 같은 날짜에 이미 대기·승인된 신청이 있는지 */
function findConflicts(p) {
  const want = new Set(p.dates);
  const out = [];
  for (const r of db.requests) {
    if (r.team !== p.team || r.name !== p.name || !ACTIVE.has(r.status)) continue;
    for (const d of r.dates) if (want.has(d)) out.push({ date: d, status: r.status, type: r.type, sub: r.sub, requestId: r.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------------- 관리자 세션 ---------------- */
const sessions = new Map(); // token → { adminId, exp }
const loginFails = new Map(); // ip → { count, first }

function createSession(adminId) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { adminId, exp: Date.now() + SESSION_TTL_MS });
  return token;
}

function authenticate(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (!m) return null;
  const s = sessions.get(m[1]);
  if (!s || s.exp < Date.now()) {
    sessions.delete(m[1]);
    return null;
  }
  const admin = db.admins.find((a) => a.id === s.adminId);
  if (!admin) {
    sessions.delete(m[1]);
    return null;
  }
  s.exp = Date.now() + SESSION_TTL_MS;
  return { admin, token: m[1] };
}

function tooManyFails(ip) {
  const f = loginFails.get(ip);
  if (!f) return false;
  if (Date.now() - f.first > LOGIN_WINDOW_MS) {
    loginFails.delete(ip);
    return false;
  }
  return f.count >= LOGIN_MAX_FAILS;
}

function noteFail(ip) {
  const f = loginFails.get(ip);
  if (!f || Date.now() - f.first > LOGIN_WINDOW_MS) loginFails.set(ip, { count: 1, first: Date.now() });
  else f.count += 1;
}

/* ---------------- 승인 / 반려 ---------------- */
function processRequests(ids, status, admin, note) {
  const at = nowIso();
  const actor = { id: admin.id, name: admin.nickname || '' };
  const done = [];
  const skipped = [];
  for (const id of new Set(ids)) {
    const r = db.requests.find((x) => x.id === id);
    if (!r) {
      skipped.push({ id, status: 'missing' });
      continue;
    }
    if (r.status !== 'pending') {
      // 이미 다른 관리자가 처리했거나 사원이 취소한 건은 다시 처리하지 않음
      skipped.push({ id, status: r.status, by: r.processedBy });
      continue;
    }
    r.status = status;
    r.processedBy = admin.id;
    r.processedByName = actor.name;
    r.processedAt = at;
    r.note = status === 'rejected' ? String(note || '').trim().slice(0, 200) : '';
    addLog(status === 'approved' ? 'approve' : 'reject', r, actor, r.note);
    done.push(r);
  }
  if (done.length) saveDb();
  const hist = historyMap();
  return { done: done.map((r) => publicRequest(r, hist)), skipped };
}

function revertRequests(ids, admin, note) {
  const actor = { id: admin.id, name: admin.nickname || '' };
  const done = [];
  const skipped = [];
  for (const id of new Set(ids)) {
    const r = db.requests.find((x) => x.id === id);
    if (!r || (r.status !== 'approved' && r.status !== 'rejected')) {
      skipped.push({ id, status: r ? r.status : 'missing' });
      continue;
    }
    const from = r.status;
    r.status = 'pending';
    r.processedBy = null;
    r.processedByName = '';
    r.processedAt = null;
    r.note = '';
    addLog('revert', r, actor, note, from);
    done.push(r);
  }
  if (done.length) saveDb();
  const hist = historyMap();
  return { done: done.map((r) => publicRequest(r, hist)), skipped };
}

/* ---------------- HTTP ---------------- */
function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 100 * 1024) {
        reject(httpError(413, '보낸 내용이 너무 길어요.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(httpError(400, '요청 형식이 올바르지 않아요.'));
      }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, pathname) {
  const method = req.method;

  if (method === 'GET' && pathname === '/api/health') {
    return send(res, 200, { ok: true, mode: 'server' });
  }

  // 사원: 근태변경 신청
  if (method === 'POST' && pathname === '/api/requests') {
    const body = await readJson(req);
    const v = validateRequest(body);
    if (v.error) throw httpError(400, v.error);
    const conflicts = findConflicts(v.value);
    if (conflicts.length && body.allowDuplicate !== true) {
      // 이름만으로 남의 근태 종류를 알아낼 수 없도록 날짜와 상태만 알려 줌
      const dates = conflicts.map(({ date, status }) => ({ date, status }));
      return send(res, 409, { error: '이미 신청한 날짜가 있어요.', code: 'duplicate', conflicts: dates });
    }
    const cancelKey = crypto.randomBytes(18).toString('hex'); // 신청한 기기만 취소할 수 있도록
    const request = {
      id: crypto.randomUUID(),
      ...v.value,
      status: 'pending',
      createdAt: nowIso(),
      processedBy: null,
      processedByName: '',
      processedAt: null,
      note: '',
      cancelHash: sha256(cancelKey),
    };
    db.requests.push(request);
    saveDb();
    log(`신청 접수  ${request.team}조 ${request.name}  ${request.type}${request.sub ? `(${request.sub})` : ''}  ${request.dates.join(', ')}${conflicts.length ? '  (중복 날짜 포함)' : ''}`);
    return send(res, 201, { request: publicRequest(request, new Map()), cancelKey });
  }

  // 사원: 승인 전 신청 취소
  if (method === 'POST' && pathname === '/api/requests/cancel') {
    const body = await readJson(req);
    const r = db.requests.find((x) => x.id === String(body.id || ''));
    if (!r) throw httpError(404, '신청을 찾을 수 없어요.');
    if (!r.cancelHash || typeof body.key !== 'string' || sha256(body.key) !== r.cancelHash) {
      throw httpError(403, '이 기기에서 신청한 건만 취소할 수 있어요. 관리자에게 말씀해 주세요.');
    }
    if (r.status === 'cancelled') throw httpError(409, '이미 취소된 신청이에요.');
    if (r.status !== 'pending') throw httpError(409, '이미 처리된 신청은 취소할 수 없어요. 관리자에게 문의해 주세요.');
    r.status = 'cancelled';
    r.cancelledAt = nowIso();
    addLog('cancel', r, { id: null, name: `${r.team}조 ${r.name}` });
    saveDb();
    log(`신청 취소  ${r.team}조 ${r.name}  ${r.dates.join(', ')}`);
    return send(res, 200, { request: publicRequest(r, historyMap()) });
  }

  // 사원: 이 기기에서 보낸 신청 (신청할 때 받은 키를 가진 건만 돌려줌)
  if (method === 'POST' && pathname === '/api/requests/mine') {
    const body = await readJson(req);
    const items = Array.isArray(body.items) ? body.items.slice(0, 400) : [];
    const want = new Map();
    for (const it of items) {
      if (it && typeof it.id === 'string' && typeof it.key === 'string') want.set(it.id, sha256(it.key));
    }
    const requests = db.requests
      .filter((r) => r.cancelHash && want.get(r.id) === r.cancelHash)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const hist = historyMap();
    return send(res, 200, { requests: requests.map((r) => publicRequest(r, hist)) });
  }

  // 관리자 로그인
  if (method === 'POST' && pathname === '/api/admin/login') {
    const ip = req.socket.remoteAddress || '';
    if (tooManyFails(ip)) throw httpError(429, '로그인 시도가 너무 많아요. 10분 뒤에 다시 시도해 주세요.');
    const body = await readJson(req);
    const admin = findAdmin(body.id);
    if (!admin || !passwordMatches(body.password ?? '', admin)) {
      noteFail(ip);
      throw httpError(401, '아이디 또는 비밀번호가 맞지 않아요.');
    }
    loginFails.delete(ip);
    log(`관리자 로그인  ${admin.id}`);
    return send(res, 200, { token: createSession(admin.id), admin: publicAdmin(admin) });
  }

  if (!pathname.startsWith('/api/admin/')) throw httpError(404, '없는 주소예요.');

  // ---- 여기부터 관리자 로그인 필요 ----
  const auth = authenticate(req);
  if (!auth) throw httpError(401, '로그인이 필요해요.');
  const me = auth.admin;

  if (method === 'GET' && pathname === '/api/admin/me') {
    return send(res, 200, { admin: publicAdmin(me) });
  }

  if (method === 'POST' && pathname === '/api/admin/logout') {
    sessions.delete(auth.token);
    return send(res, 200, { ok: true });
  }

  // 관리자: 조·성함으로 신청 내역 조회
  if (method === 'POST' && pathname === '/api/admin/lookup') {
    const body = await readJson(req);
    const team = String(body.team || '').trim().toUpperCase();
    const name = String(body.name || '').trim().replace(/\s+/g, ' ');
    if (!TEAMS.includes(team) || name.length < 2) throw httpError(400, '조와 성함을 확인해 주세요.');
    const requests = db.requests
      .filter((r) => r.team === team && r.name === name)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const hist = historyMap();
    return send(res, 200, { requests: requests.map((r) => publicRequest(r, hist)) });
  }

  if (method === 'GET' && pathname === '/api/admin/requests') {
    const hist = historyMap();
    return send(res, 200, { requests: db.requests.map((r) => publicRequest(r, hist)) });
  }

  if (method === 'POST' && (pathname === '/api/admin/approve' || pathname === '/api/admin/reject')) {
    const body = await readJson(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
    if (!ids.length) throw httpError(400, '처리할 신청을 선택해 주세요.');
    const status = pathname.endsWith('/approve') ? 'approved' : 'rejected';
    const result = processRequests(ids, status, me, body.note);
    if (result.done.length) {
      log(`${status === 'approved' ? '승인' : '반려'}  ${result.done.length}건  by ${me.id}${result.skipped.length ? `  (이미 처리됨 ${result.skipped.length}건 제외)` : ''}`);
    }
    return send(res, 200, result);
  }

  // 승인·반려를 대기로 되돌리기 (기록은 남음)
  if (method === 'POST' && pathname === '/api/admin/revert') {
    const body = await readJson(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
    if (!ids.length) throw httpError(400, '되돌릴 신청을 선택해 주세요.');
    const result = revertRequests(ids, me, body.note);
    if (result.done.length) log(`되돌리기  ${result.done.length}건  by ${me.id}`);
    return send(res, 200, result);
  }

  // 처리 기록 (최근 3000건, 최신순)
  if (method === 'GET' && pathname === '/api/admin/logs') {
    return send(res, 200, { logs: db.logs.slice(-3000).reverse().map(publicLog) });
  }

  // 내 닉네임 바꾸기
  if (method === 'POST' && pathname === '/api/admin/profile') {
    const body = await readJson(req);
    const nickname = cleanNickname(body.nickname);
    const err = nicknameError(nickname);
    if (err) throw httpError(400, err);
    me.nickname = nickname;
    saveDb();
    log(`닉네임 변경  ${me.id} → ${nickname || '(없음)'}`);
    return send(res, 200, { admin: publicAdmin(me) });
  }

  if (method === 'GET' && pathname === '/api/admin/admins') {
    return send(res, 200, { admins: db.admins.map(publicAdmin) });
  }

  if (method === 'POST' && pathname === '/api/admin/admins') {
    const body = await readJson(req);
    const id = String(body.id || '').trim();
    const password = String(body.password ?? '');
    const nickname = cleanNickname(body.nickname);
    const err = adminInputError(id, password) || nicknameError(nickname);
    if (err) throw httpError(400, err);
    if (findAdmin(id)) throw httpError(409, '이미 있는 아이디예요.');
    const admin = { id, nickname, ...hashPassword(password), createdAt: nowIso(), createdBy: me.id };
    db.admins.push(admin);
    saveDb();
    log(`관리자 추가  ${id}  by ${me.id}`);
    return send(res, 201, { admin: publicAdmin(admin) });
  }

  if (method === 'DELETE' && pathname.startsWith('/api/admin/admins/')) {
    const id = decodeURIComponent(pathname.slice('/api/admin/admins/'.length));
    if (id === me.id) throw httpError(400, '지금 로그인한 계정은 삭제할 수 없어요.');
    if (!db.admins.some((a) => a.id === id)) throw httpError(404, '없는 관리자예요.');
    if (db.admins.length <= 1) throw httpError(400, '관리자는 최소 1명 있어야 해요.');
    db.admins = db.admins.filter((a) => a.id !== id);
    saveDb();
    for (const [token, s] of sessions) if (s.adminId === id) sessions.delete(token);
    log(`관리자 삭제  ${id}  by ${me.id}`);
    return send(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/password') {
    const body = await readJson(req);
    if (!passwordMatches(body.current ?? '', me)) throw httpError(400, '현재 비밀번호가 맞지 않아요.');
    const next = String(body.next ?? '');
    const err = adminInputError(me.id, next);
    if (err) throw httpError(400, err);
    Object.assign(me, hashPassword(next));
    saveDb();
    log(`비밀번호 변경  ${me.id}`);
    return send(res, 200, { ok: true });
  }

  throw httpError(404, '없는 주소예요.');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.stat(file, (err, st) => {
    let target = file;
    if (err || !st.isFile()) {
      if (path.extname(rel)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      target = path.join(PUBLIC_DIR, 'index.html');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).on('error', () => res.end()).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    res.writeHead(400);
    return res.end();
  }
  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, url.pathname);
    } catch (err) {
      const status = err.status || (err instanceof URIError ? 400 : 500);
      if (status >= 500) console.error(err);
      if (!res.headersSent) {
        send(res, status, { error: status >= 500 ? '서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' : err.message });
      }
    }
    return;
  }
  serveStatic(req, res, url.pathname);
});

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((n) => n && (n.family === 'IPv4' || n.family === 4) && !n.internal)
    .map((n) => n.address);
}

loadDb();

setInterval(() => {
  const now = Date.now();
  for (const [token, s] of sessions) if (s.exp < now) sessions.delete(token);
}, 60 * 60 * 1000).unref();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  ${PORT}번 포트를 이미 다른 프로그램이 쓰고 있습니다.`);
    console.error('  이미 서버 창이 열려 있는지 확인하거나, PORT 값을 바꿔 실행해 주세요.\n');
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('\n  GWJ2 OB 근태변경 신청 서버가 켜졌습니다.\n');
  console.log(`  이 PC에서        http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  같은 와이파이에서 http://${ip}:${PORT}`);
  console.log(`  관리자 화면      http://localhost:${PORT}/#admin`);
  console.log(`\n  데이터 파일      ${DB_FILE}`);
  console.log('  끄려면 이 창에서 Ctrl + C\n');
});
