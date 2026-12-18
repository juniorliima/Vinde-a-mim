// Conta, sincronização na nuvem e painel do Vinde a Mim (Supabase).
// Sem configuração em config.js, nada disso aparece e o app funciona só no aparelho.
(function () {
  const CFG = window.VINDE_CFG || {};
  const ATIVO = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const toast = t => { try { window.VINDE.toast(t); } catch (e) {} };

  // Identificador anônimo do aparelho (para o painel contar pessoas sem conta)
  let anon = localStorage.getItem('vinde__anon');
  if (!anon) { anon = (crypto.randomUUID ? crypto.randomUUID() : 'a' + Date.now() + Math.random().toString(36).slice(2)); localStorage.setItem('vinde__anon', anon); }
  const plataforma = () => { try { return (window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform()) || 'web'; } catch (e) { return 'web'; } };
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  // Pede ao navegador para não apagar os dados salvos neste aparelho
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}

  if (!ATIVO) return;
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'vinde__auth' }
  });
  let user = null, admin = false, etapa = 'email', emailDig = '', ultimaSync = null, apagar = false;

  // ---------- Estatísticas anônimas (fila guardada no aparelho; envia quando houver internet)
  const fila = JSON.parse(localStorage.getItem('vinde__fila') || '[]');
  const guardaFila = () => { try { localStorage.setItem('vinde__fila', JSON.stringify(fila.slice(-500))); } catch (e) {} };
  let enviando = false;
  async function envia() {
    if (enviando || !fila.length || !navigator.onLine) return;
    enviando = true;
    try {
      const lote = fila.slice(0, 50).map(e => Object.assign({}, e, { user_id: user ? user.id : null }));
      const { error } = await sb.from('eventos').insert(lote);
      if (!error || error.code === '42501' || error.code === '23514') { fila.splice(0, lote.length); guardaFila(); }
    } catch (e) {}
    enviando = false;
    if (fila.length) setTimeout(envia, 8000);
  }
  window.__track = (tipo, dados) => {
    fila.push({ tipo, dados: dados || null, dia: hojeISO(), anon_id: anon, plataforma: plataforma() });
    guardaFila(); envia();
  };
  // O app registra a abertura antes deste arquivo carregar; conta aqui uma vez por abertura
  window.__track('abertura');
  window.addEventListener('online', envia);
  setTimeout(envia, 3000);

  // ---------- Sincronização do progresso
  function estado() {
    const o = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('vinde_') && !k.startsWith('vinde__')) { try { o[k.slice(6)] = JSON.parse(localStorage.getItem(k)); } catch (e) {} }
    }
    return o;
  }
  const uniao = (x, y) => [...new Set([...(x || []), ...(y || [])])];
  const porChave = (x, y, f) => { const m = new Map(); [...(y || []), ...(x || [])].forEach(e => { if (e) m.set(f(e), e); }); return [...m.values()]; };
  function mescla(a, b) {
    const r = Object.assign({}, b, a);
    r.lidos = uniao(a.lidos, b.lidos).sort((x, y) => x - y);
    r.caps = Object.assign({}, b.caps, a.caps);
    r.grifos = Object.assign({}, b.grifos, a.grifos);
    r.pedidos = porChave(a.pedidos, b.pedidos, e => e.id).sort((x, y) => y.id - x.id);
    r.jejuns = porChave(a.jejuns, b.jejuns, e => e.ini);
    r.diario = porChave(a.diario, b.diario, e => e.q + '|' + e.t);
    const j = Object.assign({}, b.jor); for (const k in (a.jor || {})) j[k] = uniao(a.jor[k], j[k]); r.jor = j;
    r.perfil = a.perfil || b.perfil; r.plano = a.plano || b.plano;
    return r;
  }
  async function puxa() {
    const { data, error } = await sb.from('progresso').select('dados').eq('user_id', user.id).maybeSingle();
    if (error) return;
    const antes = JSON.stringify(estado());
    const m = mescla(estado(), (data && data.dados) || {});
    if (JSON.stringify(m) !== antes) {
      for (const k in m) { try { localStorage.setItem('vinde_' + k, JSON.stringify(m[k])); } catch (e) {} }
      await empurra();
      location.reload();
      return;
    }
    await empurra();
  }
  async function empurra() {
    if (!user) return;
    const { error } = await sb.from('progresso').upsert({ user_id: user.id, dados: estado(), updated_at: new Date().toISOString() });
    if (!error) { ultimaSync = new Date(); desenha(); }
  }
  let tSync;
  window.__vs = () => { if (!user) return; clearTimeout(tSync); tSync = setTimeout(empurra, 2500); };

  // ---------- Tela da conta (aba Eu)
  function desenha() {
    const el = $('#conta'); if (!el) return;
    if (!user && !(CFG.login || location.hash === '#entrar')) { el.innerHTML = ''; return; }
    if (!user) {
      el.innerHTML = `<div class="card" style="padding:20px;display:grid;gap:12px;margin-bottom:8px;background:linear-gradient(160deg,#FFFFFF,#EEF4F8)">
        <span class="kick" style="color:var(--agua)">Sua conta</span>
        <span class="serif" style="font-size:22px;font-weight:600;line-height:1.2">Guarde sua caminhada na nuvem</span>
        <span style="font-size:14px;color:var(--soft);line-height:1.5">Entre com seu e-mail para não perder sua candeia, seus pedidos e seu diário se trocar de celular.</span>
        ${etapa === 'email' ? `<input id="ctEmail" type="email" inputmode="email" autocomplete="email" placeholder="seu@email.com" style="height:50px;border-radius:16px;border:1px solid var(--line);background:#fff;padding:0 16px;font:16px Inter,sans-serif;color:var(--ink)">
        <button class="btn prim" id="ctEnvia" style="height:50px">Receber código no e-mail</button>`
        : `<span style="font-size:14px;color:var(--soft)">Enviamos um código de 6 dígitos para <b>${esc(emailDig)}</b>.</span>
        <input id="ctCod" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Código" style="height:50px;border-radius:16px;border:1px solid var(--line);background:#fff;padding:0 16px;font:20px Inter,sans-serif;letter-spacing:.3em;color:var(--ink)">
        <button class="btn prim" id="ctEntra" style="height:50px">Entrar</button>
        <button id="ctVolta" style="font-size:13px;color:var(--mute);height:32px">Usar outro e-mail</button>`}
      </div>`;
      return;
    }
    el.innerHTML = `<div class="card" style="padding:18px;display:grid;gap:10px;margin-bottom:8px">
      <div style="display:flex;align-items:center;gap:12px"><span style="width:44px;height:44px;border-radius:22px;background:var(--aguaT);display:flex;align-items:center;justify-content:center;color:var(--agua);font-weight:600">${esc((user.email || '?')[0].toUpperCase())}</span>
      <span style="flex:1;display:grid;gap:2px"><span style="font-weight:600;font-size:15px">${esc(user.email)}</span><span style="font-size:12px;color:var(--mute)">${ultimaSync ? 'Sincronizado às ' + ultimaSync.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Sincronizando…'}</span></span></div>
      ${admin ? '<button class="btn prim" id="ctPainel" style="height:48px">Abrir o painel do app</button>' : ''}
      <div style="display:flex;gap:8px"><button class="btn leve" id="ctSair" style="flex:1;height:44px">Sair</button><button class="btn leve" id="ctApaga" style="flex:1;height:44px;color:#9C4545">Excluir conta</button></div>
      ${apagar ? `<div style="background:#FBEDEC;border-radius:14px;padding:14px;display:grid;gap:10px"><span style="font-size:14px;color:#7A2E2E">Isso apaga sua conta e tudo o que está salvo na nuvem. O que está neste celular continua aqui. Não dá para desfazer.</span><div style="display:flex;gap:8px"><button class="btn leve" id="ctApagaNao" style="flex:1;height:42px">Cancelar</button><button class="btn" id="ctApagaSim" style="flex:1;height:42px;background:#9C4545;color:#fff">Excluir</button></div></div>` : ''}
    </div>`;
  }
  document.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('#ctEnvia')) {
      emailDig = ($('#ctEmail').value || '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(emailDig)) return toast('Digite um e-mail válido.');
      t.closest('#ctEnvia').disabled = true;
      const { error } = await sb.auth.signInWithOtp({ email: emailDig, options: { shouldCreateUser: true } });
      if (error) { toast('Não foi possível enviar agora. Tente de novo.'); desenha(); return; }
      etapa = 'codigo'; desenha(); toast('Código enviado. Confira seu e-mail.');
    } else if (t.closest('#ctEntra')) {
      const token = ($('#ctCod').value || '').replace(/\D/g, '');
      const { data, error } = await sb.auth.verifyOtp({ email: emailDig, token, type: 'email' });
      if (error) return toast('Código inválido ou vencido.');
      etapa = 'email'; await entrou(data.user, true);
    } else if (t.closest('#ctVolta')) { etapa = 'email'; desenha(); }
    else if (t.closest('#ctSair')) { await sb.auth.signOut(); user = null; admin = false; desenha(); toast('Você saiu da conta. Seus dados continuam neste celular.'); }
    else if (t.closest('#ctApaga')) { apagar = true; desenha(); }
    else if (t.closest('#ctApagaNao')) { apagar = false; desenha(); }
    else if (t.closest('#ctApagaSim')) {
      const { error } = await sb.rpc('excluir_conta');
      if (error) return toast('Não foi possível excluir agora.');
      await sb.auth.signOut(); user = null; admin = false; apagar = false; desenha(); toast('Conta excluída.');
    } else if (t.closest('#ctPainel')) painel();
    else if (t.closest('#pnFecha')) $('#painel').classList.remove('on');
  });

  async function entrou(u, novo) {
    user = u;
    const nome = ((JSON.parse(localStorage.getItem('vinde_perfil') || 'null') || {}).nome) || null;
    await sb.from('profiles').upsert({ id: u.id, nome }, { onConflict: 'id', ignoreDuplicates: true });
    if (nome) await sb.from('profiles').update({ nome }).eq('id', u.id);
    const { data } = await sb.from('profiles').select('is_admin').eq('id', u.id).maybeSingle();
    admin = !!(data && data.is_admin);
    desenha();
    if (novo) toast('Conta conectada. Sua caminhada agora fica salva.');
    puxa();
    envia();
  }

  // ---------- Painel do administrador
  function barras(lista, cor) {
    const dias = []; const hoje = new Date();
    for (let i = 29; i >= 0; i--) { const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - i); dias.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')); }
    const m = {}; (lista || []).forEach(x => m[x.dia] = x.n);
    const vals = dias.map(d => m[d] || 0), mx = Math.max(1, ...vals);
    return `<svg viewBox="0 0 300 110" style="width:100%;height:auto;display:block" aria-hidden="true">${vals.map((v, i) => `<rect x="${i * 10 + 1}" y="${100 - v / mx * 92}" width="8" height="${Math.max(1, v / mx * 92)}" rx="2" fill="${cor}"/>`).join('')}<text x="0" y="109" font-size="7" fill="#6E7480">30 dias atrás</text><text x="300" y="109" font-size="7" fill="#6E7480" text-anchor="end">hoje</text><text x="300" y="8" font-size="7" fill="#6E7480" text-anchor="end">máx. ${mx}</text></svg>`;
  }
  async function painel() {
    let box = $('#painel');
    if (!box) { document.body.insertAdjacentHTML('beforeend', '<div class="full" id="painel" role="dialog" aria-label="Painel do app" style="background:var(--bg);overflow:auto;z-index:39"><div id="painelIn"></div></div>'); box = $('#painel'); }
    $('#painelIn').innerHTML = '<p style="padding:60px;text-align:center;color:var(--mute)">Carregando o painel…</p>';
    box.classList.add('on');
    const { data: P, error } = await sb.rpc('painel');
    if (error || !P) { $('#painelIn').innerHTML = '<p style="padding:60px;text-align:center;color:var(--mute)">Não foi possível carregar o painel.</p><button id="pnFecha" class="btn leve" style="margin:0 auto;display:flex">Voltar</button>'; return; }
    const num = (n, t, c) => `<div class="card" style="padding:14px 16px;display:grid;gap:2px"><span class="serif" style="font-size:30px;font-weight:600;color:${c || 'var(--ink)'}">${Number(n || 0).toLocaleString('pt-BR')}</span><span style="font-size:12px;color:var(--mute);line-height:1.3">${t}</span></div>`;
    const nomeLivro = { turbe: 'Não Se Turbe', peso: 'O Peso do Nome', casa: 'A Fé Dentro de Casa', oceano: 'Do Outro Lado do Oceano', obras: 'Entre Obras e o Chamado', raiz: 'A Raiz de Todos os Males', tres: 'Três Dias de Caminhada' };
    $('#painelIn').innerHTML = `<div style="display:flex;align-items:center;padding:12px 12px 0"><button class="redondo" id="pnFecha" aria-label="Voltar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1E2430" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button></div>
    <div style="padding:4px 20px 48px;display:grid;gap:14px">
      <p class="kick">Somente para você</p><h1 class="serif" style="font-size:34px">Painel do app</h1>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
        ${num(P.leram_hoje, 'pessoas leram a palavra hoje', 'var(--ouroT)')}${num(P.ativos_hoje, 'pessoas abriram o app hoje', 'var(--agua)')}
        ${num(P.ativos_7, 'pessoas ativas nos últimos 7 dias')}${num(P.ativos_30, 'pessoas ativas nos últimos 30 dias')}
        ${num(P.aparelhos, 'aparelhos desde o lançamento')}${num(P.contas, 'contas criadas')}
      </div>
      <div class="card" style="padding:16px;display:grid;gap:8px"><span style="font-weight:600">Quem leu a palavra do dia</span>${barras(P.leituras_dia, '#B8913F')}</div>
      <div class="card" style="padding:16px;display:grid;gap:8px"><span style="font-weight:600">Pessoas que abriram o app</span>${barras(P.ativos_dia, '#2E6A8E')}</div>
      <p class="kick" style="color:var(--mute)">Últimos 30 dias</p>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
        ${num(P.jejuns_inicio, 'jejuns iniciados')}${num(P.jejuns_fim, 'jejuns concluídos')}
        ${num(P.pedidos, 'pedidos de oração anotados')}${num(P.respostas, 'orações marcadas como respondidas', 'var(--ouroT)')}
        ${num(P.capitulos, 'capítulos da Bíblia lidos')}${num(P.jornadas, 'dias de jornada concluídos')}
        ${num(P.compras, 'cliques em comprar livro', 'var(--agua)')}${num(P.livros_total, 'capítulos dos seus livros lidos')}
      </div>
      <div class="card" style="padding:16px;display:grid;gap:10px"><span style="font-weight:600">Seus livros mais lidos no app</span>${(P.livros || []).map(x => `<div style="display:flex;justify-content:space-between;font-size:14px;border-top:1px solid var(--line);padding-top:8px"><span>${esc(nomeLivro[x.k] || x.k)}</span><b>${x.n}</b></div>`).join('') || '<span style="font-size:13px;color:var(--mute)">Ainda sem leituras.</span>'}</div>
      <div class="card" style="padding:16px;display:grid;gap:10px"><span style="font-weight:600">Aparelhos por plataforma</span>${(P.plataformas || []).map(x => `<div style="display:flex;justify-content:space-between;font-size:14px;border-top:1px solid var(--line);padding-top:8px"><span>${x.p === 'ios' ? 'iPhone' : x.p === 'android' ? 'Android' : 'Navegador'}</span><b>${x.n}</b></div>`).join('') || '<span style="font-size:13px;color:var(--mute)">Ainda sem dados.</span>'}</div>
      <p style="font-size:12px;color:var(--mute);text-align:center">Os números são anônimos: o painel conta aparelhos, não identifica pessoas.</p>
    </div>`;
  }

  // ---------- Início
  const pronto = () => {
    desenha();
    sb.auth.getSession().then(({ data }) => { if (data && data.session) entrou(data.session.user, false); });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pronto); else pronto();
})();
