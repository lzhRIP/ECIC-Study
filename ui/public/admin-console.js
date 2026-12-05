/* ECIC 管理员后台脚本。
 * 独立成文件是必须的：生产 Nginx 下发 CSP `script-src 'self'`，
 * 内联 <script> 会被浏览器直接拦掉，页面就只剩白屏。
 */
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = iso => iso ? new Date(iso).toLocaleString('zh-CN', {hour12:false}) : '—';
const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('zh-CN') : '—';
const BAN_DAYS = [1,3,7,14,30];

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET' };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) { init.headers = {'Content-Type':'application/json'}; init.body = JSON.stringify(opts.body); }
  const res = await fetch(path, init);
  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error(data.msg || data.error || ('请求失败 HTTP ' + res.status));
  return data;
}

let toastTimer = null;
function toast(msg, ok = true) {
  const t = $('#toast');
  t.textContent = msg;
  t.style.background = ok ? '#B4552D' : '#b3402f';
  t.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.style.opacity = 0, 2600);
}

// ---------- 通用弹窗 ----------
function closeModal() { $('#modal-root').style.display = 'none'; $('#modal-box').innerHTML = ''; }
$('#modal-root').addEventListener('click', e => { if (e.target.id === 'modal-root') closeModal(); });

function askText({ title, label, placeholder = '', required = false, multiline = true, okText = '确定' }) {
  return new Promise(resolve => {
    const box = $('#modal-box');
    box.innerHTML = `
      <h3 style="margin:0 0 6px">${esc(title)}</h3>
      ${label ? `<label>${esc(label)}</label>` : ''}
      ${multiline ? `<textarea id="m-input" placeholder="${esc(placeholder)}"></textarea>`
                  : `<input id="m-input" placeholder="${esc(placeholder)}" />`}
      <p id="m-err" style="color:var(--danger);font-size:13px;min-height:18px;margin:6px 0"></p>
      <div class="row" style="justify-content:flex-end">
        <button id="m-cancel">取消</button>
        <button class="primary" id="m-ok">${esc(okText)}</button>
      </div>`;
    $('#modal-root').style.display = 'flex';
    $('#m-input').focus();
    $('#m-cancel').onclick = () => { closeModal(); resolve(null); };
    $('#m-ok').onclick = () => {
      const v = $('#m-input').value.trim();
      if (required && !v) { $('#m-err').textContent = '此项为必填'; return; }
      closeModal(); resolve(v);
    };
  });
}
function askConfirm(title, text) {
  return new Promise(resolve => {
    const box = $('#modal-box');
    box.innerHTML = `
      <h3 style="margin:0 0 6px">${esc(title)}</h3>
      <p style="white-space:pre-wrap">${esc(text || '')}</p>
      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button id="m-cancel">取消</button>
        <button class="danger" id="m-ok">确认执行</button>
      </div>`;
    $('#modal-root').style.display = 'flex';
    $('#m-cancel').onclick = () => { closeModal(); resolve(false); };
    $('#m-ok').onclick = () => { closeModal(); resolve(true); };
  });
}
async function askBanDays(title) {
  const days = await new Promise(resolve => {
    const box = $('#modal-box');
    box.innerHTML = `
      <h3 style="margin:0 0 6px">${esc(title)}</h3>
      <label>封禁时长</label>
      <select id="m-days" style="width:100%">${BAN_DAYS.map(d => `<option value="${d}">${d} 天</option>`).join('')}</select>
      <label>封禁理由</label><textarea id="m-reason" placeholder="必填，会展示给被封用户"></textarea>
      <p id="m-err" style="color:var(--danger);font-size:13px;min-height:18px;margin:6px 0"></p>
      <div class="row" style="justify-content:flex-end;margin-top:8px">
        <button id="m-cancel">取消</button><button class="primary" id="m-ok">封禁</button>
      </div>`;
    $('#modal-root').style.display = 'flex';
    $('#m-cancel').onclick = () => { closeModal(); resolve(null); };
    $('#m-ok').onclick = () => {
      const reason = $('#m-reason').value.trim();
      if (!reason) { $('#m-err').textContent = '请填写封禁理由'; return; }
      closeModal(); resolve({ days: parseInt($('#m-days').value, 10), reason });
    };
  });
  return days;
}

// ---------- 登录 ----------
async function checkSession() {
  let data;
  try { data = await api('/api/auth/session'); } catch (e) { data = {}; }
  const me = data.user;
  if (me && me.role === 'admin') return me;
  $('#login').hidden = false;
  return null;
}
$('#btn-login').onclick = async () => {
  $('#login-err').textContent = '';
  try {
    await api('/api/auth/login', { method: 'POST', body: { username: $('#login-id').value.trim(), password: $('#login-pw').value } });
    location.reload();
  } catch (e) { $('#login-err').textContent = e.message; }
};
$('#login-pw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-login').click(); });
$('#btn-logout').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) {} location.reload(); };
$('#btn-home').onclick = () => { window.location.assign('/'); };

/* 用户名着色：管理员绿色，普通用户灰色 */
function uname(name, role) {
  if (!name) return '<span class="muted">—</span>';
  const isAdminUser = role === 'admin';
  return `<span class="uname${isAdminUser ? ' is-admin' : ''}">${esc(name)}</span>`;
}

// ---------- Tab 定义 ----------
const TABS = [
  ['overview', '首页概览'], ['pages', '页面审批 / 管理'], ['forum', '论坛管理'], ['hubcomments', '内容评论'],
  ['edits', '编辑申请'], ['reports', '举报处置'], ['appeals', '申诉审批'], ['bans', '封禁管理'],
  ['users', '用户管理'], ['import', '导入成员名单'], ['settings', '站点设置'], ['feedback', '意见箱'], ['board', '公示栏'],
];

function buildTabs() {
  $('#tabs').innerHTML = TABS.map(([k, label]) => `<button data-tab="${k}">${label}</button>`).join('');
  $('#tabs').onclick = e => { const t = e.target.closest('button[data-tab]'); if (t) location.hash = '#/' + t.dataset.tab; };
}
function currentTab() {
  const k = (location.hash || '#/overview').replace('#/', '');
  return TABS.some(t => t[0] === k) ? k : 'overview';
}

const VIEWS = {};
function render() {
  const tab = currentTab();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const main = $('#main');
  main.innerHTML = `<h2>${TABS.find(t => t[0] === tab)[1]}</h2><div id="view"><p class="empty">加载中…</p></div>`;
  VIEWS[tab]($('#view')).catch(e => { $('#view').innerHTML = `<p class="empty" style="color:var(--danger)">${esc(e.message)}</p>`; });
  if (tab !== 'overview') updateHeader();
}

function pager(total, page, perPage, hasMore, onLoad) {
  const div = document.createElement('div');
  div.className = 'pager';
  div.innerHTML = `<span>共 ${total} 条 · 第 ${page} 页</span>
    <button class="small" id="pg-prev" ${page <= 1 ? 'disabled' : ''}>上一页</button>
    <button class="small" id="pg-next" ${!hasMore ? 'disabled' : ''}>下一页</button>`;
  div.querySelector('#pg-prev').onclick = () => onLoad(page - 1);
  div.querySelector('#pg-next').onclick = () => onLoad(page + 1);
  return div;
}
const statusTag = (label, cls) => `<span class="tag ${cls}">${esc(label)}</span>`;
const PAGE_TAG = { pending: ['待审', 'warn'], published: ['已发布', 'ok'], rejected: ['已驳回', 'bad'], hidden: ['已隐藏', 'info'] };

// ---------- 概览 ----------
VIEWS.overview = async view => {
  const [data, boardData] = await Promise.all([api('/api/admin/overview'), api('/api/site/board?per_page=5')]);
  const s = data.stats;
  const stats = [
    [s.users, '用户数（不含访客）', 'users', ''],
    [s.pages, '页面数', 'pages', ''],
    [s.forum_posts, '论坛内容', 'forum', ''],
    [s.forum_comments, '论坛评论', 'forum', ''],
    [s.hub_comments, '页面评论', 'hubcomments', ''],
    [s.pending_pages, '待审页面', 'pages', 'warn'],
    [s.pending_edit_requests, '待审编辑申请', 'edits', 'warn'],
    [s.pending_reports, '未处理举报', 'reports', 'danger'],
    [s.pending_appeals, '待审申诉', 'appeals', 'warn'],
    [s.unread_feedback, '未读意见', 'feedback', 'ok'],
  ];
  view.innerHTML = `
    <div class="statgrid">
      ${stats.map(([v, label, tab, color]) =>
        `<div class="stat" data-tab="${tab}" title="点击进入${label.includes('待审') || label.includes('举报') || label.includes('意见') ? '对应处理界面' : ''}"><b${color && v > 0 ? ` class="${color}"` : ''}>${v}</b><span>${label}</span></div>`).join('')}
    </div>
    <div class="card">
      <h3 style="margin:0 0 10px">在线用户（${data.online.count} 人，10 分钟内有操作）</h3>
      ${data.online.users.length ? `<table><thead><tr><th>用户名</th><th>身份</th><th>最后活跃</th></tr></thead><tbody>
        ${data.online.users.map(u => `<tr><td>${uname(u.username, u.role)}</td><td>${esc(u.role_label)}</td><td>${fmt(u.last_active_at)}</td></tr>`).join('')}
      </tbody></table>` : '<p class="empty">当前没有在线用户</p>'}
    </div>
    <div class="grid2">
      <div class="card"><h3 style="margin:0 0 10px">最近删除公示</h3>${boardData.deletions.length ? boardData.deletions.map(d =>
        `<p style="margin:6px 0">【${esc(d.title)}】${esc(d.reason)} <span class="muted">— ${esc(d.admin)} · ${fmt(d.created_at)}</span></p>`).join('') : '<p class="muted">暂无</p>'}</div>
      <div class="card"><h3 style="margin:0 0 10px">最近编辑公示</h3>${boardData.edits.length ? boardData.edits.map(d =>
        `<p style="margin:6px 0">【${esc(d.page_title)}】${esc(d.reason)} <span class="muted">— ${esc(d.editor)} · ${fmt(d.created_at)}</span></p>`).join('') : '<p class="muted">暂无</p>'}</div>
    </div>`;
  view.querySelectorAll('.stat[data-tab]').forEach(el => { el.onclick = () => { location.hash = '#/' + el.dataset.tab; }; });
  updateHeader(data);
};

async function updateHeader(data) {
  if (!data) data = await api('/api/admin/overview').catch(() => null);
  if (!data) return;
  const t = data.todo;
  const bar = $('#todo-bar');
  const parts = [`待审页面 ${t.pages}`, `编辑申请 ${t.edit_requests}`, `未处理举报 ${t.reports}`, `待审申诉 ${t.appeals}`, `未读意见 ${t.feedback}`];
  const busy = t.pages + t.edit_requests + t.reports + t.appeals + t.feedback;
  bar.textContent = busy ? '待办：' + parts.join(' · ') : '待办全部清空 ✓';
  bar.classList.toggle('zero', !busy);
  $('#online-count').textContent = data.online.count;
  const todoByTab = { pages: t.pages, edits: t.edit_requests, reports: t.reports, appeals: t.appeals, feedback: t.feedback };
  document.querySelectorAll('#tabs button').forEach(b => {
    const old = b.querySelector('.tab-badge');
    if (old) old.remove();
    const n = todoByTab[b.dataset.tab] || 0;
    if (n > 0) {
      const badge = document.createElement('span');
      badge.className = 'tab-badge';
      badge.textContent = n > 99 ? '99+' : String(n);
      b.appendChild(badge);
    }
  });
}

// ---------- 页面审批 / 管理 ----------
VIEWS.pages = async (view, page = 1, status = window._pageStatus || 'pending', q = window._pageQ || '') => {
  window._pageStatus = status; window._pageQ = q;
  const data = await api(`/api/admin/pages?status=${status}&q=${encodeURIComponent(q)}&page=${page}&per_page=10`);
  const counts = data.counts;
  const filterBtns = [['pending', '待审'], ['published', '已发布'], ['rejected', '已驳回'], ['hidden', '已隐藏'], ['all', '全部']]
    .map(([k, l]) => `<button class="small ${status === k ? 'primary' : ''}" data-st="${k}">${l} (${counts[k] || 0})</button>`).join('');
  view.innerHTML = `
    <div class="filters">${filterBtns}
      <input id="page-q" placeholder="搜索标题/正文" value="${esc(q)}" />
      <button class="small" id="page-q-btn">搜索</button>
    </div>
    <div id="page-list"></div>
    <div id="page-pager"></div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => VIEWS.pages(view, 1, b.dataset.st, q));
  view.querySelector('#page-q-btn').onclick = () => VIEWS.pages(view, 1, status, view.querySelector('#page-q').value.trim());
  view.querySelector('#page-q').addEventListener('keydown', e => { if (e.key === 'Enter') view.querySelector('#page-q-btn').click(); });

  const list = view.querySelector('#page-list');
  if (!data.pages.length) { list.innerHTML = '<p class="empty">没有符合条件的页面</p>'; return; }
  list.innerHTML = data.pages.map(p => {
    const tag = PAGE_TAG[p.status] || [p.status, 'info'];
    return `<div class="card" data-id="${p.id}">
      <div class="row">
        <b>${esc(p.title)}</b> ${statusTag(tag[0], tag[1])}
        <span class="muted">#${p.id} · ${esc(p.module)} · 作者 ${uname(p.author, p.author_role)} · 提交 ${fmt(p.submitted_at || p.created_at)}</span>
      </div>
      ${p.status === 'rejected' ? `<p class="muted" style="color:var(--danger)">驳回理由：${esc(p.review_note)}（已驳回 ${p.reject_count} 次）</p>` : ''}
      ${p.status === 'pending' && p.assigned_admin_id ? `<p class="muted">已分配给管理员 #${p.assigned_admin_id} 审批</p>` : ''}
      <div class="actions">
        <button class="small" data-act="detail">查看全文</button>
        ${p.status === 'pending' ? `<button class="small primary" data-act="approve">通过并发布</button>
          <button class="small danger" data-act="reject">驳回</button>` : ''}
        <button class="small danger" data-act="delete">删除页面</button>
      </div>
      <div class="detail"></div>
    </div>`;
  }).join('');

  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const card = btn.closest('[data-id]');
    const id = card.dataset.id;
    const p = data.pages.find(x => String(x.id) === id);
    if (btn.dataset.act === 'detail') {
      const d = card.querySelector('.detail');
      if (d.style.display === 'block') { d.style.display = 'none'; return; }
      d.style.display = 'block';
      d.innerHTML = `<div class="bodytext">${esc(p.body || p.summary || '（无正文）')}</div>
        ${p.summary ? `<p class="muted">摘要：${esc(p.summary)}</p>` : ''}
        ${(p.attachments || []).length ? '<p class="muted">附件：</p>' + p.attachments.map(a =>
          `<p><a href="${esc(a.url)}" target="_blank">${esc(a.original_name)}</a> ${/\.(png|jpe?g|gif|webp)$/i.test(a.original_name || '') ? `<img src="${esc(a.preview_url || a.url)}" style="max-width:220px;max-height:160px;display:block;margin-top:4px;border-radius:8px" />` : ''}</p>`).join('') : ''}`;
      return;
    }
    if (btn.dataset.act === 'approve') {
      if (!await askConfirm('通过并发布', `确定发布页面《${p.title}》？`)) return;
      await api(`/api/admin/pages/${id}/approve`, { method: 'POST' });
      toast('已发布'); render(); updateHeader();
      return;
    }
    if (btn.dataset.act === 'reject') {
      const reason = await askText({ title: '驳回页面', label: '驳回理由（必填，会展示给作者）', required: true });
      if (reason === null) return;
      await api(`/api/admin/pages/${id}/reject`, { method: 'POST', body: { reason } });
      toast('已驳回'); render(); updateHeader();
      return;
    }
    if (btn.dataset.act === 'delete') {
      const reason = await askText({ title: '删除页面', label: '删除理由（必填，公开发布到公示栏）', required: true });
      if (reason === null) return;
      if (!await askConfirm('再次确认', `将永久删除《${p.title}》并公示删除记录。`)) return;
      await api(`/api/admin/pages/${id}`, { method: 'DELETE', body: { reason } });
      toast('已删除并公示'); render(); updateHeader();
    }
  };
  view.querySelector('#page-pager').appendChild(pager(data.total, page, 10, data.has_more, n => VIEWS.pages(view, n, status, q)));
};

// ---------- 论坛管理 ----------
VIEWS.forum = async (view, page = 1) => {
  const data = await api(`/api/forum/posts?include_hidden=1&page=${page}&per_page=10`);
  view.innerHTML = `<div id="forum-list"></div><div id="forum-pager"></div>`;
  const list = view.querySelector('#forum-list');
  const posts = data.posts || [];
  if (!posts.length) { list.innerHTML = '<p class="empty">暂无论坛内容</p>'; return; }
  list.innerHTML = posts.map(p => `<div class="card" data-id="${p.id}">
    <div class="row"><b>${esc(p.title)}</b>
      ${p.is_hidden ? statusTag('已隐藏', 'info') : ''}
      <span class="muted">#${p.id} · ${esc(p.kind)} · ${p.author_role === 'admin' ? uname(p.author_name, p.author_role) : esc(p.author_name || '匿名')} · ${fmt(p.created_at)} · 评论 ${p.comment_count}</span></div>
    <p class="muted" style="margin:4px 0">${esc((p.body || '').slice(0, 120))}${(p.body || '').length > 120 ? '…' : ''}</p>
    <div class="actions">
      <button class="small" data-act="comments">查看评论</button>
      <button class="small danger" data-act="del">删除该内容</button>
    </div>
    <div class="detail"></div></div>`).join('');
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const card = btn.closest('[data-id]');
    const id = card.dataset.id;
    const p = posts.find(x => String(x.id) === id);
    if (btn.dataset.act === 'del') {
      const reason = await askText({ title: '删除论坛内容', label: '删除理由（必填，公开发布到公示栏）', required: true });
      if (reason === null) return;
      await api(`/api/admin/forum/posts/${id}`, { method: 'DELETE', body: { reason } });
      toast('已删除并公示'); render(); updateHeader();
      return;
    }
    const d = card.querySelector('.detail');
    if (d.style.display === 'block') { d.style.display = 'none'; return; }
    d.style.display = 'block';
    d.innerHTML = '<p class="muted">加载评论…</p>';
    const cd = await api(`/api/forum/posts/${id}/comments?include_hidden=1`);
    d.innerHTML = (cd.comments || []).length ? cd.comments.map(c => `
      <div style="border-bottom:1px solid var(--line);padding:8px 0">
        <div class="row">${c.author_role === 'admin' ? uname(c.author_name, c.author_role) : `<b>${esc(c.author_name)}</b>`}
          ${c.is_hidden ? statusTag('已隐藏 ' + (c.hidden_reason || ''), 'info') : ''}
          <span class="muted">${fmt(c.created_at)}</span></div>
        <div>${esc(c.body)}</div>
        <div class="actions"><button class="small danger" data-cid="${c.id}">删除评论</button></div>
      </div>`).join('') : '<p class="muted">暂无评论</p>';
    d.querySelectorAll('[data-cid]').forEach(b => b.onclick = async () => {
      const reason = await askText({ title: '删除论坛评论', label: '删除理由（必填，公开发布到公示栏）', required: true });
      if (reason === null) return;
      await api(`/api/admin/forum/comments/${b.dataset.cid}`, { method: 'DELETE', body: { reason } });
      toast('已删除并公示'); btn.closest('.detail').style.display = 'none'; render();
    });
  };
  view.querySelector('#forum-pager').appendChild(pager(posts.length < 10 ? page * 10 : (page + 1) * 10, page, 10, posts.length >= 10, n => VIEWS.forum(view, n)));
};

// ---------- 内容评论 ----------
VIEWS.hubcomments = async (view, page = 1, status = window._hcStatus || 'all', q = window._hcQ || '') => {
  window._hcStatus = status; window._hcQ = q;
  const data = await api(`/api/admin/comments?status=${status}&q=${encodeURIComponent(q)}&page=${page}&per_page=10`);
  view.innerHTML = `
    <div class="filters">
      ${['all', 'visible', 'hidden'].map(k => `<button class="small ${status === k ? 'primary' : ''}" data-st="${k}">${{ all: '全部', visible: '可见', hidden: '已隐藏' }[k]} (${k === 'all' ? data.counts.total : k === 'hidden' ? data.counts.hidden : data.counts.visible})</button>`).join('')}
      <input id="hc-q" placeholder="搜索评论/页面/用户" value="${esc(q)}" />
      <button class="small" id="hc-q-btn">搜索</button>
    </div>
    <div id="hc-list"></div><div id="hc-pager"></div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => VIEWS.hubcomments(view, 1, b.dataset.st, q));
  view.querySelector('#hc-q-btn').onclick = () => VIEWS.hubcomments(view, 1, status, view.querySelector('#hc-q').value.trim());
  const list = view.querySelector('#hc-list');
  if (!data.comments.length) { list.innerHTML = '<p class="empty">暂无评论</p>'; return; }
  list.innerHTML = data.comments.map(c => `<div class="card" data-id="${c.id}">
    <div class="row">${c.author_role === 'admin' ? uname(c.author.username, c.author.role) : uname(c.author.username || c.author.nickname || '匿名', '')}
      ${c.is_hidden ? statusTag('已隐藏', 'info') : statusTag('可见', 'ok')}
      <span class="muted">页面《${esc(c.item.title)}》 · ${fmt(c.created_at)}</span></div>
    <div>${esc(c.body)}</div>
    <div class="actions">
      <button class="small" data-act="toggle">${c.is_hidden ? '取消隐藏' : '隐藏'}</button>
      <button class="small danger" data-act="del">删除评论</button>
    </div></div>`).join('');
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    if (btn.dataset.act === 'toggle') {
      const c = data.comments.find(x => String(x.id) === id);
      await api(`/api/admin/comments/${id}`, { method: 'PATCH', body: { hidden: !c.is_hidden } });
      toast('已更新'); render();
      return;
    }
    const reason = await askText({ title: '删除页面评论', label: '删除理由（可留空，留空将记为"未填写理由"；填写后公示）' });
    if (reason === null) return;
    await api(`/api/admin/comments/${id}`, { method: 'DELETE', body: { reason } });
    toast('已删除'); render();
  };
  view.querySelector('#hc-pager').appendChild(pager(data.total, page, 10, data.has_more, n => VIEWS.hubcomments(view, n, status, q)));
};

// ---------- 编辑申请 ----------
VIEWS.edits = async (view, page = 1, status = window._erStatus || 'pending') => {
  window._erStatus = status;
  const data = await api(`/api/admin/edit-requests?status=${status}&page=${page}&per_page=10`);
  view.innerHTML = `
    <div class="filters">${['pending', 'approved', 'rejected', 'revoked'].map(k =>
      `<button class="small ${status === k ? 'primary' : ''}" data-st="${k}">${{ pending: '待审', approved: '已批准', rejected: '已驳回', revoked: '已撤销' }[k]} (${data.counts[k]})</button>`).join('')}</div>
    <div id="er-list"></div><div id="er-pager"></div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => VIEWS.edits(view, 1, b.dataset.st));
  const list = view.querySelector('#er-list');
  if (!data.requests.length) { list.innerHTML = '<p class="empty">暂无申请</p>'; return; }
  list.innerHTML = data.requests.map(r => `<div class="card" data-id="${r.id}">
    <div class="row">${uname(r.requester, r.requester_role)} 申请编辑 <b>《${esc(r.page_title)}》</b>
      ${statusTag({ pending: '待审', approved: '已批准', rejected: '已驳回', revoked: '已撤销' }[r.status], { pending: 'warn', approved: 'ok' }[r.status] || 'info')}
      <span class="muted">${fmt(r.created_at)}</span></div>
    <p>理由：${esc(r.reason)}</p>
    ${r.status === 'approved' ? `<p class="muted">授权到期：${fmt(r.expires_at)}（仅该页面、24 小时有效）${r.reviewer ? ` · 审批人 ${esc(r.reviewer)}` : ''}</p>` : ''}
    ${r.status === 'rejected' ? `<p class="muted" style="color:var(--danger)">驳回理由：${esc(r.review_note)}</p>` : ''}
    <div class="actions">
      ${r.status === 'pending' ? `<button class="small primary" data-act="approve">批准</button><button class="small danger" data-act="reject">驳回</button>` : ''}
      ${r.status === 'approved' ? `<button class="small danger" data-act="revoke">撤销授权</button>` : ''}
    </div></div>`).join('');
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const r = data.requests.find(x => String(x.id) === id);
    if (btn.dataset.act === 'approve') {
      if (!await askConfirm('批准编辑申请', `${r.requester} 将获得《${r.page_title}》24 小时编辑权。`)) return;
      await api(`/api/admin/edit-requests/${id}/approve`, { method: 'POST' });
      toast('已批准'); render();
      return;
    }
    if (btn.dataset.act === 'reject') {
      const reason = await askText({ title: '驳回编辑申请', label: '驳回理由（必填，展示给申请人）', required: true });
      if (reason === null) return;
      await api(`/api/admin/edit-requests/${id}/reject`, { method: 'POST', body: { reason } });
      toast('已驳回'); render();
      return;
    }
    if (btn.dataset.act === 'revoke') {
      if (!await askConfirm('撤销授权', `将立即撤销 ${r.requester} 对《${r.page_title}》的编辑权。`)) return;
      await api(`/api/admin/edit-requests/${id}/revoke`, { method: 'POST' });
      toast('已撤销'); render();
    }
  };
  view.querySelector('#er-pager').appendChild(pager(data.total, page, 10, data.has_more, n => VIEWS.edits(view, n, status)));
};

// ---------- 举报处置 ----------
VIEWS.reports = async (view, page = 1, status = window._rpStatus || 'pending') => {
  window._rpStatus = status;
  const data = await api(`/api/admin/reports?status=${status}&page=${page}&per_page=10`);
  view.innerHTML = `
    <div class="filters">${['pending', 'dismissed', 'actioned', 'all'].map(k =>
      `<button class="small ${status === k ? 'primary' : ''}" data-st="${k}">${{ pending: '未处理', dismissed: '已驳回', actioned: '已处置', all: '全部' }[k]} (${data.counts[k] ?? 0})</button>`).join('')}</div>
    <div id="rp-list"></div><div id="rp-pager"></div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => VIEWS.reports(view, 1, b.dataset.st));
  const list = view.querySelector('#rp-list');
  if (!data.reports.length) { list.innerHTML = '<p class="empty">暂无举报</p>'; return; }
  list.innerHTML = data.reports.map(r => `<div class="card" data-id="${r.id}">
    <div class="row"><b>${esc(r.target_type_label)}</b>《${esc(r.target_title)}》
      ${statusTag(r.status_label, r.status === 'pending' ? 'warn' : 'ok')}
      ${r.system ? statusTag('系统识别', 'info') : ''}
      <span class="muted">举报人 ${r.reporter_role === 'admin' ? uname(r.reporter, r.reporter_role) : esc(r.reporter)} · 被举报作者 ${r.target_author ? uname(r.target_author, r.target_author_role) : '—'} · ${fmt(r.created_at)}</span></div>
    <p style="margin:6px 0">举报理由：${esc(r.reason)}</p>
    ${r.content ? `<div class="bodytext" style="max-height:120px">${esc(r.content)}</div>` : ''}
    ${r.author_warning_count > 0 ? `<p class="muted" style="color:var(--danger)">该作者已被警告 ${r.author_warning_count} 次（累计 3 次将进入封禁评估）</p>` : ''}
    ${r.status === 'pending' ? `<div class="actions">
      <button class="small" data-act="dismiss">驳回举报</button>
      ${r.target_id ? `<button class="small" data-act="warn">删除内容但不封禁</button>` : ''}
      <button class="small danger" data-act="ban">${r.target_id ? '封禁作者并删除内容' : '封禁作者'}</button>
    </div>` : `<p class="muted">处理人 ${esc(r.handler)} · ${fmt(r.handled_at)}</p>`}
  </div>`).join('');
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const r = data.reports.find(x => String(x.id) === id);
    if (btn.dataset.act === 'dismiss') {
      if (!await askConfirm('驳回举报', `确定驳回这条对《${r.target_title}》的举报？内容将保留。`)) return;
      await api(`/api/admin/reports/${id}/dismiss`, { method: 'POST' });
      toast('已驳回'); render();
      return;
    }
    if (btn.dataset.act === 'warn') {
      if (!r.target_id) { toast('封禁评估不含具体内容，请选择驳回或直接封禁'); return; }
      if (!r.target_author) { toast('被举报作者已不存在，无法警告'); return; }
      if (!await askConfirm('删除内容并警告',
        `将删除《${r.target_title}》，不封禁作者，同时警告 ${r.target_author}（当前累计 ${r.author_warning_count} 次）。警告满 3 次会自动提交封禁评估。`)) return;
      const res = await api(`/api/admin/reports/${id}/warn`, { method: 'POST', body: {} });
      toast(res.msg || '已删除内容并警告'); render();
      return;
    }
    const banConfirmMsg = r.target_id
      ? `将隐藏《${r.target_title}》并进入封禁流程。`
      : `将对 ${r.target_author} 进入封禁流程。`;
    if (!await askConfirm(r.target_id ? '封禁并删除' : '封禁作者', banConfirmMsg)) return;
    const ban = await askBanDays(`封禁 ${r.target_author}（举报处置）`);
    if (!ban) return;
    const res = await api(`/api/admin/reports/${id}/ban`, { method: 'POST', body: ban });
    toast(res.msg || `已封禁 ${r.target_author} ${ban.days} 天`); render();
  };
  view.querySelector('#rp-pager').appendChild(pager(data.total, page, 10, data.has_more, n => VIEWS.reports(view, n, status)));
};

// ---------- 申诉审批 ----------
VIEWS.appeals = async (view, page = 1, status = window._apStatus || 'pending') => {
  window._apStatus = status;
  const data = await api(`/api/admin/appeals?status=${status}&page=${page}&per_page=10`);
  view.innerHTML = `
    <div class="filters">${['pending', 'approved', 'rejected', 'all'].map(k =>
      `<button class="small ${status === k ? 'primary' : ''}" data-st="${k}">${{ pending: '待审', approved: '已通过', rejected: '已驳回', all: '全部' }[k]} (${data.counts[k]})</button>`).join('')}</div>
    <div id="ap-list"></div><div id="ap-pager"></div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => VIEWS.appeals(view, 1, b.dataset.st));
  const list = view.querySelector('#ap-list');
  if (!data.appeals.length) { list.innerHTML = '<p class="empty">暂无申诉</p>'; return; }
  list.innerHTML = data.appeals.map(a => `<div class="card" data-id="${a.id}">
    <div class="row">${uname(a.appellant, a.appellant_role)} 的申诉
      ${statusTag({ pending: '待审', approved: '已通过', rejected: '已驳回' }[a.status], { pending: 'warn', approved: 'ok' }[a.status] || 'info')}
      <span class="muted">${fmt(a.created_at)}</span></div>
    <p>申诉内容：${esc(a.content)}</p>
    <p class="muted">封禁理由：${esc(a.ban_reason)} · 执行者 ${esc(a.banner)} · 封禁至 ${fmt(a.banned_until)}</p>
    ${a.evidence ? `<div class="bodytext" style="max-height:100px">${esc(a.evidence)}</div>` : ''}
    <p class="muted">该封禁已申诉 ${a.appeals_used}/5 次${a.reviewer ? ` · 审批人 ${esc(a.reviewer)}` : ''}</p>
    ${a.status === 'pending' && a.can_review ? `<div class="actions">
      <button class="small primary" data-act="approve">通过并解封</button>
      <button class="small danger" data-act="reject">驳回申诉</button>
    </div>` : a.status === 'pending' ? '<p class="muted">你已审批过这条封禁的申诉，不能再审。</p>' : ''}</div>`).join('');
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const a = data.appeals.find(x => String(x.id) === id);
    if (btn.dataset.act === 'approve') {
      if (!await askConfirm('通过申诉', `将立即解除对 ${a.appellant} 的封禁。`)) return;
      await api(`/api/admin/appeals/${id}/approve`, { method: 'POST' });
      toast('已解封'); render(); updateHeader();
      return;
    }
    const reason = await askText({ title: '驳回申诉', label: '驳回理由（可留空）' });
    if (reason === null) return;
    await api(`/api/admin/appeals/${id}/reject`, { method: 'POST', body: { reason } });
    toast('已驳回申诉'); render(); updateHeader();
  };
  view.querySelector('#ap-pager').appendChild(pager(data.total, page, 10, data.has_more, n => VIEWS.appeals(view, n, status)));
};

// ---------- 封禁管理 ----------
VIEWS.bans = async (view, page = 1) => {
  const data = await api(`/api/admin/bans?page=${page}&per_page=15`);
  if (!data.bans.length) { view.innerHTML = '<p class="empty">暂无封禁记录</p>'; return; }
  view.innerHTML = `<table><thead><tr><th>用户</th><th>理由</th><th>时长</th><th>封禁至</th><th>剩余</th><th>状态</th><th>执行者</th><th>操作</th></tr></thead><tbody>
    ${data.bans.map(b => {
      const remain = b.active ? Math.ceil(b.remaining_seconds / 3600) + ' 小时' : '—';
      return `<tr><td>${uname(b.username, b.user_role)}</td><td>${esc(b.reason)}</td><td>${b.days || '—'} 天</td>
        <td>${fmt(b.banned_until)}</td><td>${remain}</td>
        <td>${b.lifted_at ? statusTag('已解封', 'ok') : b.active ? statusTag('生效中', 'warn') : statusTag('已到期', 'info')}</td>
        <td>${esc(b.banned_by)}</td>
        <td>${b.active && !b.lifted_at ? `<button class="small" data-lift="${b.id}">提前解封</button>` : ''}</td></tr>`;
    }).join('')}
  </tbody></table><div id="ban-pager"></div>`;
  view.querySelector('#ban-pager').appendChild(pager(data.total, page, 15, data.has_more, n => VIEWS.bans(view, n)));
  view.querySelectorAll('[data-lift]').forEach(btn => btn.onclick = async () => {
    if (!await askConfirm('提前解封', '确定立即解除该用户的封禁？')) return;
    await api(`/api/admin/bans/${btn.dataset.lift}/lift`, { method: 'POST' });
    toast('已解封'); render();
  });
};

// ---------- 用户管理 ----------
VIEWS.users = async (view, page = 1, q = window._uQ || '') => {
  window._uQ = q;
  const me = await api('/api/auth/session');
  const myId = me.user ? me.user.id : null;
  const data = await api(`/api/admin/users?q=${encodeURIComponent(q)}&page=${page}&per_page=15`);
  view.innerHTML = `
    <div class="filters"><input id="u-q" placeholder="搜索用户名/昵称/签名" value="${esc(q)}" />
      <button class="small" id="u-q-btn">搜索</button>
      <span class="muted">管理员上限 5 位；管理员账号不可删除、不可封禁；不能修改自己的身份。</span></div>
    <div id="u-list"></div><div id="u-pager"></div>`;
  view.querySelector('#u-q-btn').onclick = () => VIEWS.users(view, 1, view.querySelector('#u-q').value.trim());
  view.querySelector('#u-q').addEventListener('keydown', e => { if (e.key === 'Enter') view.querySelector('#u-q-btn').click(); });
  const list = view.querySelector('#u-list');
  if (!data.users.length) { list.innerHTML = '<p class="empty">没有找到用户</p>'; return; }
  list.innerHTML = `<table><thead><tr><th>ID</th><th>身份</th><th>签名</th><th>导入时间</th><th>状态</th><th>操作</th></tr></thead><tbody>
    ${data.users.map(u => `<tr data-id="${u.id}">
      <td>${uname(u.username, u.role)}${u.id === myId ? ' <span class="tag info">我</span>' : ''}</td>
      <td>${u.role === 'admin' ? statusTag('管理员', 'ok') : statusTag('学生', 'info')}</td>
      <td>${esc(u.signature || '—')}</td>
      <td>${fmtDate(u.created_at)}</td>
      <td>${u.banned ? statusTag('封禁至 ' + fmt(u.ban_until), 'bad') : statusTag('正常', 'ok')}</td>
      <td><div class="actions">
        ${u.id !== myId ? `<button class="small" data-act="role">${u.role === 'admin' ? '降为学生' : '设为管理员'}</button>` : ''}
        <button class="small" data-act="uname">改 ID</button>
        <button class="small" data-act="pw">重置密码</button>
        ${u.role !== 'admin' && !u.banned ? `<button class="small danger" data-act="ban">封禁</button>` : ''}
        ${u.role !== 'admin' && u.id !== myId ? `<button class="small danger" data-act="del">删除用户</button>` : ''}
      </div></td></tr>`).join('')}
  </tbody></table>`;
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const u = data.users.find(x => String(x.id) === id);
    if (btn.dataset.act === 'role') {
      const toAdmin = u.role !== 'admin';
      if (!await askConfirm('修改身份', toAdmin ? `将 ${u.username} 设为管理员？` : `将 ${u.username} 降为学生？`)) return;
      try {
        await api(`/api/admin/users/${id}/role`, { method: 'PATCH', body: { role: toAdmin ? 'admin' : 'student' } });
        toast('已修改'); render();
      } catch (err) { toast(err.message, false); }
      return;
    }
    if (btn.dataset.act === 'uname') {
      const name = await askText({ title: `修改 ${u.username} 的 ID`, label: '新 ID（3-24 个字符，中英文、数字、下划线或短横线）', multiline: false, required: true });
      if (name === null) return;
      try {
        const r = await api(`/api/admin/users/${id}/username`, { method: 'PATCH', body: { username: name.trim() } });
        toast(r.msg || 'ID 已修改'); render();
      } catch (err) { toast(err.message, false); }
      return;
    }
    if (btn.dataset.act === 'pw') {
      const pw = await askText({ title: `重置 ${u.username} 的密码`, label: '新密码（至少 6 位）', multiline: false, required: true });
      if (pw === null) return;
      try { await api(`/api/admin/users/${id}/password`, { method: 'POST', body: { password: pw } }); toast('密码已重置'); }
      catch (err) { toast(err.message, false); }
      return;
    }
    if (btn.dataset.act === 'ban') {
      const ban = await askBanDays(`封禁 ${u.username}`);
      if (!ban) return;
      await api(`/api/admin/users/${id}/ban`, { method: 'POST', body: ban });
      toast(`已封禁 ${u.username} ${ban.days} 天`); render();
      return;
    }
    if (btn.dataset.act === 'del') {
      // 两次确认：先输管理员自己的登录密码，再点确认框
      const pw = await askText({ title: `删除用户 ${u.username}（第 1 步 / 共 2 步）`, label: '请输入你自己的管理员登录密码', multiline: false, required: true, okText: '下一步' });
      if (pw === null) return;
      if (!await askConfirm(`删除用户 ${u.username}（第 2 步 / 共 2 步）`, '该用户发布的所有内容将一并清除，此操作不可恢复。')) return;
      try {
        const r = await api(`/api/admin/users/${id}`, { method: 'DELETE', body: { password: pw, confirm: true } });
        toast(r.msg || '已删除'); render(); updateHeader();
      } catch (err) { toast(err.message, false); }
    }
  };
  view.querySelector('#u-pager').appendChild(pager(data.total, page, 15, data.has_more, n => VIEWS.users(view, n, q)));
};

// ---------- 导入成员名单 ----------
VIEWS.import = async view => {
  view.innerHTML = `
    <div class="card">
      <p>上传 <b>.xlsx</b> 文件批量创建账号。列顺序固定：<b>第一列密码、第二列用户名、第三列权限代码</b>（0=管理员，留空或 1/2/3 默认学生）。</p>
      <p class="muted">逐行校验：不合规行自动跳过并提示原因（用户名已存在 / 超长或含非法字符 / 密码不足 6 位 / 权限代码无效）；重复导入不会覆盖已有账号；权限代码 0 计入管理员 5 位上限。</p>
      <div class="row" style="margin-top:12px">
        <input type="file" id="imp-file" accept=".xlsx" />
        <button class="primary" id="imp-btn">开始导入</button>
      </div>
      <p id="imp-summary" style="font-weight:600"></p>
      <div id="imp-result"></div>
    </div>`;
  view.querySelector('#imp-btn').onclick = async () => {
    const file = view.querySelector('#imp-file').files[0];
    if (!file) { toast('请先选择 .xlsx 文件', false); return; }
    const fd = new FormData();
    fd.append('file', file);
    const btn = view.querySelector('#imp-btn');
    btn.disabled = true; btn.textContent = '导入中…';
    try {
      const r = await api('/api/admin/users/import', { method: 'POST', body: fd });
      view.querySelector('#imp-summary').textContent = r.msg;
      view.querySelector('#imp-summary').style.color = 'var(--accent)';
      view.querySelector('#imp-result').innerHTML = `
        ${r.imported.length ? `<h3>导入成功（${r.imported_count}）</h3><table><thead><tr><th>行号</th><th>用户名</th><th>身份</th></tr></thead><tbody>
          ${r.imported.map(i => `<tr><td>${i.row}</td><td>${uname(i.username, i.role)}</td><td>${esc(i.role_label)}</td></tr>`).join('')}</tbody></table>` : ''}
        ${r.skipped.length ? `<h3 style="margin-top:16px">跳过的行（${r.skipped_count}）</h3><table><thead><tr><th>行号</th><th>用户名</th><th>原因</th></tr></thead><tbody>
          ${r.skipped.map(i => `<tr><td>${i.row}</td><td>${esc(i.username) || '—'}</td><td style="color:var(--danger)">${esc(i.reason)}</td></tr>`).join('')}</tbody></table>` : ''}`;
      toast(r.msg); updateHeader();
    } catch (e) { toast(e.message, false); }
    btn.disabled = false; btn.textContent = '开始导入';
  };
};

// ---------- 站点设置 ----------
VIEWS.settings = async view => {
  const data = await api('/api/admin/settings');
  view.innerHTML = `
    <div class="card">
      <label>使用规则（Markdown，全站可见）</label>
      <textarea id="set-rules" style="width:100%;min-height:200px">${esc(data.rules_md)}</textarea>
      <div class="grid2" style="margin-top:12px">
        <div><label>高危词库（逗号或换行分隔；用户提交内容时实时拦截，禁止保存）</label>
          <textarea id="set-high" style="width:100%;min-height:90px">${esc(data.words_high)}</textarea></div>
        <div><label>中危词库（逗号或换行分隔；正常发布但自动生成举报，每日扫描命中自动隐藏）</label>
          <textarea id="set-low" style="width:100%;min-height:90px">${esc(data.words_low)}</textarea></div>
      </div>
      <div style="margin-top:14px"><button class="primary" id="set-save">保存设置</button></div>
    </div>`;
  view.querySelector('#set-save').onclick = async () => {
    await api('/api/admin/settings', { method: 'PATCH', body: {
      rules_md: view.querySelector('#set-rules').value,
      words_high: view.querySelector('#set-high').value,
      words_low: view.querySelector('#set-low').value,
    } });
    toast('设置已保存');
  };
};

// ---------- 意见箱 ----------
VIEWS.feedback = async (view, page = 1, status = window._fbStatus || 'all') => {
  window._fbStatus = status;
  const data = await api(`/api/feedback?status=${status}&page=${page}&per_page=10`);
  view.innerHTML = `
    <div class="filters">${['all', 'new', 'read', 'archived'].map(k =>
      `<button class="small ${status === k ? 'primary' : ''}" data-st="${k}">${{ all: '全部', new: '未读', read: '已读/已处理', archived: '已归档' }[k]} (${k === 'all' ? (data.counts.total ?? data.total) : (data.counts[k] ?? 0)})</button>`).join('')}</div>
    <div id="fb-list"></div><div id="fb-pager"></div>`;
  view.querySelectorAll('[data-st]').forEach(b => b.onclick = () => VIEWS.feedback(view, 1, b.dataset.st));
  const list = view.querySelector('#fb-list');
  if (!data.notes.length) { list.innerHTML = '<p class="empty">暂无意见</p>'; return; }
  list.innerHTML = data.notes.map(n => `<div class="card" data-id="${n.receipt}">
    <div class="row">${{ new: statusTag('未读', 'warn'), read: statusTag('已处理', 'ok'), archived: statusTag('已归档', 'info') }[n.status] || statusTag(n.status, 'info')}
      <span class="muted">回执 ${esc(n.receipt)} · ${esc(n.date)}</span></div>
    <div class="bodytext" style="max-height:150px">${esc(n.content)}</div>
    <div class="actions">
      ${n.status === 'new' ? `<button class="small primary" data-act="handle">标记已处理</button>` : ''}
      ${n.status === 'archived'
        ? `<button class="small" data-act="restore">恢复为已处理</button>`
        : `<button class="small" data-act="archive">归档</button>`}
      <button class="small danger" data-act="del">删除意见</button>
    </div></div>`).join('');
  list.onclick = async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const receipt = btn.closest('[data-id]').dataset.id;
    if (btn.dataset.act === 'handle') {
      await api(`/api/feedback/${receipt}/handle`, { method: 'POST' });
      toast('已标记为处理'); render();
      return;
    }
    if (btn.dataset.act === 'archive' || btn.dataset.act === 'restore') {
      const status = btn.dataset.act === 'archive' ? 'archived' : 'read';
      await api(`/api/feedback/${receipt}`, { method: 'PATCH', body: { status } });
      toast(btn.dataset.act === 'archive' ? '已归档' : '已恢复');
      render();
      return;
    }
    if (!await askConfirm('删除意见', '确定删除这条匿名意见？')) return;
    await api(`/api/feedback/${receipt}`, { method: 'DELETE' });
    toast('已删除'); render();
  };
  view.querySelector('#fb-pager').appendChild(pager(data.total, page, 10, data.has_more, n => VIEWS.feedback(view, n, status)));
};

// ---------- 公示栏 ----------
VIEWS.board = async view => {
  const data = await api('/api/site/board?per_page=50');
  view.innerHTML = `
    <div class="grid2">
      <div class="card"><h3 style="margin:0 0 10px">删除记录（${data.deletions_total}）</h3>
        ${data.deletions.length ? `<table><thead><tr><th>文章</th><th>理由</th><th>删除者</th><th>时间</th></tr></thead><tbody>
          ${data.deletions.map(d => `<tr><td>${esc(d.title)}</td><td>${esc(d.reason)}</td><td>${esc(d.admin)}</td><td>${fmt(d.created_at)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted">暂无</p>'}</div>
      <div class="card"><h3 style="margin:0 0 10px">编辑记录（${data.edits_total}）</h3>
        ${data.edits.length ? `<table><thead><tr><th>被编辑文章</th><th>理由</th><th>编辑者</th><th>时间</th></tr></thead><tbody>
          ${data.edits.map(d => `<tr><td>${esc(d.page_title)}</td><td>${esc(d.reason)}</td><td>${esc(d.editor)}</td><td>${fmt(d.created_at)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted">暂无</p>'}</div>
    </div>`;
};

// ---------- 启动 ----------
(async function boot() {
  const me = await checkSession();
  if (!me) return;
  $('#console').hidden = false;
  $('#me-name').textContent = me.username + ' · 管理员';
  buildTabs();
  window.addEventListener('hashchange', render);
  render();
  updateHeader();
  setInterval(async () => { try { const d = await api('/api/admin/online'); $('#online-count').textContent = d.count; } catch (e) {} }, 60000);
})();
