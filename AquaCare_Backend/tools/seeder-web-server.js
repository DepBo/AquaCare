const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const cors = require('cors');

const seeder = require('./test-user-seeder');
const formTool = require('./test-form-responses');
const historyTool = require('./build-seeded-users-html');

const PORT = Number.parseInt(process.env.SEEDER_PORT || '4190', 10);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const HTML_APP_FILE = path.join(ROOT_DIR, 'AquaCare-Test-User-Seeder.html');
const JOURNAL_FILE = path.join(formTool.DIR, 'submission-history.json');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

let activeJob = null;

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function getFormAvailability() {
  const raw = readJsonSafe(seeder.LOG_FILE, []);
  const unique = new Map();
  for (const a of raw) {
    if (['completed', 'registered_only'].includes(a.status) && a.email && a.fullName) {
      unique.set(String(a.email).trim().toLowerCase(), {
        ...a,
        email: String(a.email).trim().toLowerCase(),
      });
    }
  }
  const history = readJsonSafe(JOURNAL_FILE, []);
  const used = new Set(
    history.filter(h => h.form === formTool.FORM).map(h => String(h.email || '').trim().toLowerCase())
  );
  const available = [...unique.values()].filter(a => !used.has(a.email));
  return { totalEligible: unique.size, usedCount: used.size, available, history };
}

function listDraftBatches() {
  if (!fs.existsSync(formTool.DIR)) return [];
  const history = readJsonSafe(JOURNAL_FILE, []);
  const submittedBatches = new Set(
    history.filter(h => h.status === 'submitted').map(h => h.batch)
  );
  const files = fs.readdirSync(formTool.DIR)
    .filter(n => n.endsWith('.json') && n !== 'submission-history.json')
    .sort()
    .reverse();

  const batches = [];
  for (const file of files) {
    const batchId = file.slice(0, -5);
    const data = readJsonSafe(path.join(formTool.DIR, file), null);
    if (!data || !Array.isArray(data.responses)) continue;
    batches.push({
      batch: batchId,
      count: data.responses.length,
      submitted: submittedBatches.has(batchId),
      form: data.form || formTool.FORM,
    });
  }
  return batches.slice(0, 20);
}

function startNdjson(res) {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  return payload => {
    res.write(`${JSON.stringify(payload)}\n`);
  };
}

app.get('/', (_req, res) => {
  if (!fs.existsSync(HTML_APP_FILE)) {
    return res.status(404).send('Chưa tìm thấy file AquaCare-Test-User-Seeder.html');
  }
  return res.sendFile(HTML_APP_FILE);
});

app.get('/history.html', (_req, res) => {
  if (!fs.existsSync(historyTool.OUTPUT_HTML_FILE)) {
    historyTool.buildSeededUsersHtml();
  }
  return res.sendFile(historyTool.OUTPUT_HTML_FILE);
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    port: PORT,
    busy: Boolean(activeJob),
    activeJobName: activeJob?.name || null,
    defaults: {
      prodApi: seeder.DEFAULT_API_PROD,
      localApi: seeder.DEFAULT_API_LOCAL,
      phonePrefix: seeder.PHONE_PREFIX,
    },
  });
});

app.get('/api/state', async (_req, res) => {
  const seeded = seeder.loadSeededAccounts();
  const formAvail = getFormAvailability();
  const dataset = historyTool.loadDataset();
  let db = null;
  let dbError = null;

  try {
    const state = await seeder.fetchDbState();
    db = {
      maxPhoneSeq: state.maxPhoneSeq,
      nextPhoneSeq: state.nextPhoneSeq,
      nextPhoneFormatted: `${seeder.PHONE_PREFIX}${String(state.nextPhoneSeq).padStart(3, '0')}`,
      maxPhoneFormatted: state.maxPhoneSeq
        ? `${seeder.PHONE_PREFIX}${String(state.maxPhoneSeq).padStart(3, '0')}`
        : null,
      demoStockCount: state.demoStockCount,
      speciesCount: state.species.length,
      existingUsersCount: state.existingEmails.size,
    };
  } catch (err) {
    dbError = err.message;
  }

  res.json({
    ok: true,
    phonePrefix: seeder.PHONE_PREFIX,
    defaults: {
      prodApi: seeder.DEFAULT_API_PROD,
      localApi: seeder.DEFAULT_API_LOCAL,
    },
    db,
    dbError,
    counts: {
      seededAccounts: seeded.length,
      totalHistoryRecords: dataset.records.length,
      submittedForms: dataset.records.filter(r => r.formStatus === 'submitted').length,
      draftForms: dataset.records.filter(r => r.formStatus === 'draft' || r.formStatus === 'unknown').length,
      availableForForm: formAvail.available.length,
    },
  });
});

app.post('/api/jobs/stop', (_req, res) => {
  if (!activeJob) {
    return res.json({ ok: true, stopped: false, message: 'Không có tiến trình nào đang chạy.' });
  }
  activeJob.stopRequested = true;
  return res.json({ ok: true, stopped: true, message: 'Đã gửi yêu cầu dừng sau tài khoản hiện tại.' });
});

app.post('/api/seed/preview', async (req, res) => {
  try {
    const count = Number.parseInt(req.body?.count, 10);
    const fullFlow = req.body?.fullFlow !== false;
    const password = String(req.body?.password || '').trim() || 'Aquacare@123';

    if (!Number.isInteger(count) || count < 1 || count > 100) {
      return res.status(400).json({ error: 'Số lượng tài khoản phải từ 1 đến 100.' });
    }

    const state = await seeder.fetchDbState();
    const rawSeq = req.body?.startSeq;
    const startSeq = (rawSeq === undefined || rawSeq === null || String(rawSeq).trim() === '')
      ? state.nextPhoneSeq
      : Number.parseInt(rawSeq, 10);

    if (!Number.isInteger(startSeq) || startSeq < 0 || startSeq > 999) {
      return res.status(400).json({ error: 'Số đuôi SĐT phải nằm trong khoảng 0 đến 999.' });
    }

    let warning = null;
    let finalCount = count;
    if (fullFlow && count > state.demoStockCount) {
      warning = `Kho chỉ còn ${state.demoStockCount} mã V3 Demo. Danh sách đã tự động giới hạn theo tồn kho.`;
      finalCount = state.demoStockCount;
    }

    if (finalCount < 1) {
      return res.status(400).json({
        error: 'Kho không còn mã V3 Demo nào để chạy luồng đầy đủ. Hãy tắt chế độ mua V3 Demo hoặc bổ sung mã.',
      });
    }

    const accounts = seeder.generateAccounts(
      finalCount,
      startSeq,
      password,
      state.existingEmails,
      state.existingPhones
    );

    return res.json({
      ok: true,
      warning,
      demoStockCount: state.demoStockCount,
      nextPhoneSeq: state.nextPhoneSeq,
      accounts,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/seed/run', async (req, res) => {
  if (activeJob) {
    return res.status(409).json({ error: `Đang có tiến trình "${activeJob.name}" chạy. Hãy chờ hoàn tất hoặc bấm dừng.` });
  }

  const accounts = Array.isArray(req.body?.accounts) ? req.body.accounts : [];
  const apiUrl = String(req.body?.apiUrl || seeder.DEFAULT_API_PROD).trim().replace(/\/+$/, '');
  const fullFlow = req.body?.fullFlow !== false;

  if (!accounts.length) {
    return res.status(400).json({ error: 'Danh sách tài khoản trống. Hãy tạo danh sách xem trước trước khi chạy.' });
  }

  const send = startNdjson(res);
  const job = { name: 'Tạo tài khoản thử nghiệm', stopRequested: false };
  activeJob = job;

  try {
    const state = await seeder.fetchDbState();
    send({ type: 'start', total: accounts.length, apiUrl, fullFlow });

    const results = [];
    let successCount = 0;

    for (let i = 0; i < accounts.length; i += 1) {
      if (job.stopRequested) {
        send({ type: 'stopped', processed: i, total: accounts.length });
        break;
      }

      const acc = accounts[i];
      send({ type: 'item_start', index: i, total: accounts.length, account: acc });

      try {
        const record = await seeder.runSingleAccount(acc, {
          apiUrl,
          fullFlow,
          species: state.species,
        });
        results.push(record);
        successCount += 1;
        send({ type: 'item_done', index: i, total: accounts.length, record });
      } catch (err) {
        const failed = {
          ...acc,
          status: 'failed',
          error: err.message,
          createdAt: new Date().toISOString(),
        };
        results.push(failed);
        send({ type: 'item_error', index: i, total: accounts.length, record: failed, error: err.message });
      }

      if (i < accounts.length - 1 && !job.stopRequested) {
        await seeder.sleep(800);
      }
    }

    if (results.length > 0) {
      seeder.appendLog(results);
    }

    send({
      type: 'complete',
      total: accounts.length,
      processed: results.length,
      successCount,
      failedCount: results.length - successCount,
      stopped: job.stopRequested,
    });
  } catch (err) {
    send({ type: 'fatal', error: err.message });
  } finally {
    activeJob = null;
    res.end();
  }
});

app.get('/api/replay/accounts', (_req, res) => {
  const accounts = seeder.loadSeededAccounts();
  res.json({ ok: true, accounts });
});

app.post('/api/replay/run', async (req, res) => {
  if (activeJob) {
    return res.status(409).json({ error: `Đang có tiến trình "${activeJob.name}" chạy.` });
  }

  const seeded = seeder.loadSeededAccounts();
  const requestedEmails = Array.isArray(req.body?.emails)
    ? new Set(req.body.emails.map(e => String(e).trim().toLowerCase()))
    : null;
  const limit = Number.parseInt(req.body?.limit, 10);
  const apiUrl = String(req.body?.apiUrl || seeder.DEFAULT_API_PROD).trim().replace(/\/+$/, '');

  let targets = seeded;
  if (requestedEmails && requestedEmails.size > 0) {
    targets = seeded.filter(a => requestedEmails.has(String(a.email || '').trim().toLowerCase()));
  } else if (Number.isInteger(limit) && limit > 0) {
    targets = seeded.slice(0, Math.min(limit, seeded.length));
  }

  if (!targets.length) {
    return res.status(400).json({ error: 'Không có tài khoản nào được chọn để bật/tắt thiết bị.' });
  }

  const send = startNdjson(res);
  const job = { name: 'Bật/tắt thiết bị hàng loạt', stopRequested: false };
  activeJob = job;

  try {
    send({ type: 'start', total: targets.length, apiUrl });
    let okCount = 0;
    let processed = 0;

    for (let i = 0; i < targets.length; i += 1) {
      if (job.stopRequested) {
        send({ type: 'stopped', processed: i, total: targets.length });
        break;
      }

      const acc = targets[i];
      processed += 1;
      send({ type: 'item_start', index: i, total: targets.length, email: acc.email, fullName: acc.fullName, tankId: acc.tankId });

      try {
        const result = await seeder.runRelayReplayForAccount(acc, { apiUrl });
        okCount += 1;
        send({ type: 'item_done', index: i, total: targets.length, email: acc.email, fullName: acc.fullName, result });
      } catch (err) {
        send({ type: 'item_error', index: i, total: targets.length, email: acc.email, fullName: acc.fullName, error: err.message });
      }

      if (i < targets.length - 1 && !job.stopRequested) {
        await seeder.sleep(600);
      }
    }

    send({
      type: 'complete',
      total: targets.length,
      processed,
      okCount,
      failedCount: processed - okCount,
      stopped: job.stopRequested,
    });
  } catch (err) {
    send({ type: 'fatal', error: err.message });
  } finally {
    activeJob = null;
    res.end();
  }
});

async function getAllManualUsers() {
  const history = readJsonSafe(JOURNAL_FILE, []);
  const submittedEmails = new Set(
    history.filter(h => h.form === formTool.FORM && h.status === 'submitted').map(h => String(h.email || '').trim().toLowerCase())
  );
  const byEmail = new Map();

  // 1. Seeded log accounts
  const rawSeeded = readJsonSafe(seeder.LOG_FILE, []);
  for (const a of rawSeeded) {
    const email = String(a?.email || '').trim().toLowerCase();
    if (!email) continue;
    byEmail.set(email, {
      fullName: a.fullName || '',
      email,
      phone: a.phone || '',
      tankId: a.tankId ?? null,
      source: 'seeded',
      formSubmitted: submittedEmails.has(email),
    });
  }

  // 2. All users from Supabase users table
  try {
    const supabase = require('../config/demo-supabase');
    const { data: dbUsers } = await supabase.from('users').select('id, full_name, email, phone, role');
    for (const u of dbUsers || []) {
      const email = String(u?.email || '').trim().toLowerCase();
      if (!email) continue;
      const existing = byEmail.get(email);
      byEmail.set(email, {
        fullName: u.full_name || existing?.fullName || email.split('@')[0],
        email,
        phone: u.phone || existing?.phone || '',
        tankId: existing?.tankId ?? null,
        role: u.role || 'user',
        source: existing ? 'both' : 'db',
        formSubmitted: submittedEmails.has(email),
      });
    }
  } catch {
    // Fallback to seeded log if DB is temporarily unreachable
  }

  return [...byEmail.values()].sort((a, b) => {
    if (a.formSubmitted !== b.formSubmitted) return a.formSubmitted ? 1 : -1;
    return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'vi');
  });
}

app.get('/api/form/available', async (_req, res) => {
  const { totalEligible, usedCount, available } = getFormAvailability();
  const allUsers = await getAllManualUsers();
  res.json({
    ok: true,
    formUrl: formTool.FORM,
    fields: formTool.FIELDS,
    actions: formTool.ACTIONS,
    totalEligible,
    usedCount,
    availableCount: available.length,
    available,
    allUsers,
    batches: listDraftBatches(),
  });
});

app.get('/api/form/batch/:batchId', (req, res) => {
  const batchId = path.basename(String(req.params.batchId || ''));
  const jsonFile = path.join(formTool.DIR, `${batchId}.json`);
  if (!fs.existsSync(jsonFile)) {
    return res.status(404).json({ error: 'Không tìm thấy lô khảo sát này.' });
  }
  const data = readJsonSafe(jsonFile, null);
  if (!data || !Array.isArray(data.responses)) {
    return res.status(400).json({ error: 'File lô khảo sát bị hỏng hoặc sai định dạng.' });
  }
  const history = readJsonSafe(JOURNAL_FILE, []);
  const statusByEmail = new Map();
  for (const h of history) {
    if (h.batch === batchId) {
      statusByEmail.set(String(h.email || '').trim().toLowerCase(), h.status);
    }
  }
  const rows = data.responses.map(r => ({
    ...r,
    _submitStatus: statusByEmail.get(String(r.email || '').trim().toLowerCase()) || 'draft',
    _prefillUrl: `${formTool.FORM}/viewform?usp=pp_url&${formTool.params(r)}`,
  }));
  return res.json({ ok: true, batch: batchId, rows });
});

app.post('/api/form/generate', (req, res) => {
  try {
    const count = Number.parseInt(req.body?.count, 10);
    const { available } = getFormAvailability();
    if (!Number.isInteger(count) || count < 1 || count > available.length) {
      return res.status(400).json({
        error: available.length
          ? `Số lượng phải từ 1 đến ${available.length} tài khoản chưa gửi.`
          : 'Không còn tài khoản nào chưa gửi khảo sát.',
      });
    }

    fs.mkdirSync(formTool.DIR, { recursive: true });
    const accounts = available.slice(0, count);
    const rows = formTool.generate(accounts, formTool.savedTexts());
    const batch = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const jsonFile = path.join(formTool.DIR, `${batch}.json`);
    const htmlFile = path.join(formTool.DIR, `${batch}.html`);

    fs.writeFileSync(
      jsonFile,
      JSON.stringify({ syntheticTestData: true, form: formTool.FORM, responses: rows }, null, 2),
      'utf8'
    );
    formTool.preview(rows, htmlFile);
    try { historyTool.buildSeededUsersHtml(); } catch {}

    const enriched = rows.map(r => ({
      ...r,
      _submitStatus: 'draft',
      _prefillUrl: `${formTool.FORM}/viewform?usp=pp_url&${formTool.params(r)}`,
    }));

    return res.json({ ok: true, batch, rows: enriched, batches: listDraftBatches() });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/form/save', (req, res) => {
  try {
    const batch = path.basename(String(req.body?.batch || ''));
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
    if (!batch || !rows) {
      return res.status(400).json({ error: 'Thiếu mã lô hoặc danh sách câu trả lời.' });
    }
    const jsonFile = path.join(formTool.DIR, `${batch}.json`);
    const htmlFile = path.join(formTool.DIR, `${batch}.html`);
    if (!fs.existsSync(jsonFile)) {
      return res.status(404).json({ error: 'Không tìm thấy file lô khảo sát để lưu.' });
    }

    const cleanRows = rows.map(r => {
      const copy = { ...r };
      delete copy._submitStatus;
      delete copy._prefillUrl;
      return copy;
    });

    fs.writeFileSync(
      jsonFile,
      JSON.stringify({ syntheticTestData: true, form: formTool.FORM, responses: cleanRows }, null, 2),
      'utf8'
    );
    formTool.preview(cleanRows, htmlFile);
    try { historyTool.buildSeededUsersHtml(); } catch {}

    return res.json({
      ok: true,
      rows: cleanRows.map(r => ({
        ...r,
        _prefillUrl: `${formTool.FORM}/viewform?usp=pp_url&${formTool.params(r)}`,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/form/submit', async (req, res) => {
  if (activeJob) {
    return res.status(409).json({ error: `Đang có tiến trình "${activeJob.name}" chạy.` });
  }

  if (String(req.body?.confirmText || '').trim() !== 'GUI TEST') {
    return res.status(400).json({ error: 'Cần gõ chính xác GUI TEST để xác nhận gửi lô khảo sát.' });
  }

  const batch = path.basename(String(req.body?.batch || ''));
  const incomingRows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  const jsonFile = path.join(formTool.DIR, `${batch}.json`);
  const htmlFile = path.join(formTool.DIR, `${batch}.html`);

  if (!batch || !fs.existsSync(jsonFile)) {
    return res.status(404).json({ error: 'Không tìm thấy lô khảo sát cần gửi.' });
  }

  const send = startNdjson(res);
  const job = { name: 'Gửi khảo sát Google Form', stopRequested: false };
  activeJob = job;

  try {
    const cleanRows = (incomingRows || readJsonSafe(jsonFile, {}).responses || []).map(r => {
      const copy = { ...r };
      delete copy._submitStatus;
      delete copy._prefillUrl;
      return copy;
    });

    // Save latest edits first
    fs.writeFileSync(
      jsonFile,
      JSON.stringify({ syntheticTestData: true, form: formTool.FORM, responses: cleanRows }, null, 2),
      'utf8'
    );

    const { available } = getFormAvailability();
    const availByEmail = new Map(available.map(a => [a.email, a]));
    const accounts = cleanRows.map(r => {
      const match = availByEmail.get(String(r.email || '').trim().toLowerCase());
      if (!match) {
        throw new Error(`Tài khoản ${r.email} đã từng gửi hoặc không nằm trong danh sách hợp lệ.`);
      }
      return match;
    });

    send({ type: 'validating', total: cleanRows.length });
    const items = await formTool.schema();
    formTool.validate(cleanRows, accounts, items);
    formTool.preview(cleanRows, htmlFile);

    const history = readJsonSafe(JOURNAL_FILE, []);
    send({ type: 'start', total: cleanRows.length, batch });

    let submittedCount = 0;
    for (let i = 0; i < cleanRows.length; i += 1) {
      if (job.stopRequested) {
        send({ type: 'stopped', processed: i, total: cleanRows.length });
        break;
      }

      const row = cleanRows[i];
      send({ type: 'item_start', index: i, total: cleanRows.length, email: row.email, name: row.name });

      const entry = {
        form: formTool.FORM,
        batch,
        email: row.email,
        status: 'pending',
        at: new Date().toISOString(),
      };
      history.push(entry);
      fs.writeFileSync(JOURNAL_FILE, JSON.stringify(history, null, 2), 'utf8');

      try {
        const response = await fetch(`${formTool.FORM}/formResponse`, {
          method: 'POST',
          body: formTool.params(row),
          signal: AbortSignal.timeout(30000),
        });
        const body = await response.text();
        if (!response.ok || !/freebirdFormviewerViewResponseConfirmationMessage|vHW8K/.test(body)) {
          throw new Error(`Chưa xác nhận được gửi thành công (HTTP ${response.status}).`);
        }
        entry.status = 'submitted';
        submittedCount += 1;
        send({ type: 'item_done', index: i, total: cleanRows.length, email: row.email, name: row.name });
      } catch (err) {
        entry.status = 'unknown';
        entry.error = err.message;
        send({
          type: 'item_error',
          index: i,
          total: cleanRows.length,
          email: row.email,
          name: row.name,
          error: `${err.message} Đã dừng để tránh gửi trùng.`,
        });
        fs.writeFileSync(JOURNAL_FILE, JSON.stringify(history, null, 2), 'utf8');
        break;
      } finally {
        fs.writeFileSync(JOURNAL_FILE, JSON.stringify(history, null, 2), 'utf8');
      }

      if (i < cleanRows.length - 1 && !job.stopRequested) {
        await seeder.sleep(1000);
      }
    }

    try { historyTool.buildSeededUsersHtml(); } catch {}
    send({ type: 'complete', total: cleanRows.length, submittedCount, stopped: job.stopRequested });
  } catch (err) {
    send({ type: 'fatal', error: err.message });
  } finally {
    activeJob = null;
    res.end();
  }
});

let cachedFormSchema = null;

function buildFallbackSchema() {
  const optionsByKey = {
    fish: ['Có', 'Không'],
    platform: ['Web', 'Điện thoại', 'Cả hai'],
    actions: formTool.ACTIONS,
    difficulty: ['Không gặp khó khăn', ...formTool.ACTIONS],
    buy: ['Có', 'Cần biết thêm giá và tính năng', 'Không'],
    recommend: ['Có', 'Không'],
  };
  const checkboxKeys = new Set(['actions', 'difficulty']);
  const optionalKeys = new Set(['detail', 'phone']);
  return formTool.FIELDS.map(([key, id, label]) => ({
    key,
    id,
    label,
    type: checkboxKeys.has(key) ? 'checkbox' : (optionsByKey[key] ? 'radio' : 'text'),
    required: !optionalKeys.has(key),
    options: optionsByKey[key] || [],
  }));
}

app.get('/api/form/schema', async (_req, res) => {
  try {
    if (!cachedFormSchema) {
      const items = await formTool.schema();
      cachedFormSchema = formTool.FIELDS.map(([key, id, label]) => {
        const item = items.find(q => q[4]?.[0]?.[0] === id);
        const field = item?.[4]?.[0];
        const rawOptions = Array.isArray(field?.[1]) ? field[1].map(o => o[0]).filter(Boolean) : [];
        const type = item?.[3] === 4 ? 'checkbox' : (rawOptions.length ? 'radio' : 'text');
        return {
          key,
          id,
          label,
          type,
          required: Boolean(field?.[2]),
          options: rawOptions,
        };
      });
    }
    return res.json({ ok: true, live: true, fields: cachedFormSchema });
  } catch (err) {
    return res.json({ ok: true, live: false, warning: err.message, fields: buildFallbackSchema() });
  }
});

app.post('/api/form/manual-submit', async (req, res) => {
  if (activeJob) {
    return res.status(409).json({ error: `Đang có tiến trình "${activeJob.name}" chạy.` });
  }

  const incomingRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!incomingRows.length) {
    return res.status(400).json({ error: 'Chưa có tài khoản nào trong danh sách gửi.' });
  }

  const send = startNdjson(res);
  const job = { name: 'Gửi khảo sát thủ công', stopRequested: false };
  activeJob = job;

  try {
    const cleanRows = incomingRows.map(r => {
      const row = {};
      for (const [key] of formTool.FIELDS) {
        if (key === 'actions' || key === 'difficulty') {
          row[key] = Array.isArray(r[key]) ? r[key].map(v => String(v).trim()).filter(Boolean) : [];
        } else {
          row[key] = String(r[key] ?? '').trim();
        }
      }
      row.email = row.email.toLowerCase();
      return row;
    });

    const seen = new Set();

    for (const row of cleanRows) {
      if (!row.email || seen.has(row.email)) {
        throw new Error(`Email bị thiếu hoặc trùng lặp trong danh sách gửi: ${row.email || '(trống)'}`);
      }
      seen.add(row.email);
      if (!row.name) {
        throw new Error(`Tài khoản ${row.email} đang thiếu họ tên.`);
      }
    }

    send({ type: 'validating', total: cleanRows.length });
    const items = await formTool.schema();

    for (const row of cleanRows) {
      for (const [key, id, label] of formTool.FIELDS) {
        const item = items.find(q => q[4]?.[0]?.[0] === id);
        if (!item) throw new Error(`Biểu mẫu Google Form đã thay đổi ở mục: ${label}`);
        const field = item[4][0];
        const values = Array.isArray(row[key]) ? row[key] : [row[key]];
        if (field[2] && (!values.length || values.some(v => !String(v).trim()))) {
          throw new Error(`Tài khoản ${row.name} (${row.email}) đang thiếu mục bắt buộc: "${label}"`);
        }
        if (item[3] === 4 && !Array.isArray(row[key])) {
          throw new Error(`Mục "${label}" phải là danh sách lựa chọn.`);
        }
        if (field[1] && values.some(v => v !== '' && !field[1].some(o => o[0] === v))) {
          throw new Error(`Đáp án không hợp lệ ở mục "${label}" của ${row.name}.`);
        }
      }
    }

    fs.mkdirSync(formTool.DIR, { recursive: true });
    const batch = `manual-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const jsonFile = path.join(formTool.DIR, `${batch}.json`);
    const htmlFile = path.join(formTool.DIR, `${batch}.html`);
    fs.writeFileSync(
      jsonFile,
      JSON.stringify({ syntheticTestData: false, manualEntry: true, form: formTool.FORM, responses: cleanRows }, null, 2),
      'utf8'
    );
    formTool.preview(cleanRows, htmlFile);

    const history = readJsonSafe(JOURNAL_FILE, []);
    send({ type: 'start', total: cleanRows.length, batch });

    let submittedCount = 0;
    for (let i = 0; i < cleanRows.length; i += 1) {
      if (job.stopRequested) {
        send({ type: 'stopped', processed: i, total: cleanRows.length });
        break;
      }

      const row = cleanRows[i];
      send({ type: 'item_start', index: i, total: cleanRows.length, email: row.email, name: row.name });

      const entry = {
        form: formTool.FORM,
        batch,
        email: row.email,
        status: 'pending',
        at: new Date().toISOString(),
      };
      history.push(entry);
      fs.writeFileSync(JOURNAL_FILE, JSON.stringify(history, null, 2), 'utf8');

      try {
        const response = await fetch(`${formTool.FORM}/formResponse`, {
          method: 'POST',
          body: formTool.params(row),
          signal: AbortSignal.timeout(30000),
        });
        const body = await response.text();
        if (!response.ok || !/freebirdFormviewerViewResponseConfirmationMessage|vHW8K/.test(body)) {
          throw new Error(`Chưa xác nhận được gửi thành công (HTTP ${response.status}).`);
        }
        entry.status = 'submitted';
        submittedCount += 1;
        send({ type: 'item_done', index: i, total: cleanRows.length, email: row.email, name: row.name });
      } catch (err) {
        entry.status = 'unknown';
        entry.error = err.message;
        send({
          type: 'item_error',
          index: i,
          total: cleanRows.length,
          email: row.email,
          name: row.name,
          error: `${err.message} Đã dừng để tránh gửi trùng.`,
        });
        fs.writeFileSync(JOURNAL_FILE, JSON.stringify(history, null, 2), 'utf8');
        break;
      } finally {
        fs.writeFileSync(JOURNAL_FILE, JSON.stringify(history, null, 2), 'utf8');
      }

      if (i < cleanRows.length - 1 && !job.stopRequested) {
        await seeder.sleep(1000);
      }
    }

    try { historyTool.buildSeededUsersHtml(); } catch {}
    send({ type: 'complete', total: cleanRows.length, submittedCount, stopped: job.stopRequested, batch });
  } catch (err) {
    send({ type: 'fatal', error: err.message });
  } finally {
    activeJob = null;
    res.end();
  }
});

app.get('/api/history', (_req, res) => {
  try {
    const dataset = historyTool.loadDataset();
    res.json({ ok: true, dataset });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/history/rebuild', (req, res) => {
  try {
    const info = historyTool.buildSeededUsersHtml();
    if (req.body?.open) {
      seeder.openHtmlInBrowser(info.outputPath);
    }
    res.json({ ok: true, info });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const server = app.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log('\n=====================================================');
  console.log('   AQUACARE · TEST USER SEEDER (WEB UI)');
  console.log('=====================================================');
  console.log(`  Giao diện HTML : ${url}`);
  console.log(`  File nguồn     : ${HTML_APP_FILE}`);
  console.log('  Nhấn Ctrl+C để tắt máy chủ cục bộ.\n');

  if (!process.argv.includes('--no-open')) {
    seeder.openHtmlInBrowser(url);
  }
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    const url = `http://127.0.0.1:${PORT}`;
    console.log(`Máy chủ Seeder đã chạy sẵn tại ${url}. Đang mở trình duyệt...`);
    if (!process.argv.includes('--no-open')) {
      seeder.openHtmlInBrowser(url);
    }
    process.exit(0);
  }
  console.error('Không khởi động được máy chủ Seeder:', err.message);
  process.exit(1);
});
