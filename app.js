/* Torre de Controle - Transpanorama: disponibilidade diária da frota de combustível.
   Telas: Apresentação, Hoje (o programador lança), Quadro do mês, Faturamento × meta, Sugestões, Equipe (gestor).
   Banco: Supabase da Capacity Case, tabelas frt_*. Regra de disponível/indisponível em frt_status (uma regra só). */
(function(){
'use strict';
const CONFIG = {
  empresa: 'Transpanorama',
  url: 'https://iuotvottnailofxbaynx.supabase.co',
  anon: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml1b3R2b3R0bmFpbG9meGJheW54Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1Mjg2NjMsImV4cCI6MjEwODEwNDY2M30._0FhywQ4Vq3km5Rl4tHEPtCLBVom4VAGaXG3X3nrUyQ'
};
const NOME = 'Torre de Controle - ' + CONFIG.empresa;
// sessão própria (29/10): o Stayline e o CRM moram no mesmo endereço (luizdeamo-sketch.github.io) e usam o mesmo banco.
// Com a chave padrão os três dividiam a sessão: entrar aqui acordava os outros, que não acham o e-mail no cadastro
// deles e faziam logout global, derrubando este login no mesmo segundo. Quem já estava logado leva a sessão junto uma vez.
const CHAVE_SESSAO = 'frt-torre-frota-auth';
try{ const padrao = 'sb-' + new URL(CONFIG.url).hostname.split('.')[0] + '-auth-token';
  if(!localStorage.getItem(CHAVE_SESSAO) && localStorage.getItem(padrao) && !localStorage.getItem('frt_sessao_migrada')){ localStorage.setItem(CHAVE_SESSAO, localStorage.getItem(padrao)); localStorage.setItem('frt_sessao_migrada', '1'); } }catch(e){}
const sb = window.supabase.createClient(CONFIG.url, CONFIG.anon, { auth:{ storageKey:CHAVE_SESSAO, persistSession:true, autoRefreshToken:true } });
// grupos que a tela mostra (chips e resumo); o "disponível" vem do catálogo frt_status
const GRUPOS = [
  { k:'rodando', nome:'Rodando', cor:'blue', curto:'carregando, em viagem ou voltando', desc:'Carregando, em viagem, descarregando ou voltando vazio' },
  { k:'parado', nome:'Disponível parado', cor:'amber', curto:'sem cota ou descanso 36h', desc:'Sem cota ou em descanso de 36h: pode rodar, mas não está rodando' },
  { k:'manut', nome:'Manutenção', cor:'red', curto:'corretiva, preventiva, aferição', desc:'Corretiva, preventiva, aferição ou tecnologia' },
  { k:'motorista', nome:'Motorista', cor:'red', curto:'folga, férias ou sem motorista', desc:'Folga, férias ou conjunto sem motorista' },
  { k:'ssma', nome:'SSMA', cor:'red', curto:'bloqueio ou treinamento', desc:'Bloqueio ou treinamento de segurança' },
  { k:'vazio', nome:'Sem lançamento', cor:'amber', curto:'ninguém informou o dia', desc:'Ninguém informou o status deste conjunto neste dia' } ];
const GRUPO_DE = { 'Rodando':'rodando', 'Disponível parado':'parado', 'Manutenção':'manut', 'Motorista':'motorista', 'SSMA':'ssma' };
const SIGLA = { 'D|CARREGAMENTO':'CAR', 'D|DESCA|TRSIT':'VIA', 'D|DESCARGA':'DES', 'D|ORIGE|TRSIT':'VOL', 'D|SCOTA':'COT', 'D|36H':'36H', 'I|MNT|CORR':'MC', 'I|MNT|PREV':'MP',
  'I|AFERICOES':'AF', 'I|TECNOLOGIA':'TEC', 'I|FOLGA':'FOL', 'I|FERIAS':'FÉR', 'I|SEM MOTORISTA':'S/M', 'I|SSMA':'SS', 'I|SSMA|TREIN':'TR' };
const FERIADOS = ['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'];
const S = { email:'', membro:null, view:'', mes:'', dia:'', veic:[], status:{}, grids:{}, metas:{}, dias:new Map(), fat:{}, fatFora:0, fatLinhas:0, just:{}, foraPlacas:{}, fatDia:{},   // vazios de saída: o Faturamento pode abrir antes de o mês terminar de carregar (erro do Marcos, 30/11 15:34)
  progs:[], f:{ busca:'', prog:'', grid:'', op:'', chip:'', res:null }, fatF:{ sit:'', grid:'' }, sugestoes:[], novidades:[] };

/* ---------- utilidades ---------- */
const $ = (s, el=document) => el.querySelector(s);
const $$ = (s, el=document) => Array.from(el.querySelectorAll(s));
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lsGet(k,d){ try{ const v = localStorage.getItem(k); return v==null ? d : v; }catch(e){ return d; } }
function lsSet(k,v){ try{ localStorage.setItem(k, v); }catch(e){} }
const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const hojeISO = ()=> iso(new Date());
function somaDias(s, n){ const [y,m,d] = s.split('-').map(Number); return iso(new Date(y, m-1, d+n)); }
const diasDoMes = mes => { const [y,m] = mes.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const diaDoMes = (mes, d) => mes+'-'+String(d).padStart(2,'0');
const dow = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d).getDay(); };
const ehFolgaCal = s => dow(s)===0 || dow(s)===6 || FERIADOS.includes(s.slice(5));
const SEM = ['dom','seg','ter','qua','qui','sex','sáb'];
const fDia = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d).toLocaleDateString('pt-BR', { weekday:'short', day:'2-digit', month:'short' }); };
const fDiaHora = d => new Date(d).toLocaleString('pt-BR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
const fData = d => new Date(d).toLocaleDateString('pt-BR', { day:'2-digit', month:'short', year:'numeric' });
const fR = v => v==null ? '–' : Number(v).toLocaleString('pt-BR', { style:'currency', currency:'BRL', maximumFractionDigits:0 });
const fRk = v => v==null ? '–' : Math.abs(v)>=1e6 ? 'R$ '+(v/1e6).toLocaleString('pt-BR',{maximumFractionDigits:2})+' mi' : 'R$ '+Math.round(v/1000).toLocaleString('pt-BR')+' mil';
const fP = v => v==null||!isFinite(v) ? '–' : Math.round(v*100)+'%';
const fN = v => Number(v||0).toLocaleString('pt-BR');
const sem = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
let toastTimer = null;
window.showToast = function(msg){ let el = $('#toast'); if(!el){ el = document.createElement('div'); el.id='toast'; el.className='toast'; el.setAttribute('role','status'); document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(()=> el.hidden = true, 3800); };
const toast = m => window.showToast(m);
const ehAdmin = ()=> S.membro && S.membro.papel==='admin';
const podeEscrever = ()=> S.membro && (S.membro.papel==='admin' || S.membro.papel==='programador');
function guard(){ if(!podeEscrever()){ toast('Somente leitura: peça ao gestor para liberar a edição.'); return false; } return true; }
// versão nova sai às segundas (regra da casa): o que fica pronto antes aparece só para o Luiz, com borda roxa e 🔒
// (o Marcos também é gestor desde 11/11, então a trava olha o e-mail do responsável, não o perfil)
const LIBERA = '2026-11-16';
const DONOS = ['luizdeamo@gmail.com', 'luiz.amo@capacitycase.com.br'];
const ehDono = ()=> DONOS.includes(S.email);
const liberado = ()=> ehDono() || hojeISO() >= LIBERA;
const preLib = ()=> hojeISO() < LIBERA ? ' pre-lib' : '';
// versão pedida pelo Luiz em 24/11 (análise de cliques do Marcos). Era para 30/11, mas o Luiz soltou no mesmo dia:
// na degustação a Transpanorama não segue a regra da segunda (melhoria sai assim que fica pronta, para criar o hábito).
const LIBERA2 = '2026-11-24';
const lib2 = ()=> ehDono() || hojeISO() >= LIBERA2;
const pre2 = ()=> hojeISO() < LIBERA2 ? ' pre-lib' : '';
const tag2 = ()=> pre2() ? ' <span class="tag">🔒 só você vê até 30/11</span>' : '';
$$('.nome-sistema').forEach(el=> el.textContent = NOME);

/* ---------- modal ---------- */
let voltaFoco = null;    // quem abriu a janela recebe o foco de volta quando ela fecha
function abrirModal(html, onMount){
  const root = $('#modal-root'); if(!root.firstChild) voltaFoco = document.activeElement; root.innerHTML = '<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true">'+html+'</div></div>';
  const bg = root.firstChild, tit = $('h3', bg); if(tit){ tit.id = tit.id || 'modal-tit'; bg.firstChild.setAttribute('aria-labelledby', tit.id); }
  bg.addEventListener('mousedown', e=>{ if(e.target===bg && e.detail<2) fecharModal(); });     // o 2º clique de um clique duplo não fecha o que o 1º abriu
  $$('[data-close]', bg).forEach(b=> b.addEventListener('click', fecharModal));
  document.addEventListener('keydown', escModal);
  if(onMount) onMount(bg);
  return bg;
}
function escModal(e){
  if(e.key==='Escape') return fecharModal();
  if(e.key!=='Tab') return; const m = $('#modal-root .modal'); if(!m) return;      // o Tab não sai da janela para a tela de trás
  const l = $$('a[href],button,input,select,textarea,[tabindex="0"]', m).filter(x=> !x.disabled && x.getClientRects().length); if(!l.length) return;
  const i = l.indexOf(document.activeElement); if(i<0 || e.shiftKey && i===0 || !e.shiftKey && i===l.length-1){ e.preventDefault(); l[e.shiftKey ? l.length-1 : 0].focus(); }
}
function fecharModal(){
  $('#modal-root').innerHTML=''; document.removeEventListener('keydown', escModal); document.dispatchEvent(new Event('modal-fechou')); let q = voltaFoco; voltaFoco = null; if(!q || q===document.body) return;
  if(!q.isConnected) q = q.id && document.getElementById(q.id);                    // a tela foi redesenhada: procura o mesmo botão
  if(q && q.focus) q.focus({ preventScroll:true });
}

/* ---------- tema ---------- */
function aplicarTemaBotoes(){
  const dark = document.documentElement.dataset.theme==='dark';
  $$('[data-theme-btn]').forEach(b=>{ b.innerHTML = dark
      ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
    b.title = dark ? 'Tema claro' : 'Tema escuro'; b.setAttribute('aria-label', b.title); });
}
document.addEventListener('click', e=>{
  const tb = e.target.closest('[data-theme-btn]'); if(tb){ const n = document.documentElement.dataset.theme==='dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; lsSet('frt_tema', n); aplicarTemaBotoes(); }
});

/* ---------- login ---------- */
function telaLogin(msg){
  $('#app').hidden = true; $('#login').hidden = false; $('#lg-pa').hidden = true; $('#lg-entrar').hidden = false;
  const m = $('#lg-msg'); m.hidden = !msg; m.textContent = msg || ''; m.className = 'msg';
}
$('#lg-btn').addEventListener('click', entrar);
// Enter na senha envia o formulário (o botão Entrar é submit): sem keydown, senão entrava duas vezes
async function entrar(){
  const email = $('#lg-email').value.trim(), senha = $('#lg-senha').value, m = $('#lg-msg'), b = $('#lg-btn');
  b.disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email, password: senha });
  b.disabled = false;
  if(error){ m.hidden = false; m.className='msg'; m.textContent = 'E-mail ou senha não conferem.'; }
}
const PA_MSG = { email_invalido:'E-mail inválido.', senha_curta:'A senha precisa ter pelo menos 10 caracteres.', nao_liberado:'Este e-mail ainda não foi liberado pelo gestor (ou o prazo de 48h venceu).', ja_tem_senha:'Este e-mail já tem senha. Use "Entrar". Se esqueceu, peça ao gestor para liberar uma nova senha.', codigo_invalido:'O código do convite não confere. Use o código da última mensagem do gestor (se ele liberou de novo, o código mudou).', erro:'Não deu certo agora. Tente de novo em instantes.' };
$('#lg-primeiro').addEventListener('click', ()=>{ $('#lg-entrar').hidden = true; $('#lg-pa').hidden = false; $('#pa-email').value = $('#lg-email').value; $('#pa-msg').hidden = true; });
$('#pa-voltar').addEventListener('click', ()=>{ $('#lg-pa').hidden = true; $('#lg-entrar').hidden = false; });
$('#pa-btn').addEventListener('click', async ()=>{
  const email = $('#pa-email').value.trim().toLowerCase(), senha = $('#pa-senha').value, codigo = $('#pa-codigo').value.trim(), m = $('#pa-msg'), b = $('#pa-btn');
  b.disabled = true; m.hidden = true;
  try{
    const r = await fetch(CONFIG.url + '/functions/v1/frt-primeiro-acesso', { method:'POST', headers:{ 'Content-Type':'application/json', apikey: CONFIG.anon }, body: JSON.stringify({ email, senha, codigo }) });
    const j = await r.json().catch(()=>({ code:'erro' }));
    if(!r.ok || !j.ok){ m.hidden = false; m.className='msg'; m.textContent = PA_MSG[j.code] || PA_MSG.erro; b.disabled = false; return; }
    const { error } = await sb.auth.signInWithPassword({ email, password: senha });
    if(error){ m.hidden = false; m.textContent = 'E-mail ou senha não conferem.'; }
  }catch(e){ m.hidden = false; m.textContent = PA_MSG.erro; }
  b.disabled = false;
});
$('#btn-sair').addEventListener('click', async ()=>{ await sb.auth.signOut({ scope:'local' }); });

let iniciado = false;
sb.auth.onAuthStateChange((ev, session)=>{ setTimeout(()=> sessao(session), 0); });
async function sessao(session){
  if(!session){ document.body.classList.remove('cp-on','cp-trk'); const vc = $('#view-capacity'); vc.innerHTML = ''; vc.classList.remove('active');   // a tela do dono não fica para quem entrar depois
    S.membro = null; S.email=''; iniciado = false; S.entrando = ''; telaLogin(); return; }
  // o login dispara dois eventos quase juntos; sem esta trava a torre carregava tudo duas vezes e abria o passo a passo duas vezes (16/11)
  const email = session.user.email.toLowerCase();
  if((iniciado || S.entrando===email) && S.email === email) return;
  S.email = email; S.entrando = email;
  const { data } = await sb.from('frt_membros').select('*').eq('email', S.email).maybeSingle();   // exato: ilike deixava "_" virar curinga
  if(!data || !data.ativo){ S.entrando = ''; await sb.auth.signOut({ scope:'local' }); telaLogin('Este e-mail não tem acesso a esta torre. Fale com o gestor.'); return; }
  S.membro = data; iniciado = true;
  $('#login').hidden = true; $('#app').hidden = false; $('#carregando').hidden = false;
  const PAP = { admin:'Gestor', programador:'Programador', leitura:'Leitura' };
  $('#quem').textContent = (data.nome || S.email) + ' · ' + PAP[data.papel];
  $$('[data-admin]').forEach(el=> el.hidden = !ehAdmin());
  $$('[data-dono]').forEach(el=> el.hidden = !ehDono());
  // o programador abre nos caminhões dele; a escolha que ele fizer depois fica lembrada ('*' = todos)
  const salvo = lsGet('frt_f_prog:'+S.email, null);
  S.f.prog = salvo===null ? (data.programador||'') : salvo==='*' ? '' : salvo;
  S.fatF.sit = lsGet('frt_fat_sit:'+S.email, '');
  await carregarBase();
  // espera os outros arquivos da página (capacity.js): se os dados chegassem antes, a tela do Tracking caía na Hoje (22/12)
  if(document.readyState==='loading') await new Promise(ok=> document.addEventListener('DOMContentLoaded', ok, { once:true }));
  // quem é novo entra pela Apresentação; depois, pela última tela
  // quem já tem a conta há mais de 2 dias não é novo, mesmo que o navegador não guarde memória (o Marcos caiu na Apresentação
  // em 09/12 com a regra só no localStorage)
  // 11/12: o "já viu" fica no banco (frt_membros.vistos), porque os navegadores da Transpanorama não guardam localStorage
  // (o tour do Matheus abriu 3 vezes); "antigo" = conta de login criada há mais de 2 dias (não o cadastro, que pode ser antigo)
  const antigo = session.user.created_at && (Date.now() - new Date(session.user.created_at).getTime()) > 2*864e5;
  const visto = antigo || jaViu('apresentacao');
  const ha = location.hash.replace('#','');
  $('#carregando').hidden = true;
  irPara(ha && !(visto && ha==='apresentacao') ? ha : (visto ? lsGet('frt_view', data.papel==='leitura' ? 'painel' : 'faturamento') : 'apresentacao'));
  // primeira vez: o passo a passo no lugar da faixa de novidades (quem é novo não precisa saber o que mudou)
  if(!jaViu('tour') && !antigo){ novidadesCarregar().then(novMarcarVisto); setTimeout(()=> tourAbrir('primeira'), 600); }
  // gestor do cliente, já liberado: a primeira vez abre o passo a passo de montar o time
  else if(data.papel==='admin' && !ehDono() && liberado() && !jaViu('tour_equipe') && !antigo){ novidadesCarregar().then(novMarcarVisto); setTimeout(()=> tourAbrir('primeira', 'equipe'), 600); }
  else novidadesIniciar();
  S.entrando = '';
  avisoTopo();
  retornoIniciar();
  window.dispatchEvent(new CustomEvent('frt-entrou'));
}

/* ---------- dados ---------- */
async function buscarTudo(q){ const PAG = 1000; let pag = 0, todos = [];
  while(true){ const { data, error } = await q().range(pag*PAG, pag*PAG+PAG-1); if(error) throw error; todos = todos.concat(data||[]); if(!data || data.length < PAG) break; pag++; }
  return todos; }
async function carregarBase(){
  try{
    const [st, gr, me, ve, pr] = await Promise.all([ sb.from('frt_status').select('*').order('ordem'), sb.from('frt_grids').select('*').order('ordem'), sb.from('frt_metas').select('*'),
      buscarTudo(()=> sb.from('frt_veiculos').select('*').order('placa')), sb.from('frt_programadores').select('*').order('nome') ]);
    S.status = {}; (st.data||[]).forEach(s=> S.status[s.codigo] = s);
    S.grids = {}; (gr.data||[]).forEach(g=> S.grids[g.grid] = g);
    S.metas = {}; (me.data||[]).forEach(m=> S.metas[m.competencia.slice(0,7)+'|'+m.grid] = Number(m.meta_veiculo));
    // pedido do Marcos (11/12): cada programador vê só o seu grid (os conjuntos dele); gestor e leitura veem tudo
    const so = S.membro && S.membro.papel==='programador' && S.membro.programador ? S.membro.programador : '';
    S.veicTodos = so ? ve.filter(x=> x.programador===so) : ve; S.veic = S.veicTodos.filter(x=> x.ativo);   // a frota do mês sai em carregarMes
    S.progs = (pr.data||[]).map(p=>p.nome).filter(n=> !so || n===so);
    S.soPlacas = so ? new Set(S.veicTodos.map(x=> x.placa)) : null;
    // Conselho/dev (24/11): o mês só existia se tivesse meta no banco, e na virada (01/12) a Hoje travava em 30/11.
    // Agora o mês de hoje e o seguinte (para deixar planejado) sempre aparecem, e a torre abre sempre no mês e no dia de hoje.
    const mh = hojeISO().slice(0,7), prox = somaDias(diaDoMes(mh, diasDoMes(mh)), 1).slice(0,7);
    S.meses = [...new Set([...Object.keys(S.metas).map(k=>k.split('|')[0]), mh, prox])].sort();
    S.mes = mh; S.dia = hojeISO();
    await carregarMes();
  }catch(e){ toast('Não consegui carregar os dados: '+(e.message||e)); }
}
// 23/12: cada mês tem a sua frota. Antes a de hoje valia para todos: novembro escondia as 8 placas que saíram depois e cobrava
// meta cheia de 9 que ainda nem existiam. Mês passado = quem teve dia lançado nele; mês aberto = os ativos e quem rodou nele.
function frotaDoMes(mes, dias){
  const com = new Set(); dias.forEach(d=>{ if(d.status && d.dia.slice(0,7)===mes) com.add(d.placa); });
  const passado = mes < hojeISO().slice(0,7) && com.size > 0;
  return (S.veicTodos||[]).filter(x=> com.has(x.placa) || (x.ativo && !passado));
}
// troca de cavalo: a planilha passa o histórico para a placa nova; o CT-e da antiga conta na nova, se a antiga não está no mês
function placaNaFrota(placa, frota){
  if(frota.has(placa)) return placa;
  const v = (S.veicTodos||[]).find(x=> x.placa===placa), n = v && v.substituida_por;
  return n && frota.has(n) ? n : placa;
}
// até que dia do mês o conjunto tem meta: o fim do mês, ou o último dia lançado se ele saiu da frota
function ultimoDiaDe(x, n, temDia){ if(x.ativo) return n; for(let d=n; d>=1; d--) if(temDia(d)) return d; return n; }
async function carregarMes(){
  const ini = diaDoMes(S.mes, 1), fim = diaDoMes(S.mes, diasDoMes(S.mes));
  const ant = somaDias(ini, -7);   // a semana anterior entra para contar "há N dias no status" no começo do mês
  const [dias, fat, just] = await Promise.all([
    buscarTudo(()=> sb.from('frt_dias').select('placa,dia,status,obs,atualizado_em,atualizado_por').gte('dia', ant).lte('dia', fim).order('dia').order('placa')),
    buscarTudo(()=> sb.from('frt_faturamento').select('id,placa,valor,importado_em,importado_por,emissao').eq('competencia', ini).order('id')),
    buscarTudo(()=> sb.from('frt_justificativas').select('*').eq('competencia', ini).order('placa')) ]);
  S.dias = new Map(); dias.forEach(d=> S.dias.set(d.placa+'|'+d.dia, d));
  S.veic = frotaDoMes(S.mes, dias);
  S.just = {}; just.forEach(j=> S.just[j.placa] = j);
  S.fatImportado = fat.reduce((a,f)=> f.importado_em && (!a || f.importado_em > a) ? f.importado_em : a, null);
  S.fatImportadoPor = (fat.find(f=> f.importado_em===S.fatImportado) || {}).importado_por || '';
  S.ultimaLeitura = (await sb.rpc('frt_ultima_leitura')).data || null;
  S.fatImps = (await sb.from('frt_fat_importacoes').select('em,por,cte,total,ult_emissao,por_placa').eq('competencia', ini).order('em', { ascending:false }).limit(2)).data || [];
  // o que a planilha do mês trazia na última leitura (só o gestor lê o registro): para avisar quando ela tem CT-e a mais
  S.planilha = null;
  if(ehAdmin()){ const { data } = await sb.from('frt_sync_log').select('em,resumo').eq('mes', S.mes).eq('ok', true).order('em', { ascending:false, nullsFirst:false }).limit(1);
    const r = data && data[0]; if(r && r.resumo && r.resumo.total) S.planilha = { em:r.em, cte:r.resumo.total.cte, valor:r.resumo.total.faturado };
    if(S.fatImportadoPor){ const m = (await sb.from('frt_membros').select('nome').eq('email', S.fatImportadoPor).maybeSingle()).data; S.fatImportadoNome = m && m.nome ? m.nome.split(' ')[0] : ''; } }
  if(S.membro) avisoTopo();
  S.fat = {}; S.fatLinhas = fat.length; const placas = new Set(S.veic.map(v=>v.placa)); S.fatFora = 0;
  S.fatDia = {}; S.cacheMes = {};
  S.foraPlacas = {};
  if(S.soPlacas){ const so = fat.filter(f=> S.soPlacas.has(f.placa)); fat.length = 0; fat.push(...so); S.fatLinhas = fat.length; }   // programador: só o faturamento do grid dele
  fat.forEach(f=>{ f.placa = placaNaFrota(f.placa, placas); });
  fat.forEach(f=>{ S.fat[f.placa] = (S.fat[f.placa]||0) + Number(f.valor||0); if(!placas.has(f.placa)){ S.fatFora += Number(f.valor||0); S.foraPlacas[f.placa] = (S.foraPlacas[f.placa]||0) + Number(f.valor||0); } if(f.emissao) S.fatDia[f.emissao] = (S.fatDia[f.emissao]||0) + Number(f.valor||0); });
}
const reg = (placa, dia) => S.dias.get(placa+'|'+dia);
const stDe = (placa, dia) => { const r = reg(placa, dia); return r && r.status ? S.status[r.status] : null; };
const grupoDe = (placa, dia) => { const s = stDe(placa, dia); return s ? GRUPO_DE[s.grupo] : 'vazio'; };
function diasNoStatus(placa, dia){
  const r = reg(placa, dia); if(!r || !r.status) return 0; let n = 1, d = somaDias(dia, -1);
  while(n < 60){ const x = reg(placa, d); if(!x || x.status !== r.status) break; n++; d = somaDias(d, -1); }
  return n;
}
function filtrados(dia){
  const F = S.f, q = sem(F.busca);
  return S.veic.filter(v=> (v.ativo || S.view==='quadro' || reg(v.placa, dia)) && (!F.prog || v.programador===F.prog) && (!F.grid || v.grid===F.grid) && (!F.op || v.operacao===F.op)
    && (!q || sem([v.placa, v.carreta1, v.carreta2, v.motorista, v.obs].join(' ')).includes(q))
    && (!F.res || grupoDe(v.placa, F.res.dia)===F.res.g || (F.res.g==='disp' && stDe(v.placa, F.res.dia) && stDe(v.placa, F.res.dia).disponivel))
    && (!F.chip || (F.chip==='disp' ? (stDe(v.placa, dia)||{}).disponivel : grupoDe(v.placa, dia)===F.chip)));
}

// grava o status de um conjunto num dia (e, se pedido, nos dias seguintes até "ate")
async function salvarDia(placa, dia, status, obs, ate){
  if(!guard()) return false;
  const datas = [dia]; if(ate && ate > dia){ let d = somaDias(dia, 1); while(d <= ate && datas.length < 62){ datas.push(d); d = somaDias(d, 1); } }
  const linhas = datas.map(d=>({ placa, dia:d, status: status||null, obs: obs||null }));
  const antes = reg(placa, dia);
  const { data, error } = await sb.from('frt_dias').upsert(linhas, { onConflict:'placa,dia' }).select('placa,dia,status,obs,atualizado_em,atualizado_por');
  if(error){ toast('Não salvou: '+error.message); return false; }
  (data||[]).forEach(r=> S.dias.set(r.placa+'|'+r.dia, r));
  // desfez: voltou ao que era logo depois de mudar (sinal de dúvida para o balão)
  const ult = S._ultimaMud; S._ultimaMud = { placa, dia, de: antes && antes.status, para: status, em: Date.now() };
  if(ult && ult.placa===placa && ult.dia===dia && ult.de===status && Date.now()-ult.em < 60000 && window.FR_duvida) window.FR_duvida('desfez');
  return true;
}

// Conselho/dev (24/11): "Repetir ontem" gravava por cima do que um colega (ou a planilha) já tinha lançado depois que a
// tela foi carregada. Agora só preenche o que está vazio no banco; o que já tem status fica como está.
const COLS_DIA = 'placa,dia,status,obs,atualizado_em,atualizado_por';
async function gravarSoVazios(linhas){
  const ins = await sb.from('frt_dias').upsert(linhas, { onConflict:'placa,dia', ignoreDuplicates:true }).select(COLS_DIA);
  if(ins.error) return { error:ins.error };
  const out = [...(ins.data||[])], feitos = new Set(out.map(r=> r.placa+'|'+r.dia));
  // linha que existe mas está sem status (dia limpo): preenche só se continuar vazia
  for(const l of linhas.filter(l=> !feitos.has(l.placa+'|'+l.dia) && reg(l.placa, l.dia) && !reg(l.placa, l.dia).status)){
    const u = await sb.from('frt_dias').update({ status:l.status, obs:l.obs }).eq('placa', l.placa).eq('dia', l.dia).is('status', null).select(COLS_DIA);
    if(u.data) out.push(...u.data);
  }
  return { data:out, pulados: linhas.length - out.length };
}
// dados sempre frescos: ao voltar para a aba e a cada 2 minutos, sem atrapalhar quem está digitando ou com janela aberta
async function recarregar(){
  if(S._recarregando || !S.membro || document.hidden || window.FR_tour || $('#modal-root').innerHTML
     || ['INPUT','TEXTAREA','SELECT'].includes((document.activeElement||{}).tagName) || !['hoje','quadro','painel','analise','faturamento','capacity'].includes(S.view)) return;
  S._recarregando = true;
  try{ await carregarMes(); render(); }catch(e){} finally{ S._recarregando = false; }
}
document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) recarregar(); });
setInterval(recarregar, 120000);

/* ---------- navegação ---------- */
const VIEWS =['apresentacao','painel','capacity','analise','hoje','quadro','faturamento','sugestoes','equipe'];
const TITULOS = { apresentacao:'Apresentação', painel:'Painel', capacity:'Capacity360 › Tracking da frota', analise:'Análise', hoje:'Hoje', quadro:'Quadro do mês', faturamento:'Faturamento × meta', sugestoes:'Sugestões', equipe:'Equipe' };
$$('.nav').forEach(b=> b.addEventListener('click', ()=> irPara(b.dataset.view, b.dataset.modo)));
function irPara(v, modo){
  const cg = $('#carregando'); if(cg) cg.hidden = true;
  if(!VIEWS.includes(v) || (v==='equipe' && !ehAdmin()) || (v==='capacity' && !(ehDono() && window.FR_capacity))) v = 'hoje';
  document.body.classList.toggle('cp-on', v==='capacity');   // visual do Capacity360 só nessa tela
  if(v!=='capacity') document.body.classList.remove('cp-trk');
  if(v==='capacity' && window.FR_capacity.abrir) window.FR_capacity.abrir(modo);
  S.view = v; history.replaceState(null, '', '#'+v); if(v!=='apresentacao') lsSet('frt_view', v);
  $$('.nav').forEach(b=> b.classList.toggle('on', b.dataset.view===v && (b.dataset.modo||'')===(modo||'')));
  $$('.view').forEach(s=> s.classList.toggle('active', s.id==='view-'+v));
  render(); window.scrollTo(0,0);
  const on = $('.nav.on'); if(on && innerWidth < 900) on.scrollIntoView({ block:'nearest', inline:'center' });
  if(window.FR_retornoTela) window.FR_retornoTela();
}
function render(){
  $('#top-titulo').textContent = TITULOS[S.view];
  ({ apresentacao:renderApresentacao, painel:renderPainel, capacity:()=> window.FR_capacity.render(), analise:renderAnalise, hoje:renderHoje, quadro:renderQuadro, faturamento:renderFaturamento, sugestoes:renderSugestoes, equipe:renderEquipe })[S.view]();
}

// Aviso fixo no topo para quem entrar (pedido do Luiz, 24/11): dezembro aberto para planejar. Some ao fechar ou na data.
const AVISOS = [
  // pedido do Luiz (02/12): dezembro começou sem planilha; os 219 conjuntos foram desenhados com o status de 30/11 em 01 e 02/12
  { id:'dezembro-desenhado', ate:'2026-12-09', so:['admin'],
    html: ()=> `📅 <b>Marcos, dezembro já está desenhado na Torre.</b> Como a planilha de dezembro ainda não chegou, copiamos o status de <b>30/11</b> de cada um dos 219 conjuntos para <b>01/12 e 02/12</b>, para o mês não começar em branco. Confira no <b>Quadro</b> e corrija só o que mudou; daqui para a frente, os programadores lançam na tela <b>Hoje</b> com <b>Repetir ontem</b>. Se o time abriu uma planilha de dezembro, compartilhe com a gente que ela passa a ser lida como a de novembro.` },
  { id:'dezembro-aberto', ate:'2026-12-07', so:['programador','admin'],
    html: ()=> `📅 <b>Dezembro já está aberto na Torre.</b> Lance o planejamento de dezembro direto aqui: na tela <b>Hoje</b>, use a seta <b>›</b> para chegar em dezembro e marque o que já se sabe (férias, manutenção, folga), com <b>Repetir até</b> para vários dias de uma vez. No dia, é só clicar em <b>Repetir ontem</b> e mudar o que mudou.` } ];
function avisoTopo(){
  const box = $('#aviso-topo'); if(!box || !S.membro) return;
  const pap = S.membro.papel;
  // Pedido do Luiz (30/11): avisar o gestor pelo próprio sistema quando a planilha tem mais CT-e do que a Torre
  // (depois que ele importa pelo botão, a planilha não substitui mais o faturamento). Some sozinho quando ele importa;
  // "Depois" esconde só até a próxima entrada.
  const pl = S.planilha, aMais = pl && S.fatImportado && pl.cte > S.fatLinhas ? pl.cte - S.fatLinhas : 0;
  const dinamicos = aMais && ehAdmin() && S.mes===hojeISO().slice(0,7) && !S._avFatDepois ? [{ id:'fat-'+pl.cte, tipo:'fat',
    html: ()=> `💰 <b>O faturamento da Torre está desatualizado.</b> A planilha já tem <b>${fN(pl.cte)} CT-e (${fRk(pl.valor)})</b>, e a Torre está com ${fN(S.fatLinhas)} da última importação (${fDiaHora(S.fatImportado)}): faltam ${fN(aMais)} CT-e. Importe o relatório de novo para o Painel, o ritmo e a previsão ficarem certos.` }] : [];
  const a = dinamicos[0] || AVISOS.find(x=> hojeISO() <= x.ate && x.so.includes(pap) && !lsGet('frt_aviso:'+x.id+':'+S.email, ''));
  if(!a){ box.hidden = true; return; }
  box.innerHTML = a.tipo==='fat'
    ? `<div class="grow">${a.html()}</div><button class="btn sm pri" type="button" id="av-imp">Importar agora</button><button class="btn sm" type="button" id="av-x" aria-label="Fechar o aviso">Depois</button>`
    : `<div class="grow">${a.html()}</div><button class="btn sm" type="button" id="av-hoje">Ir para Hoje</button><button class="btn sm" type="button" id="av-x" aria-label="Fechar o aviso">Entendi</button>`;
  box.hidden = false;
  const ih = $('#av-hoje', box); if(ih) ih.addEventListener('click', ()=> irPara('hoje'));
  const ii = $('#av-imp', box); if(ii) ii.addEventListener('click', ()=>{ irPara('faturamento'); modalImportarFaturamento(); window.FR_uso && window.FR_uso('aviso', 'importar', { id:a.id }); });
  $('#av-x', box).addEventListener('click', ()=>{ if(a.tipo==='fat') S._avFatDepois = true; else lsSet('frt_aviso:'+a.id+':'+S.email, '1'); box.hidden = true; window.FR_uso && window.FR_uso('aviso', 'fechou', { id:a.id }); avisoTopo(); });
}
// meta do veículo no mês; mês sem meta cadastrada usa a do último mês que tem (igual ao que o sync faz com a planilha)
function metaDe(mes, grid){
  if(S.metas[mes+'|'+grid] != null) return S.metas[mes+'|'+grid];
  const ant = Object.keys(S.metas).filter(k=> k.endsWith('|'+grid) && k < mes).sort().pop();
  return ant ? S.metas[ant] : 0;
}
// a única troca de mês da torre (Painel, Análise, Quadro, Faturamento e a Hoje quando passa de um mês para o outro)
async function trocarMes(m, dia){
  const h = hojeISO();
  S.mes = m; S.dia = dia || (m===h.slice(0,7) ? h : m < h.slice(0,7) ? diaDoMes(m, diasDoMes(m)) : diaDoMes(m, 1));
  await carregarMes(); render();
}

/* ---------- barra de filtros comum (Hoje e Quadro) ---------- */
function barraFiltros(comDia){
  const F = S.f, ops = [...new Set(S.veic.map(v=>v.operacao).filter(Boolean))].sort();
  const opt = (vals, sel, todos, nome) => `<option value="">${esc(todos)}</option>` + vals.map(x=>`<option value="${esc(x)}" ${x===sel?'selected':''}>${esc(nome?nome(x):x)}</option>`).join('');
  return `<div class="card bar">
    ${comDia ? `<span class="dia"><button class="btn sm" type="button" data-dia="-1" aria-label="Dia anterior">‹</button><input type="date" id="f-dia" value="${S.dia}" min="${diaDoMes(S.meses[0],1)}" max="${diaDoMes(S.meses[S.meses.length-1],diasDoMes(S.meses[S.meses.length-1]))}"><button class="btn sm" type="button" data-dia="1" aria-label="Próximo dia">›</button><button class="btn sm" type="button" id="f-hoje">Hoje</button></span>`
      : `<select id="f-mes" aria-label="Mês">${(S.meses||[S.mes]).map(m=>`<option value="${m}" ${m===S.mes?'selected':''}>${new Date(m+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</option>`).join('')}</select>`}
    <input type="search" id="f-busca" placeholder="Buscar placa, carreta ou motorista" value="${esc(F.busca)}">
    <select id="f-prog" aria-label="Programador">${opt(S.progs, F.prog, 'Todos os programadores', p=> p.charAt(0)+p.slice(1).toLowerCase())}</select>
    <select id="f-grid" aria-label="Grid">${opt(Object.keys(S.grids), F.grid, 'Todos os grids', g=> S.grids[g].nome)}</select>
    <select id="f-op" aria-label="Operação">${opt(ops, F.op, 'Todas as operações')}</select>
    <button type="button" class="btn sm bar-mais" data-filtros aria-expanded="${!!(F.prog||F.grid||F.op)}">${F.prog||F.grid||F.op ? 'Filtros ativos ▴' : 'Mais filtros ▾'}</button>
  </div>`;
}
function ligarFiltros(v, rerender){
  const F = S.f;
  const b = $('#f-busca', v); b.addEventListener('input', ()=>{ F.busca = b.value; clearTimeout(S._bt); S._bt = setTimeout(()=>{ rerender(); const n = $('#f-busca'); if(n){ n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); });
  $('#f-prog', v).addEventListener('change', e=>{ F.prog = e.target.value; lsSet('frt_f_prog:'+S.email, F.prog || '*'); rerender(); });
  $('#f-grid', v).addEventListener('change', e=>{ F.grid = e.target.value; rerender(); });
  $('#f-op', v).addEventListener('change', e=>{ F.op = e.target.value; rerender(); });
  // trocar de dia na Hoje: dentro do mês só redesenha; se passar para outro mês (de 30/11 para 01/12), carrega o mês novo
  const irDia = d=>{ if(!d || !S.meses.includes(d.slice(0,7))) return; if(d.slice(0,7)===S.mes){ S.dia = d; rerender(); } else trocarMes(d.slice(0,7), d); };
  const fd = $('#f-dia', v); if(fd){ fd.addEventListener('change', ()=> irDia(fd.value));
    $$('[data-dia]', v).forEach(x=> x.addEventListener('click', ()=> irDia(somaDias(S.dia, +x.dataset.dia))));
    $('#f-hoje', v).addEventListener('click', ()=> irDia(hojeISO())); }
  const bm = $('[data-filtros]', v); if(bm){ const bar = bm.closest('.bar'); bar.classList.toggle('aberta', bm.getAttribute('aria-expanded')==='true');
    bm.addEventListener('click', ()=>{ const ab = !bar.classList.contains('aberta'); bar.classList.toggle('aberta', ab); bm.setAttribute('aria-expanded', ab); bm.textContent = ab ? 'Menos filtros ▴' : 'Mais filtros ▾'; }); }
  const fm = $('#f-mes', v); if(fm) fm.addEventListener('change', ()=> trocarMes(fm.value));
}

/* ---------- seletor de status (o clique do programador) ---------- */
function modalStatus(placa, dia, aoSalvar){
  const v = S.veic.find(x=>x.placa===placa); if(!v) return;
  const r = reg(placa, dia) || {}, ontem = reg(placa, somaDias(dia, -1)) || {};
  const porGrupo = {}; Object.values(S.status).forEach(s=> (porGrupo[s.grupo] = porGrupo[s.grupo] || []).push(s));
  let escolhido = r.status || '';
  abrirModal(`<div class="modal-h"><div><h3><span class="mono">${esc(v.placa)}</span> · ${esc(fDia(dia))}</h3><div class="sub">${esc(v.motorista || 'sem motorista na planilha')} · ${esc((S.grids[v.grid]||{}).nome||v.grid||'')} · ${esc(v.operacao||'')}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b">
      ${ontem.status ? `<div class="sub">Ontem: <b>${esc((S.status[ontem.status]||{}).nome||ontem.status)}</b>${ontem.obs?' · '+esc(ontem.obs):''} <button class="btn sm" type="button" id="ms-ontem">Repetir ontem</button></div>` : ''}
      <div class="st-grid">${Object.keys(porGrupo).map(g=>`<div class="st-grupo"><b>${esc(g)}${porGrupo[g][0].disponivel?' · conta como disponível':' · conta como indisponível'}</b><div class="st-opts">${porGrupo[g].map(s=>`<button type="button" class="st-opt ${s.codigo===escolhido?'on':''}" data-st="${esc(s.codigo)}"><i style="background:${esc(s.cor)}"></i>${esc(s.nome)}</button>`).join('')}</div></div>`).join('')}</div>
      <div class="form">
        <label class="fld full"><span>Observação (opcional)</span><input id="ms-obs" value="${esc(r.obs||'')}" placeholder="Ex.: falta troca de NF, quer folgar em Maringá"></label>
        <label class="fld"><span>Repetir até (opcional, para férias ou manutenção já marcada)</span><input id="ms-ate" type="date" min="${somaDias(dia,1)}" max="${diaDoMes(S.meses[S.meses.length-1], diasDoMes(S.meses[S.meses.length-1]))}"></label>
      </div>
      <div class="fld"><span>Histórico deste conjunto</span><div class="hist" id="ms-hist"><span class="muted">Carregando…</span></div></div>
    </div>
    <div class="modal-f">${r.status&&ehAdmin()?'<button class="btn" type="button" id="ms-limpar" style="margin-right:auto">Limpar o dia</button>':''}<button class="btn" type="button" data-close>Cancelar</button><button class="btn pri" type="button" id="ms-ok" ${podeEscrever()?'':'disabled'}>Salvar</button></div>`, bg=>{
    $$('[data-st]', bg).forEach(b=> b.addEventListener('click', ()=>{ escolhido = b.dataset.st; $$('[data-st]', bg).forEach(x=> x.classList.toggle('on', x===b)); }));
    const ro = $('#ms-ontem', bg); if(ro) ro.addEventListener('click', ()=>{ escolhido = ontem.status; $('#ms-obs', bg).value = ontem.obs || ''; $$('[data-st]', bg).forEach(x=> x.classList.toggle('on', x.dataset.st===escolhido)); });
    $('#ms-ok', bg).addEventListener('click', async ()=>{
      if(!escolhido){ toast('Escolha um status antes de salvar.'); return; }
      const ok = $('#ms-ok', bg); if(ok.disabled) return; ok.disabled = true;
      // alguém mudou este dia depois que a tela foi aberta? avisa antes de trocar (Conselho/dev, 24/11)
      const agora = (await sb.from('frt_dias').select(COLS_DIA).eq('placa', placa).eq('dia', dia).maybeSingle()).data;
      if(agora && agora.status && agora.atualizado_em !== r.atualizado_em && agora.status !== escolhido && agora.atualizado_por !== S.email
         && !confirm(`${agora.atualizado_por==='planilha' ? 'A planilha' : agora.atualizado_por} mudou ${v.placa} em ${fDia(dia)} para "${(S.status[agora.status]||{}).nome||agora.status}" às ${fDiaHora(agora.atualizado_em)}, depois que você abriu a tela. Trocar para "${S.status[escolhido].nome}" mesmo assim?`)){ ok.disabled = false; S.dias.set(placa+'|'+dia, agora); fecharModal(); render(); return; }
      if(await salvarDia(placa, dia, escolhido, $('#ms-obs', bg).value.trim(), $('#ms-ate', bg).value)){ toast('Salvo: '+v.placa+' · '+S.status[escolhido].nome); fecharModal(); aoSalvar ? aoSalvar() : render(); }
      else ok.disabled = false;
    });
    const lp = $('#ms-limpar', bg); if(lp) lp.addEventListener('click', async ()=>{ if(await salvarDia(placa, dia, null, null)){ toast('Dia limpo.'); fecharModal(); render(); } });
    sb.from('frt_dias_hist').select('*').eq('placa', placa).order('em', { ascending:false }).limit(30).then(({ data })=>{
      const h = $('#ms-hist', bg); if(!h) return;
      h.innerHTML = (data||[]).length ? data.map(x=>`<div><span class="mono">${esc(x.dia.slice(8))}/${esc(x.dia.slice(5,7))}</span> · ${esc((S.status[x.para]||{}).nome || x.para || 'limpo')}${x.de?' <span class="muted">(era '+esc((S.status[x.de]||{}).nome||x.de)+')</span>':''} · <span class="muted">${esc(x.por==='carga'?'planilha de outubro':x.por)} · ${fDiaHora(x.em)}</span></div>`).join('') : '<span class="muted">Sem histórico.</span>';
    });
  });
}

/* ---------- ficha do conjunto ---------- */
function abrirFicha(placa){
  const v = S.veic.find(x=>x.placa===placa);
  if(!v){ abrirModal(`<div class="modal-h"><div><h3 class="mono">${esc(placa)}</h3><div class="sub">Placa fora da lista de conjuntos${S.soPlacas?' do seu grid':''}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b"><div class="kv"><div><small>Faturado no mês</small><b class="mono">${fR((S.foraPlacas||{})[placa] || S.fat[placa] || 0)}</b></div></div><p class="sub">Ela aparece no faturamento, mas não está no cadastro de conjuntos da planilha. Se for um conjunto novo ou uma placa trocada, ajuste na planilha que a Torre passa a mostrar.</p></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button></div>`); return; }
  const n = diasDoMes(S.mes), ate = refDia();
  let disp = 0, ind = 0, vaz = 0; const motivos = {};
  for(let d=1; d<=n; d++){ const s = diaDoMes(S.mes,d); if(s > hojeISO()) break; const st = stDe(placa, s); if(!st){ vaz++; continue; } if(st.disponivel) disp++; else { ind++; motivos[st.nome] = (motivos[st.nome]||0)+1; } }
  const lf = linhasFat().find(l=> l.x.placa===placa), meta = lf ? lf.meta : metaDe(S.mes, v.grid), esp = lf ? lf.esp : meta*ate/n, fat = S.fat[placa]||0;   // a mesma meta proporcional da tabela do Faturamento
  const mot = Object.entries(motivos).sort((a,b)=>b[1]-a[1]).map(([k,q])=>q+' '+k.toLowerCase()).join(', ');
  abrirModal(`<div class="modal-h"><div><h3><span class="mono">${esc(v.placa)}</span> · ${esc(v.motorista||'sem motorista')}</h3><div class="sub">Carretas ${esc([v.carreta1,v.carreta2].filter(Boolean).join(' + ')||'–')} · ${esc((S.grids[v.grid]||{}).nome||'')} · ${esc(v.operacao||'')} · programador ${esc(v.programador||'–')}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b">
      <div class="kv"><div><small>Dias disponíveis</small><b>${disp}</b></div><div><small>Dias indisponíveis</small><b>${ind}</b></div><div><small>Sem lançamento</small><b>${vaz}</b></div>
        <div><small>Faturado no mês</small><b class="mono">${fR(fat)}</b></div><div><small>Esperado até dia ${ate}</small><b class="mono">${fR(esp)}</b></div><div><small>Ritmo</small><b>${fP(esp?fat/esp:null)}</b></div></div>
      ${mot?`<div class="sub">Por que parou: ${esc(mot)}.</div>`:''}
      <div class="fld"><span>O mês na linha do tempo (clique numa barra para ver os dias)</span><div class="tl-trilha ficha" data-tr="${esc(placa)}">${barrasHTML(placa, Array.from({length:n},(_,i)=>diaDoMes(S.mes,i+1)), hojeISO(), n)}</div>
        <div class="tl-regua" style="--n:${n}">${Array.from({length:n},(_,i)=>`<span>${(i+1)===1||(i+1)%5===0?i+1:''}</span>`).join('')}</div></div>
      <div class="fc-sec"><h4><span class="tl-ico mini k-rodando">${ICO.frota}</span> Cadastro do conjunto</h4><div class="kv">
        <div><small>Cavalo</small><b class="mono">${esc(v.placa)}</b></div><div><small>Carretas</small><b class="mono">${esc([v.carreta1,v.carreta2].filter(Boolean).join(' + ')||'–')}</b></div>
        <div><small>Motorista</small><b>${esc(v.motorista||'sem motorista na planilha')}</b></div><div><small>Tipo · capacidade</small><b>${esc([v.tipo, v.m3?fN(v.m3)+' m³':''].filter(Boolean).join(' · ')||'–')}</b></div>
        <div><small>Vínculo</small><b>${esc(v.vinculo||'–')}</b></div><div><small>Programador</small><b>${esc(v.programador||'–')}</b></div>
        <div><small>Grid</small><b>${esc((S.grids[v.grid]||{}).nome||v.grid||'–')}</b></div><div><small>Meta base do mês</small><b class="mono">${fR(meta)}</b></div></div></div>
      ${opHTML(v)}
      ${S.just[placa]?`<div class="sg-resp"><b>Justificativa do mês:</b> ${esc(S.just[placa].texto)}</div>`:''}
      ${(()=>{ const a = (S.veicTodos||[]).filter(x=> x.substituida_por===v.placa).map(x=> x.placa); return a.length ? `<div class="sub">Entrou no lugar de <b class="mono">${esc(a.join(', '))}</b> (mesmas carretas): o faturamento da placa antiga no mês da troca conta aqui.</div>` : ''; })()}
      ${v.obs?`<div class="sub">Observação fixa da planilha: ${esc(v.obs)}</div>`:''}
    </div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button></div>`, bg=>{
    $$('[data-trecho]', bg).forEach(b=> b.addEventListener('click', ()=>{ const [p,i,f] = b.dataset.trecho.split('|'); fecharModal(); modalTrecho(p, +i, +f); }));
    const vo = $('#fc-op', bg); if(vo) vo.addEventListener('click', ()=>{ fecharModal(); S.f.op = v.operacao; S.f.res = null; irPara('quadro'); });
  });
}
// a operação do conjunto (cliente/contrato): quantos conjuntos tem, como está hoje e no mês
function opHTML(v){
  if(!v.operacao) return '';
  const n = diasDoMes(S.mes), hoje = hojeISO(), ds = Array.from({length:n},(_,i)=>diaDoMes(S.mes,i+1)).filter(d=> d<=hoje);
  const d0 = S.qdDia && S.qdDia.slice(0,7)===S.mes ? S.qdDia : ds[ds.length-1];   // o dia do resumo do Quadro (último dia já lançado)
  const cs = S.veic.filter(x=> x.operacao===v.operacao);
  let a = 0, b = 0; cs.forEach(x=> ds.forEach(d=>{ const s = stDe(x.placa,d); if(s){ b++; if(s.disponivel) a++; } }));
  const dispHoje = d0 ? cs.filter(x=> (stDe(x.placa,d0)||{}).disponivel).length : 0, fat = cs.reduce((t,x)=> t + (S.fat[x.placa]||0), 0);
  const grids = [...new Set(cs.map(x=> (S.grids[x.grid]||{}).nome || x.grid))].join(', '), progs = [...new Set(cs.map(x=> x.programador).filter(Boolean))].join(', ');
  return `<div class="fc-sec"><h4><span class="tl-ico mini k-parado">${ICO.disp}</span> Operação ${esc(v.operacao)}</h4><div class="kv">
    <div><small>Conjuntos na operação</small><b>${cs.length}</b></div><div><small>Disponíveis ${d0===hoje?'hoje':'em '+esc(dm(d0||hoje))}</small><b>${dispHoje} de ${cs.length}</b></div>
    <div><small>Disponibilidade no mês</small><b>${fP(b?a/b:null)}</b></div><div><small>Faturado no mês</small><b class="mono">${fRk(fat)}</b></div>
    <div><small>Grids</small><b>${esc(grids||'–')}</b></div><div><small>Programadores</small><b>${esc(progs||'–')}</b></div></div>
    <button class="btn sm" type="button" id="fc-op" style="margin-top:8px">Ver os ${cs.length} conjuntos da operação na linha do tempo →</button></div>`;
}

/* ---------- APRESENTAÇÃO ---------- */
function renderApresentacao(){
  marcarVisto('apresentacao');
  const v = $('#view-apresentacao'), nv = S.veic.length, ng = Object.keys(S.grids).length;
  v.innerHTML = `<div class="sb">
    <div class="sb-hero"><div class="eti">${esc(NOME)}</div>
      <h2>Saber, em um minuto, quantos conjuntos estão rodando hoje e quanto isso vai faturar no mês.</h2>
      <p>A torre lê a planilha de disponibilidade e o relatório de faturamento, junta os dois numa tela só e cria o lugar onde o programador lança o dia com um clique, do computador ou do celular.</p>
      <p class="efeito">Menos planilha, mais caminhão rodando.</p>
      <div class="acts" style="margin-top:6px"><button class="btn gold" type="button" data-ir="painel">Ver o Painel →</button><button class="btn" type="button" data-ir="hoje">Tela Hoje</button><button class="btn" type="button" id="sb-tour">Ver o passo a passo</button></div></div>

    <div class="sb-sec"><h3>Como a torre foi montada aqui</h3><div class="sb-cards">
      <div class="card sb-card"><div class="verbo">Lê</div><ul><li>A planilha do mês ("${esc(nomeMes(S.mes).toUpperCase())} - DISPONIBILIDADE", 11 abas), atualizada aqui sempre que a Capacity Case lê a planilha${S.ultimaLeitura ? ' (última leitura: '+fDiaHora(S.ultimaLeitura)+')' : ''}: ${fN(nv)} conjuntos, ${ng} grids, 4 programadores, um status por dia. O que alguém lança aqui vale mais que a planilha.</li><li>O faturamento por CT-e da aba Faturamento RAW (${fN(S.fatLinhas)} CT-e de ${esc(nomeMes(S.mes))}). O gestor também pode importar o relatório do jeito que sai do sistema.</li><li>As metas por veículo de cada grid, da aba Gestão Frota, e as justificativas do Dashboard.</li></ul></div>
      <div class="card sb-card"><div class="verbo">Junta</div><ul><li>Disponibilidade, faturamento e meta na mesma régua: cada placa mostra os dias parados e o quanto deixou de faturar.</li><li>As abas Resumo, Gestão Frota e Dashboard viram contas automáticas, com uma regra só.</li><li>Placas escritas de jeitos diferentes (".DTP5A91", "CTP-9F88") passam a ser uma placa só, sem a aba "Faturamento consolidado".</li><li>A justificativa de quem não bateu a meta já vem sugerida pelos dias lançados ("8 dias de manutenção corretiva, 5 de folga").</li></ul></div>
      <div class="card sb-card"><div class="verbo">Cria</div><ul><li>A tela Hoje: o programador vê só os caminhões dele e muda o status com um clique.</li><li>O aviso de conjunto sem lançamento e de manutenção que já passou de 3 dias.</li><li>O histórico de quem mudou o quê e quando, que a planilha não guarda.</li></ul></div>
    </div></div>

    <div class="sb-sec"><h3>O que a planilha escondia (e a torre corrige)</h3><div class="sb-erros">
      <div class="card"><b>1.076</b><span>CT-e com a data de emissão perdida ("########"): o faturamento só dá para ver no mês, não no dia.</span></div>
      <div class="card"><b>200</b><span>linhas com o ano 2025 num controle de outubro de 2026.</span></div>
      <div class="card"><b>49</b><span>conjuntos sem motorista na planilha (#N/A).</span></div>
      <div class="card"><b>40</b><span>vezes em que um status foi digitado no campo de observação, e por isso não entrou na conta.</span></div>
      <div class="card"><b>3</b><span>placas com ponto ou espaço que não batiam com o faturamento.</span></div>
      <div class="card"><b>#REF!</b><span>nas abas Programação e Noruega: fórmula quebrada que ninguém vê.</span></div>
      <div class="card"><b>2</b><span>dias (21 e 25) sem coluna de observação.</span></div>
      <div class="card"><b>"Luiz"</b><span>e "LUIZ" contados como programadores diferentes.</span></div>
    </div></div>

    <div class="sb-sec"><h3>O que a torre entrega</h3><div class="sb-cards">
      <div class="card sb-card"><div class="verbo" style="font-size:16px">Painel e Análise</div><ul><li>O antigo Dashboard em gráficos: disponibilidade dia a dia e como a frota passou cada dia.</li><li>Faturamento × meta por grid e as placas onde o faturamento mais falta.</li><li>Clique num gráfico e veja os conjuntos por trás do número.</li><li>Análise: o mês contra o anterior na mesma régua, os conjuntos que mais param e os que rodam mas faturam pouco.</li></ul></div>
      <div class="card sb-card"><div class="verbo" style="font-size:16px">Disponibilidade do dia</div><ul><li>Quantos estão rodando, parados, em manutenção ou sem motorista.</li><li>Quem ainda não foi lançado hoje.</li><li>Há quantos dias cada conjunto está no mesmo status.</li></ul></div>
      <div class="card sb-card"><div class="verbo" style="font-size:16px">Quadro do mês</div><ul><li>A linha do tempo de cada conjunto: os dias seguidos no mesmo status viram uma barra só ("Manutenção corretiva · 12d").</li><li>O resumo por dia (o antigo Resumo) com clique para ver quem é.</li><li>Filtro por programador, grid e operação.</li></ul></div>
      <div class="card sb-card"><div class="verbo" style="font-size:16px">Faturamento × meta</div><ul><li>Meta, esperado no ritmo, faturado e gap por grid.</li><li>As placas críticas primeiro, com o motivo dos dias parados.</li><li>A justificativa de cada placa fora do ritmo, escrita uma vez e guardada.</li><li>A mesma conta do antigo Dashboard, sem fórmula para quebrar.</li></ul></div>
    </div></div>

    <div class="sb-sec"><h3>Como funciona</h3><div class="sb-fluxo">
      <div class="card"><b>1 · Origem</b><span class="sub">O programador lança o status do dia na tela Hoje. Enquanto o time não migra de vez, a planilha do mês é lida pela Capacity Case e completa o que não foi lançado aqui. O faturamento vem do relatório de CT-e que o gestor importa (ou da aba de CT-e da planilha).</span></div>
      <div class="card"><b>2 · Organiza</b><span class="sub">Uma regra só no banco: rodando ou parado com cota conta como disponível; manutenção, motorista e SSMA contam como indisponível.</span></div>
      <div class="card"><b>3 · Mostra</b><span class="sub">Hoje, Quadro do mês e Faturamento × meta, com os mesmos números para todo mundo.</span></div>
      <div class="card"><b>4 · Age</b><span class="sub">Quem está sem lançamento, quem está parado há dias e quem está longe da meta aparecem primeiro.</span></div>
    </div></div>

    <div class="sb-sec"><h3>O que estamos construindo primeiro</h3><div class="sb-pri">
      <div class="card"><span>1</span><b>Disponibilidade diária no sistema</b><span class="tag green">tela pronta</span><span class="sub">Hoje e Quadro do mês, com histórico.</span></div>
      <div class="card"><span>2</span><b>Faturamento × meta por grid e por placa</b><span class="tag green">tela pronta</span><span class="sub">Lido da planilha do mês, com a meta proporcional.</span></div>
      <div class="card"><span>·</span><b>Time lançando a disponibilidade direto aqui</b><span class="tag amber">em andamento</span><span class="sub">Os quatro programadores foram convidados em 24/11 e dezembro já está aberto para planejar aqui. Quando todos estiverem lançando, a planilha deixa de ser preenchida.</span></div>
      <div class="card"><span>3</span><b>Importar o relatório de faturamento do jeito que ele sai</b><span class="tag green">tela pronta</span><span class="sub">Botão em Faturamento × meta, só para o gestor.</span></div>
      <div class="card"><span>4</span><b>Ler o relatório de faturamento sozinho, todo dia</b><span class="tag amber">próximo passo</span><span class="sub">Precisa do acesso ao relatório no sistema.</span></div>
      <div class="card"><span>5</span><b>Programação de viagens (origem, destino, agendamento)</b><span class="tag">depois</span><span class="sub">As abas Programação e Noruega.</span></div>
    </div></div>

    <div class="sb-sec"><h3>Como a gente usa</h3><div class="sb-cards">
      <div class="card sb-card"><b>Todo dia</b><p>Cada programador abre a tela Hoje, confere os seus caminhões e muda o que mudou. Leva poucos minutos.</p></div>
      <div class="card sb-card"><b>Toda semana</b><p>O gerente de operações abre o Quadro e o Faturamento × meta na reunião: quem parou, por quê, e o que fazer.</p></div>
      <div class="card sb-card"><b>No caminho</b><p>A Capacity Case acompanha o uso, ouve o balão 💬 e ajusta o sistema.</p></div>
    </div></div>

    <div class="sb-sec"><h3>Princípios</h3><div class="sb-cards">
      <div class="card sb-card"><b>Não é bala de prata</b><p>A operação já sabe programar a frota. A torre só faz a informação girar mais rápido.</p></div>
      <div class="card sb-card"><b>Um dado, uma fonte</b><p>O que existe no sistema da transportadora vem de lá. O que não existe, como o status do dia, é lançado uma vez, aqui.</p></div>
      <div class="card sb-card"><b>Poucos números que importam</b><p>Para o programador, quem está sem lançamento e quem está parado. Para o gerente, disponibilidade e ritmo da meta.</p></div>
      <div class="card sb-card"><b>Cada um vê o que precisa</b><p>Acesso por pessoa e por perfil.</p></div>
      <div class="card sb-card"><b>Os dados ficam na empresa</b><p>Ninguém fica refém de ninguém.</p></div>
    </div></div>

    <div class="sb-sec"><h3>Quem acessa</h3><div class="sb-cards">
      <div class="card sb-card"><b>Gestor</b><p>Vê tudo, inclui pessoas na Equipe e responde as sugestões.</p></div>
      <div class="card sb-card"><b>Programador</b><p>Lança e corrige o status dos conjuntos. Abre já filtrado nos seus caminhões.</p></div>
      <div class="card sb-card"><b>Leitura</b><p>Consulta as telas, sem mudar nada.</p></div>
    </div><p class="sub" style="margin:0">A entrada é por convite: o gestor inclui o e-mail na Equipe e a pessoa cria a própria senha em "Primeiro acesso", em até 48 horas.</p></div>

    <div class="card sb-metodo"><b>Sobre o método.</b> A Torre de Controle é o método da Capacity Case, de Luiz Amo: juntar, ler e criar os sistemas da empresa numa torre só, para o dono decidir com número, não com sensação. <a href="https://capacitycase.com.br" target="_blank" rel="noopener noreferrer">capacitycase.com.br</a></div>
    <div class="acts"><button class="btn" type="button" id="sb-sug">💬 Dar uma sugestão</button></div>
    <div class="sb-rodape"><span>Uso interno e confidencial. Dados tratados conforme a LGPD: o sistema não guarda CPF de motorista.</span><span>Método Torre de Controle · Capacity Case</span></div>
  </div>`;
  $$('[data-ir]', v).forEach(b=> b.addEventListener('click', ()=> irPara(b.dataset.ir)));
  $('#sb-sug', v).addEventListener('click', ()=> window.FR_abrirBalao && window.FR_abrirBalao());
  $('#sb-tour', v).addEventListener('click', ()=> tourAbrir('apresentacao'));
}

/* ---------- HOJE ---------- */
function renderHoje(){
  const v = $('#view-hoje'), dia = S.dia, F = S.f;
  const base = filtrados(dia), semChip = (()=>{ const c = F.chip; F.chip = ''; const r = filtrados(dia); F.chip = c; return r; })();
  const cont = k => k==='disp' ? semChip.filter(x=> (stDe(x.placa,dia)||{}).disponivel).length : semChip.filter(x=> grupoDe(x.placa,dia)===k).length;
  const futuro = dia > hojeISO();
  const nDisp = cont('disp');
  // ordem: o que precisa de ação primeiro (sem lançamento, manutenção longa, motorista), depois o resto
  const peso = x => { const g = grupoDe(x.placa, dia), n = diasNoStatus(x.placa, dia); return g==='vazio' ? 0 : (g==='manut'||g==='motorista'||g==='ssma') ? 1000 - n : g==='parado' ? 2000 - n : 3000; };
  const lista = base.slice().sort((a,b)=> peso(a)-peso(b) || a.placa.localeCompare(b.placa));
  const vazios = semChip.filter(x=> grupoDe(x.placa,dia)==='vazio');
  const comOntem = vazios.filter(x=> reg(x.placa, somaDias(dia,-1)) && reg(x.placa, somaDias(dia,-1)).status);
  v.innerHTML = `<div class="head"><div><span class="eyebrow">Hoje · o lançamento do dia</span><h2>${esc(fDia(dia))}</h2><p>${F.prog?`Caminhões de ${esc(F.prog.charAt(0)+F.prog.slice(1).toLowerCase())}. `:''}${fN(semChip.length)} conjuntos · ${fP(semChip.length?nDisp/semChip.length:0)} disponíveis${futuro?' · dia futuro: dá para deixar marcado o que já se sabe (férias, manutenção).':''}${S.ultimaLeitura?` <span class="sub" title="O que não foi lançado aqui vem da planilha, lida nesta data">· planilha lida em ${esc(fDiaHora(S.ultimaLeitura))}</span>`:''}</p></div>
      <div class="acts">${comOntem.length && podeEscrever() ? `<button class="btn pri" type="button" id="h-repetir" title="Copia o status de ontem nos conjuntos que ainda não foram lançados hoje">Repetir ontem nos ${comOntem.length} sem lançamento</button>` : ''}</div></div>
    ${barraFiltros(true)}
    <div class="tl-cards">
      <button class="tl-card k-disp ${F.chip==='disp'?'on':''}" type="button" data-chip="disp" aria-pressed="${F.chip==='disp'}" title="Rodando ou parado com cota: pode carregar"><span class="tl-ico">${ICO.disp}</span><b>${nDisp}</b><span>Disponíveis</span><small>de ${semChip.length} conjuntos</small></button>
      ${GRUPOS.map(g=>{ const c = cont(g.k); return `<button class="tl-card k-${g.k} ${c?'':'zero'} ${F.chip===g.k?'on':''}" type="button" data-chip="${g.k}" aria-pressed="${F.chip===g.k}" title="${esc(g.desc)}"><span class="tl-ico">${ICO[g.k]}</span><b>${c}</b><span>${esc(g.nome)}</span><small>${esc(g.curto)}</small></button>`; }).join('')}
    </div>
    ${ehAdmin() && lib2() && dia <= hojeISO() ? '<div id="h-cob"></div>' : ''}
    ${F.chip?`<div class="filtros-ativos"><button type="button" id="h-xchip">${esc(F.chip==='disp'?'Disponíveis':GRUPOS.find(g=>g.k===F.chip).nome)} ✕</button></div>`:''}
    <div class="lista" id="h-lista">${lista.length ? listaHoje(lista.slice(0, 300), dia) : '<div class="card empty">Nenhum conjunto com esses filtros.</div>'}</div>`;
  ligarFiltros(v, renderHoje);
  if($('#h-cob', v)) cobrancaDia(dia);
  $$('[data-chip]', v).forEach(b=> b.addEventListener('click', ()=>{ F.chip = F.chip===b.dataset.chip ? '' : b.dataset.chip; renderHoje(); }));
  const xc = $('#h-xchip', v); if(xc) xc.addEventListener('click', ()=>{ F.chip = ''; renderHoje(); });
  $$('[data-st-placa]', v).forEach(b=> b.addEventListener('click', ()=> modalStatus(b.dataset.stPlaca, dia, renderHoje)));
  $$('[data-ficha]', v).forEach(b=> b.addEventListener('click', ()=> abrirFicha(b.dataset.ficha)));
  $$('[data-rep]', v).forEach(b=> b.addEventListener('click', async ()=>{
    const o = reg(b.dataset.rep, somaDias(dia,-1)); if(!o || !guard()) return; b.disabled = true;
    const r = await gravarSoVazios([{ placa:b.dataset.rep, dia, status:o.status, obs:o.obs||null }]);
    if(r.error){ toast('Não salvou: '+r.error.message); b.disabled = false; return; }
    if(r.pulados){ toast('Alguém já lançou esse dia de '+b.dataset.rep+'. Atualizei a tela.'); await carregarMes(); }
    else { r.data.forEach(x=> S.dias.set(x.placa+'|'+x.dia, x)); toast('Repetido: '+b.dataset.rep); }
    renderHoje(); }));
  const rp = $('#h-repetir', v); if(rp) rp.addEventListener('click', async ()=>{
    if(!rp.dataset.ok){ rp.dataset.ok = '1'; rp.textContent = 'Confirmar: copiar ontem em '+comOntem.length+'?'; return; }
    if(!guard()) return;
    rp.disabled = true; const linhas = comOntem.map(x=>{ const o = reg(x.placa, somaDias(dia,-1)); return { placa:x.placa, dia, status:o.status, obs:o.obs||null }; });
    const r = await gravarSoVazios(linhas);
    if(r.error){ toast('Não salvou: '+r.error.message); rp.disabled = false; return; }
    await carregarMes();
    toast(r.data.length+' conjuntos com o status de ontem.'+(r.pulados ? ' '+r.pulados+' já tinham sido lançados por outra pessoa e ficaram como estavam.' : ' Confira os que mudaram.'));
    renderHoje();
  });
}
// Cobrança do dia (gestor): por programador, quantos conjuntos ainda estão sem lançamento e um WhatsApp pronto para cobrar.
// Pedido do Luiz (24/11): com o time lançando na torre, o Marcos precisa ver quem falta sem abrir a planilha.
async function cobrancaDia(dia){
  if(!S._membros || Date.now() - S._membrosEm > 60000){ const { data } = await sb.from('frt_membros').select('email,nome,papel,programador,ativo'); S._membros = data || []; S._membrosEm = Date.now(); }
  const box = $('#h-cob'); if(!box || S.view!=='hoje' || S.dia!==dia) return;
  const itens = S.progs.map(p=>{ const cs = S.veic.filter(x=> x.programador===p && (x.ativo || reg(x.placa, dia))), vaz = cs.filter(x=> grupoDe(x.placa, dia)==='vazio');
    const sis = cs.filter(x=> noSistema(reg(x.placa, dia))).length, quem = S._membros.filter(m=> m.ativo && m.papel==='programador' && m.programador===p);
    return { p, cs, vaz, sis, quem }; });
  const falta = itens.reduce((a,i)=> a + i.vaz.length, 0);
  const msg = i => { const nome = (i.quem[0] && i.quem[0].nome || nomeBonito(i.p)).split(' ')[0];
    return `Oi, ${nome}! Na ${NOME} ainda ${i.vaz.length===1?'falta 1 conjunto seu':'faltam '+i.vaz.length+' conjuntos seus'} sem lançamento em ${dm(dia)}: ${i.vaz.slice(0,12).map(x=>x.placa).join(', ')}${i.vaz.length>12?'…':''}. Consegue lançar agora? É só abrir a tela Hoje: ${URL_SISTEMA}`; };
  box.innerHTML = `<div class="card${pre2()}" style="padding:12px 14px;display:grid;gap:10px">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>Cobrança do dia</b>${tag2()}<span class="sub">${falta ? `${fN(falta)} conjuntos sem lançamento em ${esc(dm(dia))}` : `todos os conjuntos lançados em ${esc(dm(dia))} ✓`}</span></div>
    <div class="cob-grade">${itens.map(i=>`<div class="cob-item">
      <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(nomeBonito(i.p))}</b><span class="sub">${i.cs.length} conjuntos</span></div>
      <div>${i.vaz.length ? `<span class="tag amber">${i.vaz.length} sem lançamento</span>` : '<span class="tag green">tudo lançado</span>'} <span class="sub" title="Lançados hoje direto na torre (o resto veio da planilha)">${fP(i.cs.length ? i.sis/i.cs.length : 0)} lançado aqui</span></div>
      ${i.vaz.length ? `<div class="sub mono" style="white-space:normal">${esc(i.vaz.slice(0,8).map(x=>x.placa).join(' · '))}${i.vaz.length>8?' …':''}</div>
        <a class="btn sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(msg(i))}">Cobrar no WhatsApp</a>` : ''}
      ${i.quem.length ? '' : `<span class="sub">Ninguém com acesso para esses caminhões. Convide em Equipe.</span>`}</div>`).join('')}</div></div>`;
}
// a lista da Hoje em blocos, na ordem do que precisa de ação: sem lançamento, parados, disponível parado, rodando
function listaHoje(lista, dia){
  const BLOCO = { vazio:['vazio','Sem lançamento','ninguém informou o dia ainda'], manut:['manut','Parados','manutenção, motorista ou SSMA, os há mais tempo primeiro'], motorista:['manut'], ssma:['manut'],
    parado:['parado','Disponível parado','sem cota ou descanso'], rodando:['rodando','Rodando','carregando, em viagem, descarregando ou voltando'] };
  const cont = {}; lista.forEach(x=>{ const b = BLOCO[grupoDe(x.placa, dia)][0]; cont[b] = (cont[b]||0)+1; });
  let atual = '', out = '';
  lista.forEach(x=>{ const b = BLOCO[grupoDe(x.placa, dia)][0];
    if(b!==atual){ atual = b; const d = BLOCO[b]; out += `<div class="grupo-h"><span class="tl-ico mini k-${b}">${ICO[b]}</span><b>${esc(d[1])}</b><span class="tag">${cont[b]}</span><span class="sub">${esc(d[2])}</span></div>`; }
    out += linhaHoje(x, dia); });
  return out;
}
function linhaHoje(x, dia){
  const r = reg(x.placa, dia) || {}, st = r.status ? S.status[r.status] : null, o = reg(x.placa, somaDias(dia,-1)), ost = o && o.status ? S.status[o.status] : null;
  const n = diasNoStatus(x.placa, dia), g = st ? GRUPO_DE[st.grupo] : 'vazio';
  let sinal = '';
  if(!st) sinal = '';   // o bloco "Sem lançamento" já diz isso; repetir em cada linha só polui
  else if((g==='manut' && n>3) || (g==='motorista' && r.status==='I|SEM MOTORISTA')) sinal = `<span class="sinal red">● ${n} dias ${g==='manut'?'em manutenção':'sem motorista'}</span>`;
  else if(n>1) sinal = `<span class="sub">há ${n} dias${n>=60?'+':''}</span>`;
  if(noSistema(r) && liberado()) sinal += ` <span class="tag green${preLib()}" title="Lançado por ${esc(r.atualizado_por)} aqui no sistema${preLib()?' · 🔒 só o gestor vê até 16/11':''}">✓ lançado aqui</span>`;
  return `<div class="card cj">
    <div><button type="button" class="pl" data-ficha="${esc(x.placa)}" style="border:0;background:none;padding:0;cursor:pointer;color:inherit" title="Abrir a ficha do conjunto">${esc(x.placa)}</button> <span class="tag">${esc((S.grids[x.grid]||{}).nome||x.grid||'')}</span>
      <div class="linha2">${esc(x.motorista||'sem motorista na planilha')}</div><div class="linha2">${esc([x.carreta1,x.carreta2].filter(Boolean).join(' + '))} · ${esc(x.operacao||'')}${S.f.prog?'':' · '+esc(x.programador||'')}</div></div>
    <div class="col-ontem ontem">Ontem: ${ost?`<b>${esc(ost.nome)}</b>`:'<span class="muted">sem lançamento</span>'}${o&&o.obs?`<div class="sub" title="${esc(o.obs)}">${esc(o.obs.length>60?o.obs.slice(0,60)+'…':o.obs)}</div>`:''}</div>
    <div><button type="button" class="st-btn ${st?'':'vazio'}" data-st-placa="${esc(x.placa)}" title="Mudar o status de ${esc(fDia(dia))}"><span class="dot" style="${st?'background:'+esc(st.cor):''}"></span><span>${st?esc(st.nome):'Lançar o status do dia'}${r.obs?`<div class="sub">${esc(r.obs.length>70?r.obs.slice(0,70)+'…':r.obs)}</div>`:''}</span></button>${sinal?`<div style="margin-top:3px">${sinal}</div>`:''}</div>
    <div>${!st && ost && podeEscrever() ? `<button class="btn sm" type="button" data-rep="${esc(x.placa)}" title="Copiar o status de ontem">↻ Igual a ontem</button>` : ''}</div>
  </div>`;
}

/* ---------- QUADRO DO MÊS: linha do tempo por conjunto (padrão Smart Escala) ---------- */
// Pedido do Luiz (28/10): no lugar dos quadradinhos, uma linha por conjunto com barras no mesmo eixo de dias.
// Dias seguidos no mesmo grupo (rodando, parado, manutenção, motorista, SSMA, sem lançamento) viram uma barra só,
// com o nome e quantos dias durou. Em cima, o resumo do dia (o antigo Resumo da planilha) com ícones.
const ICO = {
  rodando:'<svg viewBox="0 0 24 24"><path d="M2 7h11v9H2zM13 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/></svg>',
  parado:'<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M10 17V7h3a3 3 0 0 1 0 6h-3"/></svg>',
  manut:'<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8 6.2 21l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
  motorista:'<svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/></svg>',
  ssma:'<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  vazio:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17h.01"/></svg>',
  disp:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.6L16 9.5"/></svg>',
  alerta:'<svg viewBox="0 0 24 24"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5h.01"/></svg>',
  relogio:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  dinheiro:'<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>',
  frota:'<svg viewBox="0 0 24 24"><path d="M1 6h12v10H1zM13 9h5l4 4v3h-9"/><circle cx="5" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/></svg>' };
const ORDEM_G = ['rodando','parado','manut','motorista','ssma','vazio'];
const nomeG = g => g==='vazio' ? 'Sem lançamento' : (GRUPOS.find(x=>x.k===g)||{}).nome || g;
// trechos de um conjunto no mês: [{g, ini, fim, dias:[iso]}] com índices 0..n-1; dia futuro fica fora
function trechos(placa, dias, hoje){
  const out = []; let cur = null;
  dias.forEach((d,i)=>{
    if(d > hoje){ cur = null; return; }
    const g = grupoDe(placa, d);
    if(cur && cur.g===g){ cur.fim = i; cur.dias.push(d); } else { cur = { g, ini:i, fim:i, dias:[d] }; out.push(cur); }
  });
  return out;
}
// nome que vai na barra: rodando é "Rodando"; nos outros, o status que mais apareceu no trecho
function nomeTrecho(placa, t){
  if(t.g==='rodando' || t.g==='vazio') return nomeG(t.g);
  const c = {}; t.dias.forEach(d=>{ const s = stDe(placa,d); if(s) c[s.nome] = (c[s.nome]||0)+1; });
  return Object.entries(c).sort((a,b)=>b[1]-a[1])[0]?.[0] || nomeG(t.g);
}
const dm = s => s.slice(8)+'/'+s.slice(5,7);
function barrasHTML(placa, dias, hoje, n){
  return trechos(placa, dias, hoje).map(t=>{
    const len = t.fim - t.ini + 1, nome = nomeTrecho(placa, t);
    const ult = reg(placa, t.dias[t.dias.length-1]), obs = ult && ult.obs ? ' · '+ult.obs : '';
    const tip = `${nome} · ${len} ${len>1?'dias':'dia'} (${dm(t.dias[0])}${len>1?' a '+dm(t.dias[len-1]):''})${obs}`;
    return `<button type="button" class="tl-bar g-${t.g}" style="left:${t.ini/n*100}%;width:${len/n*100}%" data-trecho="${esc(placa)}|${t.ini}|${t.fim}" title="${esc(tip)}">${len>=2?`<i>${ICO[t.g]}</i>`:''}<span>${esc(len>=3 ? nome+' · '+len+'d' : len===2 ? len+'d' : '')}</span></button>`;
  }).join('');
}
// a faixa do mês em miniatura (Faturamento): o Marcos ia e voltava entre Faturamento e Quadro (54 vezes até 24/11)
// para cruzar o que a placa faturou com os dias que ela rodou; agora os dois ficam na mesma linha
function faixaMes(placa){
  const n = diasDoMes(S.mes), hoje = hojeISO(), dias = Array.from({length:n}, (_,i)=> diaDoMes(S.mes, i+1));
  return `<div class="fx-mini">${trechos(placa, dias, hoje).map(t=>{ const len = t.fim - t.ini + 1, nome = nomeTrecho(placa, t);
    return `<i class="g-${t.g}" style="left:${t.ini/n*100}%;width:${len/n*100}%" title="${esc(nome+' · '+len+(len>1?' dias':' dia')+' ('+dm(t.dias[0])+(len>1?' a '+dm(t.dias[len-1]):'')+')')}"></i>`; }).join('')}</div>`;
}
function renderQuadro(){
  const v = $('#view-quadro'), F = S.f, n = diasDoMes(S.mes), hoje = hojeISO();
  const dias = Array.from({length:n}, (_,i)=> diaDoMes(S.mes, i+1));
  const semRes = (()=>{ const r = F.res, c = F.chip; F.res = null; F.chip = ''; const l = filtrados(hoje); F.res = r; F.chip = c; return l; })();
  // dia do resumo: o escolhido no cabeçalho; senão o último dia já lançado (de manhã, hoje ainda está em branco
  // e mostraria "0% disponível"; mesma regra do Painel: dia com mais da metade sem lançamento está em aberto)
  const passados = dias.filter(d=> d<=hoje);
  const fechado = d => semRes.filter(x=> grupoDe(x.placa,d)==='vazio').length <= semRes.length/2;
  const ultimoDia = passados.slice().reverse().find(fechado) || passados[passados.length-1] || dias[0];
  if(!S.qdDia || S.qdDia.slice(0,7)!==S.mes || S.qdDia>hoje) S.qdDia = ultimoDia;
  const lista0 = (()=>{ const c = F.chip; F.chip = ''; const l = filtrados(hoje); F.chip = c; return l; })();
  const conta = (k, d) => k==='disp' ? semRes.filter(x=> (stDe(x.placa,d)||{}).disponivel).length : semRes.filter(x=> grupoDe(x.placa,d)===k).length;
  const pctMes = x => { let a = 0, b = 0; dias.forEach(d=>{ if(d>hoje) return; const s = stDe(x.placa,d); if(s){ b++; if(s.disponivel) a++; } }); return b ? a/b : null; };
  const ord = lsGet('frt_qd_ord', 'parado');
  const lf = new Map(linhasFat().map(l=> [l.x.placa, l]));   // as mesmas contas do Faturamento × meta
  const corR = r => r==null ? 'var(--ink-3)' : r < .5 ? 'var(--red)' : r < .85 ? 'var(--amber)' : 'var(--green)';
  const pm = new Map(lista0.map(x=> [x.placa, pctMes(x)]));
  const lista = lista0.slice().sort((a,b)=> ord==='placa' ? a.placa.localeCompare(b.placa)
    : ord==='grid' ? String(a.grid).localeCompare(String(b.grid)) || a.placa.localeCompare(b.placa)
    : ord==='prog' ? String(a.programador).localeCompare(String(b.programador)) || a.placa.localeCompare(b.placa)
    : ord==='ritmo' ? (((lf.get(a.placa)||{}).ritmo??9) - ((lf.get(b.placa)||{}).ritmo??9)) || a.placa.localeCompare(b.placa)
    : ((pm.get(a.placa)??2) - (pm.get(b.placa)??2)) || a.placa.localeCompare(b.placa));
  const d0 = S.qdDia, N0 = semRes.length, disp0 = conta('disp', d0);
  const corP = p => p==null ? 'var(--ink-3)' : p<.6 ? 'var(--red)' : p<.8 ? 'var(--amber)' : 'var(--green)';
  const mesNome = new Date(S.mes+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  const cab = dias.map(d=>`<button type="button" class="tl-d ${ehFolgaCal(d)?'fds':''} ${d===hoje?'hoje':''} ${d===d0?'sel':''}" data-qd="${d}" ${d>hoje?'disabled':''} title="${esc(fDia(d))}: ver o resumo deste dia"><b>${+d.slice(8)}</b><small>${SEM[dow(d)].slice(0,1)}</small></button>`).join('');
  const fundo = dias.map(d=>`<i class="${ehFolgaCal(d)?'fds':''} ${d===hoje?'hoje':''} ${d===d0?'sel':''}"></i>`).join('');
  const linhasRes = [{ k:'disp' }].concat(ORDEM_G.map(k=>({ k })));
  v.innerHTML = `<div class="head"><div><span class="eyebrow">Linha do tempo · ${esc(mesNome)}</span><h2>Como cada conjunto passou o mês</h2><p>Cada linha é um conjunto e cada barra, um trecho de dias no mesmo status. Clique na placa para abrir o cadastro, numa barra para ver os dias daquele trecho.</p></div>
      <div class="acts"><label class="sub" for="q-ord">Ordem</label><select id="q-ord" class="btn" aria-label="Ordem das linhas"><option value="parado" ${ord==='parado'?'selected':''}>Mais parados primeiro</option><option value="ritmo" ${ord==='ritmo'?'selected':''}>Menor ritmo de faturamento</option><option value="placa" ${ord==='placa'?'selected':''}>Placa</option><option value="grid" ${ord==='grid'?'selected':''}>Grid</option><option value="prog" ${ord==='prog'?'selected':''}>Programador</option></select></div></div>
    ${barraFiltros(false)}
    <section class="card tl-resumo" aria-label="Resumo do dia">
      <div class="tl-rh"><span class="tl-ico frota">${ICO.frota}</span><div><b>${esc(d0===hoje?'Hoje, '+fDia(d0):fDia(d0))}</b><span class="sub">${fN(N0)} conjuntos${F.prog||F.grid||F.op||F.busca?' no filtro':' na frota'} · clique num dia do eixo para ver outro dia</span></div>
        <div class="tl-medidor" title="${disp0} de ${N0} disponíveis"><i style="width:${N0?disp0/N0*100:0}%"></i></div><b class="tl-pct" style="color:${corP(N0?disp0/N0:null)}">${fP(N0?disp0/N0:null)} disponível</b></div>
      <div class="tl-cards">
        <button type="button" class="tl-card k-disp ${F.res&&F.res.g==='disp'&&F.res.dia===d0?'on':''}" data-res="disp|${d0}"><span class="tl-ico">${ICO.disp}</span><b>${disp0}</b><span>Disponíveis</span><small>podem carregar</small></button>
        ${ORDEM_G.map(k=>{ const c = conta(k, d0); return `<button type="button" class="tl-card k-${k} ${c?'':'zero'} ${F.res&&F.res.g===k&&F.res.dia===d0?'on':''}" data-res="${k}|${d0}" title="${esc(k==='vazio'?'Ninguém informou o status deste conjunto neste dia':(GRUPOS.find(x=>x.k===k)||{}).desc||'')}"><span class="tl-ico">${ICO[k]}</span><b>${c}</b><span>${esc(nomeG(k))}</span><small>${esc(k==='vazio'?'ninguém informou':(GRUPOS.find(x=>x.k===k)||{}).curto||'')}</small></button>`; }).join('')}
      </div>
    </section>
    ${F.res?`<div class="filtros-ativos"><button type="button" id="q-xres">${esc(F.res.g==='disp'?'Disponíveis':nomeG(F.res.g))} em ${esc(fDia(F.res.dia))} ✕</button></div>`:''}
    <div class="card tl" style="--n:${n}">
      <div class="tl-in">
        <div class="tl-cab"><div class="tl-esq tl-esq-cab"><b>${fN(lista.length)} conjuntos</b><span class="sub">% = dias disponíveis no mês</span></div><div class="tl-dias">${cab}</div></div>
        <div class="tl-res">${linhasRes.map(l=>`<div class="tl-rl"><div class="tl-esq"><span class="tl-ico mini k-${l.k}">${ICO[l.k]}</span>${esc(l.k==='disp'?'Disponíveis':nomeG(l.k))}</div><div class="tl-rc">${dias.map(d=>{ if(d>hoje) return '<span class="fut"></span>'; const c = conta(l.k,d), a = N0 ? Math.min(1, c/N0*(l.k==='disp'?1:4)) : 0;
          return `<button type="button" class="${F.res&&F.res.g===l.k&&F.res.dia===d?'sel':''}" data-res="${l.k}|${d}" style="--a:${a.toFixed(2)}" title="${esc(c+' · '+(l.k==='disp'?'disponíveis':nomeG(l.k).toLowerCase())+' · '+fDia(d))}">${l.k==='disp' ? (N0?Math.round(c/N0*100):0) : (c||'')}</button>`; }).join('')}</div></div>`).join('')}</div>
        <div class="tl-corpo"><div class="tl-fundo" aria-hidden="true">${fundo}</div>
          ${lista.slice(0, 400).map(x=>{ const p = pm.get(x.placa), g = grupoDe(x.placa, d0);
            return `<div class="tl-row"><button type="button" class="tl-esq tl-quem" data-ficha="${esc(x.placa)}" title="Abrir o cadastro do conjunto">
              <span class="tl-ico mini k-${g}" title="${esc(nomeG(g))} em ${esc(dm(d0))}">${ICO[g]}</span>
              <span class="tl-q"><span><b class="mono">${esc(x.placa)}</b> <span class="tag">${esc((S.grids[x.grid]||{}).nome||x.grid||'')}</span></span><small>${esc(x.motorista||'sem motorista')}</small>${(()=>{ const l = lf.get(x.placa); return l && (l.fat || l.esp) ? `<small class="tl-fat" title="Faturado no mês e ritmo contra o esperado (Faturamento × meta)">${fRk(l.fat)} · <b style="color:${corR(l.ritmo)}">${fP(l.ritmo)}</b> do esperado</small>` : ''; })()}</span>
              <b class="tl-p" style="color:${corP(p)}" title="Dias disponíveis no mês">${fP(p)}</b></button>
              <div class="tl-trilha" data-tr="${esc(x.placa)}">${barrasHTML(x.placa, dias, hoje, n)}</div></div>`; }).join('') || '<div class="empty">Nenhum conjunto com esses filtros.</div>'}
        </div>
      </div>
      ${lista.length>400?`<div class="sub" style="padding:8px 12px">Mostrando 400 de ${lista.length}. Use os filtros.</div>`:''}
      <div class="legenda">${ORDEM_G.map(k=>`<span><i class="tl-leg g-${k}"></i>${esc(nomeG(k))}</span>`).join('')}<span><i style="width:2px;height:12px;background:var(--red)"></i>hoje</span><span><i style="background:var(--panel-2);border:1px solid var(--line)"></i>fim de semana ou feriado</span></div>
    </div>`;
  ligarFiltros(v, renderQuadro);
  $('#q-ord', v).addEventListener('change', e=>{ lsSet('frt_qd_ord', e.target.value); renderQuadro(); });
  const xr = $('#q-xres', v); if(xr) xr.addEventListener('click', ()=>{ F.res = null; renderQuadro(); });
  $$('[data-res]', v).forEach(b=> b.addEventListener('click', ()=>{ const [g,d] = b.dataset.res.split('|'); F.res = (F.res && F.res.g===g && F.res.dia===d) ? null : { g, dia:d }; renderQuadro(); }));
  $$('.tl-d[data-qd]', v).forEach(b=> b.addEventListener('click', ()=>{ S.qdDia = b.dataset.qd; renderQuadro(); }));
  $$('[data-ficha]', v).forEach(b=> b.addEventListener('click', ()=> abrirFicha(b.dataset.ficha)));
  $$('[data-trecho]', v).forEach(b=> b.addEventListener('click', e=>{ e.stopPropagation(); const [p,i,f] = b.dataset.trecho.split('|'); modalTrecho(p, +i, +f); }));
  // clique no espaço vazio da linha (dia futuro): marca o que já se sabe (férias, manutenção programada)
  $$('.tl-trilha', v).forEach(t=> t.addEventListener('click', e=>{ if(e.target!==t) return; const r = t.getBoundingClientRect(), i = Math.floor((e.clientX - r.left)/r.width*n); if(i>=0 && i<n) modalStatus(t.dataset.tr, dias[i], renderQuadro); }));
  // rola até perto de hoje
  const tl = $('.tl', v), th = $('.tl-d.hoje', v); if(tl && th && tl.scrollWidth > tl.clientWidth) tl.scrollLeft = Math.max(0, th.offsetLeft - tl.clientWidth*0.6);
}
// os dias de um trecho, com o status e a observação de cada um
function modalTrecho(placa, i0, i1){
  const v = S.veic.find(x=>x.placa===placa); if(!v) return;
  const dias = Array.from({length:i1-i0+1}, (_,k)=> diaDoMes(S.mes, i0+k+1)), g = grupoDe(placa, dias[0]);
  const t = { g, dias }, nome = nomeTrecho(placa, t), len = dias.length;
  abrirModal(`<div class="modal-h"><div><h3><span class="tl-ico k-${g}" style="vertical-align:-6px">${ICO[g]}</span> ${esc(nome)} · ${len} ${len>1?'dias':'dia'}</h3><div class="sub"><b class="mono">${esc(placa)}</b> · ${esc(v.motorista||'sem motorista')} · de ${esc(fDia(dias[0]))}${len>1?' a '+esc(fDia(dias[len-1])):''}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b"><div class="tr-dias">${dias.map(d=>{ const r = reg(placa,d), st = r && r.status ? S.status[r.status] : null;
      return `<button type="button" class="tr-dia" data-d="${d}" ${podeEscrever()?'':'disabled'} title="${podeEscrever()?'Mudar o status deste dia':''}"><span class="mono">${esc(dm(d))}</span><span class="dot" style="background:${st?esc(st.cor):'transparent'};${st?'':'border:1px dashed var(--amber)'}"></span><b>${esc(st?st.nome:'Sem lançamento')}</b>${r&&r.obs?`<span class="sub">${esc(r.obs)}</span>`:''}${r&&r.atualizado_por&&r.atualizado_por.includes('@')?`<span class="sub">lançado por ${esc(r.atualizado_por)}</span>`:''}</button>`; }).join('')}</div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button><button class="btn pri" type="button" id="tr-ficha">Abrir o cadastro do conjunto</button></div>`, bg=>{
    $('#tr-ficha', bg).addEventListener('click', ()=>{ fecharModal(); abrirFicha(placa); });
    $$('[data-d]', bg).forEach(b=> b.addEventListener('click', ()=>{ fecharModal(); modalStatus(placa, b.dataset.d, ()=>{ if(S.view==='quadro') renderQuadro(); }); }));
  });
}

/* ---------- ANÁLISE: mês contra mês, reincidentes, produtividade e faturamento por dia ---------- */
// Pedido do Luiz (03/11): com outubro fechado e novembro começando, comparar os meses na mesma régua (os mesmos
// primeiros dias), achar os conjuntos que mais param nos dois meses e separar "parou muito" de "rodou e faturou pouco".
const mesAnt = m => { const [y,mm] = m.split('-').map(Number), d = new Date(y, mm-2, 1); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); };
const nomeMes = m => new Date(m+'-15T12:00').toLocaleDateString('pt-BR',{ month:'long' });
S.cacheMes = {};
// os dados de um mês: o mês aberto já está em S; o outro vem do banco uma vez por sessão
async function dadosMes(mes){
  if(mes===S.mes) return { mes, dias:S.dias, fat:S.fat, fatDia:S.fatDia||{}, veic:S.veic };
  if(S.cacheMes[mes]) return S.cacheMes[mes];
  const ini = diaDoMes(mes,1), fim = diaDoMes(mes, diasDoMes(mes));
  const [dias, fat] = await Promise.all([
    buscarTudo(()=> sb.from('frt_dias').select('placa,dia,status').gte('dia', ini).lte('dia', fim).order('dia').order('placa')),
    buscarTudo(()=> sb.from('frt_faturamento').select('id,placa,valor,emissao').eq('competencia', ini).order('id')) ]);
  const m = new Map(); dias.forEach(d=> m.set(d.placa+'|'+d.dia, d));
  const veic = frotaDoMes(mes, dias), frota = new Set(veic.map(x=> x.placa));
  const f = {}, fd = {}; fat.filter(x=> !S.soPlacas || S.soPlacas.has(x.placa)).forEach(x=>{ const pl = placaNaFrota(x.placa, frota); f[pl] = (f[pl]||0) + Number(x.valor||0); if(x.emissao) fd[x.emissao] = (fd[x.emissao]||0) + Number(x.valor||0); });
  return S.cacheMes[mes] = { mes, dias:m, fat:f, fatDia:fd, veic };
}
// o mês resumido até o dia "ate", com a mesma regra das outras telas (disponível, meta proporcional, custo da parada)
function resumoMes(D, ate){
  const n = diasDoMes(D.mes), V = D.veic || S.veic, N = V.length;
  const R = { mes:D.mes, ate, n, disp:null, diasFech:0, ultFech:0, ind:0, porMot:{}, custo:0, porGrid:{}, fat:0, meta:0, porPlaca:new Map(), lanDias:0, dispDias:0, lanF:0, dispF:0 };
  const st = (p,d)=>{ const r = D.dias.get(p+'|'+d); return r && r.status ? S.status[r.status] : null; };
  let soma = 0;
  for(let d=1; d<=ate; d++){ const s = diaDoMes(D.mes,d); let lan = 0, dp = 0;
    V.forEach(x=>{ const t = st(x.placa,s); if(t){ lan++; if(t.disponivel) dp++; } });
    R.lanDias += lan; R.dispDias += dp;
    if(N && lan > N/2){ R.diasFech++; R.ultFech = d; soma += dp/N; R.lanF += lan; R.dispF += dp; } }
  R.disp = R.lanF ? R.dispF/R.lanF : null;          // sobre o que foi lançado: mês aberto e fechado comparáveis
  R.lanMedio = ate ? R.lanDias/ate : 0;
  V.forEach(x=>{
    const base = metaDe(D.mes, x.grid), dia = base/n; let entrou = 0, dd = 0, ii = 0, val = 0, ep = 0, emManut = false; const mot = {};
    for(let d=1; d<=n; d++){ const s = diaDoMes(D.mes,d), t = st(x.placa,s); if(t && !entrou) entrou = d; if(d > ate) continue;
      const manut = !!(t && GRUPO_DE[t.grupo]==='manut'); if(manut && !emManut) ep++; emManut = manut;
      if(!t) continue;
      if(t.disponivel){ dd++; continue; }
      ii++; val += dia; mot[t.nome] = (mot[t.nome]||0)+1;
      const c = R.porMot[t.nome] || (R.porMot[t.nome] = { g:GRUPO_DE[t.grupo], dias:0, valor:0 }); c.dias++; c.valor += dia; }
    const metaP = entrou ? base*(ultimoDiaDe(x, n, d=> st(x.placa, diaDoMes(D.mes,d)))-entrou+1)/n : 0, fat = D.fat[x.placa] || 0;
    R.meta += metaP; R.ind += ii; R.custo += val;
    const gg = R.porGrid[x.grid] || (R.porGrid[x.grid] = { disp:0, lanc:0, fat:0, meta:0 }); gg.disp += dd; gg.lanc += dd+ii; gg.fat += fat; gg.meta += metaP;
    R.porPlaca.set(x.placa, { disp:dd, ind:ii, valor:val, ep, mot, fat });
  });
  R.fat = Object.values(D.fat).reduce((a,b)=> a+b, 0);
  return R;
}
const seta = (a, b, menorMelhor, fmt) => { if(a==null || b==null) return '<span class="sub">–</span>'; const d = a - b; if(Math.abs(d) < 1e-9) return '<span class="an-d">=</span>';
  const bom = menorMelhor ? d < 0 : d > 0; return `<span class="an-d ${bom?'bom':'ruim'}">${d>0?'▲':'▼'} ${fmt(Math.abs(d))}</span>`; };
const pp = x => (x*100).toFixed(1).replace('.',',')+' p.p.';
async function renderAnalise(){
  const v = $('#view-analise');
  v.innerHTML = '<div class="card empty">Juntando os dois meses…</div>';
  let A, B;
  try{ A = await dadosMes(S.mes); B = await dadosMes(mesAnt(S.mes)); }catch(e){ v.innerHTML = `<div class="card empty">Não consegui carregar o mês anterior: ${esc(e.message||e)}</div>`; return; }
  if(S.view!=='analise') return;
  const hoje = hojeISO(), nA = diasDoMes(S.mes), mB = mesAnt(S.mes), nB = diasDoMes(mB);
  const ateA = S.mes < hoje.slice(0,7) ? nA : S.mes > hoje.slice(0,7) ? 0 : +hoje.slice(8);
  const k = resumoMes(A, ateA).ultFech || ateA;              // mesma régua: os dias já fechados do mês aberto
  const rA = resumoMes(A, k), rB = resumoMes(B, Math.min(k, nB)), rBf = resumoMes(B, nB), rAt = resumoMes(A, ateA);
  const temB = rBf.diasFech > 0;
  const nA_ = nomeMes(S.mes), nB_ = nomeMes(mB);
  const ritA = (()=>{ const esp = linhasFat().reduce((a,l)=> a + l.esp, 0); return esp ? rAt.fat/esp : null; })();
  const pctB = rBf.meta ? rBf.fat / rBf.meta : null;
  // por motivo: dias parados por dia, para comparar mês aberto e mês fechado
  const parc = (r, q) => r.lanDias ? q / r.lanDias : 0;   // parcela dos conjuntos lançados
  const mots = [...new Set([...Object.keys(rA.porMot), ...Object.keys(rB.porMot)])].map(nm=>{ const a = rA.porMot[nm], b = rB.porMot[nm];
    return { nm, g:(a||b).g, a:a ? parc(rA, a.dias) : 0, b:b ? parc(rB, b.dias) : 0, vbf:(rBf.porMot[nm]||{}).valor || 0 }; }).sort((x,y)=> (y.a+y.b) - (x.a+x.b));
  const N = S.veic.length, custoDia = r => r.lanDias ? r.custo / r.lanDias * N : 0;   // por dia, como se a frota toda tivesse sido lançada
  const grids = Object.keys(S.grids).map(g=>{ const a = rA.porGrid[g] || {}, b = rB.porGrid[g] || {}, bf = rBf.porGrid[g] || {};
    return { g, dA:a.lanc ? a.disp/a.lanc : null, dB:b.lanc ? b.disp/b.lanc : null, mB:bf.meta ? bf.fat/bf.meta : null }; });
  // reincidentes: os dois meses somados
  const rein = S.veic.map(x=>{ const a = rAt.porPlaca.get(x.placa) || {}, b = rBf.porPlaca.get(x.placa) || {}; const mot = {};
    [a.mot||{}, b.mot||{}].forEach(o=> Object.entries(o).forEach(([kk,q])=> mot[kk] = (mot[kk]||0)+q));
    return { x, iA:a.ind||0, iB:b.ind||0, ep:(a.ep||0)+(b.ep||0), valor:(a.valor||0)+(b.valor||0), mot:Object.entries(mot).sort((p,q)=> q[1]-p[1])[0] }; })
    .filter(r=> r.iA + r.iB > 0).sort((p,q)=> q.valor - p.valor).slice(0, 15);
  // produtividade: faturado por dia disponível, no mês com mais dias (o fechado, enquanto o aberto tem menos de 10)
  const rP = rAt.diasFech >= 10 || !temB ? rAt : rBf, mP = rP===rAt ? nA_ : nB_;
  const prod = S.veic.map(x=>({ x, p:rP.porPlaca.get(x.placa) })).filter(o=> o.p && o.p.disp >= 5).map(o=>({ ...o, rd:o.p.fat/o.p.disp }));
  const mediaRd = prod.length ? prod.reduce((a,o)=> a + o.p.fat, 0) / prod.reduce((a,o)=> a + o.p.disp, 0) : 0;
  const baixos = prod.slice().sort((a,b)=> a.rd - b.rd).slice(0, 10);
  // faturamento por dia (só quando a planilha traz a data de emissão: novembro em diante)
  const fd = A.fatDia || {}, temDia = Object.keys(fd).length > 0, metaDia = rA.meta / nA;
  const maxD = Math.max(metaDia, ...Object.values(fd), 1);
  v.innerHTML = `<div class="head"><div><span class="eyebrow">Análise · ${esc(nA_)} × ${esc(nB_)}</span><h2>O que mudou de um mês para o outro</h2>
      <p>Na mesma régua: de 1º a ${k} de ${esc(nA_)} contra de 1º a ${Math.min(k,nB)} de ${esc(nB_)}, e ${esc(nB_)} inteiro ao lado. As porcentagens são sobre os conjuntos lançados${rA.lanMedio < N - 0.5 ? `: em ${esc(nA_)} foram lançados, em média, <b>${Math.round(rA.lanMedio)} de ${N}</b> conjuntos por dia (${esc(nB_)}: ${Math.round(rB.lanMedio)})` : ''}.</p></div>
      <div class="acts"><button class="btn pri" type="button" id="an-rel" title="Slides do mês contra o anterior, prontos para projetar ou salvar em PDF e levar à diretoria">📊 Apresentação do mês (PDF)</button><select id="an-mes" class="btn" aria-label="Mês">${(S.meses||[S.mes]).map(m=>`<option value="${m}" ${m===S.mes?'selected':''}>${new Date(m+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</option>`).join('')}</select></div></div>
    ${!temB?`<div class="card empty">Ainda não há ${esc(nB_)} no sistema para comparar.</div>`:''}
    <div class="kpis">
      <div class="card kpi"><small>Disponibilidade (dos lançados)</small><b>${fP(rA.disp)}</b><div class="sub">${esc(nB_)} nos mesmos dias: ${fP(rB.disp)} ${seta(rA.disp, rB.disp, false, pp)}<br>${esc(nB_)} inteiro: ${fP(rBf.disp)}</div></div>
      <div class="card kpi"><small>Parados (dos lançados)</small><b>${fP(parc(rA, rA.ind))}</b><div class="sub">${esc(nB_)} nos mesmos dias: ${fP(parc(rB, rB.ind))} ${seta(parc(rA, rA.ind), parc(rB, rB.ind), true, pp)}<br>${esc(nB_)} inteiro: ${fP(parc(rBf, rBf.ind))}</div></div>
      <div class="card kpi"><small>Custo da parada por dia</small><b>${fRk(custoDia(rA))}</b><div class="sub">${esc(nB_)} nos mesmos dias: ${fRk(custoDia(rB))} ${seta(custoDia(rA), custoDia(rB), true, fRk)}<br>${esc(nB_)} inteiro: ${fRk(rBf.custo)} no mês</div></div>
      <div class="card kpi"><small>Faturamento</small><b>${fP(ritA)}</b><div class="sub">ritmo de ${esc(nA_)} até agora (${fRk(rAt.fat)})<br>${esc(nB_)} fechou em ${fP(pctB)} da meta (${fRk(rBf.fat)})</div></div>
    </div>
    <div class="pn-grade">
      <section class="card pn-card"><div class="pn-h"><h3>Por que os conjuntos pararam</h3><span class="sub">% dos conjuntos lançados parados em cada motivo</span></div>
        <div class="tbl-wrap"><table class="tb an-tb"><thead><tr><th>Motivo</th><th class="n">${esc(nA_)}</th><th class="n">${esc(nB_)}*</th><th>Variação</th><th class="n" title="${esc(nB_)} inteiro">R$ em ${esc(nB_)}</th></tr></thead><tbody>
        ${mots.map(o=>`<tr style="cursor:default"><td><span class="tl-ico mini k-${o.g}" style="vertical-align:-5px">${ICO[o.g]}</span> ${esc(o.nm)}</td><td class="n">${fP(o.a)}</td><td class="n">${fP(o.b)}</td><td>${seta(o.a, o.b, true, pp)}</td><td class="n">${fRk(o.vbf)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sem paradas.</td></tr>'}
        </tbody></table></div><p class="sub" style="margin:0">* ${esc(nB_)} nos mesmos dias (1º a ${Math.min(k,nB)}). Vermelho = piorou.</p></section>
      <section class="card pn-card"><div class="pn-h"><h3>Grid a grid</h3><span class="sub">disponibilidade nos mesmos dias e como ${esc(nB_)} fechou</span></div>
        <div class="tbl-wrap"><table class="tb an-tb"><thead><tr><th>Grid</th><th class="n">${esc(nA_)}</th><th class="n">${esc(nB_)}*</th><th>Variação</th><th class="n">${esc(nB_)}: % da meta</th></tr></thead><tbody>
        ${grids.map(o=>`<tr data-grid="${esc(o.g)}" title="Abrir ${esc(S.grids[o.g].nome)} no Faturamento × meta"><td><b>${esc(S.grids[o.g].nome)}</b></td><td class="n">${fP(o.dA)}</td><td class="n">${fP(o.dB)}</td><td>${seta(o.dA, o.dB, false, pp)}</td><td class="n">${fP(o.mB)}</td></tr>`).join('')}
        </tbody></table></div></section>
      <section class="card pn-card pn-largo"><div class="pn-h"><h3><span class="tl-ico mini k-manut">${ICO.manut}</span> Os que mais param nos dois meses</h3><span class="sub">ordenados pelo custo da parada somado · clique para abrir o conjunto</span></div>
        <div class="tbl-wrap"><table class="tb"><thead><tr><th>Placa</th><th>Motorista</th><th>Grid</th><th class="n" title="Dias parados em ${esc(nB_)}">Parado ${esc(nB_.slice(0,3))}.</th><th class="n" title="Dias parados em ${esc(nA_)}">Parado ${esc(nA_.slice(0,3))}.</th><th class="n" title="Quantas vezes entrou em manutenção (trechos separados)">Manutenções</th><th>Motivo principal</th><th class="n">Custo somado</th></tr></thead><tbody>
        ${rein.map(r=>`<tr data-ficha="${esc(r.x.placa)}"><td class="mono"><b>${esc(r.x.placa)}</b></td><td class="an-mot" title="${esc(r.x.motorista||'')}">${esc(r.x.motorista||'–')}</td><td>${esc((S.grids[r.x.grid]||{}).nome||'')}</td><td class="n">${r.iB||''}</td><td class="n">${r.iA||''}</td><td class="n">${r.ep||''}</td><td class="sub">${r.mot?esc(r.mot[1]+' dias de '+r.mot[0].toLowerCase()):''}</td><td class="n"><b>${fRk(r.valor)}</b></td></tr>`).join('') || '<tr><td colspan="8" class="muted">Ninguém parado.</td></tr>'}
        </tbody></table></div></section>
      <section class="card pn-card pn-largo"><div class="pn-h"><h3><span class="tl-ico mini k-rodando">${ICO.rodando}</span> Rodou, mas faturou pouco</h3><span class="sub">${esc(mP)}: faturado por dia disponível · média da frota ${fR(mediaRd)} por dia</span></div>
        <p class="sub" style="margin:0">Parar muito é problema de manutenção ou motorista. Rodar e faturar pouco é problema de programação, cota ou rota: são conversas diferentes. Aqui só entra quem ficou disponível 5 dias ou mais.</p>
        <div class="pn-top">${baixos.map(o=>`<button type="button" class="pn-tl" data-ficha="${esc(o.x.placa)}"><span class="pn-tn"><b class="mono">${esc(o.x.placa)}</b><span class="sub">${o.p.disp} dias disponível · ${fRk(o.p.fat)} faturado · ${esc((S.grids[o.x.grid]||{}).nome||'')}</span></span>
          <span class="pn-tb"><i style="width:${mediaRd?Math.min(100, o.rd/mediaRd*100):0}%;background:var(--g-rodando)"></i></span><b class="pn-tv" style="color:var(--ink)">${fR(o.rd)}/dia</b></button>`).join('') || '<div class="empty">Poucos dias para medir ainda.</div>'}</div></section>
      ${temDia?`<section class="card pn-card pn-largo"><div class="pn-h"><h3><span class="tl-ico mini k-disp">${ICO.dinheiro}</span> Faturamento por dia em ${esc(nA_)}</h3><span class="sub">pela data de emissão do CT-e · tracejado = meta do dia (${fRk(metaDia)})</span></div>
        <div class="an-dias" style="--n:${nA}">${Array.from({length:nA},(_,i)=>{ const d = diaDoMes(S.mes,i+1), val = fd[d] || 0;
          return `<div class="an-dia ${d>hoje?'fut':''}" title="${esc(fDia(d))}: ${fR(val)}${metaDia?' · '+fP(val/metaDia)+' da meta do dia':''}"><i style="height:${val/maxD*100}%;background:${val>=metaDia?'var(--green)':'var(--g-rodando)'}"></i></div>`; }).join('')}
          <span class="an-meta" style="bottom:${metaDia/maxD*100}%"></span></div>
        <div class="pn-dias" style="grid-template-columns:repeat(${nA},1fr);margin-left:0">${Array.from({length:nA},(_,i)=>`<span>${(i+1)===1||(i+1)%5===0?i+1:''}</span>`).join('')}</div>
        <p class="sub" style="margin:0">${esc(nB_)} não entra aqui: a planilha dele veio sem a data de emissão ("########").</p></section>`:''}
    </div>`;
  $('#an-mes', v).addEventListener('change', e=> trocarMes(e.target.value));
  $('#an-rel', v).addEventListener('click', relatorioMes);
  $$('[data-ficha]', v).forEach(b=> b.addEventListener('click', ()=> abrirFicha(b.dataset.ficha)));
  $$('[data-grid]', v).forEach(b=> b.addEventListener('click', ()=>{ S.fatF.grid = b.dataset.grid; S.fatF.sit = ''; irPara('faturamento'); }));
}

/* ---------- APRESENTAÇÃO DO MÊS PARA A DIRETORIA (pedido do Luiz, 30/11; 3ª versão no mesmo dia) ----------
   O gerente de frota apresenta a operação: slides 16:9, cada um com a conclusão no título.
   Capa → o mês numa página (o que foi bem / o que pede atenção) → por que o faturamento mudou (dias × volume × ticket)
   → faturamento acumulado → disponibilidade → grids → paradas → plano (cobrança, ações, pedidos) → anexo.
   Números das mesmas contas do Painel e da Análise; o texto é do gestor (frt_relatorio_mes), com rascunho automático. */
// parada planejada (escala, lei, calendário) × evitável (falha, falta de gente, segurança)
const PARADA_PLANEJADA = ['I|FOLGA','I|FERIAS','I|MNT|PREV','I|SSMA|TREIN','I|AFERICOES'];
const ehPlanejada = nome => PARADA_PLANEJADA.some(c=> (S.status[c]||{}).nome===nome);
const mesProx = m => { const [y,mm] = m.split('-').map(Number), d = new Date(y, mm, 1); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); };
// CT-e do mês (contagem e valor), sempre do banco: volume e ticket médio
async function ctesMes(mes){
  const rows = await buscarTudo(()=> sb.from('frt_faturamento').select('id,placa,valor').eq('competencia', diaDoMes(mes,1)).order('id'));
  const gr = {}, R = { n:0, v:0, gr };
  const grDe = {}; (S.veicTodos||S.veic).forEach(x=> grDe[x.placa] = x.grid);
  rows.filter(r=> !S.soPlacas || S.soPlacas.has(r.placa)).forEach(r=>{ const v = Number(r.valor||0), g = grDe[r.placa] || '_fora'; R.n++; R.v += v; const o = gr[g] || (gr[g] = { n:0, v:0 }); o.n++; o.v += v; });
  return R;
}
// disponibilidade dia a dia e como a frota passou o mês (dias de conjunto por grupo)
function frotaDia(D, ate){
  const n = diasDoMes(D.mes), V = D.veic || S.veic, N = V.length, dias = [], uso = { rodando:0, parado:0, manut:0, motorista:0, ssma:0 }; let semCota = 0;
  for(let d=1; d<=Math.min(ate, n); d++){ const s = diaDoMes(D.mes,d); let lan = 0, dp = 0;
    V.forEach(x=>{ const r = D.dias.get(x.placa+'|'+s), t = r && r.status ? S.status[r.status] : null; if(!t) return; lan++; if(t.disponivel) dp++;
      const g = GRUPO_DE[t.grupo]; if(uso[g]!=null) uso[g]++; if(t.codigo==='D|SCOTA') semCota++; });
    dias.push(N && lan > N/2 ? dp/lan : null); }
  const tot = Object.values(uso).reduce((a,b)=> a+b, 0);
  return { dias, uso, tot, semCota };
}
// gráfico de linhas em SVG (escala própria, rótulos dentro)
function svgLinhas(series, n, ymin, ymax, yfmt, marcas){
  const W = 640, H = 250, L = 46, Rr = 14, T = 12, B = 26, x = d => L + (d-.5)/n*(W-L-Rr), y = v => T + (1-(v-ymin)/(ymax-ymin))*(H-T-B);
  const grade = [0,.25,.5,.75,1].map(k=>{ const v = ymin + k*(ymax-ymin); return `<line x1="${L}" x2="${W-Rr}" y1="${y(v)}" y2="${y(v)}" stroke="#e8e2da"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="#5a5048">${yfmt(v)}</text>`; }).join('');
  const eixo = Array.from({length:n},(_,i)=> i+1).filter(d=> d===1 || d%5===0).map(d=>`<text x="${x(d)}" y="${H-8}" text-anchor="middle" font-size="11" fill="#5a5048">${d}</text>`).join('');
  const linhas = series.map(s=>{ let p = '', ab = false; s.pts.forEach((v,i)=>{ if(v==null){ ab = false; return; } p += (ab?' L':' M')+x(i+1).toFixed(1)+' '+y(v).toFixed(1); ab = true; });
    const ult = s.pts.map((v,i)=> v==null?null:i).filter(i=> i!=null).pop();
    return `<path d="${p}" fill="none" stroke="${s.cor}" stroke-width="${s.w||2.6}" ${s.tr?`stroke-dasharray="${s.tr}"`:''} stroke-linejoin="round"/>${s.rot && ult!=null?`<text x="${Math.min(x(ult+1)+4, W-Rr)}" y="${y(s.pts[ult])+(s.dy||-6)}" font-size="12" font-weight="700" fill="${s.cor}" text-anchor="${x(ult+1)>W-120?'end':'start'}">${s.rot}</text>`:''}`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="sl-svg" role="img">${grade}${eixo}${marcas||''}${linhas}</svg>`;
}
async function relatorioMes(){
  window.FR_uso && window.FR_uso('relatorio', 'abriu', { mes:S.mes });
  toast('Montando a apresentação…');
  let A, B, cA, cB, reg0, regAnt;
  try{
    [A, B, cA, cB] = await Promise.all([dadosMes(S.mes), dadosMes(mesAnt(S.mes)), ctesMes(S.mes), ctesMes(mesAnt(S.mes))]);
    const rr = await sb.from('frt_relatorio_mes').select('*').in('competencia', [diaDoMes(S.mes,1), diaDoMes(mesAnt(S.mes),1)]);
    (rr.data||[]).forEach(r=>{ if(r.competencia===diaDoMes(S.mes,1)) reg0 = r; else regAnt = r; });
  }catch(e){ toast('Não consegui juntar os dois meses: '+(e.message||e)); return; }
  const hoje = hojeISO(), nA = diasDoMes(S.mes), mB = mesAnt(S.mes), nB = diasDoMes(mB);
  const ateA = S.mes < hoje.slice(0,7) ? nA : S.mes > hoje.slice(0,7) ? 0 : +hoje.slice(8);
  const ref = refDia(), fechado = ref >= nA;
  const rA = resumoMes(A, ateA), rB = resumoMes(B, nB), rP = resumoMes(A, ref), temB = rB.diasFech > 0 && cB.n > 0;
  const fA = frotaDia(A, ateA), fB = frotaDia(B, nB);
  const nA_ = nomeMes(S.mes), nB_ = nomeMes(mB), nC_ = nomeMes(mesProx(S.mes)), ano = S.mes.slice(0,4), N = S.veic.length;
  const Mai = s => s.charAt(0).toUpperCase()+s.slice(1);
  const pct1 = x => x==null||!isFinite(x) ? '–' : (x*100).toFixed(1).replace('.',',')+'%';
  const vr = x => (x>=0?'+':'−')+Math.abs(x*100).toFixed(0)+'%';
  const ppx = x => (x>=0?'+':'−')+Math.abs(x*100).toFixed(1).replace('.',',')+' p.p.';
  const num1 = x => x.toFixed(1).replace('.',',');
  const dRef = dm(diaDoMes(S.mes, Math.max(1, ref)));
  // faturamento, volume e ticket
  const ls = linhasFat(), metaA = ls.reduce((a,l)=> a + l.meta, 0), espA = ls.reduce((a,l)=> a + l.esp, 0), fatFrota = ls.reduce((a,l)=> a + l.fat, 0);
  const fatA = cA.v, fatB = cB.v, dA = Math.max(1, ref), dB = nB;
  const volA = cA.n/dA, volB = cB.n/dB, tkA = cA.n ? cA.v/cA.n : 0, tkB = cB.n ? cB.v/cB.n : 0;
  const prev = !fechado && ref ? fatA / ref * nA : null, pctMeta = fechado ? fatFrota/metaA : (prev!=null ? prev/metaA : null);
  const fatBfrota = [...rB.porPlaca.values()].reduce((a,p)=> a + (p.fat||0), 0), pctB = rB.meta ? fatBfrota/rB.meta : null;
  // ponte outubro → novembro: dias faturados, volume por dia, ticket médio (soma exata)
  const efDias = (dA-dB)*volB*tkB, efVol = dA*(volA-volB)*tkB, efTk = dA*volA*(tkA-tkB);
  const fd = A.fatDia || {}, emis = Object.keys(fd).sort(), ultEmi = emis[emis.length-1] || null;
  const pl = S.planilha, faltaCte = S.mes===hoje.slice(0,7) && pl && S.fatImportado && pl.cte > S.fatLinhas ? pl.cte - S.fatLinhas : 0;
  const incompleto = faltaCte || (ultEmi && ref && ultEmi < diaDoMes(S.mes, Math.max(1, ref-1)));
  // paradas
  const parc = (r, q) => r.lanDias ? q / r.lanDias : 0;
  const mots = [...new Set([...Object.keys(rA.porMot), ...Object.keys(rB.porMot)])].map(nm=>{ const a = rA.porMot[nm] || { dias:0, valor:0 }, b = rB.porMot[nm] || { dias:0, valor:0 };
    return { nm, g:(rA.porMot[nm]||rB.porMot[nm]).g, plan:ehPlanejada(nm), dA:a.dias, dB:b.dias, vA:a.valor, pA:parc(rA, a.dias), pB:parc(rB, b.dias) }; }).filter(o=> o.dA || o.dB).sort((x,y)=> y.pA - x.pA);
  const semCotaA = fA.tot ? fA.semCota/fA.tot : 0, semCotaB = fB.tot ? fB.semCota/fB.tot : 0;
  // grids
  const grids = Object.keys(S.grids).map(g=>{ const a = cA.gr[g] || { n:0, v:0 }, b = cB.gr[g] || { n:0, v:0 }, l = ls.filter(x=> x.x.grid===g), ra = rA.porGrid[g] || {}, rb = rB.porGrid[g] || {};
    const meta = l.reduce((t,x)=> t + x.meta, 0), fr = l.reduce((t,x)=> t + x.fat, 0);
    return { g, nome:S.grids[g].nome, conj:l.length, nA:a.n, vA:a.v, nB:b.n, vB:b.v, volA:a.n/dA, volB:b.n/dB, tkA:a.n?a.v/a.n:0, tkB:b.n?b.v/b.n:0,
      pMeta: meta ? (fechado ? fr/meta : fr/ref*nA/meta) : null, dispA:ra.lanc ? ra.disp/ra.lanc : null, dispB:rb.lanc ? rb.disp/rb.lanc : null }; });
  // o que foi bem / o que pede atenção (rascunho; o gestor edita)
  const bem = [], aten = [];
  if(temB){
    const dd = rA.disp - rB.disp, dl = rA.lanMedio - rB.lanMedio;
    if(dd >= .005) bem.push([dd*10, `Disponibilidade subiu para ${pct1(rA.disp)} (${ppx(dd)} sobre ${nB_}).`]);
    else if(dd > -.005) bem.push([.5 + Math.max(0, dl)/10, `Disponibilidade estável em ${pct1(rA.disp)}${dl >= 1 ? `, com mais conjuntos na operação (${Math.round(rA.lanMedio)} por dia, eram ${Math.round(rB.lanMedio)})` : ''}.`]);
    else aten.push([-dd*10, `Disponibilidade caiu para ${pct1(rA.disp)} (${ppx(dd)}).`]);
    const dv = volB ? volA/volB - 1 : 0;
    if(dv >= .02) bem.push([dv*10, `Mais volume: ${num1(volA)} CT-e por dia, contra ${num1(volB)} em ${nB_} (${vr(dv)}).`]);
    else if(dv > -.02) bem.push([.4, `Volume mantido: ${num1(volA)} CT-e por dia (${nB_}: ${num1(volB)}).`]);
    else aten.push([-dv*10, `Volume menor: ${num1(volA)} CT-e por dia, contra ${num1(volB)} (${vr(dv)}).`]);
    const dt = tkB ? tkA/tkB - 1 : 0;
    if(dt <= -.03) aten.push([-dt*10, `Ticket médio caiu ${vr(dt).slice(1)}: ${fRk(tkA)} por CT-e, eram ${fRk(tkB)}. É rota, cliente e tarifa, não disponibilidade da frota.`]);
    else if(dt >= .03) bem.push([dt*10, `Ticket médio subiu ${vr(dt).slice(1)}: ${fRk(tkA)} por CT-e, eram ${fRk(tkB)}.`]);
    mots.forEach(o=>{ if(o.pB < .003 && o.pA < .003) return; const rel = o.pB ? o.pA/o.pB - 1 : 1;
      if(rel <= -.2 && o.pB >= .003) bem.push([-rel*2, o.dA ? `${o.nm} caiu ${vr(rel).slice(1)}: ${fN(o.dA)} dias de conjunto parado, eram ${fN(o.dB)}.` : `${o.nm} zerou: nenhum dia parado, eram ${fN(o.dB)}.`]);
      else if(rel >= .2 && o.pA >= .008) aten.push([rel*2*(o.plan?.6:1), `${o.nm} subiu ${vr(rel).slice(1)}: ${fN(o.dA)} dias de conjunto parado, eram ${fN(o.dB)}${o.plan?' (parada planejada)':''}.`]); });
    if(semCotaB && semCotaA/semCotaB - 1 >= .2 && semCotaA >= .02) aten.push([(semCotaA/semCotaB-1)*1.5, `Conjuntos parados sem cota subiram ${vr(semCotaA/semCotaB-1).slice(1)}: caminhão disponível e sem carga (programação e demanda).`]);
    grids.forEach(o=>{ if(!o.volB) return; const r = o.volA/o.volB - 1;
      if(r >= .05) bem.push([r*4, `${o.nome} aumentou o volume: ${num1(o.volA)} CT-e por dia (${vr(r)}).`]);
      else if(r <= -.1) aten.push([-r*4, `${o.nome} perdeu volume: ${num1(o.volA)} CT-e por dia, eram ${num1(o.volB)} (${vr(r)}).`]); });
  }
  const top = l => l.sort((a,b)=> b[0]-a[0]).slice(0,4).map(x=> x[1]).join('\n');
  // manchete: o que mais explica a mudança do faturamento
  const maior = [['dias', efDias], ['volume', efVol], ['ticket', efTk]].sort((a,b)=> Math.abs(b[1]) - Math.abs(a[1]))[0];
  const manchete = !temB ? `${Mai(nA_)}: ${fRk(fatA)} faturados com ${pct1(rA.disp)} de disponibilidade`
    : maior[0]==='ticket' && Math.abs(volA/volB-1) < .05 ? `A frota manteve o volume e a disponibilidade; o faturamento ${fatA<fatB?'caiu':'subiu'} pelo ticket médio`
    : maior[0]==='volume' ? `O faturamento ${efVol<0?'caiu':'subiu'} pelo volume: ${num1(volA)} CT-e por dia, eram ${num1(volB)}`
    : `A maior parte da diferença do faturamento veio dos dias faturados (${dA} contra ${dB})`;
  const rascunho = [manchete,
    fechado ? `Fechamos ${nA_} com ${fR(fatA)}, ${fP(pctMeta)} da meta${temB?` (${nB_}: ${fRk(fatB)})`:''}.` : `Até ${dRef}, faturamos ${fR(fatA)}; no ritmo, ${nA_} fecha perto de ${fRk(prev)} (${fP(pctMeta)} da meta).`,
    temB ? `Por CT-e, o ticket médio foi ${fRk(tkA)} (${nB_}: ${fRk(tkB)}); o volume foi ${num1(volA)} CT-e por dia (${nB_}: ${num1(volB)}).` : ''].filter(Boolean).join('\n');
  // estado do que o gestor escreve
  const vazio = n => Array.from({length:n}, ()=>({ o:'', quem:'', prazo:'', ganho:'' }));
  const E = { leitura: reg0 && reg0.leitura || rascunho, bem: reg0 && reg0.bem || top(bem), atencao: reg0 && reg0.atencao || top(aten),
    acoes:(reg0 && reg0.acoes || []).concat(vazio(5)).slice(0,5), pedidos:(reg0 && reg0.pedidos || []).concat(['','','']).slice(0,3), revisado:reg0 && reg0.revisado_em ? reg0 : null };
  E.cobranca = (regAnt && regAnt.acoes || []).filter(a=> (a.o||'').trim()).map((a,i)=>{ const c = (reg0 && reg0.cobranca || [])[i] || {}; return { ...a, status:c.status||'', nota:c.nota||'' }; });
  const SIT = { feito:['Feito','bom'], andamento:['Em andamento','meio'], nao:['Não feito','ruim'] };
  const gestor = ehAdmin(), linhas = t => (t||'').split(/\n+/).map(s=> s.trim()).filter(Boolean);
  const quem = (S.membro && S.membro.nome) || 'Gestão de frota';
  const rodape = (i, tot) => `<footer class="sl-rod"><span>Torre de Controle - Transpanorama · Operação de frota · ${esc(Mai(nA_))} ${ano}</span><span>${i} / ${tot}</span></footer>`;
  const pintar = ()=>{
    const L = linhas(E.leitura), tit = L[0] || manchete, corpo = L.slice(1);
    const acoes = E.acoes.filter(a=> (a.o||'').trim()), pedidos = E.pedidos.filter(p=> (p||'').trim());
    const slides = [];
    // 1. capa
    slides.push(`<section class="sl sl-capa"><div class="sl-capa-top"><img src="logo-transpanorama.png" alt="Transpanorama"><span>Torre de Controle - Transpanorama</span></div>
      <div class="sl-capa-meio"><small>Reunião de resultado · gestão de frota</small><h1>Operação de frota<br><b>${esc(Mai(nA_))} de ${ano}</b></h1><p>Resultado do mês${temB?` comparado a ${esc(nB_)}`:''} e plano para ${esc(nC_)}</p></div>
      <div class="sl-capa-pe"><div><b>${esc(quem)}</b><span>Gestão de frota</span></div><div class="sl-selo ${fechado?'ok':'parc'}">${fechado?'Mês fechado':`Parcial: faturamento até ${esc(dRef)}`}</div></div></section>`);
    // 2. o mês numa página
    const kp = (rot, val, sub, cls) => `<div class="sl-k ${cls||''}"><small>${rot}</small><b>${val}</b><span>${sub}</span></div>`;
    const sd = (a,b,menor,fmt) => { if(!temB || a==null || b==null) return ''; const d = a-b, rel = Math.abs(d) < (fmt==='pp' ? .005 : .02*Math.abs(b||1));
      const bom = rel ? null : menor ? d<0 : d>0; return `<em class="${bom==null?'':bom?'bom':'ruim'}">${rel?'estável':(d>0?'▲ ':'▼ ')+(fmt==='pp'?ppx(d).slice(1):vr(b?a/b-1:0).slice(1))} · ${esc(nB_)}: ${fmt==='pp'?pct1(b):fmt==='r'?fRk(b):num1(b)}</em>`; };
    slides.push(`<section class="sl"><h2>${esc(tit)}</h2>
      ${incompleto?`<div class="sl-faixa">⚠️ Faturamento incompleto: ${faltaCte?`a planilha tem ${fN(faltaCte)} CT-e a mais do que a Torre`:`o último CT-e importado é de ${esc(dm(ultEmi))}`}. Importe o relatório de CT-e antes de apresentar.</div>`:''}
      <div class="sl-kpis">
        ${kp('Disponibilidade da frota', pct1(rA.disp), sd(rA.disp, rB.disp, false, 'pp'))}
        ${kp('CT-e por dia (volume)', num1(volA), sd(volA, volB, false, 'n'))}
        ${kp('Ticket médio por CT-e', fRk(tkA), sd(tkA, tkB, false, 'r'))}
        ${kp(fechado?'Faturado no mês':'Faturado até '+esc(dRef), fRk(fatA), fechado?`<em>${fP(pctMeta)} da meta${temB?` · ${esc(nB_)}: ${fRk(fatB)}`:''}</em>`:`<em>previsão ${fRk(prev)} · ${fP(pctMeta)} da meta</em>`)}
      </div>
      <div class="sl-2col"><div class="sl-bem"><h3>✅ O que foi bem</h3>${linhas(E.bem).length?`<ul>${linhas(E.bem).map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:'<p class="sl-vazio">Escreva o que a operação fez bem.</p>'}</div>
        <div class="sl-aten"><h3>⚠️ O que pede atenção</h3>${linhas(E.atencao).length?`<ul>${linhas(E.atencao).map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:'<p class="sl-vazio">Nada a destacar.</p>'}</div></div>
      ${corpo.length?`<div class="sl-msg">${corpo.map(p=>`<p>${esc(p)}</p>`).join('')}</div>`:''}</section>`);
    // 3. por que o faturamento mudou
    if(temB){ const passos = [[Mai(nB_), fatB, 'base', 'faturado'], ['Dias faturados', efDias, 'ef', `${dA} contra ${dB}`], ['Volume', efVol, 'ef', 'CT-e por dia'], ['Ticket médio', efTk, 'ef', 'R$ por CT-e'], [Mai(nA_), fatA, 'base', fechado?'faturado':'até '+dRef]];
      const mx = Math.max(fatA, fatB) * 1.05, W = 640, H = 250, bw = 84, gap = (W - 40 - bw*5)/4, y = v => 16 + (1 - v/mx)*(H-56);
      let acc = 0; const barras = passos.map((p,i)=>{ const x0 = 20 + i*(bw+gap); let y1, y2, cor;
        if(p[2]==='base'){ y1 = y(p[1]); y2 = y(0); cor = '#530115'; acc = p[1]; } else { const a = acc, b = acc + p[1]; y1 = y(Math.max(a,b)); y2 = y(Math.min(a,b)); cor = p[1] >= 0 ? '#2e7d4f' : '#b3261e'; acc = b; }
        return `<rect x="${x0}" y="${y1}" width="${bw}" height="${Math.max(2, y2-y1)}" fill="${cor}" rx="3"/><text x="${x0+bw/2}" y="${y1-6}" text-anchor="middle" font-size="14" font-weight="700" fill="${p[2]==='base'?'#1d1d1f':cor}">${p[2]==='base'?fRk(p[1]):(p[1]>=0?'+':'−')+fRk(Math.abs(p[1])).replace('R$ ','R$ ')}</text><text x="${x0+bw/2}" y="${H-22}" text-anchor="middle" font-size="13" font-weight="700" fill="#1d1d1f">${esc(p[0])}</text><text x="${x0+bw/2}" y="${H-7}" text-anchor="middle" font-size="11.5" fill="#5a5048">${esc(p[3])}</text>`; }).join('');
      slides.push(`<section class="sl"><h2>${esc(maior[0]==='ticket' ? `O faturamento ${fatA<fatB?'caiu':'subiu'} pelo ticket médio, não pelo volume da frota` : maior[0]==='volume' ? `O que mais mexeu no faturamento foi o volume de CT-e` : `A diferença do faturamento veio dos dias faturados`)}</h2>
        <div class="sl-graf"><svg viewBox="0 0 ${W} ${H}" class="sl-svg" role="img" aria-label="Ponte do faturamento">${barras}</svg>
        <div class="sl-lado"><p><b>Faturamento = dias × CT-e por dia × ticket médio.</b></p>
          <p>CT-e por dia: <b>${num1(volA)}</b> (${esc(nB_)}: ${num1(volB)}) · o que a frota entrega.</p>
          <p>Ticket médio: <b>${fRk(tkA)}</b> (${esc(nB_)}: ${fRk(tkB)}) · rota, cliente e tarifa.</p>
          <p>Dias faturados: <b>${dA}</b> (${esc(nB_)}: ${dB})${fechado?'':' · o mês ainda não fechou'}.</p></div></div></section>`); }
    // 4. faturamento acumulado
    { const n = nA, metaDia = metaA/nA, acum = []; let s = 0; for(let d=1; d<=n; d++){ s += fd[diaDoMes(S.mes,d)] || 0; acum.push(d <= ref ? s : null); }
      const temDia = emis.length > 0, meta = Array.from({length:n},(_,i)=> metaDia*(i+1)), ritB = temB ? Array.from({length:n},(_,i)=> fatB/nB*(i+1)) : null;
      const prevL = !fechado && temDia ? Array.from({length:n},(_,i)=> i+1 < ref ? null : fatA/ref*(i+1)) : null;
      const ymax = Math.max(metaA, fatA, prev||0, ritB ? ritB[n-1] : 0) * 1.08;
      const ser = [{ pts:meta, cor:'#8c7d74', tr:'6 5', w:2, rot:'Meta '+fRk(metaA) }]; if(ritB) ser.push({ pts:ritB, cor:'#d9a441', tr:'2 4', w:2, rot:'Ritmo de '+nB_ });
      if(prevL) ser.push({ pts:prevL, cor:'#530115', tr:'4 4', w:2, rot:'Previsão '+fRk(prev), dy:-8 }); ser.push({ pts:acum, cor:'#530115', w:3.2, rot:fRk(fatA), dy:18 });
      slides.push(`<section class="sl"><h2>${esc(fechado ? `${Mai(nA_)} fechou em ${fRk(fatA)}, ${fP(pctMeta)} da meta` : `No ritmo atual, ${nA_} fecha perto de ${fRk(prev)} (${fP(pctMeta)} da meta)`)}</h2>
        ${temDia ? `<div class="sl-graf1">${svgLinhas(ser, n, 0, ymax, v=> v>=1e6 ? (v/1e6).toFixed(0)+' mi' : (v/1e3).toFixed(0)+' mil')}</div><p class="sl-nota">Faturamento acumulado pela data de emissão do CT-e. Tracejado cinza: meta do mês distribuída por dia${ritB?`; pontilhado dourado: o ritmo médio de ${esc(nB_)}`:''}.</p>`
          : `<p class="sl-vazio">A planilha deste mês não traz a data de emissão dos CT-e.</p>`}</section>`); }
    // 5. disponibilidade
    { const ser = []; if(temB) ser.push({ pts:fB.dias, cor:'#d9a441', w:2, rot:Mai(nB_) }); ser.push({ pts:fA.dias, cor:'#530115', w:3.2, rot:Mai(nA_) });
      const vals = [...fA.dias, ...(temB?fB.dias:[])].filter(v=> v!=null), ymin = Math.max(0, Math.floor((Math.min(...vals, rA.disp||1) - .05)*20)/20), ymax = Math.min(1, Math.ceil((Math.max(...vals) + .03)*20)/20);
      const comp = (f, rot) => { const t = f.tot || 1, seg = [['rodando','Rodando','#1456b8'],['parado','Parado com cota','#7fa8e0'],['manut','Manutenção','#b3261e'],['motorista','Motorista','#d9822b'],['ssma','SSMA','#6b3fa0']];
        return `<div class="sl-comp"><span>${rot}</span><div>${seg.map(([k,nm,c])=> f.uso[k] ? `<i style="width:${f.uso[k]/t*100}%;background:${c}" title="${nm}: ${pct1(f.uso[k]/t)}">${f.uso[k]/t >= .06 ? pct1(f.uso[k]/t).replace(',0','') : ''}</i>` : '').join('')}</div></div>`; };
      const dd = temB ? rA.disp - rB.disp : 0;
      slides.push(`<section class="sl"><h2>${esc(!temB ? `Disponibilidade de ${pct1(rA.disp)} em ${nA_}` : Math.abs(dd) < .005 ? `Disponibilidade estável em ${pct1(rA.disp)}, com ${Math.round(rA.lanMedio)} conjuntos lançados por dia` : dd > 0 ? `A disponibilidade subiu para ${pct1(rA.disp)} (${ppx(dd)})` : `A disponibilidade caiu para ${pct1(rA.disp)} (${ppx(dd)})`)}</h2>
        <div class="sl-graf1">${svgLinhas(ser, Math.max(nA, temB?nB:0), ymin, ymax, v=> Math.round(v*100)+'%')}</div>
        <div class="sl-comps">${comp(fA, Mai(nA_))}${temB?comp(fB, Mai(nB_)):''}<div class="sl-leg">${[['Rodando','#1456b8'],['Parado com cota','#7fa8e0'],['Manutenção','#b3261e'],['Motorista','#d9822b'],['SSMA','#6b3fa0']].map(([n,c])=>`<span><i style="background:${c}"></i>${n}</span>`).join('')}</div></div></section>`); }
    // 6. grids
    { const best = grids.filter(o=> o.volB).sort((a,b)=> (b.volA/b.volB) - (a.volA/a.volB)), mxV = Math.max(...grids.map(o=> Math.max(o.volA, o.volB)), 1);
      slides.push(`<section class="sl"><h2>${esc(best.length ? `${best[0].nome} foi o destaque em volume; ${best[best.length-1].nome} pede atenção` : 'Os grids no mês')}</h2>
        <table class="sl-tb"><thead><tr><th>Grid</th><th>CT-e por dia</th><th class="n">Ticket médio</th><th class="n">Faturado</th><th class="n">${fechado?'% da meta':'Previsão: % da meta'}</th><th class="n">Disponib.</th></tr></thead><tbody>
        ${grids.map(o=>`<tr><td><b>${esc(o.nome)}</b><small>${o.conj} conjuntos</small></td>
          <td><div class="sl-par"><i style="width:${o.volA/mxV*100}%"></i>${temB?`<u style="width:${o.volB/mxV*100}%"></u>`:''}</div><span>${num1(o.volA)}${temB&&o.volB?` <em class="${o.volA>=o.volB?'bom':'ruim'}">${vr(o.volA/o.volB-1)}</em>`:''}</span></td>
          <td class="n">${fRk(o.tkA)}${temB&&o.tkB?`<br><em class="${o.tkA>=o.tkB?'bom':'ruim'}">${vr(o.tkA/o.tkB-1)}</em>`:''}</td><td class="n">${fRk(o.vA)}</td>
          <td class="n"><b class="${o.pMeta!=null&&o.pMeta<.85?'ruim':''}">${fP(o.pMeta)}</b></td><td class="n">${pct1(o.dispA)}${temB?`<br><small>${esc(nB_.slice(0,3))}.: ${pct1(o.dispB)}</small>`:''}</td></tr>`).join('')}
        </tbody></table><p class="sl-nota">Barra cheia: ${esc(nA_)}; barra clara: ${esc(nB_)}. Variações contra ${esc(nB_)}.${cA.gr._fora?` ${fRk(cA.gr._fora.v)} faturados em placa fora da frota não entram nos grids.`:''}</p></section>`); }
    // 7. paradas
    { const mx = Math.max(...mots.map(o=> Math.max(o.pA, o.pB)), .01);
      const lin = o => { const rel = o.pB ? o.pA/o.pB - 1 : null, bom = rel!=null && rel <= -.1, ruim = rel!=null && rel >= .1;
        return `<div class="sl-mot"><span><i class="rl-cor" style="background:${COR_G[o.g]||'#999'}"></i>${esc(o.nm)}</span><div class="sl-par"><i style="width:${o.pA/mx*100}%;background:${COR_G[o.g]||'#999'}"></i>${temB?`<u style="width:${o.pB/mx*100}%"></u>`:''}</div><b>${fN(o.dA)} dias</b><em class="${bom?'bom':ruim?'ruim':''}">${rel==null?'novo':(Math.abs(rel)<.1?'estável':vr(rel))}</em></div>`; };
      const ev = mots.filter(o=> !o.plan), pl2 = mots.filter(o=> o.plan), melhor = mots.filter(o=> o.pB >= .003 && o.pA/o.pB - 1 <= -.2).sort((a,b)=> (a.pA/a.pB) - (b.pA/b.pB))[0], pior = mots.filter(o=> !o.plan && o.dA).sort((a,b)=> b.pA - a.pA)[0];
      slides.push(`<section class="sl"><h2>${esc([melhor?(melhor.dA?`${melhor.nm} caiu ${vr(melhor.pA/melhor.pB-1).slice(1)}`:`${melhor.nm} zerou`):'', pior?`${pior.nm.toLowerCase()} segue como a maior parada evitável`:''].filter(Boolean).join('; ') || 'Por que os conjuntos pararam')}</h2>
        <div class="sl-2col"><div><h3>Parada evitável <small>falha, falta de motorista, segurança</small></h3>${ev.map(lin).join('') || '<p class="sl-vazio">Nenhuma.</p>'}</div>
          <div><h3>Parada planejada <small>folga, férias, preventiva, aferição</small></h3>${pl2.map(lin).join('') || '<p class="sl-vazio">Nenhuma.</p>'}</div></div>
        <p class="sl-nota">Barra: % dos conjuntos lançados parados no motivo (cheia: ${esc(nA_)}; clara: ${esc(nB_)}), para os dois meses ficarem na mesma régua. A variação é dessa %.</p></section>`); }
    // 8. plano
    slides.push(`<section class="sl"><h2>Plano para ${esc(nC_)}</h2><div class="sl-plano">
      <div><h3>O que prometemos em ${esc(nB_)}</h3>${E.cobranca.length?`<ul class="sl-cb">${E.cobranca.map(c=>`<li><span class="rl-sit ${c.status?SIT[c.status][1]:''}">${c.status?SIT[c.status][0]:'sem resposta'}</span> <b>${esc(c.o)}</b>${c.nota?`<br><small>${esc(c.nota)}</small>`:''}</li>`).join('')}</ul>`:`<p class="sl-vazio">Primeiro mês com plano registrado. As ações ao lado voltam aqui em ${esc(nC_)}.</p>`}</div>
      <div><h3>O que vamos fazer</h3>${acoes.length?`<ol class="sl-ac">${acoes.map(a=>`<li><b>${esc(a.o)}</b><small>${[a.quem, a.prazo?'até '+fDia(a.prazo):'', a.ganho].filter(Boolean).map(esc).join(' · ')}</small></li>`).join('')}</ol>`:'<p class="sl-vazio">Ações ainda não escritas.</p>'}</div>
      <div class="sl-ped"><h3>O que pedimos à diretoria</h3>${pedidos.length?`<ol>${pedidos.map(p=>`<li>${esc(p)}</li>`).join('')}</ol>`:'<p class="sl-vazio">Nenhuma decisão pedida neste mês.</p>'}</div></div></section>`);
    // 9. anexo: placas
    { const prod = S.veic.map(x=>({ x, p:rA.porPlaca.get(x.placa) })).filter(o=> o.p && o.p.disp >= 5 && o.p.fat > 0 && (o.x.motorista||'').trim()).map(o=>({ ...o, rd:o.p.fat/o.p.disp }));
      const ev = S.veic.map(x=>{ const a = rA.porPlaca.get(x.placa) || {}, b = rB.porPlaca.get(x.placa) || {}; const e = Object.entries(a.mot||{}).filter(([nm])=> !ehPlanejada(nm)); const dias = e.reduce((t,v)=> t+v[1], 0);
        return { x, dias, mot:e.sort((p,q)=> q[1]-p[1])[0], rep:Object.entries(b.mot||{}).some(([nm])=> !ehPlanejada(nm)) }; }).filter(r=> r.dias).sort((a,b)=> b.dias - a.dias).slice(0, 6);
      const melhores = prod.slice().sort((a,b)=> b.rd - a.rd).slice(0, 6);
      slides.push(`<section class="sl"><h2>Anexo: os conjuntos que mais pararam e os que mais renderam</h2><div class="sl-2col">
        <div><h3>Mais dias de parada evitável</h3><table class="sl-tb sl-tb-p"><tbody>${ev.map(r=>`<tr><td class="mono"><b>${esc(r.x.placa)}</b></td><td>${esc((S.grids[r.x.grid]||{}).nome||'')}</td><td>${r.mot?esc(r.mot[0]):''}</td><td class="n"><b>${r.dias} d</b></td><td>${r.rep?'<em class="ruim">repetiu</em>':''}</td></tr>${S.just[r.x.placa]?`<tr class="sl-j"><td colspan="5">${esc(S.just[r.x.placa].texto)}</td></tr>`:''}`).join('') || '<tr><td>Nenhum.</td></tr>'}</tbody></table></div>
        <div><h3>Mais faturamento por dia disponível</h3><table class="sl-tb sl-tb-p"><tbody>${melhores.map(o=>`<tr><td class="mono"><b>${esc(o.x.placa)}</b></td><td>${esc((S.grids[o.x.grid]||{}).nome||'')}</td><td class="n">${o.p.disp} dias</td><td class="n"><b>${fRk(o.rd)}/dia</b></td></tr>`).join('') || '<tr><td>Poucos dias para medir.</td></tr>'}</tbody></table></div></div>
        <p class="sl-nota">Disponível = rodando ou parado com cota, sobre os conjuntos lançados nos dias com mais da metade da frota lançada (mesma conta do Painel). Faturamento de ${esc(nA_)}: ${S.fatImportado?`relatório de CT-e importado em ${esc(fDiaHora(S.fatImportado))}`:'planilha do mês'}${temB?`; ${esc(nB_)}: planilha do mês`:''}. Status dos conjuntos lançados pelos programadores na Torre. A Torre ainda não tem custo de manutenção, diesel nem volume em m³.</p></section>`); }
    const tot = slides.length;
    return slides.map((s,i)=> i ? s.replace(/<\/section>$/, rodape(i+1, tot)+'</section>') : s).join('');
  };
  const linA = (a,i)=> `<div class="rle-ac"><input data-a="${i}" data-k="o" placeholder="Ação ${i+1} (ex.: oficina terceira para a corretiva do Japão)" value="${esc(a.o||'')}"><input data-a="${i}" data-k="quem" placeholder="Quem" value="${esc(a.quem||'')}"><input data-a="${i}" data-k="prazo" type="date" value="${esc(a.prazo||'')}" aria-label="Prazo"><input data-a="${i}" data-k="ganho" placeholder="Ganho esperado" value="${esc(a.ganho||'')}"></div>`;
  const form = gestor ? `<details class="rl-edit" ${E.revisado?'':'open'}><summary><b>✍️ O que você vai dizer</b> <span>${E.revisado?`revisado por ${esc(E.revisado.revisado_por||'')} em ${esc(fDiaHora(E.revisado.revisado_em))}`:'o sistema escreveu um rascunho com os números: ajuste com a sua explicação, salve e marque como revisado'}</span></summary>
      <label>Mensagem principal <small>1ª linha = título do slide 2; as outras aparecem embaixo</small><textarea id="rle-leit" rows="3">${esc(E.leitura)}</textarea></label>
      <div class="rle-2"><label>✅ O que foi bem <small>uma linha por item</small><textarea id="rle-bem" rows="5">${esc(E.bem)}</textarea></label>
        <label>⚠️ O que pede atenção <small>uma linha por item</small><textarea id="rle-aten" rows="5">${esc(E.atencao)}</textarea></label></div>
      ${E.cobranca.length?`<div><b>O que prometemos em ${esc(nB_)}: o que aconteceu?</b>${E.cobranca.map((c,i)=>`<div class="rle-cb"><span>${esc(c.o)}</span><select data-c="${i}" data-k="status"><option value="">situação…</option>${Object.entries(SIT).map(([k,v])=>`<option value="${k}" ${c.status===k?'selected':''}>${v[0]}</option>`).join('')}</select><input data-c="${i}" data-k="nota" placeholder="o que aconteceu" value="${esc(c.nota||'')}"></div>`).join('')}</div>`:''}
      <div><b>O que vamos fazer em ${esc(nC_)}</b> <small>até 5, com dono e prazo; voltam no relatório de ${esc(nC_)} para a cobrança</small>${E.acoes.map(linA).join('')}</div>
      <div><b>O que pedimos à diretoria</b> <small>até 3 decisões</small>${E.pedidos.map((p,i)=>`<input data-p="${i}" placeholder="Decisão ${i+1}" value="${esc(p||'')}">`).join('')}</div>
      <div class="rle-bt"><button class="btn" type="button" id="rle-salvar">Salvar</button><button class="btn pri" type="button" id="rle-rev">Revisei: pronto para levar</button><button class="btn" type="button" id="rle-rasc">Voltar ao rascunho dos números</button></div></details>` : '';
  const box = document.createElement('div'); box.id = 'rel'; box.setAttribute('role','dialog'); box.setAttribute('aria-label','Apresentação do mês');
  box.innerHTML = `<div class="rl-barra"><b>Apresentação de ${esc(nA_)} para a diretoria</b><span class="grow"></span>
      <button class="btn pri" type="button" id="rl-pdf">Salvar em PDF / imprimir</button><button class="btn" type="button" id="rl-x">Fechar</button></div>
    <div class="rl-dica">Slides 16:9, prontos para projetar. PDF: "Salvar em PDF / imprimir" e escolha <b>Salvar como PDF</b>.</div>
    ${form}<div id="rl-folhas" class="sls">${pintar()}</div>`;
  document.body.appendChild(box); document.body.classList.add('rl-aberto'); window.scrollTo(0,0);
  const repintar = ()=>{ $('#rl-folhas', box).innerHTML = pintar(); };
  const ler = ()=>{ if(!gestor) return;
    E.leitura = $('#rle-leit', box).value; E.bem = $('#rle-bem', box).value; E.atencao = $('#rle-aten', box).value;
    $$('[data-a]', box).forEach(i=> E.acoes[+i.dataset.a][i.dataset.k] = i.value.trim());
    $$('[data-p]', box).forEach(i=> E.pedidos[+i.dataset.p] = i.value.trim());
    $$('[data-c]', box).forEach(i=> E.cobranca[+i.dataset.c][i.dataset.k] = i.value.trim()); };
  let tm; box.addEventListener('input', e=>{ if(!e.target.closest('.rl-edit')) return; clearTimeout(tm); tm = setTimeout(()=>{ ler(); repintar(); }, 400); });
  box.addEventListener('change', e=>{ if(e.target.closest('.rl-edit')){ ler(); repintar(); } });
  const salvar = async rev => { ler();
    const linha = { competencia:diaDoMes(S.mes,1), leitura:E.leitura, bem:E.bem, atencao:E.atencao, acoes:E.acoes.filter(a=> (a.o||'').trim()), pedidos:E.pedidos.filter(p=> (p||'').trim()),
      cobranca:E.cobranca.map(c=>({ o:c.o, quem:c.quem||'', prazo:c.prazo||'', status:c.status||'', nota:c.nota||'' })), atualizado_por:S.email, atualizado_em:new Date().toISOString() };
    if(rev){ linha.revisado_por = S.email; linha.revisado_em = linha.atualizado_em; }
    const { data, error } = await sb.from('frt_relatorio_mes').upsert(linha).select().maybeSingle();
    if(error){ toast('Não salvou: '+error.message); return false; }
    if(rev){ E.revisado = data || linha; const s = $('.rl-edit summary span', box); if(s) s.textContent = 'revisado agora'; $('.rl-edit', box).open = false; }
    repintar(); toast(rev ? 'Revisado. Agora é só salvar em PDF.' : 'Salvo.'); window.FR_uso && window.FR_uso('relatorio', rev?'revisou':'salvou', { mes:S.mes }); return true; };
  if(gestor){
    $('#rle-salvar', box).addEventListener('click', ()=> salvar(false));
    $('#rle-rev', box).addEventListener('click', ()=> salvar(true));
    $('#rle-rasc', box).addEventListener('click', ()=>{ if(!confirm('Trocar a mensagem, o que foi bem e o que pede atenção pelo rascunho dos números?')) return;
      $('#rle-leit', box).value = rascunho; $('#rle-bem', box).value = top(bem.slice()); $('#rle-aten', box).value = top(aten.slice()); ler(); repintar(); });
  }
  const fechar = ()=>{ box.remove(); document.body.classList.remove('rl-aberto'); };
  $('#rl-x', box).addEventListener('click', fechar);
  $('#rl-pdf', box).addEventListener('click', async ()=>{
    if(gestor && !E.revisado && !confirm('A apresentação ainda não foi marcada como revisada. Marcar como revisada e salvar em PDF?')) return;
    if(gestor && !(await salvar(true))) return;
    window.FR_uso && window.FR_uso('relatorio', 'pdf', { mes:S.mes });
    const t = document.title; document.title = `Transpanorama - Operação de frota - ${Mai(nA_)} ${ano}`; window.print(); setTimeout(()=> document.title = t, 1500); });
}
window.relatorioMes = relatorioMes;

/* ---------- PAINEL (o antigo Dashboard, em gráficos; mesmos números das outras telas) ---------- */
// cores dos grupos nos gráficos: manutenção, motorista e SSMA precisam se distinguir (nas chips os três são vermelhos)
const COR_G = { rodando:'var(--g-rodando)', parado:'var(--g-parado)', manut:'var(--g-manut)', motorista:'var(--g-motorista)', ssma:'var(--g-ssma)', vazio:'var(--g-vazio)' };
function renderPainel(){
  const v = $('#view-painel'), n = diasDoMes(S.mes), hoje = hojeISO(), g = S.pnGrid || '';
  const veic = S.veic.filter(x=> !g || x.grid===g), N = veic.length;
  const ultimo = S.mes < hoje.slice(0,7) ? n : S.mes > hoje.slice(0,7) ? 0 : +hoje.slice(8);
  const dias = Array.from({length:ultimo}, (_,i)=> diaDoMes(S.mes, i+1));
  // um dia = quantos em cada grupo e quantos disponíveis (rodando + parado com cota), a regra do Quadro
  const porDia = dias.map(d=>{ const c = { rodando:0, parado:0, manut:0, motorista:0, ssma:0, vazio:0 }; let disp = 0, lanc = 0;
    veic.forEach(x=>{ const s = stDe(x.placa, d); if(s) lanc++; else if(!x.ativo) return; c[s ? GRUPO_DE[s.grupo] : 'vazio']++; if(s && s.disponivel) disp++; });
    return { d, c, disp, lanc, fechado: N && c.vazio <= N/2 }; });
  // dia com mais da metade sem lançamento ainda está em aberto (é o caso de hoje de manhã): fica fora da linha e da média,
  // senão a disponibilidade "despenca" só porque os programadores ainda não lançaram
  // Conselho/dados (24/11): uma régua só para Painel e Análise, sobre os conjuntos LANÇADOS no dia (conjunto que entrou no
  // meio do mês ou que ainda não foi lançado não conta como indisponível)
  const pctDe = r => r.fechado && r.lanc ? r.disp / r.lanc : null;
  const comDado = porDia.filter(r=> r.fechado && r.lanc);
  const media = comDado.length ? comDado.reduce((a,r)=> a + r.disp, 0) / comDado.reduce((a,r)=> a + r.lanc, 0) : null;   // mesma conta da Análise e do relatório
  const hj = comDado[comDado.length-1], aberto = porDia.length && !porDia[porDia.length-1].fechado ? porDia[porDia.length-1] : null;
  // faturamento: as mesmas linhas da tela Faturamento × meta
  const todas = linhasFat(), fl = todas.filter(l=> !g || l.x.grid===g);
  const tot = fl.reduce((a,l)=>({ meta:a.meta+l.meta, esp:a.esp+l.esp, fat:a.fat+l.fat }), { meta:0, esp:0, fat:0 });
  const fatTot = tot.fat + (g ? 0 : S.fatFora), ritmo = tot.esp ? fatTot/tot.esp : null;
  const crit = fl.filter(l=> l.sit==='critico').length;
  const prev = refDia() ? fatTot / refDia() * n : null;   // fecha o mês no ritmo dos dias que já passaram
  const custo = custoParada(veic, n, hoje), custoTot = custo.reduce((a,c)=> a + c.valor, 0), maxC = Math.max(1, ...custo.map(c=> c.valor));
  const porGrid = Object.keys(S.grids).map(k=>{ const ls = todas.filter(l=>l.x.grid===k); const s = ls.reduce((a,l)=>({ meta:a.meta+l.meta, esp:a.esp+l.esp, fat:a.fat+l.fat }), { meta:0, esp:0, fat:0 }); return { k, n:ls.length, ...s, rit: s.esp ? s.fat/s.esp : null }; });
  const maxG = Math.max(1, ...porGrid.map(r=> Math.max(r.meta, r.fat)));
  const top = fl.filter(l=> l.gap > 0).sort((a,b)=> b.gap - a.gap).slice(0, 10), maxGap = Math.max(1, ...top.map(l=> l.gap));
  const corRit = r => r==null ? 'var(--ink-3)' : r < .5 ? 'var(--red)' : r < .85 ? 'var(--amber)' : 'var(--green)';
  const mesNome = new Date(S.mes+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  const rot = d => { const k = +d.slice(8); return k===1 || k%5===0 || d===hoje; };
  // linha da disponibilidade: SVG esticado (o traço não engorda) e os rótulos em HTML, que não distorcem
  const pts = porDia.map((r,i)=>{ const p = pctDe(r); return p==null ? null : [ (i+.5)/n*100, 100 - p*100 ]; });
  const caminho = pts.reduce((s,p,i)=> p ? s + (s && pts[i-1] ? ' L' : (s?' M':'M')) + p[0].toFixed(2)+' '+p[1].toFixed(2) : s, '');
  v.innerHTML = `<div class="head"><div><span class="eyebrow">Painel · ${esc(mesNome)}</span><h2>A frota e o faturamento num olhar</h2><p>Os mesmos números do Quadro e do Faturamento × meta, em gráfico. Clique em qualquer barra para ver quem é.</p></div>
      <div class="acts"><button class="btn" type="button" id="pn-an" title="O mês contra o anterior, nos mesmos dias">↔ Comparar com o mês anterior</button><button class="btn pri" type="button" id="pn-rel" title="Slides do mês contra o anterior, prontos para projetar ou salvar em PDF e levar à diretoria">📊 Apresentação do mês (PDF)</button><select id="pn-grid" class="btn" aria-label="Grid"><option value="">Todos os grids</option>${Object.keys(S.grids).map(k=>`<option value="${esc(k)}" ${k===g?'selected':''}>${esc(S.grids[k].nome)}</option>`).join('')}</select>
        <select id="pn-mes" class="btn" aria-label="Mês">${(S.meses||[S.mes]).map(m=>`<option value="${m}" ${m===S.mes?'selected':''}>${new Date(m+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</option>`).join('')}</select></div></div>
    <div class="kpis pn-kpis">
      <button type="button" class="card kpi pn-k" data-pn="hoje"><small>Disponíveis ${hj && hj.d===hoje ? 'hoje' : hj ? 'em '+esc(fDia(hj.d)) : ''}</small><b>${hj ? fN(hj.disp) : '–'}</b><div class="sub">de ${fN(hj ? hj.lanc : N)} lançados · ${fP(hj && hj.lanc ? hj.disp/hj.lanc : null)}${aberto ? ` · ${aberto.d===hoje?'hoje':esc(fDia(aberto.d))}: ${aberto.lanc} de ${N} lançados` : hj && hj.c.vazio ? ` · ${hj.c.vazio} sem lançamento` : ''}</div></button>
      <button type="button" class="card kpi pn-k" data-pn="quadro"><small>Disponibilidade média do mês</small><b>${fP(media)}</b><div class="sub">dos lançados, nos ${comDado.length} dias com lançamento</div></button>
      <button type="button" class="card kpi pn-k" data-pn="fat"><small>Ritmo do faturamento</small><b style="color:${corRit(ritmo)}">${fP(ritmo)}</b><div class="sub">${fRk(fatTot)} de ${fRk(tot.esp)} esperados até o dia ${refDia()}</div></button>
      <button type="button" class="card kpi pn-k" data-pn="fat" title="Estimativa: o faturado até agora dividido pelos dias que passaram, vezes os dias do mês"><small>Previsão de fechamento</small><b style="color:${corRit(prev!=null && tot.meta ? prev/tot.meta : null)}">${fRk(prev)}</b><div class="sub">${fP(prev!=null && tot.meta ? prev/tot.meta : null)} da meta de ${fRk(tot.meta)} · estimativa no ritmo atual</div></button>
      <button type="button" class="card kpi pn-k" data-pn="crit"><small>Placas críticas</small><b style="color:var(--red)">${fN(crit)}</b><div class="sub">abaixo de 50% do ritmo</div></button>
    </div>
    <div class="pn-grade">
      <section class="card pn-card pn-largo pn-custo"><div class="pn-h"><h3><span class="tl-ico mini k-manut">${ICO.dinheiro}</span> Quanto a parada custou no mês</h3><span class="sub">cada dia parado vale a meta do dia do conjunto · clique num motivo para ver os conjuntos</span></div>
        <div class="pn-ct"><b>${fRk(custoTot)}</b><span>de meta deixaram de entrar${g?' em '+esc(S.grids[g].nome):''} por conjunto parado, até ${esc(dm(hoje > diaDoMes(S.mes,n) ? diaDoMes(S.mes,n) : hoje))}.</span></div>
        <div class="pn-top">${custo.slice(0, 8).map((c,i)=>`<button type="button" class="pn-tl" data-custo="${i}">
          <span class="pn-tn"><b><span class="tl-ico mini k-${c.g}">${ICO[c.g]}</span> ${esc(c.nome)}</b><span class="sub">${fN(c.dias)} dias de conjunto parado · ${c.placas.size} conjuntos</span></span>
          <span class="pn-tb"><i style="width:${c.valor/maxC*100}%;background:${COR_G[c.g]}"></i></span><b class="pn-tv" style="color:var(--ink)">${fRk(c.valor)}</b></button>`).join('') || '<div class="empty">Nenhum dia parado no mês.</div>'}</div>
        <p class="sub" style="margin:0">É a meta que deixou de entrar, não o prejuízo contábil. Conta: meta do mês do conjunto ÷ dias do mês, por dia parado, a partir do dia em que ele entrou na frota.</p>
      </section>

      <section class="card pn-card pn-largo"><div class="pn-h"><h3>Disponibilidade dia a dia</h3><span class="sub">% dos conjuntos lançados no dia rodando ou parados com cota${media!=null?` · tracejado = média do mês (${fP(media)})`:''}${aberto?` · ${aberto.d===hoje?'hoje':esc(fDia(aberto.d))} ainda em lançamento, fora da conta`:''}</span></div>
        <div class="pn-linha">
          <div class="pn-eixo" aria-hidden="true"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
          <div class="pn-area">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Disponibilidade por dia em ${esc(mesNome)}">
              ${[25,50,75].map(y=>`<line x1="0" x2="100" y1="${y}" y2="${y}" class="pn-grid-l"/>`).join('')}
              ${media!=null?`<line x1="0" x2="100" y1="${(100-media*100).toFixed(2)}" y2="${(100-media*100).toFixed(2)}" class="pn-media"/>`:''}
              ${caminho?`<path d="${caminho} L${pts.filter(Boolean).slice(-1)[0][0].toFixed(2)} 100 L${pts.find(Boolean)[0].toFixed(2)} 100 Z" class="pn-fundo"/><path d="${caminho}" class="pn-traco"/>`:''}
            </svg>
            <div class="pn-pts">${porDia.map((r,i)=>{ const p = pctDe(r); return p==null ? '' : `<button type="button" class="pn-pt${p===Math.min(...comDado.map(pctDe))?' pior':''}" style="left:${(i+.5)/n*100}%;top:${100-p*100}%" data-res="disp|${r.d}" title="${esc(fDia(r.d))}: ${fP(p)} disponíveis (${r.disp} de ${r.lanc} lançados)${r.c.vazio?' · '+r.c.vazio+' sem lançamento':''}"><span>${p===Math.min(...comDado.map(pctDe))?fP(p):''}</span></button>`; }).join('')}</div>
          </div>
        </div>
        <div class="pn-dias" style="grid-template-columns:repeat(${n},1fr)">${Array.from({length:n},(_,i)=>{ const d = diaDoMes(S.mes,i+1); return `<span class="${d===hoje?'hoje':''}">${rot(d)?i+1:''}</span>`; }).join('')}</div>
      </section>

      <section class="card pn-card pn-largo"><div class="pn-h"><h3>Como a frota passou cada dia</h3><span class="sub">o antigo Resumo, em barras · clique num pedaço para ver os conjuntos no Quadro</span></div>
        <div class="pn-pilhas" style="grid-template-columns:repeat(${n},1fr)">${Array.from({length:n},(_,i)=>{ const r = porDia[i]; if(!r) return '<div class="pn-pilha fut"></div>';
          return `<div class="pn-pilha">${['rodando','parado','manut','motorista','ssma','vazio'].map(k=> r.c[k] ? `<button type="button" style="height:${r.c[k]/N*100}%;background:${COR_G[k]}" data-res="${k}|${r.d}" title="${esc(fDia(r.d))} · ${esc((GRUPOS.find(x=>x.k===k)||{}).nome)}: ${r.c[k]}"></button>` : '').join('')}</div>`; }).join('')}</div>
        <div class="pn-dias" style="grid-template-columns:repeat(${n},1fr)">${Array.from({length:n},(_,i)=>{ const d = diaDoMes(S.mes,i+1); return `<span class="${d===hoje?'hoje':''}">${rot(d)?i+1:''}</span>`; }).join('')}</div>
        <div class="legenda" style="padding:6px 0 0">${GRUPOS.map(x=>`<span><i style="background:${COR_G[x.k]}"></i>${esc(x.nome)}${hj?` <b class="mono">${hj.c[x.k]}</b>`:''}</span>`).join('')}<span class="sub">números = ${hj && hj.d===hoje ? 'hoje' : hj ? esc(fDia(hj.d)) : ''}</span></div>
      </section>

      <section class="card pn-card"><div class="pn-h"><h3>Faturamento × meta por grid</h3><span class="sub">barra = faturado · traço = esperado até o dia ${refDia()} · fundo = meta do mês</span></div>
        <div class="pn-grids">${porGrid.map(r=>`<button type="button" class="pn-gl${g===r.k?' on':''}" data-grid="${esc(r.k)}" title="Abrir ${esc(S.grids[r.k].nome)} no Faturamento × meta">
          <span class="pn-gn"><b>${esc(S.grids[r.k].nome)}</b><span class="sub">${r.n} veículos</span></span>
          <span class="pn-trilho" style="width:${r.meta/maxG*100}%"><i style="width:${r.meta?Math.min(100, r.fat/r.meta*100):0}%;background:${corRit(r.rit)}"></i><u style="left:${r.meta?Math.min(100, r.esp/r.meta*100):0}%"></u></span>
          <span class="pn-gv"><b style="color:${corRit(r.rit)}">${fP(r.rit)}</b><span class="sub">${fRk(r.fat)} de ${fRk(r.meta)}</span></span></button>`).join('')}</div>
      </section>

      <section class="card pn-card"><div class="pn-h"><h3>Onde o faturamento está faltando</h3><span class="sub">as ${top.length} placas mais longe do esperado${g?' em '+esc(S.grids[g].nome):''} · clique para abrir a placa</span></div>
        <div class="pn-top">${top.map(l=>`<button type="button" class="pn-tl" data-ficha="${esc(l.x.placa)}">
          <span class="pn-tn"><b class="mono">${esc(l.x.placa)}</b><span class="sub">${esc(l.motivo ? l.motivo[1]+' dias de '+l.motivo[0].toLowerCase() : (S.grids[l.x.grid]||{}).nome || '')}</span></span>
          <span class="pn-tb"><i style="width:${l.gap/maxGap*100}%"></i></span><b class="pn-tv">${fRk(l.gap)}</b></button>`).join('') || '<div class="empty">Nenhuma placa abaixo do esperado.</div>'}</div>
      </section>
    </div>
    <p class="sub" style="margin:0">Regra igual às outras telas: disponível = rodando ou parado com cota; esperado = meta do veículo × dias decorridos (até ontem) ÷ dias do mês; conjunto que entrou no meio do mês conta só a partir do primeiro lançamento. Os gráficos usam o filtro de grid acima; o de faturamento por grid mostra sempre os quatro.</p>`;
  $('#pn-grid', v).addEventListener('change', e=>{ S.pnGrid = e.target.value; renderPainel(); });
  $('#pn-mes', v).addEventListener('change', e=> trocarMes(e.target.value));
  $('#pn-rel', v).addEventListener('click', relatorioMes);
  const pa = $('#pn-an', v); if(pa) pa.addEventListener('click', ()=> irPara('analise'));
  // do gráfico ao caso: o pedaço clicado vira o filtro da tela de trabalho
  $$('[data-res]', v).forEach(b=> b.addEventListener('click', ()=>{ const [k,d] = b.dataset.res.split('|'); S.f.res = { g:k, dia:d }; S.f.grid = g; S.f.prog = ''; S.f.chip = ''; irPara('quadro'); }));
  $$('[data-grid]', v).forEach(b=> b.addEventListener('click', ()=>{ S.fatF.grid = b.dataset.grid; S.fatF.sit = ''; irPara('faturamento'); }));
  $$('[data-ficha]', v).forEach(b=> b.addEventListener('click', ()=> abrirFicha(b.dataset.ficha)));
  $$('[data-custo]', v).forEach(b=> b.addEventListener('click', ()=> modalCusto(custo[+b.dataset.custo])));
  $$('[data-pn]', v).forEach(b=> b.addEventListener('click', ()=>{ const a = b.dataset.pn;
    if(a==='hoje'){ S.f.chip = 'disp'; S.f.grid = g; S.f.prog = ''; irPara('hoje'); }
    else if(a==='quadro'){ S.f.res = null; S.f.grid = g; irPara('quadro'); }
    else { S.fatF.grid = g; S.fatF.sit = a==='crit' ? 'critico' : ''; irPara('faturamento'); } }));
}

// dia parado custa a meta do dia do conjunto (meta proporcional: só conta depois que ele entrou na frota)
function custoParada(veic, n, hoje){
  const por = {};
  veic.forEach(x=>{
    const base = metaDe(S.mes, x.grid), dia = base / n; let entrou = false;
    for(let d=1; d<=n; d++){ const s = diaDoMes(S.mes, d); if(s > hoje) break; const st = stDe(x.placa, s); if(st) entrou = true; if(!entrou || !st || st.disponivel) continue;
      const k = st.nome, c = por[k] || (por[k] = { nome:k, g:GRUPO_DE[st.grupo], dias:0, valor:0, placas:new Map() });
      c.dias++; c.valor += dia; const pc = c.placas.get(x.placa) || { dias:0, valor:0 }; pc.dias++; pc.valor += dia; c.placas.set(x.placa, pc); }
  });
  return Object.values(por).sort((a,b)=> b.valor - a.valor);
}
function modalCusto(c){
  if(!c) return;
  const ls = [...c.placas.entries()].sort((a,b)=> b[1].valor - a[1].valor);
  abrirModal(`<div class="modal-h"><div><h3><span class="tl-ico k-${c.g}" style="vertical-align:-6px">${ICO[c.g]}</span> ${esc(c.nome)}: ${fRk(c.valor)}</h3><div class="sub">${fN(c.dias)} dias de conjunto parado em ${ls.length} conjuntos · clique num conjunto para abrir o cadastro</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b"><div class="tr-dias">${ls.map(([p,v])=>{ const x = S.veic.find(y=>y.placa===p) || {};
      return `<button type="button" class="tr-dia" data-ficha="${esc(p)}" style="grid-template-columns:90px minmax(0,1fr) auto"><b class="mono">${esc(p)}</b><span>${esc(x.motorista||'sem motorista')} · <span class="sub">${esc((S.grids[x.grid]||{}).nome||'')}</span></span><span><b>${v.dias}</b> ${v.dias>1?'dias':'dia'} · <b class="mono">${fRk(v.valor)}</b></span></button>`; }).join('')}</div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button></div>`, bg=>{
    $$('[data-ficha]', bg).forEach(b=> b.addEventListener('click', ()=>{ fecharModal(); abrirFicha(b.dataset.ficha); }));
  });
}

/* ---------- FATURAMENTO × META ---------- */
// dia de referência do ritmo: até ontem no mês corrente (o faturamento de hoje ainda não fechou); mês passado = mês todo
function refDia(){ const h = hojeISO(), n = diasDoMes(S.mes); if(S.mes < h.slice(0,7)) return n; if(S.mes > h.slice(0,7)) return 0; return Math.max(1, +h.slice(8) - 1); }
function linhasFat(){
  const n = diasDoMes(S.mes), ate = refDia(), hoje = hojeISO();
  return S.veic.map(x=>{
    // meta proporcional (pedido do Luiz, 28/10): conjunto que entrou na frota no meio do mês só tem meta dos dias
    // em que já estava aqui. A entrada é o primeiro dia com lançamento no mês; antes disso ele não existia na frota.
    const base = metaDe(S.mes, x.grid), fat = S.fat[x.placa] || 0;
    let ini = 0;
    for(let d=1; d<=n; d++){ if(reg(x.placa, diaDoMes(S.mes,d)) && reg(x.placa, diaDoMes(S.mes,d)).status){ ini = d; break; } }
    const desde = ini || 1, fimM = ultimoDiaDe(x, n, d=> stDe(x.placa, diaDoMes(S.mes,d))), meta = base*(fimM-desde+1)/n, esp = base*Math.max(0, Math.min(ate, fimM)-desde+1)/n;
    let ind = 0; const mot = {};
    for(let d=1; d<=n; d++){ const s = diaDoMes(S.mes,d); if(s>hoje) break; const st = stDe(x.placa,s); if(st && !st.disponivel){ ind++; mot[st.nome] = (mot[st.nome]||0)+1; } }
    const ritmo = esp ? fat/esp : null;
    return { x, base, entrou: ini>1 ? ini : 0, meta, esp, fat, gap: esp - fat, ritmo, ind, motivo: Object.entries(mot).sort((a,b)=>b[1]-a[1])[0], sit: ritmo==null ? 'ok' : ritmo < .5 ? 'critico' : ritmo < .85 ? 'atencao' : 'ok' };
  });
}
function renderFaturamento(){
  const v = $('#view-faturamento'), n = diasDoMes(S.mes), ate = refDia(), FF = S.fatF;
  const todas = linhasFat();
  const tot = todas.reduce((a,l)=>({ meta:a.meta+l.meta, esp:a.esp+l.esp, fat:a.fat+l.fat }), { meta:0, esp:0, fat:0 });
  const metaMes = todas.reduce((a,l)=> a + l.meta, 0), fatTotal = tot.fat + S.fatFora;
  const metaCheia = todas.reduce((a,l)=> a + l.base, 0), novos = todas.filter(l=> l.entrou);
  const porGrid = Object.keys(S.grids).map(g=>{ const ls = todas.filter(l=>l.x.grid===g); const s = ls.reduce((a,l)=>({ meta:a.meta+l.meta, esp:a.esp+l.esp, fat:a.fat+l.fat }), { meta:0, esp:0, fat:0 }); return { g, n:ls.length, ...s }; });
  const lista = todas.filter(l=> (!FF.sit || l.sit===FF.sit) && (!FF.grid || l.x.grid===FF.grid)).sort((a,b)=> b.gap - a.gap);
  const cnt = k => todas.filter(l=> l.sit===k && (!FF.grid || l.x.grid===FF.grid)).length;
  const cls = r => r==null ? '' : r < .5 ? 'low' : r < .85 ? 'mid' : '';
  const SIT = { critico:['Crítico','red'], atencao:['Atenção','amber'], ok:['No ritmo','green'] };
  v.innerHTML = `<div class="head"><div><span class="eyebrow">Faturamento × meta · ${esc(new Date(S.mes+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'}))}</span><h2>Quem está no ritmo da meta</h2><p>Esperado = meta do veículo × ${ate} de ${n} dias do mês. Ritmo = faturado ÷ esperado.${novos.length?` Os ${novos.length} conjuntos que entraram na frota no meio do mês têm meta só dos dias em que já estavam aqui.`:''}</p></div>
      <div class="acts"><select id="ff-mes" class="btn" aria-label="Mês">${(S.meses||[S.mes]).map(m=>`<option value="${m}" ${m===S.mes?'selected':''}>${new Date(m+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</option>`).join('')}</select>
        ${ehAdmin() && !lib2()?'<button class="btn pri" type="button" id="ff-imp" title="O relatório de faturamento por CT-e, do jeito que sai do sistema (Excel ou CSV)">⤒ Importar relatório de faturamento</button>':''}</div></div>
    ${linhaImportacao()}
    ${blocoMudou()}
    <div class="kpis">
      <div class="card kpi"><small>Meta do mês${novos.length?' (proporcional)':''}</small><b>${fRk(metaMes)}</b><div class="sub">${novos.length?`meta cheia ${fRk(metaCheia)} · ${novos.length} conjuntos entraram no mês`:`${fN(S.veic.length)} veículos em ${Object.keys(S.grids).length} grids`}</div></div>
      <div class="card kpi"><small>Esperado até o dia ${ate}</small><b>${fRk(tot.esp)}</b><div class="sub">${fP(metaMes?tot.esp/metaMes:0)} da meta do mês</div></div>
      <div class="card kpi"><small>Faturado</small><b>${fRk(fatTotal)}</b><div class="sub">${fP(metaMes?fatTotal/metaMes:0)} da meta · ${fN(S.fatLinhas)} CT-e</div></div>
      <div class="card kpi"><small>Ritmo</small><b style="color:${tot.esp&&fatTotal/tot.esp<.85?'var(--red)':'var(--green)'}">${fP(tot.esp?fatTotal/tot.esp:null)}</b><div class="sub">do esperado até agora</div></div>
      <div class="card kpi"><small>Falta para o ritmo</small><b>${fRk(Math.max(0, tot.esp-fatTotal))}</b><div class="sub">Para fechar a meta: ${fRk(Math.max(0, metaMes-fatTotal))}</div></div>
    </div>
    <div class="card tbl-wrap"><table class="tb"><thead><tr><th>Grid</th><th class="n m-esc">Veículos</th><th class="n m-esc">Meta</th><th class="n m-esc">Esperado</th><th class="n">Faturado</th><th class="n">% da meta</th><th>Ritmo</th></tr></thead><tbody>
      ${porGrid.map(r=>{ const rit = r.esp ? r.fat/r.esp : null; return `<tr data-grid="${esc(r.g)}"><td><b>${esc(S.grids[r.g].nome)}</b></td><td class="n m-esc">${r.n}</td><td class="n m-esc">${fR(r.meta)}</td><td class="n m-esc">${fR(r.esp)}</td><td class="n">${fR(r.fat)}</td><td class="n">${fP(r.meta?r.fat/r.meta:null)}</td>
        <td><div style="display:flex;gap:8px;align-items:center"><div class="meter" style="width:140px"><i class="${cls(rit)}" style="width:${Math.min(100,(rit||0)*100)}%"></i></div><b class="mono">${fP(rit)}</b></div></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="tl-cards">
      ${['critico','atencao','ok'].map(k=>`<button class="tl-card k-${k} ${FF.sit===k?'on':''}" type="button" data-sit="${k}" aria-pressed="${FF.sit===k}" title="${k==='critico'?'Menos da metade do esperado':k==='atencao'?'Entre 50% e 85% do esperado':'85% ou mais do esperado'}"><span class="tl-ico">${ICO[k==='critico'?'alerta':k==='atencao'?'relogio':'disp']}</span><b>${cnt(k)}</b><span>${SIT[k][0]}</span><small>${k==='critico'?'abaixo de 50% do ritmo':k==='atencao'?'de 50% a 85%':'85% ou mais'}</small></button>`).join('')}
    </div>
    ${FF.grid||FF.sit?`<div class="filtros-ativos">${FF.grid?`<button type="button" data-x="grid">${esc(S.grids[FF.grid].nome)} ✕</button>`:''}${FF.sit?`<button type="button" data-x="sit">${esc(SIT[FF.sit][0])} ✕</button>`:''}</div>`:''}
    <div class="card tbl-wrap"><table class="tb"><thead><tr><th>Placa</th><th class="m-esc">Motorista</th><th class="m-esc">Grid</th>${lib2()?`<th class="${pre2()}" title="O mês do conjunto, como no Quadro: rodando, parado, manutenção, motorista, SSMA e sem lançamento">O mês</th>`:''}<th class="n m-esc" title="Dias indisponíveis no mês até hoje">Dias parado</th><th class="m-esc">Motivo principal</th><th class="n">Faturado</th><th class="n m-esc">Esperado</th><th>Ritmo</th><th class="n m-esc">Falta</th><th class="m-esc">Situação</th><th class="m-esc" title="Por que a placa não está batendo a meta (o antigo OBS do Dashboard)">Justificativa</th></tr></thead><tbody>
      ${(S.fatTodas ? lista : lista.slice(0, 30)).map(l=>`<tr data-ficha="${esc(l.x.placa)}"><td class="mono"><b>${esc(l.x.placa)}</b></td><td class="m-esc">${esc(l.x.motorista||'–')}${l.entrou?` <span class="tag blue" title="Primeiro lançamento no dia ${l.entrou}: a meta conta a partir daí">entrou dia ${l.entrou}</span>`:''}</td><td class="m-esc">${esc((S.grids[l.x.grid]||{}).nome||'')}</td>${lib2()?`<td class="${pre2()}">${faixaMes(l.x.placa)}</td>`:''}<td class="n m-esc">${l.ind||''}</td><td class="sub m-esc">${l.motivo?esc(l.motivo[1]+'× '+l.motivo[0].toLowerCase()):''}</td>
        <td class="n">${fR(l.fat)}</td><td class="n m-esc">${fR(l.esp)}</td><td><div style="display:flex;gap:6px;align-items:center"><div class="meter" style="width:80px"><i class="${cls(l.ritmo)}" style="width:${Math.min(100,(l.ritmo||0)*100)}%"></i></div><span class="mono rit-${l.sit}">${fP(l.ritmo)}</span></div></td>
        <td class="n m-esc">${l.gap>0?fR(l.gap):'–'}</td><td class="m-esc"><span class="tag ${SIT[l.sit][1]}">${SIT[l.sit][0]}</span></td>
        <td class="m-esc" data-just="${esc(l.x.placa)}" style="white-space:normal;min-width:220px;max-width:340px" title="Clique para escrever ou mudar">${S.just[l.x.placa]?`<span class="sub" style="color:var(--ink-2)">${esc(S.just[l.x.placa].texto.length>90?S.just[l.x.placa].texto.slice(0,90)+'…':S.just[l.x.placa].texto)}</span>`:l.sit!=='ok'?'<span class="just-link">justificar</span>':''}</td></tr>`).join('') || `<tr><td colspan="${lib2()?12:11}" class="muted">Nenhuma placa com esses filtros.</td></tr>`}
    </tbody></table></div>
    ${lista.length > 30 && !S.fatTodas ? `<button class="btn" type="button" id="ff-todas" style="justify-self:start">Ver todas as ${lista.length} placas</button>` : ''}
    ${S.fatFora && liberado() ? `<div class="card aviso-fora${preLib()}" style="padding:12px 16px"><b>${fR(S.fatFora)} faturados em placa que não está na lista de conjuntos</b>${preLib()?' <span class="tag">🔒 só o gestor vê até 16/11</span>':''}
      <div class="sub" style="margin-top:4px">Entram no total do mês, mas em nenhum grid. Uma planilha que soma só a lista de conjuntos (como a aba Gestão Frota) fica com esse valor a menos. Confira se é conjunto novo ou de fora da frota:</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${Object.entries(S.foraPlacas||{}).sort((a,b)=>b[1]-a[1]).map(([p,val])=>`<span class="tag"><b class="mono">${esc(p)}</b> · ${fR(val)}</span>`).join('')}</div></div>` : ''}
    <p class="sub" style="margin:0">Fonte: ${S.fatImportado?'relatório de faturamento por CT-e importado em '+fDiaHora(S.fatImportado):`aba Faturamento RAW da planilha de ${esc(nomeMes(S.mes))}${S.ultimaLeitura ? ', lida em '+fDiaHora(S.ultimaLeitura) : ''}. A planilha perdeu a data de emissão de parte dos CT-e ("########"): esses contam no mês, não no dia`}. As placas são padronizadas sozinhas (ponto, hífen e espaço saem), sem precisar de aba de correção.${S.fatFora && !liberado()?` ${fR(S.fatFora)} faturados em placa que não está na frota entram no total, mas não em nenhum grid.`:''}</p>`;
  $('#ff-mes', v).addEventListener('change', e=> trocarMes(e.target.value));
  const imp = $('#ff-imp', v); if(imp) imp.addEventListener('click', modalImportarFaturamento);
  const imp2 = $('#imp-de-novo', v); if(imp2) imp2.addEventListener('click', escolherEImportar);
  // arrastar o relatório para a tela importa (só o gestor; liga uma vez por elemento)
  if(ehAdmin() && !v._arrasta){ v._arrasta = true;
    v.addEventListener('dragover', e=>{ if(e.dataTransfer && [...e.dataTransfer.types].includes('Files')){ e.preventDefault(); v.classList.add('arrastando'); } });
    v.addEventListener('dragleave', e=>{ if(e.target===v) v.classList.remove('arrastando'); });
    v.addEventListener('drop', e=>{ e.preventDefault(); v.classList.remove('arrastando'); const f = e.dataTransfer.files[0]; if(f) modalImportarFaturamento(f); }); }
  const td = $('#ff-todas', v); if(td) td.addEventListener('click', ()=>{ S.fatTodas = true; renderFaturamento(); });
  $$('[data-just]', v).forEach(td=> td.addEventListener('click', e=>{ e.stopPropagation(); modalJustificativa(td.dataset.just); }));
  $$('[data-sit]', v).forEach(b=> b.addEventListener('click', ()=>{ FF.sit = FF.sit===b.dataset.sit ? '' : b.dataset.sit; lsSet('frt_fat_sit:'+S.email, FF.sit); renderFaturamento(); }));
  $$('[data-grid]', v).forEach(tr=> tr.addEventListener('click', ()=>{ FF.grid = FF.grid===tr.dataset.grid ? '' : tr.dataset.grid; renderFaturamento(); }));
  $$('[data-x]', v).forEach(b=> b.addEventListener('click', ()=>{ FF[b.dataset.x] = ''; renderFaturamento(); }));
  $$('[data-ficha]', v).forEach(tr=> tr.addEventListener('click', ()=> abrirFicha(tr.dataset.ficha)));
}

// por que a placa não bateu o faturamento: texto livre, com a leitura automática da disponibilidade como sugestão
function modalJustificativa(placa){
  const v = S.veic.find(x=>x.placa===placa); if(!v) return;
  const j = S.just[placa], n = diasDoMes(S.mes), mot = {};
  for(let d=1; d<=n; d++){ const s = diaDoMes(S.mes,d); if(s>hojeISO()) break; const st = stDe(placa,s); if(st && !st.disponivel) mot[st.nome] = (mot[st.nome]||0)+1; if(st && st.codigo==='D|SCOTA') mot['sem cota'] = (mot['sem cota']||0)+1; }
  const auto = Object.entries(mot).sort((a,b)=>b[1]-a[1]).map(([k,q])=> q+' '+(q===1?'dia':'dias')+' de '+k.toLowerCase().replace('do motorista','')).join(', ').replace(/\s+,/g,',').trim();
  abrirModal(`<div class="modal-h"><div><h3>Justificativa · <span class="mono">${esc(placa)}</span></h3><div class="sub">${esc(v.motorista||'sem motorista')} · ${esc((S.grids[v.grid]||{}).nome||'')} · ${esc(new Date(S.mes+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'}))}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b">
      ${auto?`<div class="sub">Pelo que foi lançado na disponibilidade: <b>${esc(auto)}</b>. <button class="btn sm" type="button" id="j-auto">Usar este texto</button></div>`:''}
      <label class="fld"><span>Por que esta placa não está batendo o faturamento?</span><textarea id="j-txt" rows="4" placeholder="Ex.: cavalo novo entrou na operação dia 15; manutenção desde 10/10 em Maringá">${esc(j?j.texto:'')}</textarea></label>
      ${j?`<div class="sub">Última alteração: ${esc(j.atualizado_por==='planilha de outubro'?'planilha de outubro':j.atualizado_por||'')} · ${fDiaHora(j.atualizado_em)}</div>`:''}
    </div>
    <div class="modal-f">${j&&podeEscrever()?'<button class="btn" type="button" id="j-del" style="margin-right:auto">Apagar</button>':''}<button class="btn" type="button" data-close>Cancelar</button><button class="btn pri" type="button" id="j-ok" ${podeEscrever()?'':'disabled'}>Salvar</button></div>`, bg=>{
    const a = $('#j-auto', bg); if(a) a.addEventListener('click', ()=>{ $('#j-txt', bg).value = auto.charAt(0).toUpperCase()+auto.slice(1); });
    $('#j-ok', bg).addEventListener('click', async ()=>{
      if(!guard()) return; const texto = $('#j-txt', bg).value.trim(); if(!texto){ toast('Escreva a justificativa antes de salvar.'); return; }
      const historico = ((j&&j.historico)||[]).concat(j ? [{ em:new Date().toISOString(), por:S.email, antes:j.texto }] : []);
      const { data, error } = await sb.from('frt_justificativas').upsert({ placa, competencia:diaDoMes(S.mes,1), texto, atualizado_por:S.email, atualizado_em:new Date().toISOString(), historico }, { onConflict:'placa,competencia' }).select().single();
      if(error){ toast('Não salvou: '+error.message); return; } S.just[placa] = data; toast('Justificativa salva.'); fecharModal(); render(); });
    const dl = $('#j-del', bg); if(dl) dl.addEventListener('click', async ()=>{
      if(!dl.dataset.ok){ dl.dataset.ok = '1'; dl.textContent = 'Confirmar: apagar?'; return; }
      const { error } = await sb.from('frt_justificativas').delete().eq('placa', placa).eq('competencia', diaDoMes(S.mes,1));
      if(error){ toast('Não apagou: '+error.message); return; } delete S.just[placa]; fecharModal(); render(); });
  });
}

// importa o relatório de faturamento do jeito que sai do sistema (Excel ou CSV), como o gerente fazia colando na aba "Faturamento RAW"
const placaP = x => String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'') || null;
function numBR(x){ if(typeof x==='number') return x; const s = String(x==null?'':x).trim(); if(!s) return null; const n = Number(s.includes(',') ? s.replace(/\./g,'').replace(',','.') : s); return isFinite(n) ? n : null; }
function dataBR(x){ if(x instanceof Date && !isNaN(x)) return iso(x); const m = String(x||'').match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if(m){ const y = m[3].length===2 ? '20'+m[3] : m[3]; return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'); } const m2 = String(x||'').match(/^(\d{4})-(\d{2})-(\d{2})/); return m2 ? m2[0] : null; }
function carregarScript(src){ return new Promise((ok,erro)=>{ const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = erro; document.head.appendChild(s); }); }
// de onde veio o faturamento e se a planilha já tem mais CT-e (o Marcos abriu e cancelou o importar 6 vezes antes de acertar)
// 16/12: o Faturamento concentra 73% do tempo de uso. Depois de cada importação, o topo conta o que mudou desde a anterior:
// CT-e e R$ a mais, o ritmo do mês antes e agora, e as placas que entraram ou saíram do vermelho (menos da metade do esperado)
function esperadoAte(ate){
  const n = diasDoMes(S.mes), m = {};
  S.veic.forEach(x=>{ const base = metaDe(S.mes, x.grid); let ini = 0;
    for(let d=1; d<=n; d++){ const r = reg(x.placa, diaDoMes(S.mes,d)); if(r && r.status){ ini = d; break; } }
    const fimM = ultimoDiaDe(x, n, d=> stDe(x.placa, diaDoMes(S.mes,d))); m[x.placa] = base * Math.max(0, Math.min(ate, fimM) - (ini||1) + 1) / n; });
  return m;
}
function blocoMudou(){
  const [A0, B0] = S.fatImps || []; if(!A0 || !B0 || S.mes !== hojeISO().slice(0,7)) return '';
  const minhas = new Set(S.veic.map(x=> x.placa));
  const troca = f=>{ const o = {}; Object.entries(f.por_placa||{}).forEach(([p,y])=>{ const k = placaNaFrota(p, minhas), z = o[k] || (o[k] = { v:0, n:0 }); z.v += y.v||0; z.n += y.n||0; }); return { ...f, por_placa:o }; };
  const A = troca(A0), B = troca(B0), soma = (o, k) => Object.entries(o||{}).filter(([p])=> minhas.has(p)).reduce((t,[,y])=> t + (y[k]||0), 0);
  const dAte = f => f.ult_emissao ? +f.ult_emissao.slice(8) : Math.max(1, +f.em.slice(8,10) - 1);
  const eA = esperadoAte(dAte(A)), eB = esperadoAte(dAte(B));
  const tot = o => Object.values(o).reduce((t,v)=> t+v, 0);
  const vA = soma(A.por_placa,'v'), vB = soma(B.por_placa,'v'), nA = soma(A.por_placa,'n'), nB = soma(B.por_placa,'n');
  const rA = tot(eA) ? vA/tot(eA) : null, rB = tot(eB) ? vB/tot(eB) : null;
  const crit = (f, e) => new Set(S.veic.filter(x=> e[x.placa] > 0 && ((f.por_placa||{})[x.placa]||{v:0}).v / e[x.placa] < .5).map(x=> x.placa));
  const cA = crit(A, eA), cB = crit(B, eB), sairam = [...cB].filter(p=> !cA.has(p)), entraram = [...cA].filter(p=> !cB.has(p));
  const lista = l => l.slice(0, 6).map(p=> `<button type="button" class="tag mono" data-ficha="${esc(p)}">${esc(p)}</button>`).join(' ') + (l.length > 6 ? ` <span class="sub">+${l.length-6}</span>` : '');
  const dr = rA!=null && rB!=null ? rA - rB : null;
  return `<div class="card mudou"><div class="mudou-h"><b>📈 O que mudou desde a importação de ${esc(fDiaHora(B.em))}</b><span class="sub">${S.soPlacas?'no seu grid':'na frota'} · faturamento até ${esc(dm(diaDoMes(S.mes, dAte(A))))}</span></div>
    <div class="mudou-g">
      <div><small>CT-e novos</small><b>+${fN(Math.max(0, nA - nB))}</b><span class="sub">${fN(nA)} no mês</span></div>
      <div><small>Faturado a mais</small><b>+${fRk(Math.max(0, vA - vB))}</b><span class="sub">${fRk(vA)} no mês</span></div>
      <div><small>Ritmo do mês</small><b>${fP(rA)}</b><span class="sub">${dr==null?'':`era ${fP(rB)} <b style="color:${dr>=0?'var(--green)':'var(--red)'}">${dr>=0?'▲':'▼'} ${Math.abs(Math.round(dr*100))} p.p.</b>`}</span></div>
    </div>
    ${sairam.length?`<div class="mudou-l"><span class="sub">✅ Saíram do vermelho (${sairam.length}):</span> ${lista(sairam)}</div>`:''}
    ${entraram.length?`<div class="mudou-l"><span class="sub">⚠️ Entraram no vermelho (${entraram.length}):</span> ${lista(entraram)}</div>`:''}
    ${!sairam.length && !entraram.length ? '<div class="sub">Nenhuma placa entrou ou saiu do vermelho (menos da metade do esperado).</div>' : ''}</div>`;
}
function linhaImportacao(){
  if(!ehAdmin() || !lib2()) return '';
  const pl = S.planilha, a_mais = pl && S.fatImportado ? pl.cte - S.fatLinhas : 0;
  const quem = S.fatImportadoPor ? (S.fatImportadoPor===S.email ? 'você' : S.fatImportadoNome || S.fatImportadoPor.split('@')[0]) : '';
  const origem = S.fatImportado ? `Importado ${quem?'por '+esc(quem)+' ':''}em ${fDiaHora(S.fatImportado)} · ${fN(S.fatLinhas)} CT-e` : `Lido da planilha do mês${pl?' em '+fDiaHora(pl.em):''} · ${fN(S.fatLinhas)} CT-e`;
  return `<div class="card imp-linha${pre2()}"><span class="tl-ico mini">${ICO.dinheiro}</span><div class="grow"><b>Faturamento de ${esc(nomeMes(S.mes))}</b>${tag2()}<div class="sub">${origem}${a_mais>0?` · <b style="color:var(--amber)">a planilha já tem ${fN(pl.cte)} CT-e (${fN(a_mais)} a mais, ${fRk(pl.valor)})</b>`:''}</div></div>
    <button class="btn ${a_mais>0?'pri':''}" type="button" id="imp-de-novo">${a_mais>0?'Importar de novo':'⤒ Importar relatório'}</button></div>`;
}
// cliques 30/11-07/12: Importar → Escolher o arquivo → Importar todo dia; agora o botão já abre a escolha do arquivo
function escolherEImportar(){ const i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx,.xls,.csv'; i.addEventListener('change', ()=>{ if(i.files[0]) modalImportarFaturamento(i.files[0]); }); i.click(); }
function modalImportarFaturamento(arq){
  if(!ehAdmin()) return; let prontos = [];
  const mesNome = new Date(S.mes+'-15T12:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
  abrirModal(`<div class="modal-h"><div><h3>Importar relatório de faturamento</h3><div class="sub">O mesmo relatório por CT-e que ia colado na aba "Faturamento RAW". Pode ser o Excel ou o CSV, do jeito que sai do sistema.</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b"><label class="btn" style="justify-content:center"><input type="file" id="fi-arq" accept=".xlsx,.xls,.csv" hidden>Escolher o arquivo</label>
      ${lib2()?`<div class="sub${pre2()}" style="padding:8px 10px;border-radius:8px;background:var(--panel-2)"><b>Qual arquivo:</b> o relatório de faturamento por CT-e que sai do sistema da transportadora, o mesmo que vocês colam na aba "Faturamento RAW". Salve como Excel ou CSV e escolha aqui. Pode vir com a linha de total no fim: ela é ignorada.</div>`:''}
      <div id="fi-prev" class="sub">O relatório substitui todo o faturamento de <b>${esc(mesNome)}</b>. As placas são padronizadas sozinhas.</div></div>
    <div class="modal-f"><button class="btn" data-close type="button">Cancelar</button><button class="btn pri" id="fi-ok" type="button" disabled>Importar</button></div>`, bg=>{
    const processar = async f=>{
      if(!f) return; const prev = $('#fi-prev', bg); prev.textContent = 'Lendo o arquivo…';
      try{
        if(typeof XLSX === 'undefined') await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
        const wb = XLSX.read(await f.arrayBuffer(), { type:'array', cellDates:true });
        let linhas = null;
        for(const nome of wb.SheetNames){ const r = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header:1, raw:true, defval:null });
          const hi = r.findIndex(l=> l && l.some(c=> sem(c)==='placa') && l.some(c=> sem(c)==='faturamento')); if(hi>=0){ linhas = { cab:r[hi].map(c=>sem(c).trim()), dados:r.slice(hi+1) }; break; } }
        if(!linhas){ prev.textContent = 'Não achei as colunas "Placa" e "Faturamento" no arquivo. É o relatório de faturamento por CT-e?'; return; }
        const ix = k => linhas.cab.indexOf(k), pega = (l,k) => ix(k)>=0 ? l[ix(k)] : null;
        const G = { japao:'JAPAO', grecia:'GRECIA', inglaterra:'INGLATERRA', noruega:'NORUEGA' };
        const placas = new Set(S.veic.map(x=>x.placa)); (S.veicTodos||[]).forEach(x=>{ if(placas.has(x.substituida_por)) placas.add(x.placa); }); const meses = {}; let fora = 0;
        // só linha com placa é CT-e: a linha de total no fim do relatório não tem placa e dobrava o mês (23/11)
        prontos = linhas.dados.filter(l=> l && /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placaP(pega(l,'placa'))||'')).map((l,k)=>{
          const em = dataBR(pega(l,'data emissao')); if(em) meses[em.slice(0,7)] = (meses[em.slice(0,7)]||0)+1;
          const p = placaP(pega(l,'placa')); if(!placas.has(p)) fora++;
          const idg = numBR(pega(l,'id gerencial'));
          return { id: idg ? Math.round(idg) : Number(S.mes.replace('-',''))*100000 + k, competencia:diaDoMes(S.mes,1), emissao:em, placa:p, carreta:placaP(pega(l,'placa reboque')), motorista:pega(l,'motorista')||null,
            cte: pega(l,'nº docto')!=null ? String(pega(l,'nº docto')) : null, situacao:pega(l,'situacao duplicata')||null, grid:G[sem(pega(l,'grid'))]||null, cliente:pega(l,'cliente')||null,
            produto:pega(l,'produto transportado')||null, coleta:pega(l,'coleta')||null, entrega:pega(l,'entrega')||null, km:numBR(pega(l,'km rota')), peso_t:numBR(pega(l,'peso (ton)')),
            valor:numBR(pega(l,'faturamento'))||0, margem_bruta:numBR(pega(l,'margem bruta')), margem_liquida:numBR(pega(l,'margem liquida')), importado_em:new Date().toISOString(), importado_por:S.email };
        });
        const total = prontos.reduce((a,x)=>a+x.valor, 0), outro = Object.entries(meses).sort((a,b)=>b[1]-a[1])[0];
        // o que ficou de fora (linha de total, linha em branco, placa escrita errado): conta para o gestor conferir com o arquivo
        const ign = linhas.dados.filter(l=> l && l.some(c=> c!=null && c!=='') && !/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placaP(pega(l,'placa'))||''));
        const ignVal = ign.reduce((a,l)=> a + (numBR(pega(l,'faturamento'))||0), 0);
        prev.innerHTML = `<b>${fN(prontos.length)} CT-e · ${esc(fR(total))}</b> para ${esc(mesNome)}.${fora?` ${fora} linhas com placa fora da frota (entram no total, não no grid).`:''}${ign.length?`<div class="sub" style="margin-top:4px">${ign.length} ${ign.length>1?'linhas ficaram':'linha ficou'} de fora por não ter placa válida${ignVal?` (somam ${esc(fR(ignVal))}${Math.abs(ignVal-total)<1?': é a linha de total do relatório, confere com o que entrou':''})`:''}.</div>`:''}${outro && outro[0]!==S.mes ? ` <span style="color:var(--red)">Atenção: a maioria das emissões é de ${esc(outro[0])}. Confira o mês escolhido.</span>`:''}`;
        $('#fi-ok', bg).disabled = !prontos.length;
      }catch(err){ prev.textContent = 'Não consegui ler o arquivo: '+(err.message||err); }
    };
    $('#fi-arq', bg).addEventListener('change', e=> processar(e.target.files[0]));
    if(arq && arq instanceof Blob) processar(arq);
    $('#fi-ok', bg).addEventListener('click', async ()=>{
      const b = $('#fi-ok', bg); b.disabled = true; b.textContent = 'Importando…';
      // tudo numa transação no banco: se der erro, o faturamento que estava continua inteiro
      const linhasEnv = prontos.map(({ competencia, importado_em, importado_por, ...x })=> x);
      const { data:r, error } = await sb.rpc('frt_importar_faturamento', { p_competencia: diaDoMes(S.mes,1), p_linhas: linhasEnv });
      if(error){ toast('Não importou (o faturamento anterior continua): '+error.message); b.disabled = false; b.textContent = 'Importar'; return; }
      toast(fN(r.gravados)+' CT-e importados · '+fR(r.total)+(r.repetidos ? ' · '+r.repetidos+' linhas repetidas ignoradas' : '')+(r.de_outro_mes ? ' · '+r.de_outro_mes+' já eram de outro mês' : ''));
      fecharModal(); await carregarMes();
      // foto desta importação (para o "o que mudou" da próxima)
      try{ const pp = {}; prontos.forEach(x=>{ const o = pp[x.placa] || (pp[x.placa] = { v:0, n:0 }); o.v += x.valor; o.n++; });
        const ult = prontos.map(x=> x.emissao).filter(Boolean).sort().pop() || null;
        await sb.from('frt_fat_importacoes').insert({ competencia:diaDoMes(S.mes,1), por:S.email, cte:r.gravados, total:r.total, ult_emissao:ult, por_placa:pp });
        S.fatImps = (await sb.from('frt_fat_importacoes').select('em,por,cte,total,ult_emissao,por_placa').eq('competencia', diaDoMes(S.mes,1)).order('em', { ascending:false }).limit(2)).data || [];
      }catch(e){}
      render();
    });
  });
}

/* ---------- SUGESTÕES ---------- */
const SG_ST = { nova:'Nova', em_analise:'Em análise', aprovada:'Aprovada', em_execucao:'Em execução', concluida:'Concluída', rejeitada:'Não vamos fazer', depois:'Para depois' };
const SG_TIPO = { melhoria:'Ideia de melhoria', problema:'Algo não funciona', duvida:'Dúvida' };
async function renderSugestoes(){
  const v = $('#view-sugestoes');
  v.innerHTML = `<div class="head"><div><h2>Sugestões</h2><p>${ehAdmin()?'Tudo o que a equipe mandou pelo balão 💬 ou por aqui. Responda: a resposta aparece para quem sugeriu, na tela de onde saiu.':'O que você mandou e a resposta do gestor. Só você e o gestor veem as suas sugestões.'}</p></div>
      <div class="acts"><button class="btn pri" type="button" id="sg-nova">💬 Nova sugestão</button></div></div><div id="sg-lista" class="muted">Carregando…</div>`;
  $('#sg-nova', v).addEventListener('click', ()=> window.FR_abrirBalao && window.FR_abrirBalao());
  const { data, error } = await sb.from('frt_sugestoes').select('*').order('criado_em', { ascending:false }).limit(300);
  if(S.view!=='sugestoes') return;
  const box = $('#sg-lista'); if(error){ box.textContent = 'Não carregou: '+error.message; return; }
  S.sugestoes = data || [];
  if(!S.sugestoes.length){ box.innerHTML = '<div class="card empty">Nenhuma sugestão ainda. Use o 💬 no canto da tela.</div>'; return; }
  box.className = ''; box.style.cssText = 'display:grid;gap:12px';
  const cor = s => ({ concluida:'green', em_execucao:'blue', aprovada:'blue', em_analise:'blue', rejeitada:'', depois:'' })[s] ?? 'amber';
  box.innerHTML = S.sugestoes.map(s=>`<div class="card sg" data-s="${s.id}">
    <div class="sg-h"><span class="tag ${cor(s.status)}">${esc(SG_ST[s.status]||s.status)}</span><span class="tag">${esc(SG_TIPO[s.tipo]||s.tipo)}</span><b>${esc(s.autor||s.email)}</b><span class="grow"></span><span class="muted mono">${fDiaHora(s.criado_em)}${s.tela?' · '+esc(s.tela):''}</span></div>
    <p>${esc(s.texto)}</p>
    ${(s.anexos||[]).length?`<div class="sg-atts">${s.anexos.map(a=>`<img data-path="${esc(a.path)}" alt="print">`).join('')}</div>`:''}
    ${s.audio_path?`<audio controls data-audio="${esc(s.audio_path)}"></audio>`:''}
    ${s.resposta?`<div class="sg-resp"><b>Resposta:</b> ${esc(s.resposta)}${s.avaliacao?` <span class="tag ${s.avaliacao==='ficou_bom'?'green':'amber'}">${s.avaliacao==='ficou_bom'?'Ficou bom':'Ainda não ficou'}</span>`:''}</div>`:''}
    ${!ehAdmin() && s.resposta && !s.retorno_visto ? `<div class="acts"><button class="btn sm" type="button" data-av="ficou_bom">👍 Ficou bom</button><button class="btn sm" type="button" data-av="ainda_nao">Ainda não ficou</button></div>` : ''}
    ${ehAdmin()?`<div class="form"><label class="fld"><span>Status</span><select data-st>${Object.keys(SG_ST).map(x=>`<option value="${x}" ${x===s.status?'selected':''}>${esc(SG_ST[x])}</option>`).join('')}</select></label>
      <label class="fld full"><span>Resposta para quem sugeriu</span><textarea data-resp rows="2">${esc(s.resposta||'')}</textarea></label></div><div><button class="btn" type="button" data-salvar>Salvar e responder</button></div>`:''}
  </div>`).join('');
  $$('img[data-path]', box).forEach(async img=>{ const { data } = await sb.storage.from('frt-anexos').createSignedUrl(img.dataset.path, 3600); if(data){ img.src = data.signedUrl; img.addEventListener('click', ()=> window.open(data.signedUrl, '_blank', 'noopener')); } });
  $$('audio[data-audio]', box).forEach(async au=>{ const { data } = await sb.storage.from('frt-anexos').createSignedUrl(au.dataset.audio, 3600); if(data) au.src = data.signedUrl; });
  $$('[data-av]', box).forEach(b=> b.addEventListener('click', async ()=>{ const id = b.closest('[data-s]').dataset.s; await sb.rpc('frt_sugestao_retorno', { p_id:id, p_avaliacao:b.dataset.av }); toast('Obrigado pelo retorno!'); retornoIniciar(); renderSugestoes(); }));
  $$('[data-salvar]', box).forEach(b=> b.addEventListener('click', async ()=>{
    const card = b.closest('[data-s]'), s = S.sugestoes.find(x=>x.id===card.dataset.s);
    const status = $('[data-st]', card).value, resposta = $('[data-resp]', card).value.trim() || null;
    const historico = (s.historico||[]).concat([{ em:new Date().toISOString(), por:S.email, de:s.status, para:status, nota:resposta && resposta!==s.resposta ? 'respondeu' : null }]);
    const campos = { status, resposta, historico };
    if(resposta && resposta !== s.resposta){ campos.respondido_em = new Date().toISOString(); campos.retorno_visto = false; campos.avaliacao = null; }
    const { error } = await sb.from('frt_sugestoes').update(campos).eq('id', s.id);
    if(error){ toast('Não salvou: '+error.message); return; } toast('Salvo.'); renderSugestoes(); }));
}
window.FR_renderSugestoes = ()=>{ if(S.view==='sugestoes') renderSugestoes(); };

// retorno para quem sugeriu: a resposta aparece na tela de onde a sugestão saiu, e o menu conta as novas
async function retornoIniciar(){
  if(!S.membro) return;
  const { data } = await sb.from('frt_sugestoes').select('id,texto,resposta,tela,retorno_visto').eq('email', S.email).not('resposta','is',null).eq('retorno_visto', false);
  S.retornos = data || [];
  const c = $('#sg-cnt'); c.hidden = !S.retornos.length; c.textContent = S.retornos.length;
  retornoTela();
}
function retornoTela(){
  const old = $('#retorno-faixa'); if(old) old.remove();
  const r = (S.retornos||[]).find(x=> x.tela === TITULOS[S.view]); if(!r || S.view==='sugestoes') return;
  const f = document.createElement('div'); f.id = 'retorno-faixa'; f.setAttribute('role','status');
  f.innerHTML = `<div><b>💬 Respondemos a sua sugestão</b><div class="sub">"${esc(r.texto.length>90?r.texto.slice(0,90)+'…':r.texto)}"</div></div><div class="sg-resp">${esc(r.resposta)}</div>
    <div class="acts"><button class="btn sm pri" type="button" data-av="ficou_bom">👍 Ficou bom</button><button class="btn sm" type="button" data-av="ainda_nao">Ainda não ficou</button><button class="btn sm" type="button" data-av="" style="margin-left:auto">Ver depois</button></div>`;
  document.body.appendChild(f);
  $$('[data-av]', f).forEach(b=> b.addEventListener('click', async ()=>{ if(b.dataset.av){ await sb.rpc('frt_sugestao_retorno', { p_id:r.id, p_avaliacao:b.dataset.av }); toast('Obrigado pelo retorno!'); retornoIniciar(); } else f.remove(); }));
}
window.FR_retornoTela = retornoTela;

/* ---------- PILOTO: dia lançado aqui no sistema (atualizado_por com e-mail) ou vindo da planilha ---------- */
const noSistema = r => !!(r && r.status && String(r.atualizado_por||'').includes('@'));

/* ---------- EQUIPE (nova, 11/11): o Marcos administra o próprio time ---------- */
// Pedido do Luiz (11/11): o Marcos vira gestor e inclui quem quiser, "de um jeito simples". Um cartão por programador
// do cadastro: quem lança os caminhões dele, se já entrou, quanto já lança aqui, e o próximo passo com um botão
// (convidar só com o e-mail, mensagem pronta para o WhatsApp, renovar prazo, nova senha, tirar acesso).
const URL_SISTEMA = 'https://luizdeamo-sketch.github.io/torre-frota/';
const nomeBonito = p => String(p||'').charAt(0) + String(p||'').slice(1).toLowerCase();
// o código do convite (frt_convites, só o gestor lê) vai na mensagem: sem ele ninguém cria a senha só por saber o e-mail (24/11)
S.codigos = {};
function msgConvite(m, nova){
  const nome = (m.nome || '').split(' ')[0], cod = S.codigos[m.email];
  return `Oi${nome ? ', '+nome : ''}! ${nova ? 'Liberei uma nova senha para você' : (m.papel==='programador' ? 'A disponibilidade dos seus caminhões agora é lançada' : 'Liberei o seu acesso')} na ${NOME}.\n\n`
    + `1. Abra ${URL_SISTEMA}\n2. Clique em "Primeiro acesso ou nova senha"\n3. Use o e-mail ${m.email}${cod ? ' e o código ' + cod : ''} e crie uma senha com pelo menos 10 caracteres\n\n`
    + `Vale até ${fDiaHora(m.primeiro_acesso_ate)}.${m.papel==='programador' && !nova ? ' Depois é só abrir a tela Hoje todo dia e lançar o status dos seus conjuntos.' : ''}`;
}
async function renderEquipe(){
  if(!liberado()) return renderEquipeAntiga();
  const v = $('#view-equipe');
  const [{ data: membros }, { data: acessos }, { data: codigos }] = await Promise.all([ sb.from('frt_membros').select('*').order('criado_em'), sb.rpc('frt_acessos'), sb.from('frt_convites').select('email,codigo') ]);
  const ult = {}; (acessos||[]).forEach(a=> ult[a.email] = a.ultimo);
  S.codigos = {}; (codigos||[]).forEach(c=> S.codigos[c.email] = c.codigo);
  const ms = (membros||[]).filter(m=> !DONOS.includes(m.email) || ehDono());
  const agora = new Date();
  // situação de cada pessoa, em palavras de gente
  const sit = m => !m.ativo ? ['sem acesso', 'gray'] : m.primeiro_acesso_ate && new Date(m.primeiro_acesso_ate) > agora ? ['convite aberto: falta criar a senha', 'amber']
    : ult[m.email] ? ['entrou pela última vez '+fDiaHora(ult[m.email]), 'green'] : m.primeiro_acesso_ate ? ['o prazo do convite venceu', 'red'] : ['ainda não entrou', 'amber'];
  const pilotoDe = p => { const hoje = hojeISO(), dias = []; for(let k=6; k>=0; k--){ const d = somaDias(hoje, -k); if(d.slice(0,7)===S.mes) dias.push(d); }
    const cs = S.veic.filter(x=> x.ativo && x.programador===p); let sis = 0, tot = 0; cs.forEach(x=> dias.forEach(d=>{ tot++; if(noSistema(reg(x.placa, d))) sis++; })); return { n:cs.length, pct: tot ? sis/tot : 0 }; };
  const pessoa = m => { const [txt, cor] = sit(m); const aberto = m.ativo && m.primeiro_acesso_ate && new Date(m.primeiro_acesso_ate) > agora, dono = DONOS.includes(m.email), eu = m.email===S.email;
    return `<div class="eq-pessoa"><div><b>${esc(m.nome || m.email)}</b><div class="sub mono">${esc(m.email)}</div><span class="tag ${cor}">${esc(txt)}</span></div>
      <div class="eq-acts">${aberto ? `<button class="btn sm pri" type="button" data-copiar="${esc(m.email)}">Copiar mensagem</button><a class="btn sm" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(msgConvite(m, !!ult[m.email]))}">WhatsApp</a>` : ''}
        ${dono || eu ? '' : !m.ativo ? `<button class="btn sm" type="button" data-renovar="${esc(m.email)}">Devolver o acesso</button>`
          : aberto ? `<button class="btn sm" type="button" data-renovar="${esc(m.email)}">Renovar 48 h</button>`
          : ult[m.email] ? `<button class="btn sm" type="button" data-renovar="${esc(m.email)}" data-nova="1" title="A pessoa esqueceu a senha: libera 48 horas para ela criar outra">Esqueceu a senha</button>`
          : `<button class="btn sm" type="button" data-renovar="${esc(m.email)}">Renovar convite</button>`}
        ${dono || eu || !m.ativo ? '' : `<button class="btn sm" type="button" data-tirar="${esc(m.email)}">Tirar acesso</button>`}</div></div>`; };
  const progs = S.progs.map(p=>{ const quem = ms.filter(m=> m.papel==='programador' && m.programador===p), pl = pilotoDe(p);
    return `<div class="card eq-card"><div class="eq-topo"><div><span class="eyebrow">Programador</span><h3>${esc(nomeBonito(p))}</h3><span class="sub">${pl.n} conjuntos</span></div>
        <div class="eq-pct" title="Dias-conjunto dos últimos 7 dias lançados aqui no sistema (o resto veio da planilha ou está sem lançamento)"><b>${fP(pl.pct)}</b><span class="sub">lançado aqui<br>últimos 7 dias</span></div></div>
      ${quem.length ? quem.map(pessoa).join('') : `<p class="sub" style="margin:0">Ninguém lança os caminhões de ${esc(nomeBonito(p))} aqui ainda.</p>`}
      ${quem.length ? `<button class="btn sm" type="button" data-mais="${esc(p)}" style="justify-self:start">+ outra pessoa para estes caminhões</button>` : ''}<div class="eq-conv" ${quem.length?'hidden':''} data-conv="${esc(p)}"><input type="email" placeholder="E-mail de quem lança os caminhões de ${esc(nomeBonito(p))}" data-email-prog="${esc(p)}" aria-label="E-mail para convidar"><button class="btn pri" type="button" data-convidar="${esc(p)}">Convidar</button></div></div>`; }).join('');
  const outros = ms.filter(m=> m.papel!=='programador');
  v.innerHTML = `<div class="head${preLib()}"><div><span class="eyebrow">Equipe${preLib()?' · 🔒 só você vê até 16/11; o Marcos vê a versão antiga até lá':''}</span><h2>Quem usa a torre</h2>
      <p>Convide com o e-mail e mande a mensagem pronta pelo WhatsApp. A pessoa tem 48 horas para criar a senha. O programador entra direto na tela Hoje, só com os caminhões dele.</p></div>
      <div class="acts"><button class="btn" type="button" id="eq-tour">Passo a passo da Equipe</button></div></div>
    <div class="eq-grade${preLib()}">${progs}</div>
    <div class="card eq-card${preLib()}"><div class="eq-topo"><div><span class="eyebrow">Gestores e quem só acompanha</span><h3>Outras pessoas</h3><span class="sub">Gestor vê tudo e convida pessoas. "Só acompanha" vê as telas sem mudar nada.</span></div></div>
      ${outros.map(pessoa).join('') || '<p class="sub" style="margin:0">Ninguém além dos programadores.</p>'}
      <div class="eq-conv"><input type="email" id="eq-o-email" placeholder="E-mail" aria-label="E-mail"><input id="eq-o-nome" placeholder="Nome" aria-label="Nome">
        <select id="eq-o-papel" aria-label="Perfil"><option value="leitura">Só acompanha</option><option value="admin">Gestor</option></select><button class="btn" type="button" id="eq-o-add">Convidar</button></div></div>`;
  $('#eq-tour', v).addEventListener('click', ()=> tourAbrir('botao', 'equipe'));
  $$('[data-mais]', v).forEach(b=> b.addEventListener('click', ()=>{ const c = $(`[data-conv="${b.dataset.mais}"]`, v); c.hidden = false; b.hidden = true; $('input', c).focus(); }));
  const prazo = ()=> new Date(Date.now()+48*3600000).toISOString();
  const okEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  async function gravar(row, aviso){
    const { error } = await sb.from('frt_membros').upsert(Object.assign({ ativo:true, primeiro_acesso_ate:prazo() }, row), { onConflict:'email' });
    if(error){ toast('Não salvou: '+error.message); return; }
    toast(aviso); await renderEquipe();
    const m = (await sb.from('frt_membros').select('*').eq('email', row.email).maybeSingle()).data;
    if(m) mostrarConvite(m, !!ult[m.email]);
  }
  $$('[data-convidar]', v).forEach(b=> b.addEventListener('click', ()=>{
    const p = b.dataset.convidar, inp = $(`[data-email-prog="${p}"]`, v), email = inp.value.trim().toLowerCase();
    if(!okEmail(email)){ toast('Digite um e-mail válido.'); inp.focus(); return; }
    if(DONOS.includes(email)){ toast('Esse acesso é do responsável pelo sistema.'); return; }
    const ja = ms.find(m=> m.email===email);
    // Conselho (dev): convidar no cartão rebaixava um gestor ou tirava a pessoa do cartão de outro colega sem avisar
    if(ja && (ja.papel!=='programador' || (ja.programador && ja.programador!==p)) && !confirm(`${ja.nome || email} já tem acesso como ${ja.papel==='programador' ? 'programador de ' + nomeBonito(ja.programador) : ja.papel==='admin' ? 'gestor' : 'quem só acompanha'}. Passar para programador de ${nomeBonito(p)}?`)) return;
    gravar({ email, nome: (ja && ja.nome) || nomeBonito(p), papel:'programador', programador:p }, 'Convite criado. Mande a mensagem para a pessoa.');
  }));
  $('#eq-o-add', v).addEventListener('click', ()=>{
    const email = $('#eq-o-email', v).value.trim().toLowerCase();
    if(!okEmail(email)){ toast('Digite um e-mail válido.'); return; }
    if(DONOS.includes(email)){ toast('Esse acesso é do responsável pelo sistema.'); return; }
    gravar({ email, nome: $('#eq-o-nome', v).value.trim() || null, papel: $('#eq-o-papel', v).value, programador:null }, 'Convite criado. Mande a mensagem para a pessoa.');
  });
  $$('[data-renovar]', v).forEach(b=> b.addEventListener('click', ()=>{ const m = ms.find(x=> x.email===b.dataset.renovar);
    gravar({ email:m.email }, b.dataset.nova ? 'Nova senha liberada por 48 horas. Mande a mensagem para a pessoa.' : 'Prazo renovado por 48 horas.'); }));
  $$('[data-tirar]', v).forEach(b=> b.addEventListener('click', async ()=>{
    if(!b.dataset.ok){ b.dataset.ok = '1'; b.textContent = 'Confirmar: tirar?'; return; }
    const { error } = await sb.from('frt_membros').update({ ativo:false, primeiro_acesso_ate:null }).eq('email', b.dataset.tirar);
    if(error){ toast('Não salvou: '+error.message); return; } toast('Acesso retirado. O histórico do que a pessoa lançou continua.'); renderEquipe(); }));
  $$('[data-copiar]', v).forEach(b=> b.addEventListener('click', ()=>{ const m = ms.find(x=> x.email===b.dataset.copiar); copiar(msgConvite(m, !!ult[m.email])); }));
}
function copiar(txt){
  const ok = ()=> toast('Mensagem copiada. Cole no WhatsApp ou no e-mail da pessoa.');
  if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(ok, ()=> mostrarTexto(txt)); else mostrarTexto(txt);
}
function mostrarTexto(txt){ abrirModal(`<div class="modal-h"><h3>Copie a mensagem</h3><button class="x" data-close aria-label="Fechar">✕</button></div><div class="modal-b"><textarea style="width:100%;min-height:200px" readonly>${esc(txt)}</textarea></div>`, bg=>{ const t = $('textarea', bg); t.focus(); t.select(); }); }
// logo depois de convidar: a mensagem na tela, com os dois botões
function mostrarConvite(m, nova){
  const txt = msgConvite(m, nova);
  abrirModal(`<div class="modal-h"><div><h3>${nova ? 'Nova senha liberada' : 'Convite pronto'}</h3><div class="sub">Mande esta mensagem para ${esc(m.nome || m.email)}. O prazo é de 48 horas.</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b"><div class="card" style="padding:12px 14px;white-space:pre-wrap;font-size:14px">${esc(txt)}</div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button><button class="btn" type="button" id="cv-copiar">Copiar</button><a class="btn pri" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(txt)}">Mandar no WhatsApp</a></div>`, bg=>{
    $('#cv-copiar', bg).addEventListener('click', ()=> copiar(txt)); });
}

/* ---------- EQUIPE (antiga, vale para o Marcos até a versão de segunda) ---------- */
async function renderEquipeAntiga(){
  const v = $('#view-equipe');
  const { data } = await sb.from('frt_membros').select('*').order('criado_em');
  const PAP = { admin:'Gestor', programador:'Programador', leitura:'Leitura' };
  v.innerHTML = `<div class="head"><div><h2>Equipe</h2><p>Inclua o e-mail da pessoa. Ela tem 48 horas para criar a senha em "Primeiro acesso". O programador abre a tela Hoje já filtrado nos caminhões dele.</p></div></div>
    <div class="card" style="padding:14px 16px"><div class="form eq-form">
      <label class="fld"><span>E-mail</span><input id="m-email" type="email"></label><label class="fld"><span>Nome</span><input id="m-nome"></label>
      <label class="fld"><span>Perfil</span><select id="m-papel"><option value="programador">Programador</option><option value="leitura">Leitura</option><option value="admin">Gestor</option></select></label>
      <label class="fld"><span>Caminhões de</span><select id="m-prog"><option value="">todos</option>${S.progs.map(p=>`<option>${esc(p)}</option>`).join('')}</select></label>
      <button class="btn pri" id="m-add" type="button">Incluir</button></div></div>
    <div class="card tbl-wrap"><table class="tb"><thead><tr><th>E-mail</th><th>Nome</th><th>Perfil</th><th>Caminhões de</th><th></th></tr></thead><tbody>
      ${(data||[]).map(m=>`<tr style="cursor:default"><td class="mono">${esc(m.email)}</td><td>${esc(m.nome||'')}</td><td>${esc(PAP[m.papel])}${m.ativo?'':' <span class="tag">inativo</span>'}</td><td>${esc(m.programador||'todos')}</td>
        <td>${m.primeiro_acesso_ate&&new Date(m.primeiro_acesso_ate)>new Date()?`<span class="tag amber">liberado até ${fDiaHora(m.primeiro_acesso_ate)}</span> `:''}${DONOS.includes(m.email) && !ehDono() ? '' : `<button class="btn sm" type="button" data-lib="${esc(m.email)}">Liberar primeiro acesso</button>`} ${m.email!==S.email && (!DONOS.includes(m.email) || ehDono())?`<button class="btn sm" type="button" data-at="${esc(m.email)}" data-v="${m.ativo?'0':'1'}">${m.ativo?'Desativar':'Reativar'}</button>`:''}</td></tr>`).join('')}</tbody></table></div>`;
  $('#m-add').addEventListener('click', async ()=>{
    const email = $('#m-email').value.trim().toLowerCase(); if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ toast('Não é um e-mail válido.'); return; }
    const { error } = await sb.from('frt_membros').upsert({ email, nome:$('#m-nome').value.trim()||null, papel:$('#m-papel').value, programador:$('#m-prog').value||null, ativo:true, primeiro_acesso_ate:new Date(Date.now()+48*3600000).toISOString() }, { onConflict:'email' });
    if(error){ toast('Não salvou: '+error.message); return; } toast('Incluído. Mande o link e peça para clicar em "Primeiro acesso".'); renderEquipe(); });
  $$('[data-lib]', v).forEach(b=> b.addEventListener('click', async ()=>{
    const { error } = await sb.from('frt_membros').update({ primeiro_acesso_ate:new Date(Date.now()+48*3600000).toISOString(), ativo:true }).eq('email', b.dataset.lib);
    if(error){ toast('Não salvou: '+error.message); return; } toast('Liberado por 48 horas.'); renderEquipe(); }));
  $$('[data-at]', v).forEach(b=> b.addEventListener('click', async ()=>{
    const { error } = await sb.from('frt_membros').update({ ativo: b.dataset.v==='1' }).eq('email', b.dataset.at);
    if(error){ toast('Não salvou: '+error.message); return; } renderEquipe(); }));
}

/* ---------- NOVIDADES ---------- */
const novChave = ()=> 'frt_nov_visto:' + S.email;
// novidade com data futura fica guardada até o dia (versão de segunda)
async function novidadesCarregar(){ const { data } = await sb.from('frt_novidades').select('*').lte('data', hojeISO()).order('data',{ascending:false}).order('criado_em',{ascending:false}).limit(8); S.novidades = data || []; return S.novidades; }
function novMarcarVisto(){ if(S.novidades[0]) lsSet(novChave(), S.novidades[0].id); const f = $('#nov-faixa'); if(f) f.remove(); $('#btn-nov').classList.remove('novo'); }
async function novidadesAbrir(){
  if(!S.novidades.length) await novidadesCarregar();
  abrirModal(`<div class="modal-h"><div><h3>✨ Novidades</h3><div class="sub">O que mudou no sistema.</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b">${S.novidades.map((n,i)=>`<div><div style="display:flex;gap:8px;align-items:center"><span style="font-size:20px">${esc(n.ico||'✨')}</span><b>${esc(n.titulo)}</b><span class="tag">${fData(n.data+'T12:00:00')}</span>${i===0?'<span class="tag amber">mais recente</span>':''}</div>
      <ul style="margin:6px 0 0;padding-left:22px;color:var(--ink-2)">${(n.itens||[]).map(it=>`<li>${esc(it)}</li>`).join('')}</ul></div>`).join('') || '<span class="muted">Nada novo.</span>'}</div>
    <div class="modal-f"><button class="btn pri" data-close type="button">Entendi</button></div>`);
  novMarcarVisto();
}
window.novidadesAbrir = novidadesAbrir;
$('#btn-nov').addEventListener('click', novidadesAbrir);
async function novidadesIniciar(){
  const lista = await novidadesCarregar(); if(!lista.length) return;
  if(lsGet(novChave(), '') !== lista[0].id && !$('#nov-faixa')){
    const f = document.createElement('div'); f.id = 'nov-faixa'; f.setAttribute('role','status');
    f.innerHTML = `<span>✨ <b>Tem novidade no sistema.</b></span><button class="btn pri" type="button" id="nov-ver">Ver o que mudou</button><button class="btn" type="button" id="nov-x" aria-label="Fechar">✕</button>`;
    document.body.appendChild(f); $('#nov-ver').addEventListener('click', novidadesAbrir); $('#nov-x').addEventListener('click', novMarcarVisto);
    $('#btn-nov').classList.add('novo');
  }
}

/* ---------- PASSO A PASSO (primeiro acesso; depois, pelo botão "Passo a passo") ---------- */
// Cada passo abre a tela certa e acende o pedaço dela de que fala. O texto muda conforme o perfil.
const tourChave = ()=> 'frt_tour:' + S.email;
// "já viu" no banco e no navegador (o que existir); marcar grava nos dois
const LS_VISTO = { apresentacao:()=> 'frt_apresentacao:'+S.email, tour:()=> tourChave(), tour_equipe:()=> 'frt_tour_equipe:'+S.email };
function jaViu(k){ return !!((S.membro && S.membro.vistos) || {})[k] || !!lsGet(LS_VISTO[k](), ''); }
function marcarVisto(k){ lsSet(LS_VISTO[k](), new Date().toISOString()); if(!S.membro) return; if(((S.membro.vistos)||{})[k]) return;
  S.membro.vistos = Object.assign({}, S.membro.vistos, { [k]: new Date().toISOString() }); sb.rpc('frt_marcar_visto', { p_chave:k }).then(()=>{}); }
const T = { i:0, passos:[], origem:'' };
function tourPassos(){
  const nome = ((S.membro && S.membro.nome) || '').split(' ')[0];
  const pap = S.membro ? S.membro.papel : 'leitura';
  const ult = sel => { const l = $$(sel); return l[l.length-1]; };
  const perfil = pap==='admin' ? 'Seu acesso é de <b>Gestor</b>: você vê tudo, inclui pessoas na Equipe e importa o faturamento.'
    : pap==='programador' ? 'Seu acesso é de <b>Programador</b>: você lança o status do dia dos seus conjuntos.'
    : 'Seu acesso é de <b>Leitura</b>: você vê todas as telas com os dados reais, sem risco de mudar nada sem querer.';
  // o programador só precisa da tela Hoje: um passo a passo curto, do lançamento do dia
  if(pap==='programador') return [
    { t:`Olá${nome ? ', '+esc(nome) : ''}! Boas-vindas à ${esc(NOME)}`, x:`Daqui em diante, o status do dia dos seus conjuntos é lançado aqui, no lugar da planilha. Leva poucos minutos por dia. Em 1 minuto eu mostro como.<br><br>${perfil}` },
    { v:'hoje', alvo:()=> $('#view-hoje .tl-cards'), t:'Seus conjuntos de hoje', x:'A tela Hoje já abre só com os <b>seus</b> caminhões. Os números mostram quantos estão rodando, parados, em manutenção e <b>sem lançamento</b>. Clique num número para ver só aqueles.' },
    { v:'hoje', alvo:()=> $('#h-repetir') || $('#view-hoje .tl-cards'), t:'Comece repetindo ontem', x:'O botão <b>Repetir ontem</b> copia o status de ontem em todos os que ainda não foram lançados hoje. Depois é só mudar os que mudaram.' },
    { v:'hoje', alvo:()=> $('#view-hoje .st-btn'), t:'Um clique para mudar', x:'Clique no status de um conjunto, escolha o novo e salve. Dá para escrever uma observação e, em férias ou manutenção já marcada, <b>repetir até</b> uma data.' },
    { v:'hoje', alvo:()=> $('#view-hoje .pl'), t:'A ficha do conjunto', x:'Clique na placa para ver o mês inteiro dele: dias disponíveis, parados e o histórico de quem mudou o quê.' },
    { v:'hoje', alvo:()=> $('#f-prog') || $('#view-hoje .head'), t:'Cobrindo um colega?', x:'No filtro de programador, escolha <b>Todos os programadores</b> ou o nome do colega. A sua escolha fica lembrada.' },
    { alvo:()=> $('#ac-btn'), t:'Dúvida ou ideia? 💬', x:'Este botão fica em todas as telas. Dá para escrever, <b>falar</b> ou mandar um print. A resposta volta para você aqui.' },
    { t:'Pronto!', x:'Para rever este passo a passo, clique em <b>Passo a passo</b> no alto da tela.', fim:true } ];
  return [
    { t:`Olá${nome ? ', '+esc(nome) : ''}! Boas-vindas à ${esc(NOME)}`, x:`Aqui está a disponibilidade da frota de ${esc(nomeMes(S.mes))} e o faturamento × meta, com os dados reais da planilha. Em 1 minuto eu mostro onde fica cada coisa.<br><br>${perfil}` },
    { v:'apresentacao', alvo:()=> $('.side'), t:'O menu', x:'Cada tela responde a uma pergunta. <b>Apresentação</b> explica o que é a torre e o que a planilha escondia. No celular, o menu fica no topo: arraste para o lado.' },
    { v:'painel', alvo:()=> $('#view-painel .pn-kpis'), t:'Painel: o Dashboard em gráficos', x:'Os números do mês num olhar: disponíveis, disponibilidade média, ritmo do faturamento, quanto falta para a meta e as placas críticas. <b>Clique num número</b> para abrir a tela com os detalhes.' },
    { v:'painel', alvo:()=> $('#view-painel .pn-grade'), t:'Os gráficos levam ao caso', x:'Disponibilidade dia a dia, como a frota passou cada dia, faturamento por grid e as placas onde mais falta. <b>Clique numa barra, num ponto ou numa placa</b> e o sistema mostra quem está por trás do número.' },
    { v:'hoje', alvo:()=> $('#view-hoje .tl-cards'), t:'Hoje: a frota em um minuto', x:'Quantos conjuntos estão rodando, parados, em manutenção, sem motorista ou sem lançamento. <b>Clique num número</b> para a lista mostrar só aqueles. A data no alto troca o dia.' },
    { v:'hoje', alvo:()=> $('#view-hoje .cj'), t:'Um conjunto por linha', x:'Placa, grid, motorista, como estava ontem e o status de hoje. Quem está sem lançamento e quem está parado há mais tempo aparece primeiro.' + (pap==='leitura' ? ' Quem lança o status é o programador.' : ' Clique no status para mudar; <b>Igual a ontem</b> repete o dia anterior.') },
    { v:'quadro', alvo:()=> $('#view-quadro .tl-resumo'), t:'Quadro do mês: o resumo do dia', x:'Quantos conjuntos estão disponíveis, rodando, em manutenção, sem motorista ou em SSMA no dia. <b>Clique num cartão</b> para a lista mostrar só aqueles, ou num dia do eixo para ver outro dia.' },
    { v:'quadro', alvo:()=> $('#view-quadro .tl-corpo .tl-row'), t:'A linha do tempo de cada conjunto', x:'Cada barra é um trecho de dias no mesmo status: "Manutenção corretiva · 12d" de uma vez, sem contar quadradinho. <b>Clique na placa</b> para abrir o cadastro do conjunto e da operação, ou <b>numa barra</b> para ver os dias e as observações.' },
    { v:'faturamento', alvo:()=> $('#view-faturamento .kpis'), t:'Faturamento × meta', x:'A meta do mês, quanto já deveria ter faturado até ontem, o que foi faturado e o <b>ritmo</b>. É a conta do Dashboard, por grid, sem fórmula para quebrar.' },
    { v:'faturamento', alvo:()=> ult('#view-faturamento .tbl-wrap'), t:'Quem está fora do ritmo', x:'As placas críticas vêm primeiro, com os dias parados, o motivo e a justificativa. <b>Clique numa placa</b> para ver o mês inteiro dela.' },
    { v:'sugestoes', alvo:()=> $('#ac-btn'), t:'Dúvida ou ideia? 💬', x:'Este botão fica em todas as telas. Dá para escrever, <b>falar</b> ou mandar um print. A resposta volta para você aqui, na tela Sugestões.' },
    { t:'Pronto!', x:'Para rever este passo a passo, clique em <b>Passo a passo</b> no alto da tela.', fim:true } ];
}
// Pedido do Luiz (11/11): o Marcos é gestor e monta o time sozinho. Passo a passo curto da Equipe, que abre sozinho
// na primeira vez que um gestor (que não seja o Luiz) entra depois da liberação, e pelo botão na própria Equipe.
const tourEquipeChave = ()=> 'frt_tour_equipe:' + S.email;
function tourPassosEquipe(){
  const nome = ((S.membro && S.membro.nome) || '').split(' ')[0];
  const ult = sel => { const l = $$(sel); return l[l.length-1]; };
  return [
    { t:`${nome ? esc(nome)+', a' : 'A'}gora você monta o seu time`, x:'Você é <b>Gestor</b>: convida quem quiser, devolve a senha de quem esqueceu e tira o acesso de quem saiu, sem depender de ninguém. Em 1 minuto eu mostro como.' },
    { v:'equipe', alvo:()=> $('#view-equipe .eq-card'), t:'Um cartão por programador', x:'Cada programador do cadastro tem um cartão: quantos conjuntos ele tem, quem lança os caminhões dele e quanto <b>já é lançado aqui</b> nos últimos 7 dias (o resto ainda vem da planilha).' },
    { v:'equipe', alvo:()=> $('#view-equipe [data-email-prog]') && $('#view-equipe [data-email-prog]').closest('.eq-conv'), t:'Para convidar, só o e-mail', x:'Digite o e-mail da pessoa e clique em <b>Convidar</b>. Abre a mensagem pronta, com o link e o passo a passo: é só clicar em <b>Mandar no WhatsApp</b> ou copiar. A pessoa tem 48 horas para criar a senha.' },
    { v:'equipe', alvo:()=> $('#view-equipe .eq-pessoa') || $('#view-equipe .eq-card'), t:'Acompanhe cada pessoa', x:'Embaixo do nome aparece a situação: <b>convite aberto</b>, <b>prazo venceu</b> ou quando <b>entrou pela última vez</b>. Ao lado, o botão do próximo passo: Renovar 48 h, <b>Esqueceu a senha</b> ou Tirar acesso.' },
    { v:'equipe', alvo:()=> ult('#view-equipe .eq-card'), t:'Outros gestores ou quem só acompanha', x:'No último cartão você convida quem não é programador: outro <b>Gestor</b> (vê tudo e convida pessoas) ou alguém que <b>só acompanha</b> (vê as telas sem mudar nada).' },
    { v:'hoje', alvo:()=> $('#view-hoje .tl-cards'), t:'Depois, o time lança aqui', x:'Cada programador abre a tela <b>Hoje</b> já com os caminhões dele e lança o dia com um clique. Nesta primeira semana a planilha continua sendo lida, para cobrir quem esquecer. O que for lançado aqui vale mais que a planilha.' },
    { t:'Pronto!', x:'Para rever, clique em <b>Passo a passo da Equipe</b> no alto da tela Equipe. Dúvida? Use o balão 💬.', fim:true } ];
}
function tourAbrir(origem, tipo){
  tourFechar(true);
  T.tipo = tipo || ''; T.passos = T.tipo==='equipe' ? tourPassosEquipe() : tourPassos(); T.i = 0; T.origem = origem || 'botao'; window.FR_tour = true;
  const sp = document.createElement('div'); sp.id = 'tour-luz'; sp.setAttribute('aria-hidden','true');
  const cx = document.createElement('div'); cx.id = 'tour-caixa'; cx.setAttribute('role','dialog'); cx.setAttribute('aria-modal','true'); cx.setAttribute('aria-labelledby','tour-t');
  document.body.append(sp, cx);
  window.addEventListener('resize', tourPosicionar); window.addEventListener('scroll', tourPosicionar, true);
  document.addEventListener('keydown', tourTecla);
  window.FR_uso && window.FR_uso('tour', 'abriu', { origem:T.origem });
  tourMostrar();
}
function tourTecla(e){ if(e.key==='Escape') tourFechar(); else if(e.key==='ArrowRight') tourIr(1); else if(e.key==='ArrowLeft') tourIr(-1); }
function tourIr(d){
  const n = T.i + d; if(n < 0) return;
  if(n >= T.passos.length){ tourFechar(); return; }
  T.i = n; tourMostrar();
}
async function tourMostrar(){
  const p = T.passos[T.i], cx = $('#tour-caixa'); if(!cx) return;
  if(p.v && S.view !== p.v) irPara(p.v);
  let alvo = null;
  if(p.alvo){ for(let k=0; k<20 && !(alvo = p.alvo()); k++) await new Promise(r=> setTimeout(r, 100)); }
  if(!$('#tour-caixa') || T.passos[T.i] !== p) return;   // fechou ou andou enquanto esperava a tela
  T.alvo = alvo;
  if(alvo && alvo.id!=='ac-btn') alvo.scrollIntoView({ block:'nearest', inline:'nearest' });
  const ult = T.i === T.passos.length-1;
  cx.innerHTML = `<div class="tour-passo">${T.i===0 || ult ? 'Passo a passo' : `Passo ${T.i} de ${T.passos.length-2}`}</div>
    <h3 id="tour-t">${p.t}</h3><p>${p.x}</p>
    <div class="tour-pontos" aria-hidden="true">${T.passos.map((_,k)=>`<i${k===T.i?' class="on"':''}></i>`).join('')}</div>
    <div class="tour-acts">${T.i===0 ? '<button type="button" class="btn" data-t="pular">Agora não</button>' : ult ? '' : '<button type="button" class="btn" data-t="pular">Pular</button><button type="button" class="btn" data-t="voltar">← Voltar</button>'}
      ${T.i===0 ? '<button type="button" class="btn pri" data-t="ir">Começar →</button>' : ult ? '<button type="button" class="btn" data-t="apres">Ver a Apresentação</button><button type="button" class="btn pri" data-t="hoje">Ir para Hoje</button>' : '<button type="button" class="btn pri" data-t="ir">Próximo →</button>'}</div>`;
  $$('[data-t]', cx).forEach(b=> b.addEventListener('click', ()=>{
    const a = b.dataset.t;
    if(a==='ir') tourIr(1); else if(a==='voltar') tourIr(-1);
    else if(a==='pular'){ window.FR_uso && window.FR_uso('tour', 'pulou', { passo:T.i }); tourFechar(); }
    else { tourFechar(); irPara(a==='apres' ? 'apresentacao' : 'hoje'); }
  }));
  tourPosicionar();
  const foco = $('[data-t="ir"],[data-t="hoje"]', cx); if(foco) foco.focus({ preventScroll:true });
}
function tourPosicionar(){
  const sp = $('#tour-luz'), cx = $('#tour-caixa'); if(!sp || !cx) return;
  const a = T.alvo && T.alvo.isConnected ? T.alvo.getBoundingClientRect() : null;
  const vw = innerWidth, vh = innerHeight, m = 8;
  if(!a || !a.width){ sp.className = 'cheio'; sp.removeAttribute('style'); cx.className = 'centro'; cx.removeAttribute('style'); return; }
  const r = { l:Math.max(4, a.left-m), t:Math.max(4, a.top-m) }; r.w = Math.min(vw-8, a.right+m) - r.l; r.h = Math.min(vh-8, a.bottom+m) - r.t;
  sp.className = ''; Object.assign(sp.style, { left:r.l+'px', top:r.t+'px', width:r.w+'px', height:r.h+'px' });
  if(vw < 700){ cx.className = 'baixo'; cx.removeAttribute('style'); if(r.t + r.h > vh*0.55) cx.className = 'cima'; return; }
  // caixa ao lado do alvo quando cabe; senão embaixo ou em cima
  cx.className = ''; const W = Math.min(400, vw-32), H = cx.offsetHeight || 240; let x, y;
  if(r.l + r.w + W + 24 < vw){ x = r.l + r.w + 16; y = r.t; }
  else if(r.t + r.h + H + 24 < vh){ x = r.l; y = r.t + r.h + 16; }
  else if(r.t - H - 16 > 0){ x = r.l; y = r.t - H - 16; }
  else { x = vw - W - 24; y = vh - H - 24; }
  x = Math.min(Math.max(16, x), vw - W - 16); y = Math.min(Math.max(16, y), vh - H - 16);
  Object.assign(cx.style, { left:x+'px', top:y+'px', width:W+'px' });
}
function tourFechar(silencio){
  const cx = $('#tour-caixa'); if(!cx) return;
  if(!silencio){ marcarVisto(T.tipo==='equipe' ? 'tour_equipe' : 'tour'); window.FR_uso && window.FR_uso('tour', 'fechou', { passo:T.i, de:T.passos.length, tipo:T.tipo||'geral' }); }
  cx.remove(); const sp = $('#tour-luz'); if(sp) sp.remove(); T.alvo = null; window.FR_tour = false;
  window.removeEventListener('resize', tourPosicionar); window.removeEventListener('scroll', tourPosicionar, true);
  document.removeEventListener('keydown', tourTecla);
}
$('#btn-tour').addEventListener('click', ()=> tourAbrir('botao'));

/* ---------- partida ---------- */
// o que a tela Capacity360 (capacity.js) usa daqui
window.FR_int = { S, sb, $, $$, esc, iso, somaDias, dow, ehFolgaCal, fDia, fR, fRk, fP, fN, sem, metaDe, diasDoMes, GRUPO_DE, ICO, ORDEM_G, nomeG, abrirModal, fecharModal, abrirFicha, buscarTudo, hojeISO, lsGet, lsSet, dm, ehDono, modalStatus, podeEscrever, carregarScript };
window.FR = { sb, get email(){ return S.email; }, get nome(){ return (S.membro&&S.membro.nome) || S.email.split('@')[0]; }, view:()=>S.view, titulo:()=>TITULOS[S.view], irPara };
aplicarTemaBotoes();
sb.auth.getSession().then(({data})=>{ if(!data.session) telaLogin(); });
})();
