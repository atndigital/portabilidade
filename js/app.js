/* Painel de Portabilidade ATN — interface, dados compartilhados (Supabase) e exportações. */
(function () {
  'use strict';
  const CFG = window.PP_CONFIG;
  const sb = window.supabase.createClient(CFG.url, CFG.anon, { auth: { persistSession: true, autoRefreshToken: true } });
  window.__sb = sb;

  /* ================= utilidades ================= */
  const $ = s => document.querySelector(s);
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); if (attrs) for (const k in attrs) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); } kids.flat().forEach(c => c != null && c !== false && e.append(c instanceof Node ? c : document.createTextNode(String(c)))); return e; };
  const pct = (a, b) => b ? a / b : null;
  const fP = v => v == null || isNaN(v) ? '–' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  const fI = v => v == null || isNaN(v) ? '–' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const fD = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '–';
  const fDT = d => d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
  const dn = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const nd = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const pad = n => String(n).padStart(2, '0');
  const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hmLocal = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesNome = ym => MESES[+ym.slice(5, 7) - 1] + '/' + ym.slice(0, 4);
  const EMPS = ['ATN', 'DAHA'];
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const colEmp = e => css(e === 'ATN' ? '--atn' : e === 'DAHA' ? '--daha' : '--tot');
  const count = (arr, f) => { let n = 0; for (const r of arr) if (f(r)) n++; return n; };
  const groupBy = (arr, f) => { const m = new Map(); for (const r of arr) { const k = f(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
  const LS = { get(k, d) { try { const v = localStorage.getItem('pp_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('pp_' + k, JSON.stringify(v)); } catch (e) {} } };
  function toast(t) { const d = el('div', { class: 'toast', text: t }); document.body.append(d); setTimeout(() => d.remove(), 5000); }
  function baixar(nome, blob) { const a = el('a', { href: URL.createObjectURL(blob), download: nome }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  /* ================= estado ================= */
  const CHAVE = { vendas: 'V', entregas: 'EF', conectadas: 'C', gross_atn: 'GA', gross_daha: 'GD' };
  let ME = null, PAPEL = null, EFD = null, RAW = { V: null, EF: null, E: null, C: null, GA: null, GD: null, G: null }, CARGAS = {}, REF_E = null, HOJE = null;
  const F = { mes: '', emp: '', eq: '', uf: '', ini: '', fim: '' };
  let TAB = (location.hash || '').slice(1) || 'geral';
  const charts = [];
  const podeEditar = () => PAPEL === 'admin' || PAPEL === 'editor';

  /* ================= cache local (IndexedDB) ================= */
  const IDB = {
    db: null,
    open() { return this.db || (this.db = new Promise((res, rej) => { const r = indexedDB.open('pp_cache', 1); r.onupgradeneeded = () => r.result.createObjectStore('c'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); },
    async get(k) { try { const db = await this.open(); return await new Promise(res => { const q = db.transaction('c').objectStore('c').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); } catch (e) { return null; } },
    async set(k, v) { try { const db = await this.open(); await new Promise(res => { const t = db.transaction('c', 'readwrite'); t.objectStore('c').put(v, k); t.oncomplete = res; t.onerror = res; }); } catch (e) {} }
  };
  async function gzip(str) { const s = new Blob([str]).stream().pipeThrough(new CompressionStream('gzip')); return await new Response(s).blob(); }
  async function gunzipText(blob) { const s = blob.stream().pipeThrough(new DecompressionStream('gzip')); return await new Response(s).text(); }

  /* ================= login ================= */
  async function boot() {
    // primeiro acesso: link gerado pela administradora (?primeiro_acesso=...) abre a sessão e pede a senha nova
    const pa = new URLSearchParams(location.search).get('primeiro_acesso');
    if (pa) {
      history.replaceState(null, '', location.pathname + location.hash);
      await sb.auth.signOut().catch(() => {});
      // link do painel (72h): troca pelo código do Supabase na hora; links antigos (código do Supabase direto) seguem funcionando
      let cod = pa;
      if (/^[0-9a-f]{48}$/.test(pa)) { const { data: rg, error: er } = await sb.functions.invoke('pp-usuarios', { body: { acao: 'resgatar', convite: pa } }); cod = !er && rg && rg.acesso ? rg.acesso : null; }
      const { data: v, error: ev } = cod ? await sb.auth.verifyOtp({ token_hash: cod, type: 'recovery' }) : { data: {}, error: true };
      if (ev || !v.session) { await mostrarLogin(); $('#lMsg').className = 'msg err'; $('#lMsg').textContent = 'Este link de primeiro acesso expirou ou já foi usado. Peça um novo link à administradora.'; return; }
      return criarSenha(v.session.user);
    }
    const { data } = await sb.auth.getSession();
    if (data.session) return entrar(data.session.user);
    mostrarLogin();
  }
  async function mostrarLogin() {
    $('#vApp').hidden = true; $('#vLogin').hidden = false;
    try { const { data } = await sb.rpc('pp_tem_admin'); $('#fBoot').hidden = !!data; $('#fLogin').hidden = !data; } catch (e) { $('#fBoot').hidden = true; }
  }
  $('#fLogin').addEventListener('submit', async e => {
    e.preventDefault(); const m = $('#lMsg'); m.className = 'msg'; m.textContent = 'Entrando…';
    const { data, error } = await sb.auth.signInWithPassword({ email: $('#lEmail').value.trim(), password: $('#lSenha').value });
    if (error) { m.className = 'msg err'; m.textContent = 'E-mail ou senha incorretos.'; return; }
    m.textContent = ''; entrar(data.user);
  });
  $('#fBoot').addEventListener('submit', async e => {
    e.preventDefault(); const m = $('#bMsg'); m.className = 'msg'; m.textContent = 'Criando…';
    const email = $('#bEmail').value.trim(), senha = $('#bSenha').value;
    const { data, error } = await sb.functions.invoke('pp-usuarios', { body: { acao: 'bootstrap', email, senha, nome: $('#bNome').value.trim() } });
    const erro = error ? await lerErro(error) : data && data.erro;
    if (erro) { m.className = 'msg err'; m.textContent = erro; return; }
    const r = await sb.auth.signInWithPassword({ email, password: senha });
    if (r.error) { m.className = 'msg err'; m.textContent = 'Administrador criado. Entre com o e-mail e a senha.'; mostrarLogin(); return; }
    entrar(r.data.user);
  });
  async function lerErro(error) { try { const j = await error.context.json(); return j.erro || error.message; } catch (e) { return error.message || 'Erro inesperado.'; } }
  $('#btnSair').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
  $('#btnSenha').addEventListener('click', () => {
    const inp = el('input', { type: 'password', minlength: '8', autocomplete: 'new-password' }), msg = el('span', { class: 'msg' });
    const box = modal('Trocar minha senha', el('div', { class: 'form-row' }, el('label', null, 'Nova senha (mínimo 8 caracteres)', inp),
      el('button', { class: 'btn primary', onclick: async () => { if (inp.value.length < 8) { msg.className = 'msg err'; msg.textContent = 'Use ao menos 8 caracteres.'; return; } const { error } = await sb.auth.updateUser({ password: inp.value }); msg.className = 'msg ' + (error ? 'err' : 'ok'); msg.textContent = error ? error.message : 'Senha alterada.'; } }, 'Salvar'), msg));
    inp.focus(); return box;
  });

  function criarSenha(user) {
    $('#vApp').hidden = true; $('#vLogin').hidden = false; $('#fBoot').hidden = true; $('#fLogin').hidden = true;
    const s1 = el('input', { type: 'password', minlength: '8', autocomplete: 'new-password', required: true }), s2 = el('input', { type: 'password', minlength: '8', autocomplete: 'new-password', required: true });
    const msg = el('span', { class: 'msg' });
    const f = el('form', { id: 'fPrimeiro' }, el('h2', { text: 'Crie sua senha' }), el('p', { class: 'note', text: `Primeiro acesso de ${user.email}. Use ao menos 8 caracteres.` }),
      el('label', null, 'Senha nova', s1), el('label', null, 'Repita a senha', s2), el('button', { class: 'btn primary', type: 'submit' }, 'Salvar senha e entrar'), msg);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (s1.value.length < 8) { msg.className = 'msg err'; msg.textContent = 'Use ao menos 8 caracteres.'; return; }
      if (s1.value !== s2.value) { msg.className = 'msg err'; msg.textContent = 'As duas senhas não são iguais.'; return; }
      const { error } = await sb.auth.updateUser({ password: s1.value });
      if (error) { msg.className = 'msg err'; msg.textContent = 'Não foi possível salvar: ' + error.message; return; }
      sb.functions.invoke('pp-usuarios', { body: { acao: 'convite_usado' } }).catch(() => {}); // o link deixa de valer
      f.remove(); entrar(user);
    });
    $('#fLogin').after(f); s1.focus();
  }

  async function entrar(user) {
    ME = user;
    const { data, error } = await sb.from('pp_usuarios').select('papel, ativo, nome').eq('user_id', user.id).maybeSingle();
    if (error || !data || !data.ativo) {
      $('#vLogin').hidden = false; $('#vApp').hidden = true; $('#fBoot').hidden = true; $('#fLogin').hidden = false;
      $('#lMsg').className = 'msg err'; $('#lMsg').textContent = 'Seu usuário não tem acesso a este painel. Fale com a administradora.';
      await sb.auth.signOut(); return;
    }
    PAPEL = data.papel;
    $('#vLogin').hidden = true; $('#vApp').hidden = false;
    $('#btnUpd').hidden = !podeEditar(); $('#btnUsers').hidden = PAPEL !== 'admin';
    [...document.querySelectorAll('.tab')].forEach(x => x.setAttribute('aria-selected', String(x.dataset.t === TAB)));
    await carregar();
    sb.channel('pp_cargas').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pp_cargas' }, p => {
      clearTimeout(window.__rl); window.__rl = setTimeout(async () => { await carregar(); toast(`Base de ${p.new.tipo} atualizada às ${hmLocal(new Date(p.new.enviado_em))}.`); }, 1500);
    }).subscribe();
    setInterval(() => carregar(true), 10 * 60 * 1000);
  }

  /* ================= carga dos dados ================= */
  async function carregar(silencioso) {
    const { data, error } = await sb.from('pp_cargas').select('id,tipo,path,arquivo,linhas,enviado_em').order('id', { ascending: false }).limit(60);
    if (error) { if (!silencioso) $('#content').replaceChildren(el('div', { class: 'empty' }, el('strong', { text: 'Não foi possível abrir a base' }), el('span', { text: error.message }))); return; }
    const ult = {}; for (const c of data) if (!ult[c.tipo]) ult[c.tipo] = c;
    let mudou = false;
    for (const tipo of Object.keys(CHAVE)) {
      const c = ult[tipo]; if (!c) continue;
      if (CARGAS[tipo] && CARGAS[tipo].id === c.id && RAW[CHAVE[tipo]]) continue;
      let base = null; const cache = await IDB.get(tipo);
      if (cache && cache.id === c.id) base = cache.base;
      else {
        const dl = await sb.storage.from(CFG.bucket).download(c.path);
        if (dl.error) { console.error(dl.error); continue; }
        base = JSON.parse(await gunzipText(dl.data));
        IDB.set(tipo, { id: c.id, base });
      }
      CARGAS[tipo] = c; RAW[CHAVE[tipo]] = PROC.decode(base.t); mudou = true;
      for (const r of RAW[CHAVE[tipo]]) if (r.eq && /^DAHA/i.test(r.eq)) r.emp = 'DAHA'; // bases já publicadas com a regra antiga
    }
    if (!mudou && silencioso) return;
    prepare(); setStatus();
    if (RAW.V || RAW.E || RAW.C) fillFilters();
    await efetividadeCongelada();
    render();
  }
  // SMS Respondido congelado: a planilha leva de 3 a 4 dias para trazer o status das vendas. O dia é regravado a cada
  // upload até ficar com menos de 10% de vendas sem status (vazias); aí congela e não muda mais. Dia que nunca chega
  // a isso congela depois de 7 dias. Dia ainda não congelado vem da planilha atual.
  const VAZ_MAX = 0.1, DIAS_MAX = 7;
  const diaCongelado = (d, dados, diaBase) => {
    let n = 0, s = 0; for (const x of dados) { n += x[5]; s += x[9]; }
    return n > 0 && s / n < VAZ_MAX || dn(diaBase) - dn(d) > DIAS_MAX;
  };
  async function efetividadeCongelada() {
    try {
      if (!RAW.V) return;
      let min = ''; for (const r of RAW.V) if (r.dv && (!min || r.dv < min)) min = r.dv.slice(0, 10);
      const { data, error } = await sb.from('pp_efetividade_dia').select('dia,dados').gte('dia', min || '2000-01-01').order('dia');
      if (error) throw error;
      EFD = new Map((data || []).map(x => [x.dia, x.dados]));
      if (!CARGAS.vendas || !['admin', 'editor'].includes(PAPEL)) return;
      const bh = baseHora(), diaBase = isoLocal(bh);
      const novos = [];
      for (const [d, a] of groupBy(RAW.V.filter(r => r.dv), r => r.dv.slice(0, 10))) {
        if (d >= diaBase) continue; // o dia ainda não acabou
        const fr = EFD.get(d);
        if (fr && diaCongelado(d, fr, diaBase)) continue; // já congelado
        if (a.every(r => !['C', 'P', 'N'].includes(r.pt))) continue; // sem nenhum status ainda
        const g = new Map();
        for (const r of a) {
          const ap = r.sv === 'APROVADA' ? 1 : 0, k = [r.emp, r.eq, r.uf, r.vend, ap].join('\u0001');
          let o = g.get(k); if (!o) g.set(k, o = [r.emp || '', r.eq || '', r.uf || '', r.vend || '', ap, 0, 0, 0, 0, 0]);
          o[5]++; o[{ C: 6, P: 7, N: 8 }[r.pt] || 9]++;
        }
        novos.push({ dia: d, dados: [...g.values()], base_hora: bh.toISOString(), congelado_por: ME.id });
      }
      if (!novos.length) return;
      const { error: e2 } = await sb.from('pp_efetividade_dia').upsert(novos, { onConflict: 'dia' });
      if (e2) throw e2;
      novos.forEach(x => EFD.set(x.dia, x.dados));
    } catch (e) { console.error('Efetividade congelada:', e); }
  }
  // vendas da Efetividade Diária: dias congelados vêm da foto gravada; os demais, da base atual
  function vendasEfetividade() {
    const db = isoLocal(baseHora()), fr = new Map([...(EFD || new Map())].filter(([d, dados]) => diaCongelado(d, dados, db)));
    const out = RAW.V.filter(r => r.dv && !fr.has(r.dv.slice(0, 10)));
    for (const [d, dados] of fr) for (const [emp, eq, uf, vend, ap, , c, p, x, s] of dados) {
      const b = { dv: d, dvt: `${d} 00:00`, emp: /^DAHA/i.test(eq || '') ? 'DAHA' : emp, eq, uf, vend, sv: ap ? 'APROVADA' : '', _cg: 1 };
      [[c, 'C'], [p, 'P'], [x, 'N'], [s, 'S']].forEach(([q, pt]) => { for (let i = 0; i < q; i++) out.push(Object.assign({ pt }, b)); });
    }
    return out;
  }
  function prepare() {
    const vmap = new Map(); (RAW.V || []).forEach(r => r.p && vmap.set(r.p, r));
    HOJE = dn(isoLocal(new Date()));
    // a empresa do gross vem do arquivo (gross ATN / gross DAHA), não do nome do grupo econômico na linha
    (RAW.GA || []).forEach(r => r.emp = 'ATN'); (RAW.GD || []).forEach(r => r.emp = 'DAHA');
    RAW.G = (RAW.GA || RAW.GD) ? [...(RAW.GA || []), ...(RAW.GD || [])] : null;
    // Entregas de chip: montadas a partir do relatório de vendas (pedido entregue; data da entrega = data do status Bluechip)
    // e com o relatório de entregas (traz tudo que foi entregue no mês, inclusive vendas de meses anteriores).
    // Pedido nos dois: os status vêm do arquivo enviado por último.
    if (RAW.V || RAW.EF) {
      const em = new Map(); (RAW.EF || []).forEach(r => r.p && em.set(r.p, Object.assign({}, r)));
      const vNovo = !CARGAS.entregas || (CARGAS.vendas && CARGAS.vendas.enviado_em > CARGAS.entregas.enviado_em);
      let efMax = ''; (RAW.EF || []).forEach(r => { if (r.de > efMax) efMax = r.de; });
      for (const r of (RAW.V || [])) {
        if (r.bg !== 'Entregue' || !r.dbs) continue;
        const o = { p: r.p, dv: r.dv, de: r.dbs, emp: r.emp, eq: r.eq, vend: r.vend, ace: !!r.aceOp, pos: r.pos, posOp: r.posOp, dpos: r.dpos, pt: r.pt, pm: r.pm, pd: r.pd, fl: r.fl, sms: r.sms, so: r.so, pa: r.pa, chip: r.chip };
        const x = em.get(r.p);
        if (!x) { if (r.dbs.slice(0, 10) > efMax.slice(0, 10)) em.set(r.p, o); }
        else { if (r.vend) x.vend = r.vend; if (vNovo) for (const k in o) if (k !== 'de' && o[k] !== undefined) x[k] = o[k]; }
      }
      RAW.E = [...em.values()];
    } else RAW.E = null;
    if (RAW.E && RAW.E.length) { let mx = 0; for (const r of RAW.E) { mx = Math.max(mx, dn(r.de)); const v = vmap.get(r.p); r.uf = v ? v.uf : null; } REF_E = mx + 1; for (const r of RAW.E) { r.obs = REF_E - dn(r.de); r.lag = r.pd ? dn(r.pd) - dn(r.de) : null; } }
    if (RAW.C) for (const r of RAW.C) { const v = vmap.get(r.p); r.uf = v ? v.uf : null; r.dAt = r.dv ? dn(r.da) - dn(r.dv) : null; }
    if (RAW.V) for (const r of RAW.V) { r.forma = r.bs ? PROC.formaEntrega(r.cd) : null; r.dEnt = r.bg === 'Entregue' && r.dbs ? dn(r.dbs) - dn(r.dv) : null; r.rep = /reprocessado/i.test(r.fl || ''); }
  }
  function setStatus() {
    const s = $('#status'); s.replaceChildren();
    const parts = [['vendas', 'Vendas'], ['entregas', 'Entregas'], ['conectadas', 'Conectadas'], ['gross_atn', 'Gross ATN'], ['gross_daha', 'Gross DAHA']].filter(([t]) => CARGAS[t]);
    if (!parts.length) { s.textContent = 'Nenhuma base carregada'; return; }
    parts.forEach(([t, n], i) => { if (i) s.append(' · '); s.append(n + ': ', el('b', { text: fDT(CARGAS[t].enviado_em) })); });
  }
  const baseHora = () => CARGAS.vendas ? new Date(CARGAS.vendas.enviado_em) : new Date();

  /* ================= filtros ================= */
  function filt(rows, dateKey, opts) {
    opts = opts || {};
    return (rows || []).filter(r => {
      if (!opts.semData) { const d = r[dateKey]; if (F.mes && (!d || d.slice(0, 7) !== F.mes)) return false; if (F.ini && (!d || d < F.ini)) return false; if (F.fim && (!d || d.slice(0, 10) > F.fim)) return false; }
      if (F.emp && r.emp !== F.emp) return false;
      if (F.eq && r.eq !== F.eq) return false;
      if (F.uf && r.uf !== F.uf) return false;
      return true;
    });
  }
  // Entregas finalizadas no período, pela data da entrega ou do insucesso (status Bluechip)
  function finalizadas() {
    const ent = filt(RAW.E || [], 'de');
    const ins = filt((RAW.V || []).filter(r => r.bg === 'Insucesso' && r.dbs), 'dbs');
    return { ent, ins };
  }
  const empsShown = () => F.emp ? [F.emp] : EMPS;
  const byEmp = rows => { const o = {}; for (const e of empsShown()) o[e] = rows.filter(r => r.emp === e); return o; };
  function fillFilters() {
    const meses = new Set(); (RAW.V || []).forEach(r => r.dv && meses.add(r.dv.slice(0, 7))); (RAW.E || []).forEach(r => meses.add(r.de.slice(0, 7))); (RAW.C || []).forEach(r => meses.add(r.da.slice(0, 7)));
    const sel = $('#fMes'); sel.replaceChildren(el('option', { value: '', text: 'Todos' }), ...[...meses].sort().reverse().map(m => el('option', { value: m, text: mesNome(m) }))); sel.value = F.mes;
    fillEq();
    const ufs = [...new Set((RAW.V || []).map(r => r.uf).filter(Boolean))].sort();
    const su = $('#fUf'); su.replaceChildren(el('option', { value: '', text: 'Todas' }), ...ufs.map(u => el('option', { value: u, text: u }))); su.value = F.uf;
  }
  function fillEq() {
    const src = RAW.V || RAW.E || [];
    const eqs = [...new Set(src.filter(r => !F.emp || r.emp === F.emp).map(r => r.eq).filter(Boolean))].sort();
    const s = $('#fEq'); s.replaceChildren(el('option', { value: '', text: 'Todas' }), ...eqs.map(q => el('option', { value: q, text: q })));
    if (!eqs.includes(F.eq)) F.eq = ''; s.value = F.eq;
  }
  $('#fMes').addEventListener('change', e => { F.mes = e.target.value; render(); });
  $('#fEq').addEventListener('change', e => { F.eq = e.target.value; render(); });
  $('#fUf').addEventListener('change', e => { F.uf = e.target.value; render(); });
  $('#fIni').addEventListener('change', e => { F.ini = e.target.value; render(); });
  $('#fFim').addEventListener('change', e => { F.fim = e.target.value; render(); });
  $('#fEmp').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; F.emp = b.dataset.v; [...$('#fEmp').children].forEach(x => x.setAttribute('aria-pressed', String(x === b))); fillEq(); render(); });
  $('#btnLimpar').addEventListener('click', () => { Object.assign(F, { mes: '', emp: '', eq: '', uf: '', ini: '', fim: '' }); ['#fMes', '#fUf', '#fIni', '#fFim'].forEach(s => $(s).value = ''); [...$('#fEmp').children].forEach((x, i) => x.setAttribute('aria-pressed', String(i === 0))); fillEq(); render(); });
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (!b) return; TAB = b.dataset.t; [...document.querySelectorAll('.tab')].forEach(x => x.setAttribute('aria-selected', String(x === b))); try { history.replaceState(null, '', '#' + TAB); } catch (er) {} render(); });
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render()); } catch (e) {}

  /* ================= componentes ================= */
  function destroyCharts() { while (charts.length) { try { charts.pop().destroy(); } catch (e) {} } }
  function chart(canvas, cfg) {
    if (!window.Chart) { canvas.replaceWith(el('p', { class: 'note', text: 'Gráfico indisponível.' })); return; }
    Chart.defaults.font.family = 'IBM Plex Sans, Segoe UI, sans-serif'; Chart.defaults.color = css('--muted');
    cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { labels: { boxWidth: 10, boxHeight: 10 } } } }, cfg.options || {});
    const sc = cfg.options.scales || {}; for (const k of Object.keys(sc)) { sc[k].grid = Object.assign({ color: css('--line') }, sc[k].grid || {}); sc[k].border = { color: css('--line') }; }
    charts.push(new Chart(canvas, cfg));
  }
  const pctAxis = max => ({ beginAtZero: true, max, ticks: { callback: v => Math.round(v * 100) + '%' } });
  const pctTip = { callbacks: { label: c => `${c.dataset.label}: ${fP(c.parsed.y ?? c.parsed.x)}` } };
  function box(tall) { const b = el('div', { class: 'chartbox' + (tall ? ' tall' : '') }); const c = el('canvas'); b.append(c); return [b, c]; }
  function hbars(items, series, fmt) {
    const max = Math.max(1e-9, ...items.flatMap(i => series.map(s => i.values[s] || 0)));
    const g = el('div', { class: 'hbar' });
    for (const it of items) {
      g.append(el('div', { class: 'lbl', text: it.label }));
      const bs = el('div', { class: 'bars' });
      for (const s of series) { const v = it.values[s] || 0; const f = el('span', { class: 'f' }); f.style.width = `calc(${(v / max) * 100}% * .78)`; f.style.background = colEmp(s); bs.append(el('div', { class: 'b' }, f, el('span', { class: 't', text: (it.texts && it.texts[s]) || fmt(v) }))); }
      g.append(bs);
    }
    return g;
  }
  const swatch = c => { const i = el('i'); i.style.background = c; return i; };
  const legendEl = () => el('div', { class: 'legend' }, empsShown().map(e => el('span', null, swatch(colEmp(e)), e)));
  function table(cols, rows, opts) {
    opts = opts || {};
    const wrap = el('div', { class: 'tbl-wrap' }); if (opts.maxh) wrap.style.maxHeight = opts.maxh;
    const t = el('table'), thead = el('thead');
    if (opts.groups) thead.append(el('tr', { class: 'grp' }, opts.groups.map(g => el('th', { colspan: g.span, text: g.t }))));
    const th = el('tr'); let sortKey = opts.sortKey || null, sortDir = opts.sortDir || -1;
    cols.forEach(c => { const h = el('th', { class: (c.l ? 'l ' : '') + (opts.sortable ? 'sort' : ''), text: c.t, scope: 'col' }); if (opts.sortable) h.addEventListener('click', () => { sortDir = sortKey === c.k ? -sortDir : -1; sortKey = c.k; draw(); }); th.append(h); });
    thead.append(th); const tb = el('tbody'); t.append(thead, tb); wrap.append(t);
    function cell(c, v, r, total) {
      const td = el('td', { class: [c.l ? 'l' : '', c.cls ? (c.cls(v, r) || '') : ''].join(' ').trim() || null });
      if (c.style) { const s = c.style(v, r); if (s) td.style.cssText = s; }
      if (!total && c.render) { const x = c.render(v, r); x instanceof Node ? td.append(x) : td.textContent = x; }
      else td.textContent = v == null ? (total ? '' : '–') : (c.f && typeof v !== 'string' ? c.f(v, r) : v);
      if (!total && c.click && v) { td.classList.add('clk'); td.addEventListener('click', () => { wrap.querySelectorAll('td.sel').forEach(x => x.classList.remove('sel')); td.classList.add('sel'); c.click(r, td); }); }
      return td;
    }
    function draw() {
      tb.replaceChildren();
      let rs = rows.slice();
      if (sortKey) rs.sort((a, b) => { const x = a[sortKey], y = b[sortKey]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
      for (const r of rs) tb.append(el('tr', r._cls ? { class: r._cls } : null, cols.map(c => cell(c, r[c.k], r))));
      if (opts.total) tb.append(el('tr', { class: 'total' }, cols.map(c => cell(c, opts.total[c.k], opts.total, true))));
    }
    draw(); return wrap;
  }
  const empPill = e => el('span', { class: 'pill ' + (e === 'DAHA' ? 'daha' : 'atn'), text: e });
  const card = (title, note, ...kids) => el('div', { class: 'card' }, title ? el('h2', { text: title }) : null, note ? el('p', { class: 'note', text: note }) : null, ...kids);
  function topItems(rows, keyf, n) {
    const tot = {}; empsShown().forEach(e => tot[e] = count(rows, r => r.emp === e));
    return [...groupBy(rows, keyf).entries()].sort((a, b) => b[1].length - a[1].length).slice(0, n).map(([k, a]) => { const values = {}, texts = {}; empsShown().forEach(e => { const c = count(a, r => r.emp === e); values[e] = pct(c, tot[e]) || 0; texts[e] = `${fP(values[e])} · ${fI(c)}`; }); return { label: k, values, texts }; });
  }
  // Card com um bloco por empresa: número grande + linha de apoio
  function tileEmp(k, fn, hl) {
    return el('div', { class: 'tile' + (hl ? ' hl' : '') }, el('span', { class: 'k', text: k }),
      el('div', { class: 'pair' }, empsShown().map(e => { const o = fn(e); return el('div', { class: 'emp' }, el('span', { class: 'v c-' + e.toLowerCase() }, o.v, el('small', { text: e })), o.sub ? el('span', { class: 'sub', html: null }, ...[].concat(o.sub)) : null); })));
  }
  function modal(titulo, ...kids) {
    const fechar = () => m.remove();
    const m = el('div', { class: 'modal', onclick: e => { if (e.target === m) fechar(); } }, el('div', { class: 'card' }, el('div', { class: 'row1' }, el('h2', { text: titulo }), el('button', { class: 'btn', onclick: fechar }, 'Fechar')), ...kids));
    document.body.append(m); return m;
  }
  function semBase(tipo, root) { root.append(el('div', { class: 'empty' }, el('strong', { text: `Ainda não há base de ${tipo}` }), el('span', { text: podeEditar() ? 'Clique em Atualizar dados e envie o relatório.' : 'Assim que um editor enviar o relatório, os números aparecem aqui.' }))); }

  /* ================= Visão geral ================= */
  function rGeral(root) {
    if (!RAW.V) return semBase('vendas', root);
    const V = filt(RAW.V, 'dv');
    root.append(el('p', { class: 'lead', text: 'Base: relatório de vendas, pela data da venda. Exceção: entregues e insucesso, que contam pela data da entrega ou do insucesso, qualquer que seja o mês da venda. Aprovada = venda aceita. Conectada = cliente com o chip em mãos. Cada card mostra a quantidade e, embaixo, sobre o que o % é calculado.' }));
    const m = {}; const FZ = finalizadas();
    for (const e of [...empsShown(), 'Total']) {
      const r = e === 'Total' ? V : V.filter(x => x.emp === e);
      const ap = r.filter(x => x.sv === 'APROVADA'), env = r.filter(x => x.bg !== 'Não enviado'), cn = ap.filter(x => x.con);
      const ent = count(env, x => x.bg === 'Entregue'), ins = count(env, x => x.bg === 'Insucesso');
      const pc = count(ap, x => x.pt === 'C'), pcc = count(cn, x => x.pt === 'C');
      m[e] = { vendas: r.length, aprov: ap.length, rej: count(r, x => x.sv === 'REJEITADA'), canc: count(r, x => x.sv === 'CANCELADA'), env: env.length, ent, ins, con: cn.length, pc, pcc,
        pp: count(ap, x => x.pt === 'P'), pn: count(ap, x => x.pt === 'N'),
        fe: e === 'Total' ? FZ.ent.length : count(FZ.ent, x => x.emp === e), fi: e === 'Total' ? FZ.ins.length : count(FZ.ins, x => x.emp === e) };
    }
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Vendas', e => ({ v: fI(m[e].vendas) })));
    tl.append(tileEmp('Aprovadas (venda aceita)', e => ({ v: fI(m[e].aprov), sub: [el('b', { text: fP(pct(m[e].aprov, m[e].vendas)) }), ' das vendas'] })));
    tl.append(tileEmp('Entregues (pela data da entrega)', e => ({ v: fI(m[e].fe), sub: [el('b', { text: fP(pct(m[e].fe, m[e].fe + m[e].fi)) }), ' das finalizadas (entregue + insucesso)'] })));
    tl.append(tileEmp('Insucesso de entrega (pela data)', e => ({ v: fI(m[e].fi), sub: [el('b', { text: fP(pct(m[e].fi, m[e].fe + m[e].fi)) }), ' das finalizadas (entregue + insucesso)'] })));
    tl.append(tileEmp('Conectadas (chip em mãos)', e => ({ v: fI(m[e].con), sub: [el('b', { text: fP(pct(m[e].con, m[e].aprov)) }), ' das aprovadas'] })));
    tl.append(tileEmp('Portabilidade concluída', e => ({ v: fI(m[e].pc), sub: [el('b', { text: fP(pct(m[e].pcc, m[e].con)) }), ' das conectadas · ', fP(pct(m[e].pc, m[e].aprov)), ' das aprovadas'] }), true));
    root.append(tl);
    const keys = [...empsShown(), ...(empsShown().length > 1 ? ['Total'] : [])];
    const rowsDef = [['Vendas', 'vendas'], ['Aprovadas', 'aprov', 'vendas', '% das vendas'], ['Rejeitadas', 'rej', 'vendas', '% das vendas'], ['Canceladas', 'canc', 'vendas', '% das vendas'],
      ['Enviadas para entrega', 'env', 'vendas', '% das vendas'], ['Entregues (das vendas do período)', 'ent', 'env', '% das enviadas'], ['Insucesso (das vendas do período)', 'ins', 'env', '% das enviadas'],
      ['Conectadas (chip em mãos)', 'con', 'aprov', '% das aprovadas'], ['Portabilidade concluída (entre as conectadas)', 'pcc', 'con', '% das conectadas'], ['Portabilidade concluída (entre as aprovadas)', 'pc', 'aprov', '% das aprovadas'],
      ['Portabilidade pendente', 'pp', 'aprov', '% das aprovadas'], ['Portabilidade não concluída', 'pn', 'aprov', '% das aprovadas']];
    const cols = [{ t: 'Etapa', k: 'et', l: true }, ...keys.flatMap(e => [{ t: e, k: e + 'n', f: fI }, { t: '%', k: e + 'p', f: fP }]), { t: 'Base do %', k: 'base', l: true }];
    const rows = rowsDef.map(([lab, n, b, base]) => { const o = { et: lab, base: base || '' }; keys.forEach(e => { o[e + 'n'] = m[e][n]; o[e + 'p'] = b ? pct(m[e][n], m[e][b]) : null; }); return o; });
    const [b1, c1] = box();
    root.append(el('div', { class: 'grid' }, card('Funil por empresa', 'Quantidade de cada etapa e % sobre a etapa indicada na última coluna.', table(cols, rows, { maxh: 'none' })), card('Funil em % das vendas', 'Quanto de cada 100 vendas chega a cada etapa.', b1)));
    const stages = [['Aprovadas', 'aprov'], ['Enviadas', 'env'], ['Entregues', 'ent'], ['Conectadas', 'con'], ['Port. concluída', 'pc']];
    chart(c1, { type: 'bar', data: { labels: stages.map(s => s[0]), datasets: empsShown().map(e => ({ label: e, data: stages.map(s => pct(m[e][s[1]], m[e].vendas)), backgroundColor: colEmp(e), borderRadius: 4, maxBarThickness: 32 })) }, options: { scales: { y: pctAxis(1), x: {} }, plugins: { tooltip: pctTip } } });
    const days = [...new Set(V.map(r => r.dv))].sort(); const [b2, c2] = box();
    root.append(card('Vendas por dia', null, b2));
    chart(c2, { type: 'line', data: { labels: days.map(fD), datasets: empsShown().map(e => { const g = groupBy(V.filter(r => r.emp === e), r => r.dv); return { label: e, data: days.map(d => (g.get(d) || []).length), borderColor: colEmp(e), backgroundColor: colEmp(e), pointRadius: 0, borderWidth: 2 }; }) }, options: { scales: { y: { beginAtZero: true }, x: { ticks: { maxRotation: 0, autoSkip: true } } } } });
  }

  /* ================= Controle de tratativa ================= */
  const clsContato = v => v == null ? '' : v >= .6 ? 'good' : v >= .5 ? 'warn' : v < .4 ? 'bad' : '';
  const clsConc = v => v == null ? '' : v >= .6 ? 'good' : v >= .5 ? 'warn' : v < .45 ? 'bad' : '';
  function corteAtual() { const auto = nd(REF_E - 4); const c = LS.get('corte', null); return { auto, val: c || auto, manual: !!c }; }
  function rTratativa(root) {
    if (!RAW.E) return semBase('vendas', root);
    const E = filt(RAW.E, 'de');
    const corte = corteAtual();
    root.append(el('p', { class: 'lead', text: 'Entregas de chip montadas a partir do relatório de vendas: pedidos com status "Pedido Entregue" na Bluechip, pela data desse status. Contato efetivo = pedido com pós-venda registrado. SMS respondido = pedido com aceite de voz registrado.' }));
    const be = byEmp(E);
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Contato efetivo', e => ({ v: fP(pct(count(be[e], r => r.pos), be[e].length)), sub: [el('b', { text: fI(count(be[e], r => r.pos)) }), ` de ${fI(be[e].length)} entregas`] }), true));
    tl.append(tileEmp('Aceite de voz (SMS respondido)', e => ({ v: fP(pct(count(be[e], r => r.ace), be[e].length)), sub: [el('b', { text: fI(count(be[e], r => r.ace)) }), ` de ${fI(be[e].length)} entregas`] }), true));
    tl.append(tileEmp('Portin concluída sobre a entrega', e => { const c = be[e].filter(r => r.de <= corte.val); return { v: fP(pct(count(be[e], r => r.pt === 'C'), be[e].length)), sub: [el('b', { text: fI(count(be[e], r => r.pt === 'C')) }), ' concluídas · ', el('b', { text: fP(pct(count(c, r => r.pt === 'C'), c.length)) }), ` nas entregas até ${fD(corte.val)}`] }; }, true));
    root.append(tl);

    const sp = el('div', { class: 'grid', style: 'grid-template-columns:1fr' });
    for (const e of empsShown()) {
      const r = be[e];
      const g = groupBy(r, x => x.de);
      const linha = (d, a) => { const n = a.length, c = count(a, x => x.pos), s = count(a, x => x.ace), k = count(a, x => x.pt === 'C'), p = count(a, x => x.pt === 'P'); return { d, n, c, pc: pct(c, n), s, ps: pct(s, n), pk: pct(k, n), pp: pct(p, n), k }; };
      const rows = [...g.keys()].sort().map(d => linha(fD(d), g.get(d)));
      const cut = r.filter(x => x.de <= corte.val), ck = count(cut, x => x.pt === 'C');
      const inp = el('input', { type: 'date', value: corte.val, title: 'Data de corte', onchange: ev => { LS.set('corte', ev.target.value || null); render(); } });
      const auto = corte.manual ? el('button', { class: 'btn small', onclick: () => { LS.set('corte', null); render(); } }, 'Voltar ao automático') : el('span', { class: 'note', text: '(automático)' });
      const cols = [{ t: 'Data', k: 'd', l: true }, { t: 'Entregues', k: 'n', f: fI }, { t: 'Contato efetivo', k: 'c', f: fI }, { t: '% contato', k: 'pc', f: fP, cls: clsContato },
        { t: 'SMS respondido', k: 's', f: fI }, { t: '% respondido', k: 'ps', f: fP }, { t: '% concluída x entrega', k: 'pk', f: fP, cls: clsConc }, { t: '% pendente', k: 'pp', f: fP }, { t: 'Concluída', k: 'k', f: fI }];
      sp.append(el('div', { class: 'card' }, el('h2', null, 'Controle de tratativa ', empPill(e)),
        el('div', { class: 'sumbox' }, el('span', null, 'Até ', inp), auto, el('span', null, 'Entregas ', el('b', { text: fI(cut.length) })), el('span', null, 'Concluído ', el('b', { text: fI(ck) })), el('span', null, '% concluído ', el('b', { text: fP(pct(ck, cut.length)) }))),
        table(cols, rows, { total: linha('Total', r), maxh: '620px' })));
    }
    root.append(sp);
    for (const e of empsShown()) {
      const r = be[e]; const days = [...new Set(r.map(x => x.de))].sort(); const g = groupBy(r, x => x.de);
      const [b1, c1] = box(); const [b2, c2] = box();
      root.append(el('div', { class: 'grid' },
        el('div', { class: 'card' }, el('h2', null, 'Entregues x contato efetivo ', empPill(e)), el('p', { class: 'note', text: 'Quantidade por dia de entrega. A distância entre as linhas são os clientes sem contato.' }), b1),
        el('div', { class: 'card' }, el('h2', null, 'Entregues x concluídas ', empPill(e)), el('p', { class: 'note', text: 'Quantidade por dia de entrega. Os últimos dias ainda estão dentro do prazo de conclusão.' }), b2)));
      const n = d => (g.get(d) || []).length, k = (d, f) => count(g.get(d) || [], f);
      chart(c1, { type: 'line', data: { labels: days.map(fD), datasets: [
        { label: 'Entregues', data: days.map(n), borderColor: css('--s-ent'), backgroundColor: css('--s-ent'), borderWidth: 2, pointRadius: 2 },
        { label: 'Contato efetivo', data: days.map(d => k(d, x => x.pos)), borderColor: css('--s-cont'), backgroundColor: css('--s-cont'), borderWidth: 2, pointRadius: 2 }] },
        options: { scales: { y: { beginAtZero: true }, x: {} }, plugins: { tooltip: { callbacks: { afterBody: it => { const d = days[it[0].dataIndex]; return '% contato: ' + fP(pct(k(d, x => x.pos), n(d))); } } } } } });
      chart(c2, { type: 'bar', data: { labels: days.map(fD), datasets: [
        { label: 'Entregues', data: days.map(n), backgroundColor: css('--s-ent'), borderRadius: 3, maxBarThickness: 22 },
        { label: 'Concluídas', data: days.map(d => k(d, x => x.pt === 'C')), backgroundColor: css('--s-conc'), borderRadius: 3, maxBarThickness: 22 }] },
        options: { scales: { y: { beginAtZero: true }, x: {} }, plugins: { tooltip: { callbacks: { afterBody: it => { const d = days[it[0].dataIndex]; return '% concluída: ' + fP(pct(k(d, x => x.pt === 'C'), n(d))); } } } } } });
    }
    contatoTempo(root, E);
  }

  /* --- Tempo da entrega até o contato (pós-venda) --- */
  const fPP = v => v == null || isNaN(v) ? '–' : (v > 0 ? '+' : '') + (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' p.p.';
  const diasContato = r => r.pos && r.dpos ? dn(r.dpos) - dn(r.de) : null;
  const FX_CONT = [['Antes da entrega', r => r.pos && r._dc != null && r._dc < 0], ['D0 (dia da entrega)', r => r._dc === 0], ['D+1', r => r._dc === 1], ['D+2 a D+3', r => r._dc >= 2 && r._dc <= 3], ['D+4 ou mais', r => r._dc >= 4], ['Contato sem data', r => r.pos && r._dc == null], ['Sem contato', r => !r.pos]];
  function contatoTempo(root, E) {
    root.append(el('h2', { class: 'sec-title', text: 'Tempo até o contato' }),
      el('p', { class: 'lead', text: 'Dias entre a entrega e o registro do pós-venda (data do pós-venda). "Até D+1" conta só as entregas que já têm 2 dias ou mais, para os últimos dias não puxarem o % para baixo. "Antes da entrega" = pós-venda registrado antes do chip chegar.' }));
    if (!E.some(r => r.dpos)) { root.append(el('p', { class: 'note', text: 'A data do pós-venda entra a partir do próximo envio do relatório de entregas ou de vendas.' })); return; }
    E.forEach(r => { r._dc = diasContato(r); });
    const be = byEmp(E), ok2 = r => REF_E - dn(r.de) >= 3;
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Contato até D+1', e => { const b = be[e].filter(ok2), c = count(b, r => r._dc != null && r._dc <= 1); return { v: fP(pct(c, b.length)), sub: [el('b', { text: fI(c) }), ` de ${fI(b.length)} entregas`] }; }, true));
    tl.append(tileEmp('Contato no D0', e => { const b = be[e].filter(r => REF_E - dn(r.de) >= 2), c = count(b, r => r._dc != null && r._dc <= 0); return { v: fP(pct(c, b.length)), sub: [el('b', { text: fI(c) }), ' no dia da entrega ou antes'] }; }));
    tl.append(tileEmp('Contato antes da entrega', e => { const c = count(be[e], r => r._dc != null && r._dc < 0); return { v: fP(pct(c, be[e].length)), sub: [el('b', { text: fI(c) }), ' com o chip ainda em rota'] }; }));
    tl.append(tileEmp('Sem contato há mais de 3 dias', e => { const a = be[e].filter(r => !r.pos && r.pt !== 'C' && REF_E - 1 - dn(r.de) > 3); return { v: fI(a.length), sub: 'entregues, sem pós-venda e sem portin' }; }));
    root.append(tl);
    const rows = FX_CONT.map(([k, f]) => { const o = { k }; empsShown().forEach(e => { const a = be[e].filter(f); o[e + 'n'] = a.length; o[e + 'p'] = pct(a.length, be[e].length); o[e + 'c'] = a.length ? pct(count(a, r => r.pt === 'C'), a.length) : null; }); return o; }).filter(o => empsShown().some(e => o[e + 'n']));
    const cols = [{ t: 'Quando foi o contato', k: 'k', l: true }, ...empsShown().flatMap(e => [{ t: e + ' entregas', k: e + 'n', f: fI }, { t: '% das entregas', k: e + 'p', f: fP }, { t: '% concluída', k: e + 'c', f: fP, cls: clsConc }])];
    const bko = [...groupBy(E.filter(r => r.posOp && r._dc != null), r => r.posOp).entries()].map(([k, a]) => ({ k, n: a.length, d1: pct(count(a, r => r._dc <= 1), a.length), ant: pct(count(a, r => r._dc < 0), a.length), c: pct(count(a, r => r.pt === 'C'), a.length) })).filter(r => r.n >= 5);
    root.append(el('div', { class: 'grid' },
      card('Conclusão pelo momento do contato', 'Quanto mais cedo o contato, maior a conclusão da portabilidade.', table(cols, rows, { maxh: 'none' })),
      card('Contato por BKO', 'Pós-vendas registrados por BKO nas entregas do filtro (5 ou mais).', table([{ t: 'BKO', k: 'k', l: true }, { t: 'Contatos', k: 'n', f: fI }, { t: '% até D+1', k: 'd1', f: fP, cls: v => v == null ? '' : v >= .7 ? 'good' : v < .5 ? 'bad' : 'warn' }, { t: '% antes da entrega', k: 'ant', f: fP }, { t: '% concluída', k: 'c', f: fP, cls: clsConc }], bko, { sortable: true, sortKey: 'n', maxh: '420px' }))));
  }

  /* ================= Portabilidade ================= */
  function curva(rows, N) { const b = rows.filter(r => r.obs >= N); return pct(count(b, r => r.pt === 'C' && r.lag != null && r.lag <= N), b.length); }
  function chance(rows, N) { const b = rows.filter(r => r.obs >= N + 7); const open = b.filter(r => !(r.pt === 'C' && r.lag != null && r.lag <= N)); return pct(count(open, r => r.pt === 'C' && r.lag > N), open.length); }
  function rPort(root) {
    if (RAW.V) reprocessadas(root);
    if (RAW.E) {
      const E = filt(RAW.E, 'de'), be = byEmp(E);
      root.append(el('p', { class: 'lead', text: 'Curvas: entregas de chip (do relatório de vendas), dias da entrega até o portin. Para cada prazo só entram entregas que já tiveram aquele número de dias. Fila de retargeting e mailings: relatório de vendas, atualizado de hora em hora.' }));
      const tl = el('div', { class: 'tiles' });
      const TT = (k, fn) => tl.append(tileEmp(k, e => ({ v: fP(fn(be[e])) })));
      TT('Concluem até D+3', r => curva(r, 3)); TT('Concluem até D+6', r => curva(r, 6)); TT('Concluem até D+10', r => curva(r, 10));
      TT('Conclusão final (entregas com 11+ dias)', r => { const b = r.filter(x => x.obs >= 11); return pct(count(b, x => x.pt === 'C'), b.length); });
      TT('Chance de concluir se aberto em D+6', r => chance(r, 6));
      root.append(tl);
      const Ns = [...Array(16).keys()]; const [b1, c1] = box(true); const [b2, c2] = box(true);
      root.append(el('div', { class: 'grid' }, card('% acumulado de conclusão por dia após a entrega', null, b1), card('Chance de um pedido ainda aberto concluir depois', 'De cada 100 pedidos sem conclusão até o dia indicado, quantos concluem depois.', b2)));
      chart(c1, { type: 'line', data: { labels: Ns.map(n => n ? 'D+' + n : 'D0'), datasets: empsShown().map(e => ({ label: e, data: Ns.map(n => curva(be[e], n)), borderColor: colEmp(e), backgroundColor: colEmp(e), pointRadius: 2, borderWidth: 2 })) }, options: { scales: { y: pctAxis(1), x: {} }, plugins: { tooltip: pctTip } } });
      chart(c2, { type: 'bar', data: { labels: Ns.slice(0, 11).map(n => n ? 'D+' + n : 'D0'), datasets: empsShown().map(e => ({ label: e, data: Ns.slice(0, 11).map(n => chance(be[e], n)), backgroundColor: colEmp(e), borderRadius: 4, maxBarThickness: 24 })) }, options: { scales: { y: pctAxis(), x: {} }, plugins: { tooltip: pctTip } } });
      root.append(el('div', { class: 'grid' }, card('Motivos de não conclusão', '% das não concluídas de cada empresa.', legendEl(), hbars(topItems(E.filter(r => r.pt === 'N'), r => r.pm || 'Sem motivo informado', 12), empsShown(), fP)),
        card('Status da ordem dos pedidos não concluídos ou pendentes', null, legendEl(), hbars(topItems(E.filter(r => r.pt !== 'C'), r => r.so || 'Sem status de ordem', 10), empsShown(), fP))));
      smsPrevio(root, E);
      agingFila(root, E);
    }
    if (RAW.V) filaRetargeting(root); else semBase('vendas', root);
    historicoMailings(root);
  }

  /* --- SMS prévio x conclusão --- */
  const temSms = r => String(r.sms || '').trim().toUpperCase() === 'SIM';
  function smsPrevio(root, E) {
    const B = E.filter(r => r.obs >= 11);
    root.append(el('h2', { class: 'sec-title', text: 'SMS prévio × conclusão da portabilidade' }),
      el('p', { class: 'lead', text: 'Compara a conclusão de quem respondeu o SMS prévio na venda com a de quem não respondeu. Base: entregas com 11 dias ou mais, quando a conclusão já está praticamente definida.' }));
    if (!B.length) { root.append(el('p', { class: 'note', text: 'Ainda não há entregas com 11 dias ou mais no filtro.' })); return; }
    const be = byEmp(B), cc = a => pct(count(a, r => r.pt === 'C'), a.length);
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Concluída com SMS prévio', e => { const a = be[e].filter(temSms); return { v: fP(cc(a)), sub: [el('b', { text: fI(count(a, r => r.pt === 'C')) }), ` de ${fI(a.length)} entregas`] }; }, true));
    tl.append(tileEmp('Concluída sem SMS prévio', e => { const a = be[e].filter(r => !temSms(r)); return { v: fP(cc(a)), sub: [el('b', { text: fI(count(a, r => r.pt === 'C')) }), ` de ${fI(a.length)} entregas`] }; }));
    tl.append(tileEmp('Diferença', e => ({ v: fPP(cc(be[e].filter(temSms)) - cc(be[e].filter(r => !temSms(r)))), sub: 'com SMS prévio menos sem' }), true));
    tl.append(tileEmp('Entregas com SMS prévio', e => ({ v: fP(pct(count(be[e], temSms), be[e].length)), sub: [el('b', { text: fI(count(be[e], temSms)) }), ' entregas'] })));
    root.append(tl);
    const linha = (k, a, extra) => { const s = a.filter(temSms), n = a.filter(r => !temSms(r)); const cs = cc(s), cn = cc(n); return Object.assign({ k, n: a.length, ps: pct(s.length, a.length), cs, cn, dif: cs != null && cn != null ? cs - cn : null }, extra); };
    const colsBase = [{ t: 'Entregas', k: 'n', f: fI }, { t: '% com SMS prévio', k: 'ps', f: fP }, { t: '% concluída com SMS', k: 'cs', f: fP, cls: clsConc }, { t: '% concluída sem SMS', k: 'cn', f: fP, cls: clsConc }, { t: 'Diferença', k: 'dif', f: fPP }];
    const eq = [...groupBy(B, r => r.eq || '(sem equipe)').entries()].filter(([, a]) => a.length >= 30).map(([k, a]) => linha(k, a, { emp: a[0].emp }));
    const vd = [...groupBy(B.filter(r => r.vend), r => r.vend).entries()].filter(([, a]) => a.length >= 15).map(([k, a]) => linha(k, a, { emp: a[0].emp, eq: a[0].eq }));
    const [b1, c1] = box();
    root.append(el('div', { class: 'grid' },
      card('% concluída com e sem SMS prévio', null, b1),
      card('Por equipe', 'Equipes com 30 entregas ou mais.', table([{ t: 'Equipe', k: 'k', l: true }, { t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }, ...colsBase], eq, { sortable: true, sortKey: 'ps', maxh: '360px' }))));
    root.append(card('Por vendedor', 'Vendedores com 15 entregas ou mais. % com SMS prévio mostra quanto o vendedor consegue a resposta na venda.', table([{ t: 'Vendedor', k: 'k', l: true }, { t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }, { t: 'Equipe', k: 'eq', l: true }, ...colsBase], vd, { sortable: true, sortKey: 'ps', maxh: '460px' })));
    chart(c1, { type: 'bar', data: { labels: empsShown(), datasets: [
      { label: 'Com SMS prévio', data: empsShown().map(e => cc(be[e].filter(temSms))), backgroundColor: css('--s-conc'), borderRadius: 4, maxBarThickness: 48 },
      { label: 'Sem SMS prévio', data: empsShown().map(e => cc(be[e].filter(r => !temSms(r)))), backgroundColor: css('--s-cont'), borderRadius: 4, maxBarThickness: 48 }] },
      options: { scales: { y: pctAxis(1), x: {} }, plugins: { tooltip: pctTip } } });
  }

  /* --- Aging da fila em aberto --- */
  const FX_AGING = [['0 a 3 dias', d => d <= 3], ['4 a 6 dias', d => d >= 4 && d <= 6], ['7 a 10 dias', d => d >= 7 && d <= 10], ['11 a 15 dias', d => d >= 11 && d <= 15], ['16 a 30 dias', d => d >= 16 && d <= 30], ['Mais de 30 dias', d => d > 30]];
  function agingFila(root, E) {
    const A = E.filter(r => r.pt === 'N' || r.pt === 'P'); A.forEach(r => { r._ag = REF_E - 1 - dn(r.de); });
    root.append(el('h2', { class: 'sec-title', text: 'Aging da fila em aberto' }),
      el('p', { class: 'lead', text: `Pedidos entregues sem portabilidade concluída (pendente ou não concluída), por dias desde a entrega até ${fD(nd(REF_E - 1))}. Depois de uns 10 dias a chance de concluir cai muito (veja a curva acima): esses viram retargeting.` }));
    const be = byEmp(A), bt = byEmp(E);
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Em aberto', e => ({ v: fI(be[e].length), sub: [el('b', { text: fP(pct(be[e].length, bt[e].length)) }), ' das entregas'] })));
    tl.append(tileEmp('Em aberto até 6 dias', e => ({ v: fI(count(be[e], r => r._ag <= 6)), sub: 'ainda no prazo de concluir' }), true));
    tl.append(tileEmp('Em aberto com mais de 10 dias', e => ({ v: fI(count(be[e], r => r._ag > 10)), sub: [el('b', { text: fP(pct(count(be[e], r => r._ag > 10), be[e].length)) }), ' do aberto'] })));
    tl.append(tileEmp('Em aberto sem contato', e => ({ v: fI(count(be[e], r => !r.pos)), sub: [el('b', { text: fI(count(be[e], r => !r.pos && r._ag <= 6)) }), ' com até 6 dias'] })));
    root.append(tl);
    const rows = FX_AGING.map(([k, f]) => { const o = { k }; empsShown().forEach(e => { const a = be[e].filter(r => f(r._ag)); o[e + 'n'] = a.length; o[e + 'p'] = count(a, r => r.pt === 'P'); o[e + 'x'] = count(a, r => r.pt === 'N'); o[e + 's'] = count(a, r => !r.pos); o[e + 'a'] = count(a, r => !r.ace); }); return o; });
    const tot = { k: 'Total' }; empsShown().forEach(e => ['n', 'p', 'x', 's', 'a'].forEach(c => tot[e + c] = rows.reduce((s, r) => s + r[e + c], 0)));
    const cols = [{ t: 'Dias desde a entrega', k: 'k', l: true }, ...empsShown().flatMap(e => [{ t: e + ' em aberto', k: e + 'n', f: fI }, { t: 'Pendente', k: e + 'p', f: fI }, { t: 'Não concluída', k: e + 'x', f: fI }, { t: 'Sem contato', k: e + 's', f: fI }, { t: 'Sem aceite', k: e + 'a', f: fI }])];
    const [b1, c1] = box();
    root.append(el('div', { class: 'grid' }, card('Em aberto por faixa de dias', null, table(cols, rows, { total: tot, maxh: 'none' })), card('Em aberto por faixa de dias', 'Quantidade de pedidos.', b1)));
    chart(c1, { type: 'bar', data: { labels: FX_AGING.map(x => x[0]), datasets: empsShown().map(e => ({ label: e, data: rows.map(r => r[e + 'n']), backgroundColor: colEmp(e), borderRadius: 4, maxBarThickness: 32 })) }, options: { scales: { y: { beginAtZero: true }, x: {} } } });
  }

  /* --- Vendas reprocessadas (reativação após a entrega) --- */
  function reprocessadas(root) {
    const ent = filt(RAW.V.filter(r => r.bg === 'Entregue' && r.dbs), 'dbs');
    const R = ent.filter(r => r.rep);
    R.forEach(r => { r._react = r.dcon ? dn(r.dcon) - dn(r.dbs) : null; });
    root.append(el('h2', { class: 'sec-title', text: 'Retargeting: vendas reprocessadas' }),
      el('p', { class: 'lead', text: 'Pedidos entregues com a flag "reprocessado aprovisionamento" (nova ativação depois da entrega), pela data da entrega. Segue os filtros do topo. Tempo até a nova ativação = data de conectada menos data da entrega.' }));
    if (!R.length) { root.append(el('p', { class: 'note', text: 'Nenhuma venda reprocessada no filtro atual.' })); return; }
    const bR = byEmp(R), bE = byEmp(ent);
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Reprocessadas', e => ({ v: fI(bR[e].length), sub: [el('b', { text: fP(pct(bR[e].length, bE[e].length)) }), ' das entregues'] })));
    tl.append(tileEmp('Concluíram a portabilidade', e => ({ v: fI(count(bR[e], r => r.pt === 'C')), sub: [el('b', { text: fP(pct(count(bR[e], r => r.pt === 'C'), bR[e].length)) }), ' das reprocessadas'] }), true));
    tl.append(tileEmp('Pendente', e => ({ v: fP(pct(count(bR[e], r => r.pt === 'P'), bR[e].length)), sub: [el('b', { text: fI(count(bR[e], r => r.pt === 'P')) }), ' pedidos'] })));
    tl.append(tileEmp('Não concluída', e => ({ v: fP(pct(count(bR[e], r => r.pt === 'N'), bR[e].length)), sub: [el('b', { text: fI(count(bR[e], r => r.pt === 'N')) }), ' pedidos'] })));
    const media = a => { const d = a.filter(r => r._react != null && r._react >= 0).map(r => r._react); return d.length ? d.reduce((x, y) => x + y, 0) / d.length : null; };
    tl.append(tileEmp('Média de dias da entrega ao reprocessamento', e => ({ v: fI(media(bR[e])), sub: ['mediana: ', el('b', { text: fI(median(bR[e].filter(r => r._react != null && r._react >= 0).map(r => r._react))) }), ' dias'] }), true));
    root.append(tl);
    const faixas = [['Até 3 dias', d => d != null && d <= 3], ['4 a 7 dias', d => d >= 4 && d <= 7], ['8 a 15 dias', d => d >= 8 && d <= 15], ['Mais de 15 dias', d => d > 15], ['Sem data de nova ativação', d => d == null]];
    const tf = faixas.map(([k, f]) => { const o = { k }; empsShown().forEach(e => { const a = bR[e].filter(r => f(r._react)); o[e + 'n'] = a.length; o[e + 'c'] = count(a, r => r.pt === 'C'); o[e + 'p'] = a.length ? pct(o[e + 'c'], a.length) : null; }); return o; });
    const colsF = [{ t: 'Tempo da entrega até a nova ativação', k: 'k', l: true }, ...empsShown().flatMap(e => [{ t: e + ' pedidos', k: e + 'n', f: fI }, { t: 'Concluídas', k: e + 'c', f: fI }, { t: '% concluída', k: e + 'p', f: fP, cls: v => v == null ? '' : v >= .25 ? 'good' : v >= .15 ? 'warn' : 'bad' }])];
    const eqRows = [...groupBy(R, r => r.eq || '(sem equipe)').entries()].map(([k, a]) => ({ k, emp: a[0].emp, n: a.length, pE: pct(a.length, count(ent, r => r.eq === k)), c: count(a, r => r.pt === 'C'), pc: pct(count(a, r => r.pt === 'C'), a.length), med: median(a.filter(r => r._react != null).map(r => r._react)) }));
    root.append(el('div', { class: 'grid' },
      card('Conclusão pelo tempo até a nova ativação', 'Quanto mais cedo a venda é reprocessada depois da entrega, mais ela conclui.', table(colsF, tf, { maxh: 'none' })),
      card('Reprocessadas por equipe', null, table([{ t: 'Equipe', k: 'k', l: true }, { t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }, { t: 'Reprocessadas', k: 'n', f: fI }, { t: '% das entregues', k: 'pE', f: fP }, { t: 'Concluídas', k: 'c', f: fI }, { t: '% concluída', k: 'pc', f: fP }, { t: 'Mediana dias até reativar', k: 'med', f: fI }], eqRows, { sortable: true, sortKey: 'n', maxh: '360px' }))));
    root.append(el('div', { class: 'grid' },
      card('Motivos de não conclusão das reprocessadas', '% das reprocessadas não concluídas.', legendEl(), hbars(topItems(R.filter(r => r.pt === 'N'), r => r.pm || 'Sem motivo informado', 10), empsShown(), fP)),
      card('Status da ordem das reprocessadas ainda sem conclusão', 'Não concluídas e pendentes.', legendEl(), hbars(topItems(R.filter(r => r.pt !== 'C'), r => r.so || 'Sem status de ordem', 8), empsShown(), fP))));
  }

  /* --- Fila de retargeting (vendas) --- */
  const FR_PADRAO = { so: [], soModo: 'todos', fl: [], flModo: 'excluir', mot: [], dataRef: 'dbs', ini: '', fim: '', diasMin: '' };
  function filaRetargeting(root) {
    const st = Object.assign({}, FR_PADRAO, LS.get('fila', {}));
    const salvar = () => LS.set('fila', st);
    const baseAll = RAW.V.filter(r => r.bg === 'Entregue' && r.pt === 'N' && r.sv === 'APROVADA' && !r.aceOp && (!F.emp || r.emp === F.emp) && (!F.eq || r.eq === F.eq) && (!F.uf || r.uf === F.uf));
    const card0 = el('div', { class: 'card', id: 'fila' });
    root.append(card0);
    const opcoes = (key, f) => [...groupBy(baseAll, r => f(r) || '(vazio)').entries()].sort((a, b) => b[1].length - a[1].length).map(([k, a]) => [k, a.length]);
    function checks(titulo, key, f, extra) {
      const fs = el('fieldset', null, el('legend', { text: titulo }));
      if (extra) fs.append(extra);
      const box = el('div', { class: 'opts' });
      for (const [k, n] of opcoes(key, f)) {
        const cb = el('input', { type: 'checkbox', checked: st[key].includes(k) });
        cb.addEventListener('change', () => { st[key] = cb.checked ? [...st[key], k] : st[key].filter(x => x !== k); salvar(); draw(); });
        box.append(el('label', null, cb, k, el('span', { class: 'c', text: fI(n) })));
      }
      fs.append(box); return fs;
    }
    const modoFl = el('select', null, el('option', { value: 'excluir', text: 'Excluir as marcadas' }), el('option', { value: 'incluir', text: 'Incluir só as marcadas' }));
    modoFl.value = st.flModo; modoFl.addEventListener('change', () => { st.flModo = modoFl.value; salvar(); draw(); });
    const dataRef = el('select', null, el('option', { value: 'dbs', text: 'Data da entrega' }), el('option', { value: 'dv', text: 'Data da venda' }), el('option', { value: 'pd', text: 'Data do último status da portabilidade' }));
    dataRef.value = st.dataRef; dataRef.addEventListener('change', () => { st.dataRef = dataRef.value; salvar(); draw(); });
    const ini = el('input', { type: 'date', value: st.ini }), fim = el('input', { type: 'date', value: st.fim }), dmin = el('input', { type: 'number', min: '0', value: st.diasMin, style: 'width:5rem' });
    ini.addEventListener('change', () => { st.ini = ini.value; salvar(); draw(); }); fim.addEventListener('change', () => { st.fim = fim.value; salvar(); draw(); }); dmin.addEventListener('change', () => { st.diasMin = dmin.value; salvar(); draw(); });
    const fbox = el('div', { class: 'fbox' },
      checks('Status da ordem (nenhum marcado = todos)', 'so', r => r.so),
      checks('Flags', 'fl', r => r.fl, el('div', null, modoFl)),
      checks('Motivo da não conclusão (nenhum marcado = todos)', 'mot', r => r.pm),
      el('fieldset', null, el('legend', { text: 'Período e prazo' }), el('label', { class: 'f' }, 'Data a considerar', dataRef), el('div', { class: 'form-row' }, el('label', { class: 'f' }, 'De', ini), el('label', { class: 'f' }, 'Até', fim)), el('label', { class: 'f' }, 'Dias mínimos desde a entrega', dmin),
        el('button', { class: 'btn small', onclick: () => { LS.set('fila', {}); render(); } }, 'Limpar filtros da fila')));
    const contador = el('div', { class: 'count-line' }), holder = el('div');
    const bCsv = el('button', { class: 'btn' }, 'Baixar lista (CSV)'), bMail = el('button', { class: 'btn primary', hidden: !podeEditar() }, 'Gerar mailing para o discador');
    const msg = el('span', { class: 'msg' });
    card0.append(el('h2', { text: 'Fila de retargeting' }), el('p', { class: 'note', text: 'Vendas aprovadas, entregues, com portabilidade não concluída e sem aceite de voz, pelo relatório de vendas mais recente. Ignora os filtros de mês e período do topo; usa empresa, equipe e UF. Os filtros abaixo ficam guardados no seu navegador.' }),
      fbox, el('div', { class: 'toolbar' }, contador, bCsv, bMail, podeEditar() ? arqInfo(msg) : null, msg), holder);
    let lista = [];
    function aplica() {
      return baseAll.filter(r => {
        if (st.so.length && !st.so.includes(r.so || '(vazio)')) return false;
        const fl = r.fl || '(vazio)';
        if (st.fl.length && (st.flModo === 'excluir' ? st.fl.includes(fl) : !st.fl.includes(fl))) return false;
        if (st.mot.length && !st.mot.includes(r.pm || '(vazio)')) return false;
        const d = r[st.dataRef]; if (st.ini && (!d || d < st.ini)) return false; if (st.fim && (!d || d.slice(0, 10) > st.fim)) return false;
        if (st.diasMin !== '' && (!r.dbs || HOJE - dn(r.dbs) < +st.diasMin)) return false;
        return true;
      });
    }
    function draw() {
      lista = aplica().map(r => ({ p: r.p, emp: r.emp, eq: r.eq, dbs: r.dbs, dias: r.dbs ? HOJE - dn(r.dbs) : null, mot: r.pm || '', fl: r.fl || '', so: r.so || '', pos: r.pos ? 'Sim' : 'Não', ace: r.aceOp ? 'Sim' : 'Não' }));
      contador.replaceChildren(el('b', { text: fI(lista.length) }), ' pedidos · ', EMPS.map(e => `${e}: ${fI(count(lista, r => r.emp === e))}`).join(' · '));
      holder.replaceChildren(table([{ t: 'Proposta', k: 'p', l: true }, { t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }, { t: 'Equipe', k: 'eq', l: true }, { t: 'Entrega', k: 'dbs', f: fD }, { t: 'Dias', k: 'dias', f: fI },
        { t: 'Motivo', k: 'mot', l: true }, { t: 'Flag', k: 'fl', l: true }, { t: 'Status da ordem', k: 'so', l: true }, { t: 'Pós-venda', k: 'pos' }, { t: 'Aceite voz', k: 'ace' }], lista, { sortable: true, sortKey: 'dias', sortDir: -1, maxh: '460px' }));
    }
    bCsv.addEventListener('click', () => {
      const head = ['Proposta', 'Empresa', 'Equipe', 'Data entrega', 'Dias desde a entrega', 'Motivo', 'Flag', 'Status da ordem', 'Pos-venda', 'Aceite de voz'];
      const esc = v => /[;"\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
      const csv = '﻿' + [head, ...lista.map(r => [r.p, r.emp, r.eq, fD(r.dbs), r.dias, r.mot, r.fl, r.so, r.pos, r.ace])].map(l => l.map(esc).join(';')).join('\r\n');
      baixar(`fila_retargeting_${isoLocal(new Date())}.csv`, new Blob([csv], { type: 'text/csv' }));
    });
    bMail.addEventListener('click', async () => {
      if (!lista.length) { msg.className = 'msg err'; msg.textContent = 'A fila está vazia.'; return; }
      const props = lista.map(r => r.p);
      await gerarMailing('retargeting', props, { filtros: Object.assign({ empresa: F.emp || 'ATN + DAHA' }, st), msg });
    });
    draw();
  }

  /* ================= leitura do relatório local (para arquivos com dados de cliente) ================= */
  // Relatório de vendas usado nas exportações: escolhido uma vez por sessão (ou o mesmo que foi enviado no upload)
  let ARQ = null;
  async function arquivoVendas(msg, trocar) {
    if (ARQ && !trocar) { msg.className = 'msg'; msg.textContent = `Usando ${ARQ.name}…`; return ARQ; }
    msg.className = 'msg'; msg.textContent = 'Escolha o relatório de vendas…';
    const f = await escolherArquivo(); if (!f) { msg.textContent = ''; return null; }
    ARQ = f; document.querySelectorAll('.arq-nome').forEach(x => x.textContent = f.name); return f;
  }
  function arqInfo(msg) {
    return el('span', { class: 'note' }, 'Relatório de vendas para exportar: ', el('b', { class: 'arq-nome', text: ARQ ? ARQ.name : 'pedido no primeiro clique' }), ' ',
      el('button', { class: 'btn small', onclick: () => arquivoVendas(msg, true).then(f => { if (f) { msg.className = 'msg ok'; msg.textContent = 'Arquivo trocado.'; } }) }, 'Trocar arquivo'));
  }
  function escolherArquivo() {
    return new Promise(res => { const i = $('#pickIn'); i.value = ''; i.onchange = () => res(i.files[0] || null); i.oncancel = () => res(null); i.click(); });
  }
  async function lerPlanilha(file, cellDates) {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', dense: true, cellDates: !!cellDates });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const head = (aoa[0] || []).map(h => h == null ? '' : String(h));
    return { head, rows: aoa.slice(1).filter(r => r.some(v => v != null && v !== '')) };
  }
  const idx = (head, ...names) => { const n = head.map(h => PROC.norm(h)); for (const nm of names) { const i = n.indexOf(PROC.norm(nm)); if (i >= 0) return i; } return -1; };
  const soDig = v => v == null ? '' : String(typeof v === 'number' ? Math.round(v) : v).replace(/\D/g, '');
  const nomeMailing = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function linhasDiscador(head, rows) {
    const iP = idx(head, 'Proposta iSize', 'PROPOSTA'), iT = idx(head, 'Telefone Portabilidade', 'TELEFONE_PORTADO'), iN = idx(head, 'Cliente', 'NOME'), iL = idx(head, 'Numero linha', 'NUMERO_LINHA');
    return rows.map(r => { const tp = soDig(r[iT]); const nl = soDig(r[iL]); return [soDig(r[iP]), tp, nomeMailing(r[iN]), nl || tp].join(';'); });
  }
  async function pedirVendas(msg) {
    const f = await arquivoVendas(msg); if (!f) return null;
    msg.textContent = 'Lendo ' + f.name + '…';
    const t = await lerPlanilha(f);
    const tipo = PROC.detect(Object.fromEntries(t.head.map(h => [h, 1])) && [Object.fromEntries(t.head.map(h => [h, 1]))]);
    if (tipo !== 'vendas') { ARQ = null; msg.className = 'msg err'; msg.textContent = `"${f.name}" não é o relatório de vendas.`; return null; }
    return { f, ...t };
  }
  async function gerarMailing(tipo, props, opts) {
    const msg = opts.msg; const r = await pedirVendas(msg); if (!r) return;
    const iP = idx(r.head, 'Proposta iSize', 'PROPOSTA'); const set = new Set(props.map(String));
    const sel = r.rows.filter(x => set.has(soDig(x[iP])));
    const linhas = linhasDiscador(r.head, sel);
    const agora = new Date(); const nome = `BKO_TIM_POS_VENDA_${tipo}_${pad(agora.getDate())}-${pad(agora.getMonth() + 1)}${tipo === 'aceite' ? '-' + pad(agora.getHours()) + 'h' : ''}.csv`;
    baixar(nome, new Blob([linhas.join('\r\n') + '\r\n'], { type: 'text/csv' }));
    const faltam = props.length - sel.length;
    msg.className = 'msg ok'; msg.textContent = `${nome}: ${fI(linhas.length)} linhas.` + (faltam > 0 ? ` ${fI(faltam)} propostas não estavam no arquivo escolhido.` : '');
    const vmap = new Map((RAW.V || []).map(x => [x.p, x.emp]));
    const ps = sel.map(x => soDig(x[iP]));
    await sb.from('pp_mailings').insert({ tipo, arquivo: nome, filtros: opts.filtros || null, qtd: ps.length, qtd_atn: count(ps, p => (vmap.get(p) || opts.empOf?.(p)) === 'ATN'), qtd_daha: count(ps, p => (vmap.get(p) || opts.empOf?.(p)) === 'DAHA'), propostas: ps, gerado_por: ME.id });
  }
  async function historicoMailings(root) {
    const holder = el('div', null, el('p', { class: 'note', text: 'Carregando…' }));
    root.append(card('Histórico de mailings', 'Os últimos 30 mailings gerados no painel. O arquivo em si não fica guardado, porque tem dados de cliente: use "Gerar de novo" com o relatório de vendas para refazer.', holder));
    const { data, error } = await sb.from('pp_mailings').select('id,tipo,arquivo,gerado_em,qtd,qtd_atn,qtd_daha,propostas').order('id', { ascending: false }).limit(30);
    if (error) { holder.replaceChildren(el('p', { class: 'msg err', text: error.message })); return; }
    if (!data.length) { holder.replaceChildren(el('p', { class: 'note', text: 'Nenhum mailing gerado ainda.' })); return; }
    const msg = el('span', { class: 'msg' });
    // resultado de cada mailing: retargeting = portin concluída depois do envio; aceite = aceite de voz marcado depois do envio
    const vm = new Map((RAW.V || []).map(r => [r.p, r]));
    for (const m of data) {
      const g = new Date(m.gerado_em), gd = isoLocal(g), gdt = `${gd} ${hmLocal(g)}`, ps = m.propostas || [];
      const ace = /aceite/i.test(m.tipo); let ok = 0, d3 = 0, d7 = 0;
      for (const p of ps) { const r = vm.get(p); if (!r) continue;
        let d = null;
        if (ace) { if (r.aceOp && r.dacet && r.dacet >= gdt) d = dn(r.dacet) - dn(gd); }
        else if (r.pt === 'C' && r.pd && r.pd >= gd) d = dn(r.pd) - dn(gd);
        if (d != null) { ok++; if (d <= 3) d3++; if (d <= 7) d7++; } }
      Object.assign(m, { res: ace ? 'Aceite de voz' : 'Portin concluída', ok, pok: pct(ok, ps.length), p3: pct(d3, ps.length), p7: pct(d7, ps.length), dias: HOJE - dn(gd) });
    }
    holder.replaceChildren(el('p', { class: 'note', text: 'Resultado: no retargeting, pedidos que concluíram a portabilidade depois do envio; no aceite, pedidos que tiveram o aceite de voz marcado depois do envio. Conferido no último relatório de vendas.' }), msg, table([{ t: 'Gerado em', k: 'gerado_em', l: true, render: v => fDT(v) }, { t: 'Tipo', k: 'tipo', l: true }, { t: 'Pedidos', k: 'qtd', f: fI }, { t: 'ATN', k: 'qtd_atn', f: fI }, { t: 'DAHA', k: 'qtd_daha', f: fI },
      { t: 'Resultado', k: 'res', l: true }, { t: 'Converteram', k: 'ok', f: fI }, { t: '% total', k: 'pok', f: fP }, { t: '% até 3 dias', k: 'p3', f: fP }, { t: '% até 7 dias', k: 'p7', f: fP }, { t: 'Dias desde o envio', k: 'dias', f: fI },
      { t: '', k: 'id', render: (v, r) => podeEditar() ? el('button', { class: 'btn small', onclick: () => gerarMailing(r.tipo, r.propostas || [], { msg, filtros: { refeito_de: r.id } }) }, 'Gerar de novo') : '' }], data, { maxh: '320px' }));
  }

  /* ================= Entrega e insucesso ================= */
  function rEntrega(root) {
    if (!RAW.V) return semBase('vendas', root);
    emRota(root);
    const FZ = finalizadas(); const bE = byEmp(FZ.ent), bI = byEmp(FZ.ins);
    const env = filt(RAW.V.filter(r => (r.bg === 'Entregue' || r.bg === 'Insucesso') && r.dbs), 'dbs'); const be = byEmp(env);
    root.append(el('h2', { class: 'sec-title', text: 'Entregas finalizadas no período' }), el('p', { class: 'lead', text: 'Pela data da entrega ou do insucesso (status Bluechip), qualquer que seja o mês da venda. % entregue e % insucesso = sobre as finalizadas (entregue + insucesso); pedidos ainda em rota ficam no bloco acima. Insucesso = entrega cancelada, extravio ou devolução.' }));
    const tl = el('div', { class: 'tiles' });
    const T = (k, fn) => tl.append(tileEmp(k, e => fn(be[e])));
    const TE = (k, fn) => tl.append(tileEmp(k, e => fn(bE[e], bI[e])));
    TE('Finalizadas', (a, b) => ({ v: fI(a.length + b.length) }));
    TE('Entregues', (a, b) => ({ v: fP(pct(a.length, a.length + b.length)), sub: [el('b', { text: fI(a.length) }), ' pedidos'] }));
    TE('Insucesso', (a, b) => ({ v: fP(pct(b.length, a.length + b.length)), sub: [el('b', { text: fI(b.length) }), ' pedidos'] }));
    T('Finalizado com atraso', r => { const f = r.filter(x => /^Finalizado/.test(x.sep || '')); return { v: fP(pct(count(f, x => /atraso/i.test(x.sep)), f.length)) }; });
    TE('Mediana venda → entrega (dias)', a => ({ v: fI(median(a.filter(x => x.dv).map(x => dn(x.de) - dn(x.dv)))) }));
    root.append(tl);
    const ins = env.filter(r => r.bg === 'Insucesso');
    root.append(el('div', { class: 'grid' }, card('Motivos de insucesso de entrega', '% dos insucessos de cada empresa.', legendEl(), hbars(topItems(ins, r => r.bm || 'Sem motivo', 12), empsShown(), fP)),
      card('Insucesso por forma de entrega', null, (() => { const rows = [...groupBy(env, r => r.forma || '(sem CD)').entries()].map(([k, a]) => ({ k, n: a.length, ent: pct(count(a, x => x.bg === 'Entregue'), a.length), ins: pct(count(a, x => x.bg === 'Insucesso'), a.length), med: median(a.filter(x => x.dEnt != null).map(x => x.dEnt)) }));
        return table([{ t: 'Forma de entrega', k: 'k', l: true }, { t: 'Finalizadas', k: 'n', f: fI }, { t: '% entregue', k: 'ent', f: fP }, { t: '% insucesso', k: 'ins', f: fP, cls: v => v >= .15 ? 'bad' : v >= .1 ? 'warn' : '' }, { t: 'Mediana dias', k: 'med', f: fI }], rows, { sortable: true, sortKey: 'n', maxh: '360px' }); })())));
    const dimTable = (key, label, min) => { const rows = [...groupBy(env, r => r[key] || '(não informado)').entries()].filter(([, a]) => a.length >= min).map(([k, a]) => { const fin = a.filter(x => /^Finalizado/.test(x.sep || '')); return { k, n: a.length, ent: pct(count(a, x => x.bg === 'Entregue'), a.length), ins: pct(count(a, x => x.bg === 'Insucesso'), a.length), atr: pct(count(fin, x => /atraso/i.test(x.sep)), fin.length), med: median(a.filter(x => x.dEnt != null).map(x => x.dEnt)) }; });
      return table([{ t: label, k: 'k', l: true }, { t: 'Finalizadas', k: 'n', f: fI }, { t: '% entregue', k: 'ent', f: fP }, { t: '% insucesso', k: 'ins', f: fP, cls: v => v >= .15 ? 'bad' : v >= .1 ? 'warn' : '' }, { t: '% com atraso', k: 'atr', f: fP, cls: v => v >= .5 ? 'bad' : v >= .35 ? 'warn' : '' }, { t: 'Mediana dias', k: 'med', f: fI }], rows, { sortable: true, sortKey: 'ins', maxh: '420px' }); };
    root.append(el('div', { class: 'grid' }, card('Insucesso por centro de distribuição', 'CDs com 30 finalizadas ou mais.', dimTable('cd', 'CD', 30)), card('Insucesso por UF', 'UFs com 30 finalizadas ou mais.', dimTable('uf', 'UF', 30))));
    recuperacaoInsucesso(root);
  }

  /* --- Recuperação do insucesso (reenvio) --- */
  const ST_REENV = [['Entregue', r => r.bg === 'Entregue'], ['Em trânsito', r => r.bg === 'Em trânsito'], ['Insucesso de novo', r => r.bg === 'Insucesso'], ['Ainda não enviado', r => r.bg === 'Não enviado']];
  function recuperacaoInsucesso(root) {
    const V = filt(RAW.V, 'dv');
    const R = V.filter(r => r.qr >= 2), S = V.filter(r => r.bg === 'Insucesso' && !(r.qr >= 2));
    root.append(el('h2', { class: 'sec-title', text: 'Recuperação do insucesso' }),
      el('p', { class: 'lead', text: 'Reenviado = pedido com 2 remessas ou mais na Bluechip (coluna Qtd remessas do relatório de vendas). Pela data da venda. Mostra quanto do insucesso volta a ser entregue e conclui a portabilidade.' }));
    const bR = byEmp(R), bS = byEmp(S);
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Reenviados', e => ({ v: fI(bR[e].length), sub: [el('b', { text: fP(pct(bR[e].length, bR[e].length + bS[e].length)) }), ' dos pedidos com insucesso'] })));
    tl.append(tileEmp('Entregues no reenvio', e => { const c = count(bR[e], r => r.bg === 'Entregue'); return { v: fP(pct(c, bR[e].length)), sub: [el('b', { text: fI(c) }), ' dos reenviados'] }; }, true));
    tl.append(tileEmp('Portin concluída após o reenvio', e => { const a = bR[e].filter(r => r.bg === 'Entregue'), c = count(a, r => r.pt === 'C'); return { v: fP(pct(c, a.length)), sub: [el('b', { text: fI(c) }), ' das entregues no reenvio'] }; }, true));
    tl.append(tileEmp('Insucesso sem reenvio', e => ({ v: fI(bS[e].length), sub: [el('b', { text: fI(count(bS[e], r => r.sv === 'APROVADA')) }), ' com a venda ainda aprovada'] })));
    root.append(tl);
    const rows = ST_REENV.map(([k, f]) => { const o = { k }; empsShown().forEach(e => { const a = bR[e].filter(f); o[e + 'n'] = a.length; o[e + 'p'] = pct(a.length, bR[e].length); o[e + 'c'] = a.length ? pct(count(a, r => r.pt === 'C'), a.length) : null; }); return o; });
    const cols = [{ t: 'Situação atual do reenviado', k: 'k', l: true }, ...empsShown().flatMap(e => [{ t: e + ' pedidos', k: e + 'n', f: fI }, { t: '%', k: e + 'p', f: fP }, { t: '% portin concluída', k: e + 'c', f: fP }])];
    const fr = [...groupBy(R, r => r.forma || '(sem CD)').entries()].map(([k, a]) => ({ k, n: a.length, ent: pct(count(a, r => r.bg === 'Entregue'), a.length), ins: pct(count(a, r => r.bg === 'Insucesso'), a.length) }));
    root.append(el('div', { class: 'grid' },
      card('Situação dos reenviados', null, table(cols, rows, { maxh: 'none' })),
      card('Reenviados por forma de entrega', 'Forma de entrega da última remessa.', table([{ t: 'Forma de entrega', k: 'k', l: true }, { t: 'Reenviados', k: 'n', f: fI }, { t: '% entregue', k: 'ent', f: fP }, { t: '% insucesso de novo', k: 'ins', f: fP, cls: v => v >= .2 ? 'bad' : v >= .1 ? 'warn' : '' }], fr, { sortable: true, sortKey: 'n', maxh: '300px' }))));
    root.append(card('Motivo do insucesso sem reenvio', '% dos insucessos sem reenvio de cada empresa. São os pedidos que ainda podem ser recuperados (ou que já foram perdidos).', legendEl(), hbars(topItems(S, r => r.bm || 'Sem motivo', 10), empsShown(), fP)));
  }
  function emRota(root) {
    const base = RAW.V.filter(r => r.sv === 'APROVADA' && !r.con && PROC.emRotaStatus(r.bs) && (!F.emp || r.emp === F.emp) && (!F.eq || r.eq === F.eq) && (!F.uf || r.uf === F.uf));
    base.forEach(r => { r._trat = PROC.tratativa(r.bs, r.fl); r._atr = r.sep === 'Com atraso' ? 'Com atraso' : 'Em dia'; r._dias = r.dmax ? HOJE - dn(r.dmax) : null; });
    const fin = RAW.V.filter(r => r.sv === 'APROVADA' && !r.con && PROC.entregaCancelada(r.bs) && (!F.emp || r.emp === F.emp));
    const hold = el('div');
    const bExp = el('button', { class: 'btn primary', hidden: !podeEditar() }, 'Exportar planilha Rota'); const msg = el('span', { class: 'msg' });
    const nomeRota = () => `Rota ${F.emp || 'Total'} ${pad(new Date().getDate())}-${pad(new Date().getMonth() + 1)}.xlsx`;
    root.append(el('h2', { class: 'sec-title', text: 'Em rota hoje' }),
      el('p', { class: 'lead', text: `Vendas aprovadas, ainda não conectadas, com status de rota na Bluechip: ${fI(base.length)} pedidos (${EMPS.map(e => e + ' ' + fI(count(base, r => r.emp === e))).join(' · ')}). Clique em um número para ver os pedidos. A exportação sai no mesmo formato da planilha Rota: as três tabelas de resumo, a base Propostas diarias com as colunas Tratativa, Data Maxima, Dias em atraso e Forma de Entrega, e a aba CANCELADA (${fI(fin.length)} pedidos).` }),
      el('div', { class: 'toolbar' }, bExp, podeEditar() ? arqInfo(msg) : null, msg));
    function mostra(titulo, rows) {
      hold.replaceChildren(card(`${titulo}: ${fI(rows.length)} pedidos`, null, table([{ t: 'Proposta', k: 'p', l: true }, { t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }, { t: 'Equipe', k: 'eq', l: true }, { t: 'Status Bluechip', k: 'bs', l: true }, { t: 'Tratativa', k: '_trat', l: true },
        { t: 'Forma de entrega', k: 'forma', l: true }, { t: 'Data máxima', k: 'dmax', f: fD }, { t: 'Dias em atraso', k: '_dias', f: fI }], rows, { sortable: true, sortKey: '_dias', maxh: '380px' })));
      hold.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    // 1) status x prazo
    const st = [...groupBy(base, r => r.bs).entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, a]) => ({ k, a, atr: count(a, r => r._atr === 'Com atraso'), dia: count(a, r => r._atr === 'Em dia'), tot: a.length }));
    const clk = (lab, f) => (r) => mostra(lab(r), f(r));
    const t1 = table([{ t: 'Em rota', k: 'k', l: true }, { t: 'Com atraso', k: 'atr', f: fI, click: clk(r => r.k + ' · com atraso', r => r.a.filter(x => x._atr === 'Com atraso')) }, { t: 'Em dia', k: 'dia', f: fI, click: clk(r => r.k + ' · em dia', r => r.a.filter(x => x._atr === 'Em dia')) }, { t: 'Total', k: 'tot', f: fI, click: clk(r => r.k, r => r.a) }],
      st, { total: { k: 'Total geral', atr: count(base, r => r._atr === 'Com atraso'), dia: count(base, r => r._atr === 'Em dia'), tot: base.length }, maxh: 'none' });
    // 2) prazo x tratativa e status x tratativa
    const pz = ['Com atraso', 'Em dia'].map(k => { const a = base.filter(r => r._atr === k); return { k, a, sem: count(a, r => r._trat === 'Sem tratativa'), atn: count(a, r => r._trat === 'Tratativa ATN'), tot: a.length }; });
    const colsT = [{ t: 'Em rota', k: 'k', l: true }, { t: 'Sem tratativa', k: 'sem', f: fI, click: clk(r => r.k + ' · sem tratativa', r => r.a.filter(x => x._trat === 'Sem tratativa')) }, { t: 'Tratativa ATN', k: 'atn', f: fI, click: clk(r => r.k + ' · Tratativa ATN', r => r.a.filter(x => x._trat === 'Tratativa ATN')) }, { t: 'Total', k: 'tot', f: fI, click: clk(r => r.k, r => r.a) }];
    const totT = { k: 'Total geral', sem: count(base, r => r._trat === 'Sem tratativa'), atn: count(base, r => r._trat === 'Tratativa ATN'), tot: base.length };
    const t2 = table(colsT, pz, { total: totT, maxh: 'none' });
    const t3 = table(colsT, st.map(s => ({ k: s.k, a: s.a, sem: count(s.a, r => r._trat === 'Sem tratativa'), atn: count(s.a, r => r._trat === 'Tratativa ATN'), tot: s.tot })), { total: totT, maxh: 'none' });
    // 3) data máxima x forma de entrega (atraso | em dia), mapa de calor
    const formas = ['Bluechip Correios', 'Bluechip LOGGI', 'Carteiro Amigo', 'Eu Entrego', 'Motoboy', 'Stone', 'Wareclouds', 'Outros', '(sem CD)'].filter(f => base.some(r => r.forma === f));
    const datas = [...new Set(base.map(r => r.dmax || '(sem data)'))].sort().reverse();
    const cols3 = [{ t: 'Data máxima', k: 'd', l: true }]; const groups = [{ t: '', span: 1 }];
    let maxA = 1, maxD = 1;
    const rows3 = datas.map(d => { const a = base.filter(r => (r.dmax || '(sem data)') === d); const o = { d: d === '(sem data)' ? d : fD(d) + '/' + d.slice(0, 4), a };
      for (const p of ['Com atraso', 'Em dia']) { let s = 0; for (const f of formas) { const n = count(a, r => r._atr === p && r.forma === f); o[p + f] = n || null; s += n; if (p === 'Com atraso') maxA = Math.max(maxA, n); else maxD = Math.max(maxD, n); } o[p + 'T'] = s || null; } o.tot = a.length; return o; });
    for (const p of ['Com atraso', 'Em dia']) {
      groups.push({ t: p, span: formas.length + 1 });
      for (const f of formas) cols3.push({ t: f, k: p + f, f: fI, style: v => v ? `background: color-mix(in srgb, ${p === 'Com atraso' ? 'var(--bad)' : 'var(--good)'} ${Math.round(10 + 55 * v / (p === 'Com atraso' ? maxA : maxD))}%, transparent)` : '', click: clk(r => `${r.d} · ${p} · ${f}`, r => r.a.filter(x => x._atr === p && x.forma === f)) });
      cols3.push({ t: p + ' total', k: p + 'T', f: fI, click: clk(r => `${r.d} · ${p}`, r => r.a.filter(x => x._atr === p)) });
    }
    cols3.push({ t: 'Total geral', k: 'tot', f: fI, click: clk(r => r.d, r => r.a) }); groups.push({ t: '', span: 1 });
    const tot3 = { d: 'Total geral', tot: base.length }; for (const p of ['Com atraso', 'Em dia']) { for (const f of formas) tot3[p + f] = count(base, r => r._atr === p && r.forma === f); tot3[p + 'T'] = count(base, r => r._atr === p); }
    const t4 = table(cols3, rows3, { total: tot3, groups, maxh: '520px' });
    root.append(el('div', { class: 'grid' }, card('Status Bluechip × prazo', null, t1), el('div', { class: 'card' }, el('h2', { text: 'Prazo e status × tratativa' }), t2, t3)),
      card('Data máxima prevista × forma de entrega', 'Vermelho: com atraso. Verde: em dia. Quanto mais forte a cor, mais pedidos.', t4), hold);
    bExp.addEventListener('click', () => exportarRota(msg, nomeRota()));
  }
  // Lê a planilha mantendo cada célula como no original (datas com o mesmo formato)
  async function lerCelulas(file) {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', dense: true, cellNF: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const linhas = []; const rng = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    for (let R = 0; R <= rng.e.r; R++) { const row = ws[R] || []; const out = []; for (let C = 0; C <= rng.e.c; C++) { const c = row[C]; out.push(c && c.v != null && c.v !== '' ? { t: c.t, v: c.v, z: c.z } : null); } linhas.push(out); }
    let head = (linhas[0] || []).map(c => c ? String(c.v) : '');
    let n = head.length; while (n > 0 && !head[n - 1]) n--; head = head.slice(0, n);
    return { head, rows: linhas.slice(1).map(r => r.slice(0, n)).filter(r => r.some(Boolean)) };
  }
  async function exportarRota(msg, nome) {
    const f = await arquivoVendas(msg); if (!f) return;
    msg.textContent = 'Montando a planilha…';
    const { head, rows } = await lerCelulas(f);
    const I = n => idx(head, n);
    const iFl = I('Flag'), iBS = I('Bluechip Status'), iSV = I('Status venda'), iCon = I('Conectada'), iPl = I('Plataforma'), iEq = I('Nome Equipe'), iCD = I('CD Bluechip'), iDM = idx(head, 'Data Maxima Prevista Entrega', 'Data Maxima'), iSEP = I('Status Entrega Prevista');
    if (iBS < 0 || iSV < 0) { ARQ = null; msg.className = 'msg err'; msg.textContent = `"${f.name}" não é o relatório de vendas.`; return; }
    const v = (r, i) => i < 0 || !r[i] ? null : r[i].v;
    const hoje = dn(isoLocal(new Date()));
    const emp = r => { const p = String(v(r, iPl) || '').trim().toUpperCase(); return p === 'ATN' || p === 'DAHA' ? p : /^DAHA/i.test(String(v(r, iEq) || '')) ? 'DAHA' : 'ATN'; };
    const okEmp = r => !F.emp || emp(r) === F.emp;
    const aprovNaoCon = r => String(v(r, iSV) || '').trim().toUpperCase() === 'APROVADA' && PROC.norm(v(r, iCon) || '') !== 'CONECTADA';
    const head2 = []; head.forEach((h, i) => { if (i === iDM) { head2.push('Data Maxima', 'Dias em atraso'); return; } head2.push(h); if (i === iBS) head2.push('Tratativa'); if (i === iCD) head2.push('Forma de Entrega'); });
    const S = x => ({ t: 's', v: x });
    const linha = r => { const out = []; const dm = PROC.toDay(v(r, iDM)); head.forEach((h, i) => { if (i === iDM) { out.push(dm ? { t: 'n', v: dn(dm) + 25569, z: 'dd/mm/yyyy' } : null, dm ? { t: 'n', v: hoje - dn(dm) } : null); return; } out.push(r[i]); if (i === iBS) out.push(S(PROC.tratativa(v(r, iBS), v(r, iFl)))); if (i === iCD) out.push(S(PROC.formaEntrega(v(r, iCD)))); }); return out; };
    const rota = rows.filter(r => okEmp(r) && aprovNaoCon(r) && PROC.emRotaStatus(v(r, iBS)));
    const canceladas = rows.filter(r => okEmp(r) && aprovNaoCon(r) && PROC.entregaCancelada(v(r, iBS)));
    // campos de cada pedido em rota
    const R = rota.map(r => ({ st: String(v(r, iBS)).trim(), atr: String(v(r, iSEP) || '').trim() === 'Com atraso' ? 'Com atraso' : 'Em dia', trat: PROC.tratativa(v(r, iBS), v(r, iFl)), forma: PROC.formaEntrega(v(r, iCD)), dm: PROC.toDay(v(r, iDM)) }));
    const N = x => x ? { t: 'n', v: x } : null;
    const cnt = f => R.filter(f).length;
    const status = [...new Set(R.map(x => x.st))].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
    // Planilha2: status x prazo
    const p2 = [[S('Contagem de Bluechip Status'), S('Rótulos de Coluna')], [S('Em rota'), S('Com atraso'), S('Em dia'), S('Total Geral')],
      ...status.map(st => [S(st), N(cnt(x => x.st === st && x.atr === 'Com atraso')), N(cnt(x => x.st === st && x.atr === 'Em dia')), N(cnt(x => x.st === st))]),
      [S('Total Geral'), N(cnt(x => x.atr === 'Com atraso')), N(cnt(x => x.atr === 'Em dia')), N(R.length)]];
    // Planilha3: prazo x tratativa e status x tratativa
    const tt = (f) => [N(cnt(x => f(x) && x.trat === 'Sem tratativa')), N(cnt(x => f(x) && x.trat === 'Tratativa ATN')), N(cnt(f))];
    const totT = [S('Total Geral'), ...tt(() => true)];
    const p3 = [[S('Em rota'), S('Sem tratativa'), S('Tratativa ATN'), S('Total Geral')], [S('Com atraso'), ...tt(x => x.atr === 'Com atraso')], [S('Em dia'), ...tt(x => x.atr === 'Em dia')], totT, [],
      [S('Contagem de Bluechip Status'), S('Rótulos de Coluna')], [S('Em rota'), S('Sem tratativa'), S('Tratativa ATN'), S('Total Geral')], ...status.map(st => [S(st), ...tt(x => x.st === st)]), totT];
    // Planilha5: data máxima x forma de entrega (com atraso | em dia)
    const ORD = ['Bluechip Correios', 'Bluechip LOGGI', 'Carteiro Amigo', 'Eu Entrego', 'Motoboy', 'Stone', 'Wareclouds', 'Outros', '(sem CD)'];
    const grupos = ['Com atraso', 'Em dia'].map(g => ({ g, formas: ORD.filter(fo => R.some(x => x.atr === g && x.forma === fo)) }));
    const l1 = [S('Contagem de Data Maxima'), S('Rótulos de Coluna')], l2 = [null], l3 = [S('Em rota')];
    grupos.forEach(({ g, formas }) => { formas.forEach((fo, i) => { l2.push(i === 0 ? S(g) : null); l3.push(S(fo)); }); l2.push(S(g + ' Total')); l3.push(null); });
    l2.push(S('Total Geral')); l3.push(null);
    const datas = [...new Set(R.map(x => x.dm || ''))].sort().reverse();
    const linhaData = (lab, f) => { const o = [lab]; grupos.forEach(({ g, formas }) => { formas.forEach(fo => o.push(N(cnt(x => f(x) && x.atr === g && x.forma === fo)))); o.push(N(cnt(x => f(x) && x.atr === g))); }); o.push(N(cnt(f))); return o; };
    const p5 = [l1, l2, l3, ...datas.map(d => linhaData(d ? { t: 'n', v: dn(d) + 25569, z: 'dd/mm/yyyy' } : S('(sem data)'), x => (x.dm || '') === d)), linhaData(S('Total Geral'), () => true)];
    const wb = XLSX.utils.book_new();
    const add = (nm, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), nm);
    add('Planilha2', p2); add('Planilha3', p3); add('Planilha5', p5);
    add('Propostas diarias', [head2.map(S), ...rota.map(linha)]);
    add('CANCELADA', [head.map(S), ...canceladas]);
    XLSX.writeFile(wb, nome);
    msg.className = 'msg ok'; msg.textContent = `${nome}: ${fI(R.length)} em rota (Tratativa ATN ${fI(cnt(x => x.trat === 'Tratativa ATN'))}) · ${fI(canceladas.length)} canceladas.`;
  }

  /* ================= Vendas e backoffice ================= */
  function rVendas(root) {
    if (!RAW.V) return semBase('vendas', root);
    rankingAceite(root);
    mailingAceite(root);
    const V = filt(RAW.V, 'dv');
    root.append(el('h2', { class: 'sec-title', text: 'Vendas no período' }));
    const sv = ['APROVADA', 'REJEITADA', 'CANCELADA', 'PENDENTE/NOVA'].map(k => { const values = {}, texts = {}; empsShown().forEach(e => { const a = V.filter(r => r.emp === e); const n = count(a, r => r.sv === k); values[e] = pct(n, a.length) || 0; texts[e] = `${fP(values[e])} · ${fI(n)}`; }); return { label: k.charAt(0) + k.slice(1).toLowerCase(), values, texts }; });
    root.append(el('div', { class: 'grid' }, card('Status da venda', '% das vendas.', legendEl(), hbars(sv, empsShown(), fP)), card('Motivos de rejeição e cancelamento', '% das vendas rejeitadas ou canceladas.', legendEl(), hbars(topItems(V.filter(r => r.sv === 'REJEITADA' || r.sv === 'CANCELADA'), r => r.mr || 'Sem motivo', 14), empsShown(), fP))));
    root.append(card('Flags de backoffice', '% das vendas com flag.', legendEl(), hbars(topItems(V.filter(r => r.fl), r => r.fl, 14), empsShown(), fP)));
    const eqRows = [...groupBy(V, r => r.eq || '(sem equipe)').entries()].map(([k, a]) => equipeRow(k, a)).filter(r => r.n >= 10);
    root.append(card('Ranking por equipe', 'Portabilidade concluída medida sobre as conectadas (chip em mãos) e sobre as aprovadas.', table(equipeCols(), eqRows, { sortable: true, sortKey: 'pcc', maxh: '460px' })));
    // filtros próprios do ranking (empresa e equipe), além dos filtros do topo
    const rv = Object.assign({ emp: '', eq: '' }, LS.get('rankVend', {}));
    const sEmp = el('select', { title: 'Empresa' }), sEq = el('select', { title: 'Equipe' }), hold = el('div');
    sEmp.append(...[['', 'Todas'], ...EMPS.map(e => [e, e])].map(([v, t]) => el('option', { value: v, text: t })));
    function drawVend() {
      const eqs = [...new Set(V.filter(r => !rv.emp || r.emp === rv.emp).map(r => r.eq).filter(Boolean))].sort();
      if (rv.eq && !eqs.includes(rv.eq)) rv.eq = '';
      sEmp.value = rv.emp; sEq.replaceChildren(el('option', { value: '', text: 'Todas' }), ...eqs.map(q => el('option', { value: q, text: q }))); sEq.value = rv.eq;
      const base = V.filter(r => (!rv.emp || r.emp === rv.emp) && (!rv.eq || r.eq === rv.eq));
      const vdRows = [...groupBy(base, r => r.vend || '(sem vendedor)').entries()].map(([k, a]) => equipeRow(k, a)).filter(r => r.n >= 20);
      hold.replaceChildren(vdRows.length ? table(equipeCols('Vendedor'), vdRows, { sortable: true, sortKey: 'pcc', maxh: '520px' }) : el('p', { class: 'note', text: 'Nenhum vendedor com 20 vendas ou mais nesse filtro.' }));
    }
    sEmp.addEventListener('change', () => { rv.emp = sEmp.value; rv.eq = ''; LS.set('rankVend', rv); drawVend(); });
    sEq.addEventListener('change', () => { rv.eq = sEq.value; LS.set('rankVend', rv); drawVend(); });
    root.append(card('Ranking por vendedor', 'Vendedores com 20 vendas ou mais no filtro.',
      el('div', { class: 'filters', style: 'margin:0 0 10px' }, el('label', { class: 'f' }, 'Empresa', sEmp), el('label', { class: 'f' }, 'Equipe', sEq)), hold));
    drawVend();
  }
  function equipeRow(k, a) {
    const ap = a.filter(r => r.sv === 'APROVADA'), env = a.filter(r => r.bg !== 'Não enviado'), cn = ap.filter(r => r.con);
    return { k, emp: count(a, r => r.emp === 'DAHA') > a.length / 2 ? 'DAHA' : 'ATN', n: a.length, pap: pct(ap.length, a.length), pent: pct(count(env, r => r.bg === 'Entregue'), env.length), pins: pct(count(env, r => r.bg === 'Insucesso'), env.length),
      pcon: pct(cn.length, ap.length), pcc: pct(count(cn, r => r.pt === 'C'), cn.length), ppc: pct(count(ap, r => r.pt === 'C'), ap.length), ppos: pct(count(ap, r => r.pos), ap.length), pace: pct(count(ap, r => r.aceOp), ap.length) };
  }
  const equipeCols = lbl => [{ t: lbl || 'Equipe', k: 'k', l: true }, { t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }, { t: 'Vendas', k: 'n', f: fI }, { t: '% aprov.', k: 'pap', f: fP }, { t: '% entregue', k: 'pent', f: fP },
    { t: '% insucesso', k: 'pins', f: fP, cls: v => v >= .15 ? 'bad' : v >= .1 ? 'warn' : '' }, { t: '% conectada', k: 'pcon', f: fP }, { t: '% port. / conectadas', k: 'pcc', f: fP, cls: clsConc }, { t: '% port. / aprovadas', k: 'ppc', f: fP }, { t: '% pós-venda', k: 'ppos', f: fP }, { t: '% aceite voz', k: 'pace', f: fP }];

  function rankingAceite(root) {
    const base = RAW.V.filter(r => r.aceOp && r.dacet && (!F.emp || r.emp === F.emp));
    const bh = baseHora(); const hoje = isoLocal(bh), hm = hmLocal(bh);
    const ontem = base.reduce((m, r) => { const d = r.dacet.slice(0, 10); return d < hoje && d > m ? d : m; }, '') || nd(dn(hoje) - 1); // último dia com marcação antes de hoje
    const mes = F.mes || hoje.slice(0, 7);
    const dia = r => r.dacet.slice(0, 10), hora = r => r.dacet.slice(11, 16);
    const hojeAte = base.filter(r => dia(r) === hoje && hora(r) <= hm), ontemAte = base.filter(r => dia(r) === ontem && hora(r) <= hm), ontemTot = base.filter(r => dia(r) === ontem);
    const ems = [...empsShown(), ...(empsShown().length > 1 ? ['Total'] : [])];
    const ce = (a, e) => e === 'Total' ? a.length : count(a, r => r.emp === e);
    const tl = el('div', { class: 'tiles' });
    const tileX = (k, a, sub) => el('div', { class: 'tile hl' }, el('span', { class: 'k', text: k }), el('div', { class: 'pair' }, ems.map(e => el('div', { class: 'emp' }, el('span', { class: 'v c-' + e.toLowerCase() }, fI(ce(a, e)), el('small', { text: e })), sub ? el('span', { class: 'sub' }, sub(e)) : null))));
    tl.append(tileX(`Hoje (${fD(hoje)}) até ${hm}`, hojeAte, e => { const o = ce(ontemAte, e), h = ce(hojeAte, e); const d = h - o; return [`${fD(ontem)} até ${hm}: `, el('b', { text: fI(o) }), ` (${d >= 0 ? '+' : ''}${fI(d)})`]; }));
    tl.append(tileX(`Dia anterior (${DSEM[diaSem(ontem)]} ${fD(ontem)}), dia fechado`, ontemTot));
    const doMes = base.filter(r => dia(r).slice(0, 7) === mes);
    const diasEquipe = new Set(doMes.map(dia)).size || 1;
    tl.append(tileX(`Acumulado de ${mesNome(mes)}`, doMes, e => ['média por dia: ', el('b', { text: fI(ce(doMes, e) / diasEquipe) })]));
    const ops = [...new Set(base.filter(r => dia(r).slice(0, 7) === mes || dia(r) === hoje || dia(r) === ontem).map(r => r.aceOp))];
    const dias = [...new Set(doMes.map(dia))].sort();
    let diaADia = LS.get('diaADia', false);
    const rows = ops.filter(op => base.some(r => r.aceOp === op && dia(r) === hoje)).map(op => { const a = base.filter(r => r.aceOp === op); const am = a.filter(r => dia(r).slice(0, 7) === mes); const o = { op, hoje: count(a, r => dia(r) === hoje), ontem: count(a, r => dia(r) === ontem), tot: am.length, med: am.length / diasEquipe, pc: pct(count(am, r => r.pt === 'C'), am.length) }; dias.forEach(d => o['d' + d] = count(am, r => dia(r) === d) || null); return o; });
    const maxD = Math.max(1, ...rows.flatMap(r => dias.map(d => r['d' + d] || 0)));
    const holder = el('div');
    const draw = () => {
      const cols = [{ t: 'BKO', k: 'op', l: true }, { t: 'Hoje', k: 'hoje', f: fI }, { t: `Dia anterior (${fD(ontem)})`, k: 'ontem', f: fI }, { t: 'Total do mês', k: 'tot', f: fI }, { t: 'Média/dia', k: 'med', f: fI }, { t: '% port. concluída', k: 'pc', f: fP, cls: clsConc }];
      if (diaADia) dias.forEach(d => cols.push({ t: fD(d), k: 'd' + d, f: fI, style: v => v ? `background: color-mix(in srgb, var(--s-conc) ${Math.round(8 + 50 * v / maxD)}%, transparent)` : '' }));
      const tot = { op: 'Total da equipe', hoje: count(base, r => dia(r) === hoje), ontem: ontemTot.length, tot: doMes.length, med: doMes.length / diasEquipe, pc: pct(count(doMes, r => r.pt === 'C'), doMes.length) }; dias.forEach(d => tot['d' + d] = count(doMes, r => dia(r) === d));
      holder.replaceChildren(table(cols, rows, { sortable: true, sortKey: 'hoje', total: tot, maxh: 'none' }));
    };
    const bDia = el('button', { class: 'btn small', onclick: () => { diaADia = !diaADia; LS.set('diaADia', diaADia); bDia.textContent = diaADia ? 'Esconder dia a dia' : 'Ver dia a dia'; draw(); } }, diaADia ? 'Esconder dia a dia' : 'Ver dia a dia');
    draw();
    root.append(el('h2', { class: 'sec-title', text: 'Ranking de aceite de voz' }),
      el('p', { class: 'lead', text: `Marcações de aceite de voz por BKO, pela data da marcação. Base de vendas de ${fDT(bh)}. "Hoje" conta as marcações até ${hm}. "Dia anterior" é o último dia com marcação. A tabela mostra só quem teve aceite hoje.` }), tl,
      el('div', { class: 'card' }, el('div', { class: 'row1' }, el('h2', { text: 'Marcações por BKO' }), bDia), holder));
  }
  function mailingAceite(root) {
    const bh = baseHora(); const limite = new Date(bh.getTime() - 24 * 3600 * 1000);
    const lim = `${isoLocal(limite)} ${hmLocal(limite)}`;
    const prev = RAW.V.filter(r => r.dvt && r.dvt >= lim && r.os1 && r.sms !== 'SIM' && !r.aceOp && (!F.emp || r.emp === F.emp));
    const msg = el('span', { class: 'msg' });
    const b = el('button', { class: 'btn primary', hidden: !podeEditar() }, 'Gerar mailing de aceite');
    b.addEventListener('click', async () => {
      const r = await pedirVendas(msg); if (!r) return;
      const I = n => idx(r.head, n);
      const iDV = I('Data venda'), iOS = I('Numero OS'), iSMS = I('SMS Previo'), iAce = I('Aceite de Voz'), iPl = I('Plataforma'), iEq = I('Nome Equipe'), iP = idx(r.head, 'Proposta iSize');
      const corte = Date.now() - 24 * 3600 * 1000;
      const emp = x => { const p = String(x[iPl] || '').trim().toUpperCase(); return p === 'ATN' || p === 'DAHA' ? p : /^DAHA/i.test(String(x[iEq] || '')) ? 'DAHA' : 'ATN'; };
      const sel = r.rows.filter(x => { const t = PROC.toDT(x[iDV]); if (!t) return false; const ms = new Date(t.replace(' ', 'T') + ':00').getTime(); return ms >= corte && /^1-/.test(String(x[iOS] || '').trim()) && String(x[iSMS] || '').trim().toUpperCase() !== 'SIM' && !PROC.txt(x[iAce]) && (!F.emp || emp(x) === F.emp); });
      const linhas = linhasDiscador(r.head, sel);
      const agora = new Date(); const nome = `BKO_TIM_POS_VENDA_aceite_${pad(agora.getDate())}-${pad(agora.getMonth() + 1)}-${pad(agora.getHours())}h.csv`;
      baixar(nome, new Blob([linhas.join('\r\n') + (linhas.length ? '\r\n' : '')], { type: 'text/csv' }));
      msg.className = 'msg ok'; msg.textContent = `${nome}: ${fI(linhas.length)} linhas.`;
      const ps = sel.map(x => soDig(x[iP])); const em = new Map(sel.map(x => [soDig(x[iP]), emp(x)]));
      await sb.from('pp_mailings').insert({ tipo: 'aceite', arquivo: nome, filtros: { empresa: F.emp || 'ATN + DAHA', regra: '24h, OS 1-, sem SMS prévio, sem aceite de voz' }, qtd: ps.length, qtd_atn: count(ps, p => em.get(p) === 'ATN'), qtd_daha: count(ps, p => em.get(p) === 'DAHA'), propostas: ps, gerado_por: ME.id });
    });
    root.append(card('Mailing de aceite de voz', 'Vendas das últimas 24 horas com número de OS (1-…), sem SMS prévio e sem aceite de voz. O arquivo sai sempre com a lista completa: apague o mailing anterior no discador e suba este.',
      el('div', { class: 'count-line' }, 'Na base de vendas de ', fDT(bh), ': ', el('b', { text: fI(prev.length) }), ' vendas (', EMPS.map(e => `${e} ${fI(count(prev, r => r.emp === e))}`).join(' · '), '). Ao gerar, o painel usa o arquivo escolhido e as 24 horas até agora.'),
      el('div', { class: 'toolbar' }, b, podeEditar() ? arqInfo(msg) : null, msg)));
  }

  /* ================= Conectadas ================= */
  function rConect(root) {
    if (!RAW.C) return semBase('conectadas', root);
    const C = filt(RAW.C, 'da'), be = byEmp(C);
    root.append(el('p', { class: 'lead', text: 'Base: relatório de conectadas, pela data da última ativação. Na ATN, a flag "reprocessado" indica reativação após a entrega.' }));
    const tl = el('div', { class: 'tiles' }); const T = (k, fn) => tl.append(tileEmp(k, e => fn(be[e])));
    T('Linhas conectadas', r => ({ v: fI(r.length) })); T('Portabilidade concluída', r => ({ v: fP(pct(count(r, x => x.pt === 'C'), r.length)) })); T('Reativadas (reprocessado)', r => ({ v: fI(count(r, x => /reprocessado/i.test(x.fl || ''))), sub: [el('b', { text: fP(pct(count(r, x => /reprocessado/i.test(x.fl || '')), r.length)) }), ' das conectadas'] }));
    T('Mediana venda → ativação (dias)', r => ({ v: fI(median(r.filter(x => x.dAt != null).map(x => x.dAt))) }));
    root.append(tl);
    const days = [...new Set(C.map(r => r.da))].sort(); const [b1, c1] = box();
    root.append(card('Ativações por dia', 'Primeira ativação e reativação (reprocessado) separadas.', b1));
    const ds = []; empsShown().forEach(e => { const a = be[e]; const g1 = groupBy(a.filter(x => !/reprocessado/i.test(x.fl || '')), x => x.da), g2 = groupBy(a.filter(x => /reprocessado/i.test(x.fl || '')), x => x.da);
      ds.push({ label: e + ' · primeira ativação', data: days.map(d => (g1.get(d) || []).length), backgroundColor: colEmp(e), stack: e, borderRadius: 3, maxBarThickness: 18 });
      ds.push({ label: e + ' · reativação', data: days.map(d => (g2.get(d) || []).length), backgroundColor: `color-mix(in srgb, ${colEmp(e)} 45%, transparent)`, stack: e, borderRadius: 3, maxBarThickness: 18 }); });
    chart(c1, { type: 'bar', data: { labels: days.map(fD), datasets: ds }, options: { scales: { y: { beginAtZero: true, stacked: true }, x: { stacked: true } } } });
    root.append(card('Motivos de não conclusão entre as conectadas', null, legendEl(), hbars(topItems(C.filter(r => r.pt === 'N'), r => r.pm || 'Sem motivo', 12), empsShown(), fP)));
    conectadaSemPort(root, C);
  }

  /* --- Conectada sem portabilidade (chip ativo no número provisório) --- */
  const FX_ATIV = [['0 a 3 dias', d => d <= 3], ['4 a 7 dias', d => d >= 4 && d <= 7], ['8 a 15 dias', d => d >= 8 && d <= 15], ['16 a 30 dias', d => d >= 16 && d <= 30], ['Mais de 30 dias', d => d > 30]];
  function conectadaSemPort(root, C) {
    const A = C.filter(r => r.pt === 'N' || r.pt === 'P'); A.forEach(r => { r._da = HOJE - dn(r.da); });
    root.append(el('h2', { class: 'sec-title', text: 'Conectada sem portabilidade' }),
      el('p', { class: 'lead', text: 'Cliente com o chip ativo e a portabilidade pendente ou não concluída: a linha fica no número provisório. É gross em risco. Dias contados da ativação até hoje.' }));
    const be = byEmp(A), bc = byEmp(C);
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Conectadas sem portabilidade', e => ({ v: fI(be[e].length), sub: [el('b', { text: fP(pct(be[e].length, bc[e].length)) }), ' das conectadas'] }), true));
    tl.append(tileEmp('Pendente', e => ({ v: fI(count(be[e], r => r.pt === 'P')) })));
    tl.append(tileEmp('Não concluída', e => ({ v: fI(count(be[e], r => r.pt === 'N')) })));
    tl.append(tileEmp('Mediana de dias desde a ativação', e => ({ v: fI(median(be[e].map(r => r._da))) })));
    tl.append(tileEmp('Sem pós-venda', e => ({ v: fI(count(be[e], r => !r.pos)), sub: [el('b', { text: fP(pct(count(be[e], r => !r.pos), be[e].length)) }), ' das sem portabilidade'] })));
    root.append(tl);
    const rows = FX_ATIV.map(([k, f]) => { const o = { k }; empsShown().forEach(e => { const a = be[e].filter(r => f(r._da)); o[e + 'n'] = a.length; o[e + 'p'] = count(a, r => r.pt === 'P'); o[e + 'x'] = count(a, r => r.pt === 'N'); o[e + 's'] = count(a, r => !r.pos); }); return o; });
    const tot = { k: 'Total' }; empsShown().forEach(e => ['n', 'p', 'x', 's'].forEach(c => tot[e + c] = rows.reduce((s, r) => s + r[e + c], 0)));
    const cols = [{ t: 'Dias desde a ativação', k: 'k', l: true }, ...empsShown().flatMap(e => [{ t: e + ' sem port.', k: e + 'n', f: fI }, { t: 'Pendente', k: e + 'p', f: fI }, { t: 'Não concluída', k: e + 'x', f: fI }, { t: 'Sem pós-venda', k: e + 's', f: fI }])];
    root.append(el('div', { class: 'grid' }, card('Por faixa de dias desde a ativação', null, table(cols, rows, { total: tot, maxh: 'none' })),
      card('Status da ordem', '% das conectadas sem portabilidade de cada empresa.', legendEl(), hbars(topItems(A, r => r.so || 'Sem status de ordem', 8), empsShown(), fP))));
    root.append(card('Motivo informado na portabilidade', '% das conectadas sem portabilidade de cada empresa.', legendEl(), hbars(topItems(A, r => r.pm || 'Sem motivo informado', 10), empsShown(), fP)));
  }

  /* ================= Gross ================= */
  // Feriados nacionais (não contam como dia útil)
  const FERIADOS = new Set(['2026-01-01', '2026-04-03', '2026-04-21', '2026-05-01', '2026-09-07', '2026-10-12', '2026-11-02', '2026-11-15', '2026-11-20', '2026-12-25',
    '2027-01-01', '2027-03-26', '2027-04-21', '2027-05-01', '2027-09-07', '2027-10-12', '2027-11-02', '2027-11-15', '2027-11-20', '2027-12-25']);
  const DSEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const diaSem = iso => new Date(dn(iso) * 864e5).getUTCDay();
  const util = iso => { const w = diaSem(iso); return w >= 1 && w <= 5 && !FERIADOS.has(iso); };
  function rGross(root) {
    if (!RAW.G) { root.append(el('div', { class: 'empty' }, el('strong', { text: 'Ainda não há base de gross' }), el('span', { text: podeEditar() ? 'Clique em Atualizar dados e envie os arquivos de gross da TIM (GROSS_OUTBOUND), um da ATN e um da DAHA.' : 'Assim que um editor enviar a base de gross da TIM, os números aparecem aqui.' }))); return; }
    const ultimoGeral = RAW.G.reduce((m, r) => r.dt > m ? r.dt : m, '');
    const mes = F.mes || ultimoGeral.slice(0, 7);
    const fimMes = nd(dn(mes + '-01') + new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate() - 1);
    const dias = []; for (let d = dn(mes + '-01'); d <= dn(fimMes); d++) dias.push(nd(d));
    const emps = empsShown();
    const G = RAW.G.filter(r => r.dt.slice(0, 7) === mes && emps.includes(r.emp));
    // cada empresa tem o seu arquivo: o corte é o último dia que veio no arquivo dela
    const M = {};
    for (const e of emps) {
      const a = G.filter(r => r.emp === e); const ult = a.reduce((m, r) => r.dt > m ? r.dt : m, '');
      const corte = ult ? (ult.slice(0, 7) === mes && mes === ultimoGeral.slice(0, 7) ? ult : fimMes) : null;
      const dec = corte ? dias.filter(d => d <= corte && util(d)).length : 0, rest = corte ? dias.filter(d => d > corte && util(d)).length : 0;
      const real = a.length, media = dec ? real / dec : null;
      M[e] = { a, corte, dec, rest, real, media, proj: real + (media || 0) * rest, prev: count(a, r => r.prev && r.dt === ult), ult };
    }
    const faltando = emps.filter(e => !M[e].a.length);
    const ems = [...emps, ...(emps.length > 1 ? ['Total'] : [])];
    const val = (e, k) => e === 'Total' ? emps.reduce((s, x) => s + (M[x][k] || 0), 0) : M[e][k];
    root.append(el('p', { class: 'lead', text: `Gross oficial da TIM (arquivos GROSS_OUTBOUND de ATN e DAHA), ${mesNome(mes)}, pela data do gross. A projeção soma ao realizado a média por dia útil vezes os dias úteis que faltam até ${fD(fimMes)}. Dia útil = segunda a sexta, sem feriados nacionais; os dias úteis entram só no cálculo da projeção.` }));
    if (faltando.length) root.append(el('p', { class: 'msg err', text: `Sem base de gross de ${faltando.join(' e ')} para ${mesNome(mes)}.` }));
    const tl = el('div', { class: 'tiles' });
    const tile = (k, fn, hl) => el('div', { class: 'tile' + (hl ? ' hl' : '') }, el('span', { class: 'k', text: k }), el('div', { class: 'pair' }, ems.map(e => el('div', { class: 'emp' }, el('span', { class: 'v c-' + e.toLowerCase() }, fn(e), el('small', { text: e })), e !== 'Total' && M[e].corte ? el('span', { class: 'sub', text: `até ${fD(M[e].corte)}` }) : null))));
    tl.append(tile('Gross realizado no mês', e => fI(val(e, 'real'))));
    tl.append(tile('Média por dia útil', e => fI(e === 'Total' ? val(e, 'media') : M[e].media)));
    tl.append(tile(`Projeção até ${fD(fimMes)}`, e => fI(Math.round(val(e, 'proj'))), true));
    tl.append(tile('Dias úteis decorridos / restantes', e => e === 'Total' ? '–' : `${M[e].dec} / ${M[e].rest}`));
    root.append(tl);
    const prevs = emps.filter(e => M[e].prev);
    if (prevs.length) root.append(el('p', { class: 'note', text: 'Prévia: ' + prevs.map(e => `${e} ${fD(M[e].ult)} com ${fI(M[e].prev)} gross ainda sem contrato no arquivo da TIM`).join(' · ') + '. O número desse dia ainda pode mudar.' }));
    const g = groupBy(G, r => r.dt);
    const porDia = (d, e) => (g.get(d) || []).filter(r => e === 'Total' || r.emp === e).length;
    const corteMax = emps.map(e => M[e].corte).filter(Boolean).sort().pop() || fimMes;
    const lab = d => util(d) ? fD(d) : `(${fD(d)})`;
    const [b1, c1] = box(true), [b2, c2] = box(true);
    root.append(el('div', { class: 'grid' }, card('Gross dia a dia', 'Dias não úteis aparecem com o rótulo entre parênteses.', b1), card('Acumulado e projeção até o fim do mês', 'Linha cheia: realizado. Tracejada: projeção pela média por dia útil.', b2)));
    const diasReal = dias.filter(d => d <= corteMax);
    chart(c1, { type: 'bar', data: { labels: diasReal.map(lab), datasets: emps.map(e => ({ label: e, data: diasReal.map(d => porDia(d, e)), backgroundColor: colEmp(e), borderRadius: 3, maxBarThickness: 22 })) }, options: { scales: { y: { beginAtZero: true, stacked: true }, x: { stacked: true } } } });
    const ds = [];
    emps.forEach(e => {
      if (!M[e].corte) return;
      let ac = 0; const realL = dias.map(d => { if (d > M[e].corte) return null; ac += porDia(d, e); return ac; });
      let pj = M[e].real; const projL = dias.map(d => { if (d < M[e].corte) return null; if (d === M[e].corte) return pj; if (util(d)) pj += M[e].media || 0; return Math.round(pj); });
      ds.push({ label: e + ' realizado', data: realL, borderColor: colEmp(e), backgroundColor: colEmp(e), borderWidth: 2, pointRadius: 0 });
      ds.push({ label: e + ' projeção', data: projL, borderColor: colEmp(e), backgroundColor: colEmp(e), borderWidth: 2, pointRadius: 0, borderDash: [6, 4] });
    });
    chart(c2, { type: 'line', data: { labels: dias.map(lab), datasets: ds }, options: { scales: { y: { beginAtZero: true }, x: { ticks: { maxRotation: 0, autoSkip: true } } } } });
    const acc = {}; ems.forEach(e => acc[e] = 0);
    const rows = diasReal.map(d => { const o = { d: fD(d), ds: DSEM[diaSem(d)], u: util(d) ? 'Sim' : 'Não' }; ems.forEach(e => { o[e] = porDia(d, e); acc[e] += o[e]; o[e + 'a'] = acc[e]; }); return o; });
    const cols = [{ t: 'Data', k: 'd', l: true }, { t: 'Dia', k: 'ds', l: true }, { t: 'Dia útil', k: 'u', l: true }, ...ems.flatMap(e => [{ t: e, k: e, f: fI }, { t: e + ' acumulado', k: e + 'a', f: fI }])];
    root.append(card('Tabela dia a dia', null, table(cols, rows, { maxh: '520px' })));
  }

  /* ================= Pontos de melhoria ================= */
  function rMelhoria(root) {
    const out = [];
    const perEmp = fn => empsShown().map(e => `${e} ${fn(e)}`).join(' · ');
    if (RAW.V) {
      const V = filt(RAW.V, 'dv');
      const rt = RAW.V.filter(r => r.bg === 'Entregue' && r.pt === 'N' && r.sv === 'APROVADA' && !r.aceOp && (!F.emp || r.emp === F.emp));
      out.push({ sev: 'bad', t: 'Fila de retargeting', big: fI(rt.length) + ' pedidos', p: `Entregues com portabilidade não concluída (${perEmp(e => fI(count(rt, r => r.emp === e)))}).`, a: 'Filtrar na aba Portabilidade e gerar o mailing BKO_TIM_POS_VENDA_retargeting.' });
      const FZ = finalizadas(), ins = FZ.ins, nFin = FZ.ent.length + FZ.ins.length;
      out.push({ sev: pct(ins.length, nFin) > .1 ? 'bad' : 'warn', t: 'Insucesso de entrega', big: fP(pct(ins.length, nFin)) + ' das finalizadas', p: `Principais motivos: ${topItems(ins, r => r.bm || 'Sem motivo', 2).map(t => t.label).join(' e ')}.`, a: 'Validar endereço na venda e tratar os casos de Tratativa ATN da aba Entrega.' });
      const rota = RAW.V.filter(r => r.sv === 'APROVADA' && !r.con && PROC.emRotaStatus(r.bs) && (!F.emp || r.emp === F.emp));
      out.push({ sev: 'warn', t: 'Em rota com atraso', big: fI(count(rota, r => r.sep === 'Com atraso')) + ' pedidos', p: `${fI(count(rota, r => PROC.tratativa(r.bs, r.fl) === 'Tratativa ATN'))} pedidos em rota dependem de tratativa da ATN.`, a: 'Exportar a planilha Rota e cobrar as transportadoras.' });
      const ap = V.filter(r => r.sv === 'APROVADA'), cn = ap.filter(r => r.con); const media = pct(count(cn, r => r.pt === 'C'), cn.length);
      const abaixo = [...groupBy(cn, r => r.eq).entries()].filter(([, a]) => a.length >= 50).map(([k, a]) => ({ k, v: pct(count(a, r => r.pt === 'C'), a.length) })).filter(x => x.v < media - .05).sort((a, b) => a.v - b.v);
      out.push({ sev: abaixo.length ? 'warn' : 'good', t: 'Equipes abaixo da média', big: abaixo.length + (abaixo.length === 1 ? ' equipe' : ' equipes'), p: abaixo.length ? `Portabilidade concluída entre as conectadas: média ${fP(media)}. Abaixo: ${abaixo.map(x => `${x.k} (${fP(x.v)})`).join(', ')}.` : `Nenhuma equipe 5 pontos abaixo da média (${fP(media)}).`, a: 'Comparar contato pós-venda e aceite de voz dessas equipes no ranking.' });
      const rej = V.filter(r => ['Já Possui Os', 'Nao Retirado Nos Correios', 'Endereco Errado'].includes(r.mr));
      out.push({ sev: 'warn', t: 'Rejeições evitáveis', big: fI(rej.length) + ' vendas', p: `"Já possui OS", "Não retirado nos Correios" ou "Endereço errado": ${fP(pct(rej.length, V.length))} das vendas.`, a: 'Checar OS existente e endereço completo antes de finalizar a venda.' });
    }
    if (RAW.E) {
      const E = filt(RAW.E, 'de'), M = E.filter(r => r.obs >= 11);
      const cmp = f => { const a = M.filter(f), b = M.filter(r => !f(r)); return [pct(count(a, r => r.pt === 'C'), a.length), pct(count(b, r => r.pt === 'C'), b.length)]; };
      const [p1, p2] = cmp(r => r.pos); out.push({ sev: 'warn', t: 'Contato pós-venda', big: fP(pct(count(E, r => !r.pos), E.length)) + ' sem contato', p: `Com contato efetivo a conclusão é ${fP(p1)}; sem contato, ${fP(p2)}.`, a: 'Priorizar o contato até D+1 da entrega.' });
      const [a1, a2] = cmp(r => r.ace); out.push({ sev: 'warn', t: 'Aceite de voz', big: fP(pct(count(E, r => r.ace), E.length)) + ' com aceite', p: `Quem tem aceite conclui ${fP(a1)}; sem aceite, ${fP(a2)}.`, a: 'Subir o mailing de aceite de hora em hora.' });
      const nn = E.filter(r => r.pt === 'N'), sr = count(nn, r => r.pm === 'Sem resposta do SMS');
      out.push({ sev: 'bad', t: 'Principal motivo de não conclusão', big: fP(pct(sr, nn.length)), p: `"Sem resposta do SMS" em ${fI(sr)} de ${fI(nn.length)} não concluídas.`, a: 'Reforçar a orientação do SMS no pós-venda.' });
    }
    if (!out.length) return semBase('vendas', root);
    root.append(el('p', { class: 'lead', text: 'Pontos calculados com os filtros atuais.' }), el('div', { class: 'insights' }, out.map(o => el('div', { class: 'card ins ' + o.sev }, el('h3', { text: o.t }), el('div', { class: 'big', text: o.big }), el('p', { text: o.p }), el('p', { class: 'acao' }, el('b', { text: 'Ação: ' }), o.a)))));
  }

  /* ================= Análise por equipe ================= */
  // Status de portabilidade é definitivo 24h depois da venda (cliente já respondeu o SMS).
  let AN_EQ = '';
  function rAnalise(root) {
    if (!RAW.V) return semBase('vendas', root);
    const base = LS.get('anBase', 'todas');
    const bh = baseHora(), l24 = new Date(bh.getTime() - 864e5), lim = `${isoLocal(l24)} ${hmLocal(l24)}`;
    const mad = r => !!r.dvt && r.dvt <= lim;
    const dbCg = isoLocal(baseHora()), ultCg = EFD && EFD.size ? [...EFD].filter(([d, x]) => diaCongelado(d, x, dbCg)).map(([d]) => d).sort().pop() || '' : '';
    const V = filt(vendasEfetividade(), 'dv').filter(r => r.dv && (base !== 'aprov' || r.sv === 'APROVADA'));
    const resumo = a => {
      const m = a.filter(mad), n = m.length, c = count(m, r => r.pt === 'C'), p = count(m, r => r.pt === 'P'), x = count(m, r => r.pt === 'N'), s = count(m, r => r.pt === 'S');
      return { n: a.length, ab: a.length - n, mad: n, c, pc: pct(c, n), p, pp: pct(p, n), pcp: pct(c + p, n), x, s, ps: pct(s, n) };
    };
    const empDe = a => count(a, r => r.emp === 'DAHA') > a.length / 2 ? 'DAHA' : 'ATN';
    const dias = [...new Set(V.map(r => r.dv.slice(0, 10)))].sort();
    // linha: período + uma coluna por data (vendas, % concluída, % pendente, vazias)
    const linha = (k, a, extra) => {
      const t = resumo(a), o = Object.assign({ k, emp: empDe(a), n: t.n, ab: t.ab, pcp: t.pcp, s: t.s }, extra || {});
      const g = groupBy(a, r => r.dv.slice(0, 10));
      dias.forEach(d => { const x = g.get(d); if (!x) return; const q = resumo(x); o['n' + d] = q.n; o['c' + d] = q.pcp; o['s' + d] = q.mad ? q.s : null; });
      return o;
    };
    const sep = 'border-left:2px solid var(--line)';
    const pivot = (lbl, rows, emp) => {
      const fix = [{ t: lbl, k: 'k', l: true }, ...(emp ? [{ t: 'Empresa', k: 'emp', l: true, render: v => empPill(v) }] : [])];
      const per = [{ t: 'Vendas', k: 'n', f: fI, style: () => sep }, { t: 'Até 24h', k: 'ab', f: fI }, { t: '% SMS respondido', k: 'pcp', f: fP }, { t: 'Vazias', k: 's', f: fI }];
      const dc = dias.flatMap(d => [{ t: 'Vendas', k: 'n' + d, f: fI, style: () => sep }, { t: '% SMS resp.', k: 'c' + d, f: fP }, { t: 'Vazias', k: 's' + d, f: fI }]);
      const groups = [{ t: '', span: fix.length }, { t: 'Período', span: per.length }, ...dias.map(d => ({ t: `${fD(d)} ${DSEM[diaSem(d)]}`, span: 3 }))];
      return { cols: [...fix, ...per, ...dc], groups };
    };

    root.append(el('p', { class: 'lead', text: `Base: relatório de vendas, pela data da venda. O status de portabilidade é definitivo 24h depois da venda (cliente já respondeu o SMS), então SMS respondido (concluída + pendente) e vazias usam só as vendas feitas até ${fDT(l24)} — 24h antes da base de vendas de ${fDT(bh)}. Datas com "–" ainda estão dentro das 24h. Vazias = venda sem status de portabilidade. ${ultCg ? `Dias até ${fD(ultCg)} estão congelados: o dia congela quando fica com menos de 10% de vendas sem status (a planilha leva de 3 a 4 dias para trazer os status) e não muda mais; os demais dias vêm da planilha atual. ` : ''}Clique numa equipe para ver os operadores.` }));
    const segBase = el('span', { class: 'seg', role: 'group', 'aria-label': 'Base' }, [['todas', 'Todas as vendas'], ['aprov', 'Só aprovadas']].map(([v, t]) =>
      el('button', { type: 'button', 'aria-pressed': String(base === v), onclick: () => { LS.set('anBase', v); render(); } }, t)));
    // filtros da aba: equipe e datas (os mesmos do topo, sincronizados)
    const setF = (k, v, sel) => { F[k] = v; if (sel) $(sel).value = v; render(); };
    const eqOpts = [...new Set(RAW.V.filter(r => !F.emp || r.emp === F.emp).map(r => r.eq).filter(Boolean))].sort();
    const sEq = el('select', { onchange: e => setF('eq', e.target.value, '#fEq') }, el('option', { value: '', text: 'Todas' }), eqOpts.map(q => el('option', { value: q, text: q }))); sEq.value = F.eq;
    const iIni = el('input', { type: 'date', value: F.ini, onchange: e => setF('ini', e.target.value, '#fIni') });
    const iFim = el('input', { type: 'date', value: F.fim, onchange: e => setF('fim', e.target.value, '#fFim') });
    const hoje = isoLocal(bh), atalho = (t, ini, fim) => el('button', { type: 'button', class: 'btn small', onclick: () => { F.ini = ini; F.fim = fim; $('#fIni').value = ini; $('#fFim').value = fim; render(); } }, t);
    const limpar = el('button', { type: 'button', class: 'btn small', onclick: () => { F.eq = F.ini = F.fim = ''; ['#fEq', '#fIni', '#fFim'].forEach(x => $(x).value = ''); render(); } }, 'Limpar');
    root.append(el('div', { class: 'filters' }, el('label', { class: 'f' }, 'Base', segBase), el('label', { class: 'f' }, 'Equipe', sEq), el('label', { class: 'f' }, 'De', iIni), el('label', { class: 'f' }, 'Até', iFim),
      atalho('Últimos 7 dias', nd(dn(hoje) - 6), hoje), atalho('Mês atual', hoje.slice(0, 8) + '01', hoje), limpar));

    const tl = el('div', { class: 'tiles' });
    const be = {}; empsShown().forEach(e => be[e] = resumo(V.filter(r => r.emp === e)));
    tl.append(tileEmp('Vendas com 24h ou mais', e => ({ v: fI(be[e].mad), sub: [el('b', { text: fI(be[e].ab) }), ' ainda dentro das 24h'] })));
    tl.append(tileEmp('SMS respondido (concluída + pendente)', e => ({ v: fP(be[e].pcp), sub: [el('b', { text: fI(be[e].c + be[e].p) }), ' vendas · ', fI(be[e].c), ' concl. + ', fI(be[e].p), ' pend.'] }), true));
    tl.append(tileEmp('Vazias', e => ({ v: fI(be[e].s), sub: [el('b', { text: fP(be[e].ps) }), ' das vendas com 24h+'] })));
    root.append(tl);

    const porEq = groupBy(V, r => r.eq || '(sem equipe)');
    if (AN_EQ && !porEq.has(AN_EQ)) AN_EQ = '';
    if (F.eq && porEq.has(F.eq)) AN_EQ = F.eq;
    const eqRows = [...porEq.entries()].map(([k, a]) => linha(k, a));
    const pe = pivot('Equipe', eqRows, true);
    pe.cols[0].click = r => { AN_EQ = r.k; drawDet(); det.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    root.append(card('Por equipe e data', null, el('div', { class: 'pivot' }, table(pe.cols, eqRows, { groups: pe.groups, sortable: true, sortKey: 'n', total: linha('Total', V, { emp: '' }), maxh: 'none' }))));

    const det = el('div'); root.append(det);
    function drawDet() {
      if (!AN_EQ) { det.replaceChildren(); return; }
      const a = porEq.get(AN_EQ);
      const opRows = [...groupBy(a, r => r.vend || '(sem vendedor)').entries()].map(([k, x]) => linha(k, x));
      const po = pivot('Operador', opRows, false);
      det.replaceChildren(el('div', { class: 'card' },
        el('div', { class: 'row1' }, el('h2', null, 'Operadores · ', AN_EQ, ' ', empPill(empDe(a))), el('button', { class: 'btn small', onclick: () => { AN_EQ = ''; drawDet(); } }, 'Fechar')),
        el('div', { class: 'pivot' }, table(po.cols, opRows, { groups: po.groups, sortable: true, sortKey: 'n', total: linha('Total da equipe', a), maxh: 'none' }))));
    }
    drawDet();
  }

  function fechamento(root, rows, sem, fim) {
    const per = `${fD(sem)} a ${fD(fim)}`;
    const R = rows.map(r => ({ k: r.k, eq: r.eq, n: r.n, conf: r.conf, pct: pct(r.conf, r.n), fx: r.fx, pr: r.pr })).sort((a, b) => b.conf - a.conf);
    const soma = k => R.reduce((t, r) => t + (r[k] || 0), 0);
    const tile = (k, v, sub, hl) => el('div', { class: 'tile' + (hl ? ' hl' : '') }, el('span', { class: 'k', text: k }), el('div', { class: 'pair' }, el('div', { class: 'emp' }, el('span', { class: 'v' }, v), sub ? el('span', { class: 'sub' }, sub) : null)));
    const tl = el('div', { class: 'tiles' });
    tl.append(tile(`Total a pagar · ${per}`, fR(soma('pr')), `${fI(count(R, r => r.pr))} de ${fI(R.length)} operadores premiados`, true));
    FAIXAS.slice().reverse().forEach(([q, v]) => tl.append(tile(`Faixa ${q}+ · ${fR(v)}`, fI(count(R, r => r.fx === q)), 'operadores')));
    root.append(el('p', { class: 'lead', text: `Fechamento da semana ${per}: todas as vendas já passaram das 24h, então os números são definitivos (só vendas aprovadas, com portabilidade pendente ou concluída = SMS respondido).` }), tl);
    const pagos = rows.filter(r => r.pr > 0).sort((a, b) => a.k.localeCompare(b.k, 'pt-BR'));
    const dm = d => d.slice(8, 10), dmm = d => d.slice(8, 10) + '.' + d.slice(5, 7);
    const salvar = (wb, nome) => { XLSX.writeFile(wb, nome); };
    // Modelo Bee Vale: aba Resumo
    const beeVale = () => {
      const aoa = [[' Vendas Tim Portabilidade ', null, null, null, null, { t: 'n', f: `SUM(F4:F${3 + pagos.length})` }], [`Premiação semanal ${fD(sem)} a ${fD(fim)}`],
        ['Nome', 'Cargo ', 'VALOR SEMANAL', 'PLUS NOITE', 'SEMANA PASSADA', 'Valor da Premiação', 'Supervisor', 'Valor WEX', null, 'WEX'],
        ...pagos.map((r, i) => [r.k, 'CLT', r.pr, null, null, { t: 'n', f: `SUM(C${4 + i}:E${4 + i})` }, r.sup || null])];
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 38 }, { wch: 8 }, { wch: 15 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 34 }, { wch: 11 }, { wch: 3 }, { wch: 8 }];
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Resumo');
      salvar(wb, `Bee_Vale_Semanal_${dm(sem)}_A_${dmm(fim)}.xlsx`);
    };
    // Modelo Recarga: email e CPF vêm do arquivo de Recarga anterior, lido só no computador de quem clica
    const pick = el('input', { type: 'file', accept: '.xls,.xlsx', multiple: true, hidden: true }), rmsg = el('span', { class: 'msg' });
    pick.addEventListener('change', async () => {
      const files = [...pick.files]; pick.value = ''; if (!files.length) return;
      // cadastro: linha da carteira de premiação de cada pessoa (ignora "Premiação Desligados" e as outras carteiras)
      const cad = new Map();
      for (const f of files) {
        try {
          const wb0 = XLSX.read(await f.arrayBuffer(), { type: 'array' });
          for (const sn of wb0.SheetNames) for (const x of XLSX.utils.sheet_to_json(wb0.Sheets[sn], { defval: '' })) {
            const o = {}; for (const k in x) o[PROC.norm(k)] = x[k];
            const cart = PROC.norm(o.CARTEIRA || '');
            if (!('EMAIL' in o) || !/^PREMIACAO/.test(cart) || /DESLIGAD/.test(cart)) continue;
            o._emp = /^POS/i.test(String(o.CATEGORIA || '')) ? 'POS' : 'ATN';
            const nm = String(o.NOME || ''), par = (nm.match(/\(([^)]+)\)/) || [])[1];
            [o['NOME COMPLETO COLABORADOR'], par, nm].forEach(k => { const n = PROC.norm(k || ''); if (n && !cad.has(n)) cad.set(n, o); });
          }
        } catch (e) { rmsg.className = 'msg err'; rmsg.textContent = `Não consegui ler "${f.name}": ${e.message}`; return; }
      }
      const head = ['Nome', 'Email', 'Carteira', 'Benefício', 'Valor', 'Tipo de Recarga', 'Dias úteis', 'Documento de Identificação', 'Nome Completo (Colaborador)', 'Centro de Custo', 'Categoria'];
      const PADRAO = { ATN: ['Premiação', 'ATN Padrão', 'ATN_CONTACT_CENTER_E_CORRETAGEM_DE_SEGUROS_LTDA'], POS: ['Premiação*', 'POS Padrão', 'POS_POINT_OF_SALE_-_PRODUTOS_COBRANCAS_E_CORRETAGEM_DE_SEGUROS_LTDA'] };
      const out = { ATN: [], POS: [] }, faltam = [];
      for (const r of pagos) {
        const c = cad.get(PROC.norm(r.k)), e = c ? c._emp : 'ATN'; if (!c) faltam.push(r.k);
        const valor = e === 'POS' ? r.pr.toFixed(2).replace('.', ',') : r.pr; // POS usa valor em texto "20,00", como no modelo
        out[e].push(c ? [c.NOME, c.EMAIL, c.CARTEIRA, c.BENEFICIO || 'Livre', valor, c['TIPO DE RECARGA'] || 'Mensal', 0, c['DOCUMENTO DE IDENTIFICACAO'], c['NOME COMPLETO COLABORADOR'] || '', c['CENTRO DE CUSTO'] || '', c.CATEGORIA]
          : [r.k, '', PADRAO.ATN[0], 'Livre', valor, 'Mensal', 0, '', r.k, '', PADRAO.ATN[1]]);
      }
      const gerados = [];
      for (const e of ['ATN', 'POS']) {
        if (!out[e].length) continue;
        const ws = XLSX.utils.aoa_to_sheet([head, ...out[e]]); ws['!cols'] = [{ wch: 40 }, { wch: 32 }, { wch: 12 }, { wch: 10 }, { wch: 7 }, { wch: 15 }, { wch: 10 }, { wch: 26 }, { wch: 38 }, { wch: 15 }, { wch: 12 }];
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Recarga');
        salvar(wb, `${PADRAO[e][2]}_SEMANAL_${dm(sem)}_A_${dm(fim)}${fim.slice(5, 7)}_PORTABILIDADE.xlsx`); gerados.push(`${e} (${out[e].length})`);
      }
      rmsg.className = 'msg ' + (faltam.length ? 'err' : 'ok');
      rmsg.textContent = `Recarga gerada: ${gerados.join(' e ')}.` + (faltam.length ? ` Sem cadastro, foram no arquivo ATN sem email e CPF: ${faltam.join(', ')}.` : '');
    });
    const cols = [{ t: 'Operador', k: 'k', l: true }, ...(F.eq ? [] : [{ t: 'Equipe', k: 'eq', l: true }]), { t: 'Vendas na semana', k: 'n', f: fI }, { t: 'SMS respondido', k: 'conf', f: fI },
      { t: '% SMS respondido', k: 'pct', f: fP }, { t: 'Faixa', k: 'fx', f: fI }, { t: 'Prêmio', k: 'pr', f: fR, cls: v => v ? 'good' : '' }];
    root.append(el('div', { class: 'card' }, el('div', { class: 'row1' }, el('h2', { text: `Fechamento por operador · ${per}` }), el('span', { class: 'toolbar' }, el('button', { class: 'btn primary', onclick: beeVale, disabled: !pagos.length }, 'Baixar Bee Vale'), el('button', { class: 'btn primary', onclick: () => pick.click(), disabled: !pagos.length, title: 'Escolha os últimos arquivos de Recarga (ATN e POS): o painel copia email e CPF de quem já está neles' }, 'Baixar Recarga'), pick)),
      el('p', { class: 'note', text: 'Os arquivos saem só com os operadores premiados. Em "Baixar Recarga", escolha juntos os últimos arquivos de Recarga da ATN e da POS: o painel lê no seu computador, copia email, CPF, carteira e categoria de cada pessoa e gera um arquivo por empresa (nada disso é salvo no painel). Plus noite e semana passada ficam para preencher no Bee Vale.' }), rmsg,
      R.length ? table(cols, R, { sortable: true, sortKey: 'conf', total: { k: 'Total', n: soma('n'), conf: soma('conf'), pct: pct(soma('conf'), soma('n')), pr: soma('pr') }, maxh: '620px' }) : el('p', { class: 'note', text: 'Nenhuma venda nessa semana com esse filtro.' })));
    if (!F.eq) {
      const E = [...groupBy(R, r => r.eq || '(sem equipe)').entries()].map(([k, a]) => ({ k, ops: a.length, prem: count(a, r => r.pr), n: a.reduce((t, r) => t + r.n, 0), conf: a.reduce((t, r) => t + r.conf, 0), pr: a.reduce((t, r) => t + r.pr, 0) }));
      root.append(card('Fechamento por equipe', null, table([{ t: 'Equipe', k: 'k', l: true }, { t: 'Operadores', k: 'ops', f: fI }, { t: 'Premiados', k: 'prem', f: fI }, { t: 'Vendas', k: 'n', f: fI }, { t: 'SMS respondido', k: 'conf', f: fI }, { t: 'Total a pagar', k: 'pr', f: fR }],
        E, { sortable: true, sortKey: 'pr', total: { k: 'Total', ops: soma('ops') || R.length, prem: count(R, r => r.pr), n: soma('n'), conf: soma('conf'), pr: soma('pr') }, maxh: 'none' })));
    }
    root.append(card('Tabela de premiação semanal', null, table([{ t: 'SMS respondido na semana', k: 'q', l: true }, { t: 'Prêmio', k: 'v', f: fR }], FAIXAS.map(([q, v]) => ({ q: `${q} ou mais`, v })), { maxh: 'none' })));
  }

  /* ================= Previsão semanal (premiação por operador) ================= */
  // Conta vendas da semana (segunda a sábado + domingo seguinte, pela data da venda) com portabilidade pendente ou concluída = SMS respondido.
  const FAIXAS = [[18, 20], [22, 30], [28, 40], [32, 50], [40, 100]];
  const faixaDe = n => { let f = null; for (const x of FAIXAS) if (n >= x[0]) f = x; return f; };
  const proxFaixa = n => FAIXAS.find(x => n < x[0]) || null;
  const fR = v => v == null || isNaN(v) ? '–' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const segDe = iso => nd(dn(iso) - (diaSem(iso) + 6) % 7);
  let PV_SEM = '';
  function rPrevisao(root) {
    if (!RAW.V) return semBase('vendas', root);
    const bh = baseHora(), l24 = new Date(bh.getTime() - 864e5), lim = `${isoLocal(l24)} ${hmLocal(l24)}`;
    const mad = r => !!r.dvt && r.dvt <= lim, resp = r => r.pt === 'C' || r.pt === 'P';
    const hoje = isoLocal(bh), atual = segDe(hoje);
    // só vendas aprovadas contam para a premiação (e para o % da semana anterior)
    const V0 = RAW.V.filter(r => r.dv && r.sv === 'APROVADA' && (!F.emp || r.emp === F.emp));
    const sems = [...new Set([atual, ...V0.map(r => segDe(r.dv.slice(0, 10)))])].sort().reverse();
    if (!sems.includes(PV_SEM)) PV_SEM = atual;
    // semana fechada: a última venda possível (domingo 23:59) já passou das 24h
    const fechou = d => lim >= `${nd(dn(d) + 8)} 00:00`;
    const sem = PV_SEM, fim = nd(dn(sem) + 5), ant = nd(dn(sem) - 7), fechada = fechou(sem);
    const naSem = (r, ini) => { const d = r.dv.slice(0, 10); return d >= ini && d <= nd(dn(ini) + 6); };
    const doEq = r => !F.eq || r.eq === F.eq;
    const S = V0.filter(r => doEq(r) && naSem(r, sem)), A = V0.filter(r => doEq(r) && naSem(r, ant));
    // % de SMS respondido da semana anterior: do operador (10+ vendas com 24h) ou, se não tiver, da equipe/filtro
    const taxa = a => { const m = a.filter(mad); return m.length ? count(m, resp) / m.length : null; };
    const txGeral = taxa(A), gA = groupBy(A, r => r.vend || '(sem vendedor)');
    const txOp = op => { const a = (gA.get(op) || []).filter(mad); return a.length >= 10 ? count(a, resp) / a.length : txGeral; };
    // ritmo: dias úteis (segunda a sábado) já corridos e que faltam na semana
    const corridos = sem === atual ? Math.min(6, dn(hoje) - dn(sem) + 1) : 6, faltam = sem === atual ? Math.max(0, 5 - (dn(hoje) - dn(sem))) : 0;

    const rows = [...groupBy(S, r => r.vend || '(sem vendedor)').entries()].map(([op, a]) => {
      const tx = txOp(op), txp = tx || 0;
      const conf = count(a, r => mad(r) && resp(r)), ab = count(a, r => !mad(r));
      const prev = conf + ab * txp, proj = prev + (a.length / corridos) * faltam * txp;
      const fx = faixaDe(Math.floor(prev)), nx = proxFaixa(Math.floor(prev)), fp = faixaDe(Math.floor(proj));
      const fal = nx ? Math.ceil(nx[0] - prev) : null;
      const maisFreq = f => [...groupBy(a.filter(f), f).entries()].sort((x, y) => y[1].length - x[1].length).map(x => x[0])[0] || '';
      return { k: op, eq: maisFreq(r => r.eq), sup: maisFreq(r => r.sup), n: a.length, conf, ab, tx, prev, fx: fx ? fx[0] : null, pr: fx ? fx[1] : 0,
        nx: nx ? nx[0] : null, nxv: nx ? nx[1] : null, fal, vn: fal && txp ? Math.ceil(fal / txp) : null, proj, prp: fp ? fp[1] : 0 };
    });


    const sSem = el('select', { onchange: e => { PV_SEM = e.target.value; render(); } }, sems.map(d => el('option', { value: d, text: `${fD(d)} a ${fD(nd(dn(d) + 5))}${d === atual ? ' (atual)' : fechou(d) ? ' · fechada' : ' · em fechamento'}` }))); sSem.value = sem;
    const eqOpts = [...new Set(V0.map(r => r.eq).filter(Boolean))].sort();
    const sEq = el('select', { onchange: e => { F.eq = e.target.value; $('#fEq').value = F.eq; render(); } }, el('option', { value: '', text: 'Todas' }), eqOpts.map(q => el('option', { value: q, text: q }))); sEq.value = F.eq;
    root.append(el('div', { class: 'filters' }, el('label', { class: 'f' }, 'Semana', sSem), el('label', { class: 'f' }, 'Equipe', sEq)));
    if (fechada) return fechamento(root, rows, sem, fim);
    root.append(el('p', { class: 'lead', text: `Premiação semanal por operador: conta só as vendas aprovadas da semana (segunda a sábado, pela data da venda; venda de domingo entra na semana que terminou no sábado) com portabilidade pendente ou concluída (SMS respondido). Base de vendas de ${fDT(bh)}. Vendas com 24h ou mais já têm status definitivo e entram como confirmadas. As que ainda estão dentro das 24h entram na previsão multiplicadas pelo % de SMS respondido do operador na semana anterior (com menos de 10 vendas na semana anterior, usa o % do filtro: ${fP(txGeral)}). A projeção até o fim da semana soma o ritmo de vendas por dia útil (segunda a sábado) nos dias que faltam, com o mesmo %. Os filtros de data do topo não valem nesta aba.` }));

    const tile = (k, v, sub, hl) => el('div', { class: 'tile' + (hl ? ' hl' : '') }, el('span', { class: 'k', text: k }), el('div', { class: 'pair' }, el('div', { class: 'emp' }, el('span', { class: 'v' }, v), sub ? el('span', { class: 'sub' }, sub) : null)));
    const soma = k => rows.reduce((t, r) => t + (r[k] || 0), 0);
    const tl = el('div', { class: 'tiles' });
    tl.append(tile('Prêmio previsto (até agora)', fR(soma('pr')), `${fI(count(rows, r => r.fx))} de ${fI(rows.length)} operadores em alguma faixa`, true));
    tl.append(tile('Prêmio projetado (fim da semana)', fR(soma('prp')), `${fI(count(rows, r => r.prp))} operadores em alguma faixa`));
    tl.append(tile('Perto da próxima faixa', fI(count(rows, r => r.fal != null && r.fal <= 3)), 'faltam 3 ou menos respondidas'));
    tl.append(tile('% SMS respondido da semana anterior', fP(txGeral), `${fD(ant)} a ${fD(nd(dn(ant) + 5))}`));
    root.append(tl);

    const cols = [{ t: 'Operador', k: 'k', l: true }, ...(F.eq ? [] : [{ t: 'Equipe', k: 'eq', l: true }]), { t: 'Vendas na semana', k: 'n', f: fI },
      { t: 'Respondidas confirmadas', k: 'conf', f: fI }, { t: 'Em aberto (até 24h)', k: 'ab', f: fI }, { t: '% resp. sem. anterior', k: 'tx', f: fP },
      { t: 'Previsão', k: 'prev', f: fI }, { t: 'Faixa', k: 'fx', f: fI }, { t: 'Prêmio', k: 'pr', f: fR, cls: v => v ? 'good' : '' },
      { t: 'Próxima faixa', k: 'nx', f: (v, r) => `${v} · ${fR(r.nxv)}` }, { t: 'Faltam respondidas', k: 'fal', f: fI, cls: v => v != null && v <= 3 ? 'warn' : '' }, { t: '≈ vendas p/ chegar', k: 'vn', f: fI },
      { t: 'Projeção fim da semana', k: 'proj', f: fI }, { t: 'Prêmio projetado', k: 'prp', f: fR }];
    const tot = { k: 'Total', n: soma('n'), conf: soma('conf'), ab: soma('ab'), prev: soma('prev'), pr: soma('pr'), proj: soma('proj'), prp: soma('prp') };
    root.append(card('Previsão por operador', '"Faltam respondidas" e "≈ vendas p/ chegar" contam a partir da previsão de agora; as vendas necessárias usam o % de SMS respondido da semana anterior.',
      rows.length ? table(cols, rows, { sortable: true, sortKey: 'prev', total: tot, maxh: '620px' }) : el('p', { class: 'note', text: 'Nenhuma venda nessa semana com esse filtro.' })));
    root.append(card('Tabela de premiação semanal', 'Vendas com SMS respondido (pendente + concluída) na semana.',
      table([{ t: 'Respondidas na semana', k: 'q', l: true }, { t: 'Prêmio', k: 'v', f: fR }], FAIXAS.map(([q, v]) => ({ q: `${q} ou mais`, v })), { maxh: 'none' })));
  }

  /* ================= Vendas X Entrega ================= */
  // Por dia de venda: quantas vendas, quantas com chip entregue e quantas com portabilidade pendente e concluída.
  function rVendasEntrega(root) {
    if (!RAW.V) return semBase('vendas', root);
    const base = LS.get('veBase', 'aprov');
    const ent = new Map((RAW.E || []).map(r => [r.p, r]));
    const V = filt(RAW.V, 'dv').filter(r => r.dv && (base !== 'aprov' || r.sv === 'APROVADA'));
    const pt = r => (ent.get(r.p) || r).pt || r.pt;
    const resumo = (k, a) => {
      const n = a.length, e = count(a, r => ent.has(r.p)), p = count(a, r => pt(r) === 'P'), c = count(a, r => pt(r) === 'C');
      return { k, n, e, pe: pct(e, n), p, pp: pct(p, n), c, pc: pct(c, n) };
    };
    root.append(el('p', { class: 'lead', text: `Base: relatório de vendas (pela data da venda) cruzado com as entregas de chip. Entregue = pedido com chip entregue (relatório de vendas ou de entregas). Pendente e concluída = status de portabilidade de cada venda na base mais recente. Os filtros do topo valem nesta aba.` }));
    const seg = el('span', { class: 'seg', role: 'group', 'aria-label': 'Base' }, [['todas', 'Todas as vendas'], ['aprov', 'Só aprovadas']].map(([v, t]) =>
      el('button', { type: 'button', 'aria-pressed': String(base === v), onclick: () => { LS.set('veBase', v); render(); } }, t)));
    const meses = [...new Set(RAW.V.filter(r => r.dv).map(r => r.dv.slice(0, 7)))].sort().reverse();
    const sMes = el('select', { onchange: e => { F.mes = e.target.value; $('#fMes').value = F.mes; render(); } }, el('option', { value: '', text: 'Todos' }), meses.map(m => el('option', { value: m, text: mesNome(m) }))); sMes.value = F.mes;
    root.append(el('div', { class: 'filters' }, el('label', { class: 'f' }, 'Mês da venda', sMes), el('label', { class: 'f' }, 'Base', seg)));
    const be = {}; empsShown().forEach(e => be[e] = resumo(e, V.filter(r => r.emp === e)));
    const tl = el('div', { class: 'tiles' });
    tl.append(tileEmp('Vendas', e => ({ v: fI(be[e].n) })));
    tl.append(tileEmp('Entregues', e => ({ v: fP(be[e].pe), sub: [el('b', { text: fI(be[e].e) }), ' de ', fI(be[e].n), ' vendas'] }), true));
    tl.append(tileEmp('Portabilidade pendente', e => ({ v: fP(be[e].pp), sub: [el('b', { text: fI(be[e].p) }), ' vendas'] })));
    tl.append(tileEmp('Portabilidade concluída', e => ({ v: fP(be[e].pc), sub: [el('b', { text: fI(be[e].c) }), ' vendas'] })));
    root.append(tl);
    const g = groupBy(V, r => r.dv.slice(0, 10));
    const rows = [...g.keys()].sort().map(d => resumo(`${fD(d)} ${DSEM[diaSem(d)]}`, g.get(d)));
    const cols = [{ t: 'Data da venda', k: 'k', l: true }, { t: 'Vendas', k: 'n', f: fI },
      { t: 'Entregues', k: 'e', f: fI, style: () => 'border-left:2px solid var(--line)' }, { t: '% entregue', k: 'pe', f: fP },
      { t: 'Pendente', k: 'p', f: fI, style: () => 'border-left:2px solid var(--line)' }, { t: '% pendente', k: 'pp', f: fP }, { t: 'Concluída', k: 'c', f: fI }, { t: '% concluída', k: 'pc', f: fP }];
    root.append(card('Vendas por dia', null, table(cols, rows, { total: resumo('Total', V), maxh: '640px' })));
  }

  /* ================= Semanal SuP (premiação dos supervisores) ================= */
  // Metas de produtividade (vendas aprovadas da equipe no período): digitadas na aba e salvas por período em pp_metas_sup.
  let MSUP = null;
  const SUPS_CAMP = ['ALESSANDRA', 'MAYARA', 'VANESSA', 'BRENO', 'JANAINA']; // só esses supervisores têm meta e premiação
  const VAL_SUP = [50, 75, 100], BP_METAS = [0.8, 0.85, 0.9], BP_MIN = 0.75;
  function rSemanalSup(root) {
    if (!RAW.V) return semBase('vendas', root);
    const bh = baseHora(), l24 = new Date(bh.getTime() - 864e5), lim = `${isoLocal(l24)} ${hmLocal(l24)}`;
    const mad = r => !!r.dvt && r.dvt <= lim, resp = r => r.pt === 'C' || r.pt === 'P';
    const hoje = isoLocal(bh), seg = segDe(hoje);
    const ini = LS.get('supIni', seg), fim = LS.get('supFim', nd(dn(seg) + 5));
    // semana de segunda a sábado; venda de domingo entra na semana que terminou no sábado
    const ate = diaSem(ini) === 1 && fim === nd(dn(ini) + 5) ? nd(dn(fim) + 1) : fim; // período com datas próprias (ex.: campanha) não pega o domingo
    const V = RAW.V.filter(r => r.dv && r.sv === 'APROVADA' && r.dv.slice(0, 10) >= ini && r.dv.slice(0, 10) <= ate && (!F.emp || r.emp === F.emp));
    // a planilha leva de 3 a 4 dias para trazer o status, e os primeiros que chegam são quase todos "Pendente".
    // Enquanto a semana não fecha, o % de BP é uma prévia só com os dias já completos (menos de 10% de vendas sem status);
    // com a semana encerrada e menos de 10% sem status, vira o oficial (sobre todas as vendas aprovadas).
    const comSt = r => r.pt === 'C' || r.pt === 'P' || r.pt === 'N';
    const vazP = V.length ? count(V, r => !comSt(r)) / V.length : 0;
    const fechado = lim >= `${ate} 23:59` && vazP < 0.1;
    const diasOk = new Set([...groupBy(V, r => r.dv.slice(0, 10)).entries()].filter(([, a]) => count(a, r => !comSt(r)) / a.length < 0.1).map(([d]) => d));
    const usaBP = r => fechado || diasOk.has(r.dv.slice(0, 10));
    const diasTxt = [...diasOk].sort().map(d => fD(d)).join(', ');
    if (!Array.isArray(MSUP)) {
      if (MSUP === null) { MSUP = 'carregando'; sb.from('pp_metas_sup').select('ini,fim,metas,salvo_em').order('ini', { ascending: false }).then(({ data, error }) => { if (error) console.error(error); MSUP = error ? [] : (data || []); render(); }); }
      return root.append(el('p', { class: 'note', text: 'Carregando metas…' }));
    }
    const salvo = MSUP.find(x => x.ini === ini && x.fim === fim), ant = salvo ? null : MSUP.find(x => x.ini < ini);
    const metasMap = (salvo || ant || { metas: {} }).metas || {};
    const metaDe = sup => { const n = PROC.norm(sup || ''), pn = n.split(' ')[0]; if (!SUPS_CAMP.includes(pn)) return null; return metasMap[n] || metasMap[pn] || null; };
    const nivel = (v, metas) => { let i = -1; metas.forEach((m, k) => { if (v != null && v >= m) i = k; }); return i; };
    const rows = [...groupBy(V, r => r.sup || '(sem supervisor)').entries()].map(([sup, a]) => {
      const metas = metaDe(sup);
      const m = a.filter(usaBP), bp = m.length ? count(m, resp) / m.length : null;
      const nP = metas ? nivel(a.length, metas) : -1, nB = nivel(bp, BP_METAS), ok = bp != null && bp >= BP_MIN;
      const prP = ok && nP >= 0 ? VAL_SUP[nP] : 0, prB = metas && nB >= 0 ? VAL_SUP[nB] : 0; // só supervisores da campanha são premiados
      const pxP = metas ? metas.find(x => a.length < x) : null, pxB = BP_METAS.find(x => bp == null || bp < x);
      return { k: sup, eqs: [...new Set(a.map(r => r.eq).filter(Boolean))].length, n: a.length, ab: count(a, r => !comSt(r)),
        m1: metas ? metas[0] : null, m2: metas ? metas[1] : null, m3: metas ? metas[2] : null, mP: nP >= 0 ? `Meta ${nP + 1}` : '–', fP: pxP ? pxP - a.length : null,
        bp, ok: bp == null ? '–' : ok ? 'Sim' : 'Não', prP, mB: nB >= 0 ? `Meta ${nB + 1}` : '–', fB: pxB != null && bp != null ? pxB - bp : null, prB, tot: prP + prB, semMeta: !metas };
    }).sort((a, b) => b.n - a.n);

    root.append(el('p', { class: 'lead', text: `Premiação semanal dos supervisores, só com vendas aprovadas da equipe na semana (segunda a sábado, pela data da venda; venda de domingo entra na semana que terminou no sábado). Produtividade: vendas aprovadas x metas de cada supervisor (Meta 1 R$ 50, Meta 2 R$ 75, Meta 3 R$ 100), paga só com no mínimo 75% de BP pendente ou concluído. Meta de BP: % de vendas com portabilidade pendente ou concluída (80% R$ 50, 85% R$ 75, 90% R$ 100), calculado só com os dias já completos enquanto a semana não fecha (a planilha leva de 3 a 4 dias para trazer os status). O prêmio é a soma das duas partes. Base de vendas de ${fDT(bh)}.` }));
    const setP = (a, b) => { LS.set('supIni', a); LS.set('supFim', b); render(); };
    // semanas fechadas (segunda a sábado) com venda + períodos que já têm metas salvas
    const per = new Map();
    [seg, ...RAW.V.filter(r => r.dv).map(r => segDe(r.dv.slice(0, 10)))].forEach(w => per.set(`${w}|${nd(dn(w) + 5)}`, [w, nd(dn(w) + 5)]));
    MSUP.forEach(x => per.set(`${x.ini}|${x.fim}`, [x.ini, x.fim])); per.set(`${ini}|${fim}`, [ini, fim]);
    const sPer = el('select', { onchange: e => { const [a, b] = e.target.value.split('|'); setP(a, b); } },
      [...per.values()].sort((x, y) => x[0] < y[0] ? 1 : -1).map(([a, b]) => el('option', { value: `${a}|${b}`, text: `${fD(a)} a ${fD(b)}${a === seg ? ' (atual)' : ''}${MSUP.some(x => x.ini === a && x.fim === b) ? ' · metas salvas' : ''}` })));
    sPer.value = `${ini}|${fim}`;
    root.append(el('div', { class: 'filters' }, el('label', { class: 'f' }, 'Semana', sPer)));
    const slotMetas = el('div'); root.append(slotMetas);

    const soma = k => rows.reduce((t, r) => t + (r[k] || 0), 0);
    const tile = (k, v, sub, hl) => el('div', { class: 'tile' + (hl ? ' hl' : '') }, el('span', { class: 'k', text: k }), el('div', { class: 'pair' }, el('div', { class: 'emp' }, el('span', { class: 'v' }, v), sub ? el('span', { class: 'sub' }, sub) : null)));
    const tl = el('div', { class: 'tiles' });
    tl.append(tile(fechado ? 'Total a pagar (fechado)' : 'Total previsto (até agora)', fR(soma('tot')), `${fD(ini)} a ${fD(fim)}${fechado ? '' : ' · período ainda em aberto'}`, true));
    tl.append(tile('Produtividade', fR(soma('prP')), `${fI(count(rows, r => r.prP))} supervisores premiados`));
    tl.append(tile('Meta de BP', fR(soma('prB')), `${fI(count(rows, r => r.prB))} supervisores premiados`));
    tl.append(tile('Abaixo de 75% de BP', fI(count(rows, r => r.ok === 'Não')), 'sem prêmio de produtividade'));
    root.append(tl);

    const g1 = 'border-left:2px solid var(--line)';
    const cols = [{ t: 'Supervisor', k: 'k', l: true }, { t: 'Vendas aprovadas', k: 'n', f: fI, style: () => g1 }, { t: 'Meta 1', k: 'm1', f: fI }, { t: 'Meta 2', k: 'm2', f: fI }, { t: 'Meta 3', k: 'm3', f: fI },
      { t: 'Atingiu', k: 'mP', l: true }, { t: 'Falta p/ próxima', k: 'fP', f: fI }, { t: 'Prêmio produtividade', k: 'prP', f: fR, cls: v => v ? 'good' : '' },
      { t: '% BP pend. + concl.', k: 'bp', f: fP, style: () => g1, cls: v => v == null ? '' : v >= BP_METAS[0] ? 'good' : v >= BP_MIN ? 'warn' : 'bad' }, { t: 'Mín. 75%', k: 'ok', l: true }, { t: 'Atingiu BP', k: 'mB', l: true },
      { t: 'Falta p/ próxima BP', k: 'fB', f: v => v == null ? '–' : (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' p.p.' }, { t: 'Prêmio BP', k: 'prB', f: fR, cls: v => v ? 'good' : '' },
      { t: 'Total', k: 'tot', f: fR, style: () => g1, cls: v => v ? 'good' : '' }, { t: 'Sem status ainda', k: 'ab', f: fI }];
    const all = V.filter(usaBP);
    const tot = { k: 'Total', n: soma('n'), ab: soma('ab'), bp: all.length ? count(all, resp) / all.length : null, prP: soma('prP'), prB: soma('prB'), tot: soma('tot') };
    const pagos = rows.filter(r => r.tot > 0);
    const bee = () => {
      const dm = d => d.slice(8, 10), dmm = d => d.slice(8, 10) + '.' + d.slice(5, 7);
      const aoa = [[' Vendas Tim Portabilidade ', null, null, null, null, { t: 'n', f: `SUM(F4:F${3 + pagos.length})` }], [`Premiação semanal supervisores ${fD(ini)} a ${fD(fim)}`],
        ['Nome', 'Cargo ', 'VALOR SEMANAL', 'PLUS NOITE', 'SEMANA PASSADA', 'Valor da Premiação', 'Supervisor', 'Valor WEX', null, 'WEX'],
        ...pagos.map((r, i) => [r.k, 'CLT', r.tot, null, null, { t: 'n', f: `SUM(C${4 + i}:E${4 + i})` }, null])];
      const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [{ wch: 38 }, { wch: 8 }, { wch: 15 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 34 }, { wch: 11 }, { wch: 3 }, { wch: 8 }];
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Resumo');
      XLSX.writeFile(wb, `Bee_Vale_Semanal_Supervisores_${dm(ini)}_A_${dmm(fim)}.xlsx`);
    };
    root.append(el('div', { class: 'card' }, el('div', { class: 'row1' }, el('h2', { text: `Supervisores · ${fD(ini)} a ${fD(fim)}` }),
      el('button', { class: 'btn primary', onclick: bee, disabled: !pagos.length }, 'Baixar Bee Vale')),
      el('p', { class: 'note', text: fechado ? 'Semana fechada: menos de 10% das vendas sem status, o % de BP é o oficial (sobre todas as vendas aprovadas).' : `Prévia: ${fP(vazP)} das vendas da semana ainda estão sem status na planilha (ela leva de 3 a 4 dias para trazer). Até a semana fechar, o % de BP usa só os dias já completos (menos de 10% sem status)${diasTxt ? ': ' + diasTxt : ' — nenhum ainda'}.` }),
      rows.length ? table(cols, rows, { sortable: true, sortKey: 'n', total: tot, maxh: '560px' }) : el('p', { class: 'note', text: 'Nenhuma venda aprovada no período.' }),
      rows.some(r => r.semMeta) ? el('p', { class: 'note', text: 'Fora da campanha (não são premiados): ' + rows.filter(r => r.semMeta).map(r => r.k).join(', ') + '.' }) : null));
    const pode = ['admin', 'editor'].includes(PAPEL), inp = new Map();
    const nomes = SUPS_CAMP.map(pn => rows.map(r => r.k).find(k => PROC.norm(k).split(' ')[0] === pn) || pn);
    const campo = (nome, i) => { const m = metaDe(nome); const x = el('input', { type: 'number', min: 0, step: 1, value: m ? m[i] : '', disabled: !pode, style: 'width:90px' }); (inp.get(nome) || inp.set(nome, []).get(nome))[i] = x; return x; };
    const mrows = nomes.map(k => ({ k }));
    const msg = el('span', { class: 'msg' });
    const salvar = async ev => {
      const metas = {};
      for (const [nome, xs] of inp) { const v = xs.map(x => x.value === '' ? null : Math.round(Number(x.value))); if (v.some(n => n == null)) continue; metas[PROC.norm(nome)] = v; }
      ev.target.disabled = true;
      const { error } = await sb.from('pp_metas_sup').upsert({ ini, fim, metas, salvo_por: ME.id, salvo_em: new Date().toISOString() }, { onConflict: 'ini,fim' });
      if (error) { ev.target.disabled = false; msg.className = 'msg err'; msg.textContent = 'Não foi possível salvar: ' + error.message; return; }
      MSUP = null; render();
    };
    const status = salvo ? `Metas salvas para ${fD(ini)} a ${fD(fim)} em ${fDT(new Date(salvo.salvo_em))}.`
      : ant ? `Metas deste período ainda não foram salvas: estão preenchidas com as do período ${fD(ant.ini)} a ${fD(ant.fim)}. Ajuste e clique em Salvar metas.`
      : 'Nenhuma meta salva ainda: preencha e clique em Salvar metas.';
    slotMetas.append(el('div', { class: 'card' }, el('div', { class: 'row1' }, el('h2', { text: `Metas de produtividade · ${fD(ini)} a ${fD(fim)}` }),
      pode ? el('button', { class: 'btn primary', onclick: salvar }, 'Salvar metas') : null),
      el('p', { class: 'note', text: status + (pode ? ' Supervisor sem as três metas preenchidas fica fora da premiação.' : ' Só admin ou editor alteram as metas.') }), msg,
      mrows.length ? table([{ t: 'Supervisor', k: 'k', l: true }, { t: 'Meta 1 · R$ 50', k: 'k', l: true, render: v => campo(v, 0) }, { t: 'Meta 2 · R$ 75', k: 'k', l: true, render: v => campo(v, 1) }, { t: 'Meta 3 · R$ 100', k: 'k', l: true, render: v => campo(v, 2) }], mrows, { maxh: 'none' }) : null,
      el('p', { class: 'note', text: 'Meta de BP (pendente ou concluído): 80% R$ 50 · 85% R$ 75 · 90% R$ 100. Condição para a produtividade: mínimo 75% de BP.' })));
  }

  /* ================= Campanha Fim de Ano ================= */
  // Meta coletiva: 4.200 de gross oficial da TIM de 01/12 a 29/12. Meta individual: 80 vendas aprovadas com
  // portabilidade pendente ou concluída no mesmo período (garante a folga).
  const CFA = { ini: '2026-12-01', fim: '2026-12-29', meta: 4200, ind: 80, ent: 0.8, gross: 0.7 }; // funil: 80% das vendas entregues, 70% das entregas viram gross
  function rCampanhaFA(root) {
    if (!RAW.V && !RAW.G) return semBase('vendas', root);
    const emps = ['ATN'], bh = baseHora(), hoje = isoLocal(bh); // campanha válida só para a ATN (ignora o filtro Empresa)
    const G = (RAW.G || []).filter(r => r.dt >= CFA.ini && r.dt <= CFA.fim && emps.includes(r.emp));
    const ult = G.reduce((m, r) => r.dt > m ? r.dt : m, '');
    const real = G.length, falta = Math.max(0, CFA.meta - real), pctM = Math.min(1, real / CFA.meta);
    const desde = ult && ult >= hoje ? hoje : (ult ? nd(dn(ult) + 1) : CFA.ini);
    const diasRest = []; for (let d = dn(desde); d <= dn(CFA.fim); d++) if (util(nd(d))) diasRest.push(d);
    const porDia = diasRest.length ? Math.ceil(falta / diasRest.length) : null;
    const corridos = []; for (let d = dn(CFA.ini); d <= dn(ult || CFA.ini); d++) if (util(nd(d))) corridos.push(d);
    const ritmo = ult && corridos.length ? real / corridos.length : null, proj = ritmo != null ? Math.round(real + ritmo * diasRest.length) : null;

    root.append(el('p', { class: 'lead', text: `Campanha de fim de ano ATN, de ${fD(CFA.ini)} a ${fD(CFA.fim)}. Meta coletiva: ${fI(CFA.meta)} de gross (gross oficial da TIM, pela data do gross). Meta individual: ${CFA.ind} vendas aprovadas com portabilidade pendente ou concluída garante a folga. Campanha válida somente para a ATN: os números são só da ATN, independente do filtro Empresa.` }));
    if (!RAW.G) root.append(el('p', { class: 'msg err', text: 'Ainda não há base de gross: envie os arquivos de gross da TIM em Atualizar dados.' }));

    // card contador
    const bar = el('div', { style: 'height:14px;border-radius:7px;background:var(--line);overflow:hidden;margin:10px 0 6px' }, el('div', { style: `height:100%;width:${(pctM * 100).toFixed(1)}%;background:${real >= CFA.meta ? 'var(--good)' : 'var(--s-conc)'}` }));
    root.append(el('div', { class: 'card' },
      el('div', { class: 'row1' }, el('h2', { text: 'Meta coletiva · gross' }), el('span', { class: 'note', text: ult ? `Gross até ${fD(ult)}` : 'Sem gross no período' })),
      el('div', { style: 'display:flex;align-items:baseline;gap:14px;flex-wrap:wrap' },
        el('span', { style: 'font-size:46px;font-weight:700;line-height:1', text: fI(real) }), el('span', { style: 'font-size:20px', class: 'note', text: `de ${fI(CFA.meta)} · ${fP(real / CFA.meta)}` })),
      bar,
      el('div', { class: 'tiles', style: 'margin-top:12px' },
        el('div', { class: 'tile hl' }, el('span', { class: 'k', text: real >= CFA.meta ? 'Meta batida!' : 'Falta' }), el('span', { class: 'v', text: real >= CFA.meta ? '✓' : fI(falta) })),
        el('div', { class: 'tile' }, el('span', { class: 'k', text: 'Dias úteis restantes' }), el('span', { class: 'v', text: fI(diasRest.length) }), el('span', { class: 'sub', text: `até ${fD(CFA.fim)} (seg a sex)` })),
        el('div', { class: 'tile' }, el('span', { class: 'k', text: 'Precisa por dia útil' }), el('span', { class: 'v', text: real >= CFA.meta ? '–' : fI(porDia) })),
        el('div', { class: 'tile' }, el('span', { class: 'k', text: 'Projeção no ritmo atual' }), el('span', { class: 'v', text: proj == null ? '–' : fI(proj) }), el('span', { class: 'sub', text: ritmo == null ? '' : `${fI(Math.round(ritmo))} por dia útil até agora` })))));

    // funil diário necessário (de trás para frente: gross ÷ 70% = entregas; entregas ÷ 80% = vendas)
    if (real < CFA.meta && porDia) {
      const gD = porDia, eD = Math.ceil(gD / CFA.gross), vD = Math.ceil(eD / CFA.ent);
      const vAte = hoje > CFA.ini ? nd(Math.min(dn(hoje) - 1, dn(CFA.fim))) : null;
      const dv = []; if (vAte) for (let d = dn(CFA.ini); d <= dn(vAte); d++) if (util(nd(d))) dv.push(d);
      const vHoje = RAW.V && dv.length ? count(RAW.V, r => r.dv && r.sv === 'APROVADA' && emps.includes(r.emp) && r.dv.slice(0, 10) >= CFA.ini && r.dv.slice(0, 10) <= vAte) / dv.length : null;
      const etapa = (rot, v, w, sub) => el('div', { style: 'display:flex;align-items:center;gap:14px;margin:8px 0' },
        el('div', { style: `width:${w}%;min-width:170px;background:color-mix(in srgb, var(--s-conc) ${Math.round(w * 0.6)}%, transparent);border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;gap:10px` },
          el('b', { text: rot }), el('b', { style: 'font-size:20px', text: fI(v) })), el('span', { class: 'note', text: sub }));
      root.append(el('div', { class: 'card' },
        el('div', { class: 'row1' }, el('h2', { text: 'Funil diário para bater a meta' }), el('span', { class: 'note', text: `por dia útil, nos ${diasRest.length} dias úteis que faltam` })),
        etapa('Vendas aprovadas', vD, 100, vHoje != null ? `hoje fazemos ${fI(Math.round(vHoje))} por dia útil (${vHoje >= vD ? 'acima' : 'faltam ' + fI(Math.ceil(vD - vHoje))} do necessário)` : ''),
        etapa('Entregas', eD, 80, `${fP(CFA.ent)} das vendas entregues`),
        etapa('Gross', gD, 56, `${fP(CFA.gross)} das entregas viram gross`),
        el('p', { class: 'note', text: `No total, até ${fD(CFA.fim)}: ${fI(Math.ceil(falta / CFA.gross / CFA.ent))} vendas aprovadas → ${fI(Math.ceil(falta / CFA.gross))} entregas → ${fI(falta)} de gross.` })));
    }

    // tabela individual
    if (!RAW.V) return;
    const V = RAW.V.filter(r => r.dv && r.sv === 'APROVADA' && r.dv.slice(0, 10) >= CFA.ini && r.dv.slice(0, 10) <= CFA.fim && emps.includes(r.emp) && (!F.eq || r.eq === F.eq));
    // previsão individual no ritmo atual: dias de venda (segunda a sábado, sem feriado) já corridos x que faltam até 29/12
    const diaV = iso => diaSem(iso) !== 0 && !FERIADOS.has(iso);
    let dCor = 0, dRest = 0; for (let d = dn(CFA.ini); d <= dn(CFA.fim); d++) { const x = nd(d); if (!diaV(x)) continue; if (x < hoje) dCor++; else dRest++; }
    const rows = [...groupBy(V, r => r.vend || '(sem vendedor)').entries()].map(([k, a]) => {
      const q = count(a, r => r.pt === 'C' || r.pt === 'P'), eq = [...groupBy(a, r => r.eq).entries()].sort((x, y) => y[1].length - x[1].length)[0];
      const prev = dCor ? Math.floor(q + q / dCor * dRest) : q;
      return { k, eq: eq ? eq[0] : '', n: a.length, q, f: Math.max(0, CFA.ind - q), prev, vai: prev >= CFA.ind, st: q >= CFA.ind ? 'Folga garantida' : prev >= CFA.ind ? `Faltam ${CFA.ind - q} · previsão de bater` : `Faltam ${CFA.ind - q}` };
    }).sort((a, b) => b.q - a.q || a.k.localeCompare(b.k, 'pt-BR'));
    const ok = count(rows, r => r.q >= CFA.ind);
    const VE = RAW.V.filter(r => r.dv && r.sv === 'APROVADA' && r.dv.slice(0, 10) >= CFA.ini && r.dv.slice(0, 10) <= CFA.fim && emps.includes(r.emp));
    const porOp = [...groupBy(VE, r => r.vend || '(sem vendedor)').entries()].map(([k, a]) => {
      const q = count(a, r => r.pt === 'C' || r.pt === 'P'), eq = [...groupBy(a, r => r.eq).entries()].sort((x, y) => y[1].length - x[1].length)[0];
      return { eq: eq ? eq[0] : '(sem equipe)', q, prev: dCor ? Math.floor(q + q / dCor * dRest) : q };
    });
    const eqRows = [...groupBy(porOp, r => r.eq).entries()].map(([k, a]) => ({ k, ops: a.length, ja: count(a, r => r.q >= CFA.ind), prev: count(a, r => r.prev >= CFA.ind), pp: pct(count(a, r => r.prev >= CFA.ind), a.length) }));
    root.append(card('Previsão por equipe', `Quantos operadores de cada equipe devem chegar a ${CFA.ind} até ${fD(CFA.fim)} se continuarem no ritmo atual. Clique numa equipe para filtrar a meta individual.`,
      table([{ t: 'Equipe', k: 'k', l: true, click: r => { F.eq = r.k; $('#fEq').value = F.eq; render(); } }, { t: 'Operadores', k: 'ops', f: fI }, { t: 'Já garantiram', k: 'ja', f: fI, cls: v => v ? 'good' : '' },
        { t: 'Previsão de bater', k: 'prev', f: fI }, { t: '% da equipe', k: 'pp', f: fP }],
        eqRows, { sortable: true, sortKey: 'prev', total: { k: 'Total', ops: porOp.length, ja: count(porOp, r => r.q >= CFA.ind), prev: count(porOp, r => r.prev >= CFA.ind), pp: pct(count(porOp, r => r.prev >= CFA.ind), porOp.length) }, maxh: '420px' })));
    const eqOpts = [...new Set(RAW.V.filter(r => r.dv && r.sv === 'APROVADA' && r.dv.slice(0, 10) >= CFA.ini && r.dv.slice(0, 10) <= CFA.fim && emps.includes(r.emp)).map(r => r.eq).filter(Boolean))].sort();
    const sEq = el('select', { onchange: e => { F.eq = e.target.value; $('#fEq').value = F.eq; render(); } }, el('option', { value: '', text: 'Todas' }), eqOpts.map(q => el('option', { value: q, text: q }))); sEq.value = F.eq;
    root.append(card(`Meta individual · ${CFA.ind} vendas com portabilidade pendente ou concluída`, `${fI(ok)} de ${fI(rows.length)} operadores com folga garantida${F.eq ? ' na equipe ' + F.eq : ''}. Base de vendas de ${fDT(bh)}.`,
      el('div', { class: 'filters' }, el('label', { class: 'f' }, 'Equipe', sEq)),
      el('p', { class: 'note', text: `Previsão: no ritmo de cada operador até ontem (${dCor} dias de venda corridos, segunda a sábado), somando os ${dRest} dias que faltam até ${fD(CFA.fim)}.` }),
      table([{ t: 'Operador', k: 'k', l: true }, { t: 'Equipe', k: 'eq', l: true }, { t: 'Vendas aprovadas', k: 'n', f: fI }, { t: 'Pendente + concluída', k: 'q', f: fI },
        { t: 'Falta p/ 80', k: 'f', f: v => v ? fI(v) : '✓', cls: v => v ? (v <= 10 ? 'warn' : '') : 'good' }, { t: 'Previsão 29/12', k: 'prev', f: fI, cls: v => v >= CFA.ind ? 'good' : '' }, { t: 'Situação', k: 'st', l: true, cls: v => v === 'Folga garantida' ? 'good' : '' }],
        rows, { sortable: true, sortKey: 'q', maxh: '640px' })));
  }

  const RENDER = { geral: rGeral, campanha: rCampanhaFA, analise: rAnalise, previsao: rPrevisao, semsup: rSemanalSup, gross: rGross, tratativa: rTratativa, ventrega: rVendasEntrega, port: rPort, entrega: rEntrega, vendas: rVendas };
  function render() {
    destroyCharts();
    const root = $('#content'); root.replaceChildren();
    const sec = el('div', { style: 'display:flex;flex-direction:column;gap:18px' }); root.append(sec);
    if (!RENDER[TAB]) TAB = 'geral';
    try { RENDER[TAB](sec); } catch (e) { console.error(e); sec.append(el('p', { class: 'msg err', text: 'Não foi possível montar esta aba: ' + e.message })); }
  }

  /* ================= upload ================= */
  const PEND = {};
  const NOMES = { vendas: 'Vendas', entregas: 'Entregas de chip', conectadas: 'Conectadas', gross_atn: 'Gross TIM · ATN', gross_daha: 'Gross TIM · DAHA' };
  function slots() { $('#slots').replaceChildren(...['vendas', 'entregas', 'conectadas', 'gross_atn', 'gross_daha'].map(k => el('div', { class: 'slot' + (PEND[k] ? ' ok' : '') }, el('b', { text: NOMES[k] }), el('div', { class: 'nm', text: PEND[k] ? `${PEND[k].nome} · ${fI(PEND[k].raw.length)} linhas` : (CARGAS[k] ? `atual: ${fDT(CARGAS[k].enviado_em)}` : 'sem base') })))); }
  $('#btnUpd').addEventListener('click', () => { $('#upPanel').hidden = false; slots(); $('#upPanel').scrollIntoView({ block: 'start' }); });
  $('#btnFechar').addEventListener('click', () => { $('#upPanel').hidden = true; });
  $('#btnEscolher').addEventListener('click', () => $('#fileIn').click());
  $('#fileIn').addEventListener('change', e => handleFiles(e.target.files));
  const up = $('#upPanel');
  ['dragenter', 'dragover'].forEach(t => up.addEventListener(t, e => { e.preventDefault(); up.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(t => up.addEventListener(t, e => { e.preventDefault(); up.classList.remove('drag'); }));
  up.addEventListener('drop', e => handleFiles(e.dataTransfer.files));
  const upMsg = (t, cls) => { const m = $('#upMsg'); m.textContent = t; m.className = 'msg' + (cls ? ' ' + cls : ''); };
  async function handleFiles(list) {
    for (const f of list) {
      upMsg('Lendo ' + f.name + '…');
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', dense: true });
        const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { raw: true, defval: null });
        const tipo = PROC.detect(raw);
        if (tipo === 'gross') { const k = 'gross_' + PROC.empresaGross(raw).toLowerCase(); PEND[k] = { raw, nome: f.name }; continue; }
        if (!tipo) { upMsg(`Não reconheci "${f.name}". Confira se é o relatório de vendas, entregas ou conectadas.`, 'err'); continue; }
        PEND[tipo] = { raw, nome: f.name };
        if (tipo === 'vendas') ARQ = f;
      } catch (e) { upMsg(`Não consegui ler "${f.name}": ${e.message}`, 'err'); }
    }
    slots();
    const n = Object.keys(PEND).length; $('#btnPublicar').disabled = !n;
    if (n) upMsg(`${n} relatório(s) pronto(s). Clique em Publicar.`);
  }
  $('#btnPublicar').addEventListener('click', async () => {
    const b = $('#btnPublicar'); b.disabled = true;
    try {
      for (const tipo of Object.keys(PEND)) {
        upMsg(`Processando ${NOMES[tipo]}…`); await new Promise(r => setTimeout(r, 20));
        let base;
        if (tipo.startsWith('gross_')) {
          // o arquivo da TIM traz só o mês corrente: guarda os meses anteriores que já estavam na base
          const novos = PROC.procGross(PEND[tipo].raw); const meses = new Set(novos.map(r => r.dt.slice(0, 7)));
          const antigos = (RAW[CHAVE[tipo]] || []).filter(r => !meses.has(r.dt.slice(0, 7)));
          base = { versao: 2, tipo, t: PROC.encode([...antigos, ...novos], PROC.COLS.gross) };
        } else if (tipo === 'entregas') {
          // o relatório de entregas vem pelo mês da entrega: guarda os meses anteriores que já estavam na base
          const novos = PROC.procEntregas(PEND[tipo].raw); const meses = new Set(novos.map(r => r.de.slice(0, 7))); const ps = new Set(novos.map(r => r.p));
          const antigos = (RAW.EF || []).filter(r => r.de && !meses.has(r.de.slice(0, 7)) && !ps.has(r.p));
          base = { versao: 2, tipo, t: PROC.encode([...antigos, ...novos], PROC.COLS.entregas) };
        } else if (tipo === 'vendas' || tipo === 'conectadas') {
          // o relatório pode vir só com o mês corrente: o arquivo novo manda no que ele traz;
          // vendas mais antigas que a primeira venda do arquivo continuam da base anterior (até 3 meses)
          const novos = tipo === 'vendas' ? PROC.procVendas(PEND[tipo].raw) : PROC.procConectadas(PEND[tipo].raw);
          const ps = new Set(novos.map(r => r.p).filter(Boolean));
          const dvs = novos.map(r => r.dv).filter(Boolean).sort();
          let antigos = [];
          if (dvs.length) {
            const ini = dvs[0].slice(0, 10), mx = dvs[dvs.length - 1].slice(0, 7);
            const [y, m] = mx.split('-').map(Number); const lim = new Date(y, m - 3, 1); const limS = `${lim.getFullYear()}-${String(lim.getMonth() + 1).padStart(2, '0')}`;
            antigos = (RAW[CHAVE[tipo]] || []).filter(r => r.dv && r.dv.slice(0, 10) < ini && r.dv.slice(0, 7) >= limS && !ps.has(r.p));
          }
          base = { versao: 2, tipo, t: PROC.encode([...antigos, ...novos], PROC.COLS[tipo]) };
          if (antigos.length) upMsg(`${NOMES[tipo]}: ${fI(novos.length)} do arquivo + ${fI(antigos.length)} vendas anteriores mantidas da base…`);
        } else base = PROC.build(tipo, PEND[tipo].raw);
        const blob = await gzip(JSON.stringify(base));
        const path = `cargas/${tipo}/${Date.now()}.json.gz`;
        upMsg(`Enviando ${NOMES[tipo]}…`);
        const upr = await sb.storage.from(CFG.bucket).upload(path, blob, { contentType: 'application/gzip', upsert: false });
        if (upr.error) throw upr.error;
        const ins = await sb.from('pp_cargas').insert({ tipo, path, arquivo: PEND[tipo].nome, linhas: base.t.n, bytes: blob.size, enviado_por: ME.id });
        if (ins.error) throw ins.error;
        try { const ls = await sb.storage.from(CFG.bucket).list(`cargas/${tipo}`, { limit: 100, sortBy: { column: 'name', order: 'desc' } }); const velhos = (ls.data || []).map(o => `cargas/${tipo}/${o.name}`).filter(p => p !== path).slice(1); if (velhos.length) await sb.storage.from(CFG.bucket).remove(velhos); } catch (e) {}
        delete PEND[tipo];
      }
      upMsg('Publicado. Todos que abrirem o painel já veem os números novos.', 'ok');
      $('#fileIn').value = ''; slots(); await carregar();
    } catch (e) { upMsg('Não foi possível publicar: ' + (e.message || e), 'err'); b.disabled = false; }
  });

  /* ================= usuários (admin) ================= */
  async function fn(body) { const { data, error } = await sb.functions.invoke('pp-usuarios', { body }); if (error) throw new Error(await lerErro(error)); if (data && data.erro) throw new Error(data.erro); return data; }
  $('#btnUsers').addEventListener('click', async () => {
    const msg = el('span', { class: 'msg' }), lista = el('div', null, el('p', { class: 'note', text: 'Carregando…' }));
    const em = el('input', { type: 'email', placeholder: 'email@atncontactcenter.com.br' }), nm = el('input', { type: 'text', placeholder: 'Nome' }), pp = el('select', null, el('option', { value: 'leitor', text: 'Leitor (só consulta)' }), el('option', { value: 'editor', text: 'Editor (sobe relatórios e gera mailings)' }), el('option', { value: 'admin', text: 'Administrador' })), sn = el('input', { type: 'text', placeholder: 'em branco: a pessoa cria no 1º acesso' });
    const linkBox = el('div');
    const mostrarLink = (email, tok) => { const url = `${location.origin}${location.pathname}?primeiro_acesso=${encodeURIComponent(tok)}`; const inp = el('input', { type: 'text', readonly: true, value: url, style: 'width:100%' });
      linkBox.replaceChildren(el('div', { class: 'card', style: 'margin:8px 0' }, el('p', { class: 'note', text: `Link de primeiro acesso de ${email}: envie para a pessoa (Teams, WhatsApp ou e-mail). Ao abrir, ela cria a própria senha. O link vale 72 horas e deixa de valer quando a pessoa cria a senha; se vencer, gere outro em "Link de acesso".` }), inp,
        el('button', { class: 'btn small', onclick: async ev => { try { await navigator.clipboard.writeText(url); ev.target.textContent = 'Copiado!'; } catch (e) { inp.select(); } } }, 'Copiar link'))); inp.select(); };
    const recarregar = async () => { try { const { usuarios } = await fn({ acao: 'listar' }); lista.replaceChildren(table([{ t: 'Nome', k: 'nome', l: true }, { t: 'E-mail', k: 'email', l: true },
      { t: 'Perfil', k: 'papel', l: true, render: (v, r) => { const s = el('select', null, ['leitor', 'editor', 'admin'].map(p => el('option', { value: p, text: p }))); s.value = v; s.addEventListener('change', async () => { try { await fn({ acao: 'atualizar', user_id: r.user_id, papel: s.value }); msg.className = 'msg ok'; msg.textContent = 'Perfil alterado.'; } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; s.value = v; } }); return s; } },
      { t: 'Ativo', k: 'ativo', render: (v, r) => el('button', { class: 'btn small', onclick: async () => { try { await fn({ acao: 'atualizar', user_id: r.user_id, ativo: !v }); recarregar(); } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } } }, v ? 'Ativo · desativar' : 'Inativo · ativar') },
      { t: '', k: 'user_id', render: (v, r) => el('span', { class: 'toolbar' }, el('button', { class: 'btn small', title: 'Gera um link para a pessoa criar (ou redefinir) a própria senha', onclick: async () => { try { const { acesso } = await fn({ acao: 'link', user_id: v }); mostrarLink(r.email, acesso); } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } } }, 'Link de acesso'),
        el('button', { class: 'btn small danger', onclick: async ev => { if (ev.currentTarget.dataset.c !== '1') { ev.currentTarget.dataset.c = '1'; ev.currentTarget.textContent = 'Confirmar exclusão'; return; } try { await fn({ acao: 'excluir', user_id: v }); recarregar(); } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } } }, 'Excluir')) }], usuarios, { maxh: '420px' })); } catch (e) { lista.replaceChildren(el('p', { class: 'msg err', text: e.message })); } };
    modal('Usuários do painel',
      el('p', { class: 'note', text: 'Deixe a senha em branco para a pessoa criar a própria senha: o painel gera um link de primeiro acesso para você enviar. Se preferir, informe uma senha provisória (mínimo 8 caracteres).' }),
      el('div', { class: 'form-row' }, el('label', null, 'E-mail', em), el('label', null, 'Nome', nm), el('label', null, 'Perfil', pp), el('label', null, 'Senha provisória (opcional)', sn),
        el('button', { class: 'btn primary', onclick: async () => { try { const email = em.value.trim(); const r = await fn({ acao: 'criar', email, nome: nm.value, papel: pp.value, senha: sn.value }); msg.className = 'msg ok'; msg.textContent = `Usuário ${email} criado.`; if (r && r.acesso) mostrarLink(email, r.acesso); else linkBox.replaceChildren(); em.value = nm.value = sn.value = ''; recarregar(); } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; } } }, 'Cadastrar')),
      msg, linkBox, lista);
    recarregar();
  });

  boot();
})();
