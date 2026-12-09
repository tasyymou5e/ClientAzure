// Wizard engine: state, form rendering, validation, live file output, copy/download/zip.
{
  const U = window.U, WZ = window.WIZARDS;
  const $ = s => document.querySelector(s);
  const KEY = 'azw.v1';
  let S = {};
  try { S = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { S = {}; }
  if (window.claude?.hot?.data?.answers) S = window.claude.hot.data;
  S.answers = S.answers || {}; S.step = S.step || {}; S.file = S.file || {}; S.done = S.done || {}; S.az = S.az || null; S.does = S.does || {}; S.view = S.view || {};
  window.claude?.hot?.snapshot?.(() => S);

  let cur = WZ[0], onHome = false, outTimer = 0, resetArmed = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ } };
  const clone = v => JSON.parse(JSON.stringify(v));
  const fieldsOf = w => w.steps.flatMap(s => s.fields);
  const emptyFor = f => (f.type === 'multi' || f.type === 'table') ? [] : f.type === 'toggle' ? false : '';
  const defaults = w => { const a = {}; for (const f of fieldsOf(w)) a[f.id] = clone(typeof f.def === 'function' ? f.def() : f.def ?? emptyFor(f)); return a; };
  function ans(w) {
    if (!S.answers[w.id]) S.answers[w.id] = defaults(w);
    const a = S.answers[w.id], d = defaults(w);
    for (const k in d) if (!(k in a)) a[k] = d[k];
    return a;
  }
  const shown = (f, a) => { try { return !f.show || f.show(a); } catch (e) { return true; } };
  const opt = o => Array.isArray(o) ? o : [o, o];
  const opts = (o, a) => (typeof o === 'function' ? o(a) : o) || [];

  function errors(w, si, a) {
    const out = {};
    for (const f of w.steps[si].fields) {
      if (!shown(f, a)) continue;
      const v = a[f.id];
      if (f.req && (v === '' || v == null || (Array.isArray(v) && !v.length))) { out[f.id] = 'Required'; continue; }
      if (f.check) { let m = ''; try { m = f.check(v, a); } catch (e) { m = e.message; } if (m) out[f.id] = m; }
    }
    return out;
  }
  const stepOk = (w, si, a) => !Object.keys(errors(w, si, a)).length;

  // ---------- rail ----------
  function rail() {
    const az = window.AZ?.state, conn = az ? `Connected${az.upn ? ' as ' + U.esc(az.upn) : ''}` : 'Not connected to Azure';
    $('#rail').innerHTML = `<a href="#home" class="wz home${onHome ? ' on' : ''}"${onHome ? ' aria-current="page"' : ''}><b>Home</b><small>Connect to Azure, read what exists, fill the wizards</small><em class="${az ? 'ok' : ''}">${conn}</em></a>` + WZ.map(w => {
      const a = ans(w), n = w.steps.length, ok = w.steps.filter((_, i) => stepOk(w, i, a)).length;
      const st = S.done[w.id] ? 'Complete' : `Step ${(S.step[w.id] || 0) + 1} of ${n}`;
      const on = !onHome && w === cur;
      return `<a href="#${w.id}" class="wz${on ? ' on' : ''}"${on ? ' aria-current="page"' : ''}>
        <b>${U.esc(w.name)}</b><small>${U.esc(w.tag)}</small>
        <span class="meter" aria-label="${ok} of ${n} steps valid"><i style="width:${Math.round(ok / n * 100)}%"></i></span>
        <em class="${S.done[w.id] ? 'ok' : ''}">${st}</em></a>`;
    }).join('');
  }

  // ---------- form ----------
  function field(f, a) {
    const v = a[f.id], id = `f-${cur.id}-${f.id}`, hid = shown(f, a) ? '' : ' hidden';
    const help = f.help ? `<p class="fhelp" id="${id}-h">${f.help}</p>` : '';
    const err = `<p class="err" id="${id}-e"></p>`;
    const req = f.req ? '<span class="req" aria-hidden="true">*</span>' : '';
    const desc = `aria-describedby="${id}-e${f.help ? ` ${id}-h` : ''}"`;
    if (f.type === 'toggle') return `<div class="fld tog" data-f="${f.id}"${hid}><label class="sw" for="${id}"><input type="checkbox" role="switch" id="${id}" data-k="${f.id}"${v ? ' checked' : ''} ${desc}><span class="knob" aria-hidden="true"></span><span>${U.esc(f.label)}</span></label>${help}${err}</div>`;
    if (f.type === 'multi') return `<fieldset class="fld" data-f="${f.id}"${hid}><legend>${U.esc(f.label)}${req}</legend>${help}<div class="chips">${opts(f.options, a).map(o => { const [val, txt] = opt(o); return `<label class="chip"><input type="checkbox" data-m="${f.id}" value="${U.esc(val)}"${v.includes(val) ? ' checked' : ''}><span>${U.esc(txt)}</span></label>`; }).join('')}</div>${err}</fieldset>`;
    if (f.type === 'table') return table(f, v, a, hid, help, err);
    let ctl;
    if (f.type === 'select') ctl = `<select id="${id}" data-k="${f.id}" ${desc}>${opts(f.options, a).map(o => { const [val, txt] = opt(o); return `<option value="${U.esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${U.esc(txt)}</option>`; }).join('')}</select>`;
    else if (f.type === 'textarea') ctl = `<textarea id="${id}" data-k="${f.id}" rows="${f.rows || 3}" ${desc}>${U.esc(v)}</textarea>`;
    else ctl = `<input id="${id}" data-k="${f.id}" type="${f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}"${f.type === 'number' ? ` inputmode="numeric"${f.min != null ? ` min="${f.min}"` : ''}${f.max != null ? ` max="${f.max}"` : ''}` : ''} value="${U.esc(v)}" spellcheck="false" autocomplete="off" ${desc}>`;
    return `<div class="fld${f.wide ? ' wide' : ''}" data-f="${f.id}"${hid}><label for="${id}">${U.esc(f.label)}${req}</label>${help}${ctl}${err}</div>`;
  }
  function table(f, rows, a, hid, help, err) {
    const cell = (c, r, ri) => {
      const v = r[c.key] ?? '', at = `data-t="${f.id}" data-r="${ri}" data-c="${c.key}" aria-label="${U.esc(c.label)}, row ${ri + 1}"`;
      if (c.type === 'select') { const os = opts(c.options, a); const ch = Math.min(28, Math.max(...os.map(o => String(opt(o)[1]).length), 4) + 4); return `<select ${at} style="min-width:${c.w || ch}ch">${os.map(o => { const [val, txt] = opt(o); return `<option value="${U.esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${U.esc(txt)}</option>`; }).join('')}</select>`; }
      if (c.type === 'check') return `<input type="checkbox" ${at}${v ? ' checked' : ''}>`;
      return `<input type="${c.type === 'number' ? 'number' : 'text'}" ${at} value="${U.esc(v)}" style="width:${c.w || 10}ch" spellcheck="false" autocomplete="off">`;
    };
    return `<fieldset class="fld wide" data-f="${f.id}"${hid}><legend>${U.esc(f.label)}</legend>${help}
      <div class="scroll tbl"><table><thead><tr>${f.cols.map(c => `<th scope="col">${U.esc(c.label)}</th>`).join('')}<th scope="col"><span class="sr">Remove</span></th></tr></thead>
      <tbody>${rows.map((r, ri) => `<tr>${f.cols.map(c => `<td>${cell(c, r, ri)}</td>`).join('')}<td><button type="button" class="x" data-del="${f.id}" data-r="${ri}" aria-label="Remove row ${ri + 1}">&times;</button></td></tr>`).join('')}
      ${rows.length ? '' : `<tr><td colspan="${f.cols.length + 1}" class="empty">No rows yet.</td></tr>`}</tbody></table></div>
      <button type="button" class="btn sm" data-add="${f.id}">Add row</button>${err}</fieldset>`;
  }
  function form() {
    const w = cur, a = ans(w), si = Math.min(S.step[w.id] || 0, w.steps.length - 1), st = w.steps[si];
    const cl = S.view[w.id] === 'clean' && !!window.CLEANUP;
    const head = `<div class="fh"><h1>${U.esc(w.name)}</h1><p>${w.blurb}</p></div>${does(w)}
      <ol class="steps">${w.steps.map((s, i) => { const on = !cl && i === si; return `<li><button type="button" data-step="${i}" class="${on ? 'on' : ''}${stepOk(w, i, a) ? ' ok' : ''}"${on ? ' aria-current="step"' : ''}>${U.esc(s.title)}<small class="sc" data-sc="${i}">${costTag(w, i, a)}</small></button></li>`; }).join('')}
      ${window.CLEANUP ? `<li class="clli"><button type="button" data-clean class="clb${cl ? ' on' : ''}"${cl ? ' aria-current="step"' : ''}>Clean up</button></li>` : ''}</ol>`;
    if (cl) { $('#form').innerHTML = head + window.CLEANUP.panel(w); return; }
    $('#form').innerHTML = `${head}
      <form id="f" novalidate><h2 tabindex="-1">${U.esc(st.title)}</h2>${st.help ? `<p class="shelp">${st.help}</p>` : ''}
      <div class="fields">${st.fields.map(f => field(f, a)).join('')}</div>
      <div id="costp">${costPanel()}</div>
      <div class="nav"><button type="button" class="btn" data-go="-1"${si ? '' : ' disabled'}>Back</button>
      <button type="button" class="btn quiet" id="reset">Reset this wizard</button><span class="grow"></span>
      <button type="submit" class="btn primary">${si === w.steps.length - 1 ? 'Finish' : 'Next step'}</button></div></form>`;
  }
  // Cost of the current step, and of the whole wizard on the last step or once it is finished.
  const costTag = (w, i, a) => { if (!window.COST) return ''; const m = window.COST.estimate(w, a).steps[i]?.monthly || 0; return m ? window.COST.usd(m) + '/mo' : ''; };
  function costPanel() {
    if (!window.COST) return '';
    const w = cur, a = ans(w), si = Math.min(S.step[w.id] || 0, w.steps.length - 1);
    return window.COST.stepPanel(w, si, a) + (si === w.steps.length - 1 || S.done[w.id] ? window.COST.summary(w, a, !!S.done[w.id]) : '');
  }
  function refreshCost() {
    const el = $('#costp'); if (el) el.innerHTML = costPanel();
    const a = ans(cur); document.querySelectorAll('#form [data-sc]').forEach(x => { x.textContent = costTag(cur, +x.dataset.sc, a); });
  }
  // What this wizard does: its steps, the files it writes, and what came from Azure.
  function does(w) {
    const ch = S.az?.changes?.[w.id] || [], { list } = files();
    const src = ch.length
      ? `<p class="src ok">${ch.length} answer${ch.length === 1 ? '' : 's'} filled from Azure tenant ${U.esc(S.az.tenantName || S.az.tenant || '')} on ${U.esc(new Date(S.az.at).toLocaleString())}:</p><ul class="chg">${ch.map(c => `<li><b>${U.esc(c.label)}</b> ${U.esc(c.to)}</li>`).join('')}</ul>`
      : `<p class="src">${S.az ? 'Azure was read, but nothing there applied to this wizard, so it' : 'This wizard'} uses the sample answers until you change them. <a href="#home">Connect on Home</a> to fill it from your tenant, or just edit the answers and run it.</p>`;
    return `<details class="does" id="does"${S.does[w.id] === false ? '' : ' open'}><summary>What this wizard does</summary>
      <ol class="dsteps">${w.steps.map((s, i) => `<li><b>${U.esc(s.title)}</b>${s.help ? ` <span>${s.help}</span>` : ''}${i === w.steps.length - 1 ? ' <span>Then it writes the files on the right; nothing is deployed.</span>' : ''}</li>`).join('')}${window.CLEANUP ? '<li><b>Clean up</b> <span>When you are done, finds what it built in Azure and removes it, so nothing keeps running or billing.</span></li>' : ''}</ol>
      <p class="dfiles">Writes ${list.length} files: ${list.map(f => `<code>${U.esc(f.path)}</code>`).join(' ')}</p>${src}</details>`;
  }
  function showErrors(map) {
    document.querySelectorAll('#f .err').forEach(e => { e.textContent = ''; });
    document.querySelectorAll('#f [aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
    for (const [k, m] of Object.entries(map)) {
      const e = document.getElementById(`f-${cur.id}-${k}-e`); if (e) e.textContent = m;
      const c = document.getElementById(`f-${cur.id}-${k}`); if (c) c.setAttribute('aria-invalid', 'true');
    }
  }
  function refreshVisibility() {
    const a = ans(cur);
    for (const f of fieldsOf(cur)) { const el = document.querySelector(`#f [data-f="${f.id}"]`); if (el) el.hidden = !shown(f, a); }
  }

  // ---------- output ----------
  function lang(p) { const e = p.split('.').pop(); return ['tf', 'hcl', 'yml', 'yaml', 'ps1', 'sh', 'tflint', 'gitignore'].includes(e) || p.endsWith('CODEOWNERS') ? '#' : ['bicep', 'bicepparam', 'json'].includes(e) ? '//' : e === 'md' ? 'md' : ''; }
  function hl(body, p) {
    const L = lang(p);
    return body.split('\n').map(line => {
      const e = U.esc(line), t = line.trimStart();
      if (L === 'md') return /^#{1,6}\s/.test(t) ? `<span class="h">${e}</span>` : /^\|/.test(t) ? `<span class="t">${e}</span>` : e;
      if ((L === '#' && t.startsWith('#')) || (L === '//' && t.startsWith('//'))) return `<span class="c">${e}</span>`;
      return e.replace(/(&quot;(?:[^&\\]|\\.|&(?!quot;))*?&quot;)/g, '<span class="s">$1</span>');
    }).join('\n');
  }
  function files() {
    try { const a = ans(cur); return { list: cur.files(a).filter(Boolean).concat(window.COST ? window.COST.files(cur, a) : [], window.CLEANUP ? window.CLEANUP.files(cur, a) : []), err: '' }; } catch (e) { return { list: [], err: e.message }; }
  }
  function out() {
    const { list, err } = files();
    let sel = S.file[cur.id]; if (!list.some(f => f.path === sel)) sel = list[0]?.path;
    const f = list.find(x => x.path === sel);
    const pre = $('#code')?.parentElement, keep = pre && pre.dataset.p === sel ? [pre.scrollTop, pre.scrollLeft] : [0, 0];
    const total = list.reduce((s, x) => s + x.body.split('\n').length, 0);
    $('#out').innerHTML = `<div class="oh"><div><h2>Generated files</h2><p>${list.length} files, ${total.toLocaleString()} lines. Updates as you type.</p></div>
      <div class="acts"><button type="button" class="btn" id="cpall"${list.length ? '' : ' disabled'}>Copy all</button><button type="button" class="btn" id="zip"${list.length ? '' : ' disabled'}>Download .zip</button></div></div>
      ${err ? `<p class="gerr" role="alert">Can't generate yet: ${U.esc(err)}</p>` : ''}
      <div class="tree" role="tablist" aria-label="Files">${list.map(x => { const i = x.path.lastIndexOf('/'); return `<button type="button" role="tab" aria-selected="${x.path === sel}" data-file="${U.esc(x.path)}"><span>${U.esc(x.path.slice(0, i + 1))}</span>${U.esc(x.path.slice(i + 1))}</button>`; }).join('')}</div>
      ${f ? `<div class="code" role="tabpanel"><div class="ch"><code>${U.esc(f.path)}</code><span>${f.body.split('\n').length} lines</span><button type="button" class="btn sm" id="cp">Copy</button><button type="button" class="btn sm" id="dl">Download</button></div>
      <pre data-p="${U.esc(f.path)}"><code id="code">${hl(f.body, f.path)}</code></pre></div>` : '<p class="empty">Fill in the steps on the left to generate files.</p>'}
      <p class="note">Downloads may be blocked when this page is embedded; Copy always works. Open index.html locally for zip downloads.</p>`;
    const npre = $('#code')?.parentElement; if (npre) { npre.scrollTop = keep[0]; npre.scrollLeft = keep[1]; }
  }
  const queueOut = () => { clearTimeout(outTimer); outTimer = setTimeout(() => { out(); rail(); refreshCost(); }, 180); };

  // ---------- clipboard, download, zip ----------
  async function copy(text, btn) {
    const label = btn.textContent;
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e2) { /* ignore */ } t.remove();
    }
    btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = label; }, 1400);
  }
  function download(name, blob) {
    try { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); } catch (e) { /* blocked by sandbox */ }
  }
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(list) {
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    const d = new Date(), dt = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), tm = (d.getHours() << 11) | (d.getMinutes() << 5);
    for (const f of list) {
      const name = enc.encode(f.path), data = enc.encode(f.body), c = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, tm, true); h.setUint16(12, dt, true);
      h.setUint32(14, c, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h, name, data);
      const e = new DataView(new ArrayBuffer(46));
      e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint16(12, tm, true); e.setUint16(14, dt, true);
      e.setUint32(16, c, true); e.setUint32(20, data.length, true); e.setUint32(24, data.length, true); e.setUint16(28, name.length, true); e.setUint32(42, off, true);
      dir.push(e, name); off += 30 + name.length + data.length;
    }
    const size = dir.reduce((s, p) => s + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, list.length, true); end.setUint16(10, list.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...dir, end], { type: 'application/zip' });
  }

  // ---------- events ----------
  function setVal(t) {
    const a = ans(cur);
    if (t.dataset.k) {
      const f = fieldsOf(cur).find(x => x.id === t.dataset.k), prev = a[t.dataset.k];
      a[t.dataset.k] = f.type === 'toggle' ? t.checked : f.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value;
      // onSet(a, prev) lets a field update other answers (e.g. swap table defaults); true = redraw the form
      if (f.onSet && prev !== a[t.dataset.k] && f.onSet(a, prev)) { S.done[cur.id] = false; save(); form(); queueOut(); return; }
    } else if (t.dataset.m) {
      a[t.dataset.m] = [...document.querySelectorAll(`#f [data-m="${t.dataset.m}"]:checked`)].map(x => x.value);
    } else if (t.dataset.t) {
      const f = fieldsOf(cur).find(x => x.id === t.dataset.t), c = f.cols.find(x => x.key === t.dataset.c);
      a[t.dataset.t][+t.dataset.r][t.dataset.c] = c.type === 'check' ? t.checked : c.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value;
    } else return;
    S.done[cur.id] = false; save(); refreshVisibility(); queueOut();
  }
  function go(i) {
    S.step[cur.id] = Math.max(0, Math.min(cur.steps.length - 1, i)); save(); form(); rail();
    $('#f h2')?.focus?.();
  }
  const formEl = $('#form');
  formEl.addEventListener('input', e => setVal(e.target));
  formEl.addEventListener('toggle', e => { if (e.target.id === 'does') { S.does[cur.id] = e.target.open; save(); } }, true);
  formEl.addEventListener('change', e => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') setVal(e.target); });
  formEl.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const a = ans(cur);
    if (b.hasAttribute('data-clean')) { S.view[cur.id] = 'clean'; save(); form(); document.querySelector('#clean h2')?.focus?.(); }
    else if (b.dataset.step) { S.view[cur.id] = ''; go(+b.dataset.step); }
    else if (b.dataset.go) go((S.step[cur.id] || 0) + +b.dataset.go);
    else if (b.dataset.add) { const f = fieldsOf(cur).find(x => x.id === b.dataset.add); const row = {}; for (const c of f.cols) row[c.key] = c.type === 'check' ? false : c.def ?? (c.type === 'select' ? opt(opts(c.options, a)[0] || '')[0] : ''); a[f.id].push(row); save(); form(); queueOut(); }
    else if (b.dataset.del) { a[b.dataset.del].splice(+b.dataset.r, 1); save(); form(); queueOut(); }
    else if (b.id === 'reset') {
      if (!resetArmed) { resetArmed = true; b.textContent = 'Click again to reset'; setTimeout(() => { resetArmed = false; if (b.isConnected) b.textContent = 'Reset this wizard'; }, 3000); return; }
      resetArmed = false; S.answers[cur.id] = defaults(cur); S.step[cur.id] = 0; S.done[cur.id] = false; save(); form(); out(); rail();
    }
  });
  formEl.addEventListener('submit', e => {
    e.preventDefault();
    const a = ans(cur), si = S.step[cur.id] || 0, er = errors(cur, si, a);
    showErrors(er);
    if (Object.keys(er).length) { document.getElementById(`f-${cur.id}-${Object.keys(er)[0]}`)?.focus(); return; }
    if (si < cur.steps.length - 1) go(si + 1);
    else {
      const bad = cur.steps.findIndex((_, i) => !stepOk(cur, i, a));
      if (bad >= 0) { go(bad); showErrors(errors(cur, bad, a)); return; }
      S.done[cur.id] = true; save(); rail(); refreshCost(); $('#out').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#costp .total')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  $('#out').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const { list } = files(), f = list.find(x => x.path === (S.file[cur.id] && list.some(y => y.path === S.file[cur.id]) ? S.file[cur.id] : list[0]?.path));
    if (b.dataset.file) { S.file[cur.id] = b.dataset.file; save(); out(); }
    else if (b.id === 'cp' && f) copy(f.body, b);
    else if (b.id === 'dl' && f) download(f.path.split('/').pop(), new Blob([f.body], { type: 'text/plain' }));
    else if (b.id === 'cpall') copy(list.map(x => `===== ${x.path} =====\n${x.body}`).join('\n'), b);
    else if (b.id === 'zip') download(`${cur.id}.zip`, zip(list));
  });

  // Export / import answers
  const dlg = $('#dlg'), ta = $('#dlg-text');
  $('#export').addEventListener('click', () => { $('#dlg-title').textContent = 'Export answers'; $('#dlg-apply').hidden = true; $('#dlg-msg').textContent = 'Copy this JSON to keep or share your answers for all six wizards.'; ta.value = JSON.stringify(S.answers, null, 2); ta.readOnly = true; dlg.showModal(); });
  $('#import').addEventListener('click', () => { $('#dlg-title').textContent = 'Import answers'; $('#dlg-apply').hidden = false; $('#dlg-msg').textContent = 'Paste JSON exported from this tool. It replaces answers for the wizards it contains.'; ta.value = ''; ta.readOnly = false; dlg.showModal(); });
  $('#dlg-copy').addEventListener('click', e => copy(ta.value, e.currentTarget));
  $('#dlg-close').addEventListener('click', () => dlg.close());
  $('#dlg-apply').addEventListener('click', () => {
    try {
      const data = JSON.parse(ta.value);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected an object keyed by wizard id');
      let n = 0; for (const w of WZ) if (data[w.id] && typeof data[w.id] === 'object') { S.answers[w.id] = data[w.id]; S.done[w.id] = false; n++; }
      if (!n) throw new Error('No known wizard ids found');
      save(); dlg.close(); route();
    } catch (err) { $('#dlg-msg').textContent = 'Could not import: ' + err.message; }
  });

  function route() {
    const id = location.hash.slice(1), w = WZ.find(x => x.id === id);
    onHome = !w;
    $('#home').hidden = !onHome; $('.work').hidden = onHome;
    if (onHome) { rail(); window.HOME?.render($('#home')); return; }
    cur = w; S.last = cur.id; save(); rail(); form(); out();
  }
  // Shared with the home page.
  window.APP = {
    S, WZ, ans, save, fieldsOf, stepOk, route, rail,
    optionValues: (w, key) => { const f = fieldsOf(w).find(x => x.id === key); return f && f.options ? opts(f.options, ans(w)).map(o => String(opt(o)[0])) : null; },
  };
  window.AZ?.on(() => { if (onHome) route(); else rail(); });
  window.addEventListener('hashchange', route);
  route();
}
