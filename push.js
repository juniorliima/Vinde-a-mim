// Vinde a Mim: aviso diário da palavra na versão web (Android e iPhone com o app na Tela de Início).
// Na versão das lojas quem cuida do aviso é o native.js, então aqui não faz nada.
(function () {
  const VAPID = 'BPZ9d-eQCJNeaSeqd67gVOrhksT4xejuvmN9XEKKRUA3ue42ytVB9nlDHdLlnIRORG1Dn8ZqbH444Z1OzMJMTew';
  const CFG = window.VINDE_CFG || {};
  const $ = s => document.querySelector(s);
  const toast = t => { try { window.VINDE.toast(t); } catch (e) {} };
  const nativo = () => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) { return false; } };
  const horaSalva = () => { try { return JSON.parse(localStorage.getItem('vinde_hora')) || '06:30'; } catch (e) { return '06:30'; } };
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const suporta = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  // Abriu pela notificação: vai direto para a palavra de hoje
  if (/[?&]abrir=palavra/.test(location.search)) {
    setTimeout(() => { const b = $('#abrirStories'); if (b) b.click(); }, 2600);
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
  }
  if (nativo()) return;
  window.__pushWeb = true;
  let instalar = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalar = e; desenha(); });
  addEventListener('appinstalled', () => { instalar = null; desenha(); });

  let reg = null;
  const pronto = suporta ? navigator.serviceWorker.register('sw.js').then(r => (reg = r)).catch(() => null) : Promise.resolve(null);

  const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
  const anon = () => localStorage.getItem('vinde__anon') || '';

  async function rpc(nome, args) {
    if (!CFG.supabaseUrl) throw new Error('sem servidor');
    const r = await fetch(CFG.supabaseUrl + '/rest/v1/rpc/' + nome, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CFG.supabaseKey, Authorization: 'Bearer ' + CFG.supabaseKey },
      body: JSON.stringify(args)
    });
    if (!r.ok) throw new Error('servidor ' + r.status);
  }

  // Manda a palavra de hoje na hora, só para este celular (o servidor só aceita quem já está inscrito)
  const enviaAgora = endpoint => fetch(CFG.supabaseUrl + '/functions/v1/palavra-diaria?teste=' + encodeURIComponent(endpoint), { mode: 'no-cors' });

  async function inscreve(hora, pedir) {
    if (!suporta) return false;
    if (Notification.permission === 'denied') return false;
    if (Notification.permission === 'default') {
      if (!pedir) return false;
      const p = await Notification.requestPermission();
      if (p !== 'granted') { desenha(); return false; }
    }
    const r = reg || await pronto || await navigator.serviceWorker.ready;
    let s = await r.pushManager.getSubscription();
    const nova = !s;
    if (!s) s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) });
    const j = s.toJSON();
    await rpc('salvar_inscricao', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_hora: hora || horaSalva(), p_anon: anon() });
    try { localStorage.setItem('vinde__push', '1'); } catch (e) {}
    desenha();
    if (nova) enviaAgora(j.endpoint).catch(() => {});
    return true;
  }

  async function desativa() {
    try {
      const r = reg || await pronto;
      const s = r && await r.pushManager.getSubscription();
      if (s) { await rpc('remover_inscricao', { p_endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe(); }
    } catch (e) {}
    try { localStorage.removeItem('vinde__push'); } catch (e) {}
    desenha();
    toast('Aviso diário desligado.');
  }

  // Chamado pelo app quando a pessoa escolhe o horário (boas-vindas ou aba Eu)
  window.__hora = h => {
    const fala = window.__falaHora;
    inscreve(h, true).then(ok => {
      if (ok) toast('Pronto! A palavra chega no seu celular às ' + h + '.');
      else if (fala) toast('Horário guardado. O aviso ainda está desligado neste celular.');
    }).catch(() => toast('Não foi possível ligar o aviso agora. Tente de novo.'));
  };

  // Convite na primeira tela: um toque liga o aviso, sem precisar procurar na aba Eu
  function convite() {
    const c = $('#avisoHoje'); if (!c) return;
    const ligado = suporta && Notification.permission === 'granted' && localStorage.getItem('vinde__push');
    const negado = suporta && Notification.permission === 'denied';
    const iphone = !suporta && iOS && !instalado;
    if (ligado || negado || localStorage.getItem('vinde__semconvite') || (!suporta && !iphone)) { c.innerHTML = ''; return; }
    c.innerHTML = `<div class="sec"><div class="card" style="padding:18px;display:grid;gap:12px">
      <p style="font-weight:600">Receba a palavra todo dia</p>
      <p style="font-size:14px;color:var(--soft);line-height:1.5">${iphone ? 'No iPhone são dois toques, uma vez só: <b>Compartilhar</b> e depois <b>Adicionar à Tela de Início</b>. Abra pelo ícone e toque em Ativar.' : 'Ela chega no seu celular às ' + horaSalva() + ', mesmo com o app fechado.'}</p>
      ${iphone ? '' : '<button class="btn prim" id="pushLiga" style="height:50px">Ativar</button>'}
      ${instalar ? '<button class="btn leve" id="pushInstala" style="height:48px">Instalar o aplicativo</button>' : ''}
      <button id="pushNao" style="font-size:13px;color:var(--mute);height:32px">Agora não</button></div></div>`;
  }

  function desenha() {
    convite();
    const box = $('#pushBox'); if (!box) return;
    const btn = (id, txt, prim) => `<button class="btn ${prim ? 'prim' : 'leve'}" id="${id}" style="height:48px">${txt}</button>`;
    const p = t => `<p style="font-size:13px;color:var(--mute);line-height:1.5">${t}</p>`;
    if (!suporta) {
      box.innerHTML = iOS && !instalado
        ? p('No iPhone, a palavra chega quando o app está na Tela de Início: toque em Compartilhar e depois em “Adicionar à Tela de Início”. Abra o Vinde a Mim por lá e ative o aviso aqui.')
        : p('Este navegador não recebe avisos. Abra o app no Chrome ou adicione à tela de início.');
      return;
    }
    if (Notification.permission === 'denied') {
      box.innerHTML = p('Os avisos estão bloqueados para o Vinde a Mim. Libere em Ajustes do celular, em Notificações, e volte aqui.');
      return;
    }
    if (Notification.permission === 'granted' && localStorage.getItem('vinde__push')) {
      box.innerHTML = p('Aviso ligado. A palavra chega no seu celular às ' + horaSalva() + '.') + btn('pushTeste', 'Enviar a palavra agora') + `<button id="pushDesliga" style="font-size:13px;color:var(--mute);height:36px;justify-self:start">Desligar o aviso</button>`;
      return;
    }
    box.innerHTML = btn('pushLiga2', 'Receber a palavra no celular', true) + p('Todo dia, no horário escolhido acima, mesmo sem abrir o app.');
  }

  document.addEventListener('click', e => {
    if (e.target.closest('#pushTeste')) {
      (async () => {
        const r = reg || await pronto, s = r && await r.pushManager.getSubscription();
        if (!s) return inscreve(horaSalva(), true);
        await enviaAgora(s.endpoint); toast('Enviada. Ela chega em alguns segundos.');
      })().catch(() => toast('Não foi possível enviar agora. Tente de novo.'));
    }
    else if (e.target.closest('#pushInstala')) { const i = instalar; instalar = null; if (i) i.prompt(); desenha(); }
    else if (e.target.closest('#pushNao')) { try { localStorage.setItem('vinde__semconvite', '1'); } catch (x) {} convite(); }
    else if (e.target.closest('#pushLiga,#pushLiga2')) {
      inscreve(horaSalva(), true).then(ok => { if (ok) toast('Pronto! A palavra chega às ' + horaSalva() + '.'); }).catch(() => toast('Não foi possível ligar o aviso agora. Tente de novo.'));
    } else if (e.target.closest('#pushDesliga')) desativa();
  });

  const inicio = () => {
    desenha();
    // Mantém a inscrição em dia (o celular às vezes troca a chave)
    if (suporta && Notification.permission === 'granted' && localStorage.getItem('vinde__push')) inscreve(horaSalva(), false).catch(() => {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicio); else inicio();
})();
