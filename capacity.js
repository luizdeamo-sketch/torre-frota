/* Capacity360 by Capacity Case dentro da Torre Frota (pedido do Luiz, 22/12/2026).
   Tela "Tracking da frota": uma linha por conjunto, abre sempre no mês corrente, alertas de parada, e o botão
   Dimensionamento (motoristas por conjunto, pelo Método Capacity). Código novo: não reaproveita arquivo do Smart Escala.
   Só o Luiz vê (FR_int.ehDono) até ele liberar. Só lê o banco; mudar o status de um dia usa o editor da Torre (modalStatus). */
(function(){
'use strict';

/* ---------- a conta (pura, sem tela: testada em testes/capacity.teste.js) ---------- */
// g: { conj, motoristas, janela (dias do período), lancados, rodando, folga, h36, ferias, semMotorista }
//    folga, h36, ferias, semMotorista e rodando em dias de conjunto lançados no período.
// p: { folga, ferias } dias por motorista em 30 dias (null = usar o que está lançado) e reservaPct (faltas e cobertura)
function dimensionar(g, p){
  const J = g.janela, k = J/30, D = g.motoristas;
  const folga = p.folga==null ? (D ? (g.folga + g.h36)/D : 0) : p.folga*k;
  const ferias = p.ferias==null ? (D ? g.ferias/D : 0) : p.ferias*k;
  const reserva = Math.max(0, J - folga - ferias) * (p.reservaPct||0)/100;
  const rende = Math.max(0, J - folga - ferias - reserva);          // dias de utilização de 1 motorista no período
  // dia sem lançamento não some da conta: o que foi lançado representa o período inteiro da frota
  const escala = g.lancados ? g.conj*J/g.lancados : 0;
  const pediu = (g.rodando + g.folga + g.h36 + g.ferias + g.semMotorista) * escala;   // dias em que o conjunto só dependia de motorista
  const cheio = g.conj*J;                                           // conjunto com motorista todo dia, até na oficina
  const pessoas = dias => rende > 0 ? Math.ceil(dias/rende - 1e-9) : null;
  const fixo = pessoas(cheio), rodizio = pessoas(pediu), saldo = n => n==null ? null : D - n;
  return { bruto:D*J, folga:D*folga, ferias:D*ferias, reserva:D*reserva, disponivel:D*rende, rende, pediu, cheio,
    fixo, rodizio, saldoFixo:saldo(fixo), saldoRodizio:saldo(rodizio) };
}
if(typeof module!=='undefined' && module.exports){ module.exports = { dimensionar }; return; }

const FI = window.FR_int; if(!FI) return;
const { S, sb, $, $$, esc, iso, somaDias, dow, ehFolgaCal, fDia, fR, fRk, fP, fN, sem, metaDe, diasDoMes, GRUPO_DE, ICO, ORDEM_G, nomeG, abrirModal, fecharModal, abrirFicha, buscarTudo, hojeISO, lsGet, lsSet, dm, modalStatus, podeEscrever } = FI;
const SEM1 = ['D','S','T','Q','Q','S','S'], N = 30, INICIO = '2026-10-01', ATRAS = 30;   // ATRAS: dias a mais para contar há quanto tempo está parado
const C = { fim:'', n:N, mes:'', segue:'mes', centra:true, op:'', cte:new Map(), em:0, dias:new Map(), mot:null, modo:'tracking', al:null, cob:'', st:'', dia:'', grid:'', busca:'', limite:3, cen:'rodizio', pedido:0, erro:'' };
const uso = (a, d) => window.FR_uso && window.FR_uso('capacity', a, d||{});

/* ---------- dados ---------- */
// segue = o que a tela acompanha sozinha na virada do dia: 'mes' (o mês corrente inteiro), 'hoje' (período que termina hoje) ou '' (datas fixas)
const doMes = m => [m+'-'+String(diasDoMes(m)).padStart(2,'0'), diasDoMes(m), m], mesMais = (m,k)=>{ const [a,b] = m.split('-').map(Number), t = a*12+b-1+k; return Math.floor(t/12)+'-'+String(t%12+1).padStart(2,'0'); }, mesHoje = ()=> hojeISO().slice(0,7);
// na Programação lê até 30 dias à frente: férias e oficina já lançadas travam a viagem
const alvo = ()=> C.segue==='prog' ? [somaDias(hojeISO(),30), 45, ''] : C.segue==='mes' ? doMes(mesHoje()) : C.segue==='hoje' ? [hojeISO(), C.n, ''] : [C.fim, C.n, C.mes];
async function carregar(fim, nd, mes=''){
  const n = ++C.pedido, ini = [somaDias(fim, -(nd+ATRAS-1)), INICIO].sort()[1], blocos = [], d30 = somaDias(hojeISO(),-29), atual = mes===mesHoje(), cte0 = [somaDias(fim,-(nd-1)), atual ? d30 : fim].sort()[0];   // no mês corrente, o Dimensionamento usa os últimos 30 dias
  // blocos de 4 dias em paralelo: cada um cabe numa página de 1.000 linhas
  for(let a=ini; a<=fim; a=somaDias(a,4)) blocos.push([a, [somaDias(a,3), fim].sort()[0]]);
  const [dias, cte] = await Promise.all([
    Promise.all(blocos.map(([a,b])=> buscarTudo(()=> sb.from('frt_dias').select('placa,dia,status,obs,atualizado_em,atualizado_por').gte('dia',a).lte('dia',b).order('dia').order('placa')))),
    buscarTudo(()=> sb.from('frt_faturamento').select('id,placa,motorista,cliente,coleta,entrega,valor,emissao').gte('emissao', cte0).lte('emissao', fim).order('id')) ]);
  if(n!==C.pedido) return false;                                    // chegou atrasado: outro período já foi pedido
  C.dias = new Map(); dias.flat().forEach(r=> C.dias.set(r.placa+'|'+r.dia, r));
  C.ini0 = ini; C.fim = fim; C.n = nd; C.mes = mes; C.em = Date.now();
  C.cte = new Map(); cte.sort((a,b)=> a.emissao<b.emissao?-1:a.emissao>b.emissao?1:a.id-b.id).forEach(f=>{ if(!C.cte.has(f.placa)) C.cte.set(f.placa,[]); C.cte.get(f.placa).push(f); });
  const por = {}, frota = new Set(ativos().map(x=>x.placa));
  cte.forEach(f=>{ if(atual && f.emissao<d30) return; const m = sem(f.motorista).trim(); if(m && frota.has(f.placa)) (por[m] = por[m] || new Set()).add(f.placa); });
  const l = Object.values(por); C.mot = l.length ? { n:l.length, varios:l.filter(s=> s.size>1).length } : null;
  return true;
}
// frota ativa de hoje: S.veic segue o mês aberto no Quadro e pode trazer placa que já saiu
const ativos = ()=> (S.veicTodos||S.veic).filter(x=> x.ativo!==false);
const stC = (p,d)=>{ const r = C.dias.get(p+'|'+d); return r && r.status ? S.status[r.status] || null : null; };
const gC = (p,d)=>{ const s = stC(p,d); return s ? GRUPO_DE[s.grupo] : 'vazio'; };
const janela = ()=> Array.from({length:C.n}, (_,i)=> somaDias(C.fim, i-C.n+1)).filter(d=> d>=INICIO);
// dia de referência: o último com mais da metade da frota lançada (de manhã, hoje ainda está em branco)
function refC(ds){ return ds.slice().reverse().find(d=> ativos().filter(x=> stC(x.placa,d)).length > ativos().length/2) || ds[ds.length-1]; }
// conjunto ainda sem status no dia: vale o último lançado (até 2 dias antes), para a parada não sumir do alerta por atraso no lançamento
const refP = (p,d)=> [d, somaDias(d,-1), somaDias(d,-2)].find(x=> stC(p,x)) || d;
const metaDia = (x,d)=> metaDe(d.slice(0,7), x.grid)/diasDoMes(d.slice(0,7));
// há quantos dias seguidos vale a condição, contando do dia d para trás
function seguidos(p, d, ok){ const out = []; let a = d; while(a>=C.ini0 && ok(stC(p,a))){ out.push(a); a = somaDias(a,-1); } return { dias:out, mais: out.length>0 && a<C.ini0 && C.ini0>INICIO }; }
const ALERTAS = [
  { k:'falta', cor:'motorista', nome:'Falta motorista', ok:s=> !!s && GRUPO_DE[s.grupo]==='motorista', min:()=>1, desc:()=> 'conjunto sem quem dirija: sem motorista, férias ou folga' },
  { k:'cota', cor:'parado', nome:'Parado sem cota', ok:s=> !!s && s.codigo==='D|SCOTA', min:()=>1, desc:()=> 'conjunto e motorista prontos, sem carga' },
  { k:'manut', cor:'manut', nome:'Manutenção longa', ok:s=> !!s && GRUPO_DE[s.grupo]==='manut', min:()=> C.limite+1, desc:()=> 'parado há mais de '+C.limite+' dias' } ];
function alertas(veic, d0){
  return ALERTAS.map(a=>{ const m = new Map(); let dias = 0, valor = 0;
    veic.forEach(x=>{ const q = seguidos(x.placa, refP(x.placa,d0), a.ok); if(q.dias.length < a.min()) return;
      const v = q.dias.reduce((t,d)=> t+metaDia(x,d), 0); m.set(x.placa, { n:q.dias.length, mais:q.mais, valor:v }); dias += q.dias.length; valor += v; });
    return Object.assign({}, a, { m, dias, valor }); });
}

/* ---------- tela ---------- */
async function render(){
  const v = $('#view-capacity'); if(!v || !FI.ehDono()) return;
  if(!ativos().length){ v.innerHTML = '<div class="card empty">Sem conjuntos para mostrar.</div>'; return; }
  const [fim, nd, mes] = alvo(), local = !!V && (C.modo==='hora' || C.modo==='montar');       // o exemplo não depende da rede
  if(!V && (C.modo==='hora' || C.modo==='montar')) C.modo = 'tracking';
  if(!local && (C.fim!==fim || C.n!==nd || Date.now()-C.em > 110000)){ if(!C.fim) v.innerHTML = '<div class="card carregando" role="status"><span class="carr-gira" aria-hidden="true"></span><div><b>Carregando o Tracking…</b><div class="sub">Buscando os dias de cada conjunto.</div></div></div>'; if(!await ir(fim, nd, mes)) return; }
  if(S.view!=='capacity') return;
  const proprio = ['param','prog','cad'].includes(C.modo) ? C.modo : ''; $$('.nav[data-view="capacity"]').forEach(b=> b.classList.toggle('on', (b.dataset.modo||'')===proprio));
  document.body.classList.toggle('cp-trk', C.modo!=='dim' && !proprio);
  $('#top-titulo').innerHTML = 'Capacity360 › ' + (C.modo==='dim' ? 'Dimensionamento' : C.modo==='param' ? 'Parâmetros' : C.modo==='prog' ? 'Programação' : C.modo==='cad' ? 'Cadastros' : C.modo==='montar' ? 'Viagens' : 'Tracking da frota') + '<span class="cp-rel">'+relTopo()+'</span>';
  if(C.modo==='dim') telaDim(v); else if(C.modo==='param') telaPar(v); else if(C.modo==='prog') window.FR_prog.tela(v); else if(C.modo==='cad') window.FR_prog.telaCad(v); else if(local) telaLocal(v); else telaTracking(v);
}
const relTopo = ()=> V && (C.modo==='hora'||C.modo==='montar') && E.dados().sim ? 'simulado '+V.fmt(E.agora()).slice(6) : hhmm();
function telaLocal(v){
  if(E) E.reler();          // outra aba pode ter gravado: parte sempre do que está guardado
  try{ if(C.modo!=='hora') telaViagens(v); else if($('#hr-hoje', v)) mantem(v, ()=> telaHoras(v)); else telaHoras(v); M.rev = E.dados().rev; }
  catch(e){ v.innerHTML = `<div class="cp-barra">${botoesEscala()}</div><div class="card empty">Não consegui desenhar o exemplo.<br><br><button class="btn pri" type="button" data-rec>Recomeçar exemplo</button></div>`; ligaTroca(v); ligaRec(v); uso('erro_js', String(e.message||'').slice(0,160)); }
}
// troca o período; se a leitura falhar, avisa e mantém o que estava na tela
async function ir(fim, n=C.n, mes=''){
  try{ return await carregar(fim, n, mes); }
  catch(e){ const v = $('#view-capacity'); if(C.fim) window.showToast('Não consegui buscar os dados. Tente de novo.');
    else { v.innerHTML = '<div class="card empty">Não consegui buscar os dados.<br><br><button class="btn pri" type="button" id="cp-denovo">Tentar de novo</button></div>'; $('#cp-denovo', v).addEventListener('click', render); }
    return false; }
}
const gridNome = g => (S.grids[g]||{}).nome || g || 'Sem equipe';
const progDe = g => [...new Set(ativos().filter(x=> x.grid===g).map(x=> x.programador).filter(Boolean))].sort().join(', ');
const gridsDe = l => { const u = [...new Set(l.map(x=>x.grid))]; return Object.keys(S.grids).filter(g=> u.includes(g)).concat(u.filter(g=> !S.grids[g])); };

// uma cor por família, em tom suave: rodando é só um fio claro (é o normal) e a cor fica para o que está parado.
// as cores e a força delas são escolha de quem usa (Parâmetros) e ficam neste navegador
const COR_PAD = { rodando:'#6fa3d3', parado:'#1f8a95', manut:'#cf7a2b', motorista:'#7450c0', semMot:'#b83b86', ssma:'#5d7188', vazio:'#cfd5dc' };
const COR_NOME = [['motorista','Folga e férias'],['semMot','Sem motorista'],['parado','Parado sem cota'],['manut','Manutenção'],['ssma','SSMA'],['rodando','Rodando']];
const FORCA = { suave:['Suave',20,38], media:['Média',50,78], forte:['Forte',82,100] };   // % da cor na barra comum e na barra em alerta
const COR_GR = Object.assign({}, COR_PAD);
const CURTO = { 'I|MNT|CORR':'Corretiva', 'I|MNT|PREV':'Preventiva', 'I|AFERICOES':'Aferição', 'I|TECNOLOGIA':'Tecnologia', 'I|FOLGA':'Folga', 'I|FERIAS':'Férias', 'I|SEM MOTORISTA':'Sem motorista', 'I|SSMA':'SSMA', 'I|SSMA|TREIN':'Treino', 'D|SCOTA':'Sem cota', 'D|36H':'36h' };
const ORD = { parado:'Mais dias parados', placa:'Placa', motorista:'Motorista', grid:'Equipe' };

const ORDT = { valor:'Maior valor parado', dias:'Mais dias parados', az:'Placa A–Z' };
// o que a pessoa ajustou na tela (zoom, divisor, ordens) fica lembrado neste navegador
const ZOOM = [0.5, 0.75, 1, 1.5, 2], UI = (()=>{ try{ return JSON.parse(lsGet('frt_cp_ui','')) || {}; }catch(e){ return {}; } })();
const guarda = (k,x)=>{ UI[k] = x; lsSet('frt_cp_ui', JSON.stringify(UI)); };
function leCores(){ const u = UI.cores || {}; Object.keys(COR_PAD).forEach(k=> COR_GR[k] = /^#[0-9a-f]{6}$/i.test(u[k]) ? u[k] : COR_PAD[k]); } leCores();
const forca = ()=> FORCA[UI.forca] || FORCA.media;
// letra escura ou branca, a que se lê melhor sobre a cor da barra
const lumC = c => { const f = c.map(x=>{ x /= 255; return x<=.03928 ? x/12.92 : Math.pow((x+.055)/1.055, 2.4); }); return .2126*f[0]+.7152*f[1]+.0722*f[2]; };
function letra(cor, pct){ const l = lumC([1,3,5].map(i=> parseInt(cor.slice(i,i+2),16)*pct/100 + 255*(1-pct/100))); return 1.05/(l+.05) > (l+.05)/(lumC([13,17,23])+.05) ? '#fff' : '#0d1117'; }
const estC = (cor, urg)=> `--c:${cor};--t:${letra(cor, forca()[urg?2:1])}`, varF = ()=> `--cf:${forca()[1]}%;--cu:${forca()[2]}%`;
const zoomI = ()=> ZOOM[UI.z] ? UI.z : 2, fracao = ()=> UI.div>=.15 && UI.div<=.85 ? UI.div : .4;
const MAXD = 90, maxFim = ()=> somaDias(hojeISO(), 30), entre = (a,z)=> Math.round((new Date(z+'T12:00Z')-new Date(a+'T12:00Z'))/864e5)+1;
const corDe = s => !s ? COR_GR.vazio : GRUPO_DE[s.grupo]==='rodando' ? COR_GR.rodando : s.codigo==='I|SEM MOTORISTA' ? COR_GR.semMot : COR_GR[GRUPO_DE[s.grupo]];
const quem = t => t==='carga' ? 'planilha de outubro' : String(t||'').split('@')[0] || 'sem nome', quando = t => t ? new Date(t).toLocaleString('pt-BR',{ day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
const semMot = x => !x.motorista || sem(x.motorista).trim()==='#n/a';
const faltaCad = x => [semMot(x)&&'motorista', !x.carreta1&&'carreta', !x.operacao&&'operação', !x.programador&&'programador'].filter(Boolean);
const agoraFr = ()=>{ const d = new Date(); return (d.getHours()+d.getMinutes()/60)/24; }, hhmm = ()=> new Date().toLocaleTimeString('pt-BR',{ hour:'2-digit', minute:'2-digit' });
// período escolhido nas datas: no máximo 90 dias, do início do histórico até 30 dias à frente (férias já programadas)
async function periodo(a, z, mexeu){
  if(!a || !z) return; const lim = maxFim(); a = a<INICIO ? INICIO : a>hojeISO() ? hojeISO() : a; z = z>lim ? lim : z<INICIO ? INICIO : z;
  if(a>z){ if(mexeu==='ini') z = [somaDias(a,29), lim].sort()[0]; else a = [somaDias(z,-29), INICIO].sort()[1]; }
  if(entre(a,z)>MAXD){ z = somaDias(a, MAXD-1); window.showToast('O período vai até '+MAXD+' dias. Ajustei a data final.'); }
  C.dia = ''; uso('periodo', { dias:entre(a,z) }); if(await ir(z, entre(a,z))) C.segue = z===hojeISO() ? 'hoje' : ''; render();
}

// Conceito do Tracking (vem da escala de tripulantes): em cima o que está descoberto, embaixo quem pode cobrir.
// Pode cobrir = motorista do mesmo grid cujo conjunto está parado sem cota ou na oficina no dia. É hipótese: a folga dele pode não ter sido lançada.
function quemCobre(x, d0){
  return ativos().filter(y=> y.placa!==x.placa && y.grid===x.grid && !semMot(y)).map(y=>{ const d = refP(y.placa,d0), s = stC(y.placa,d); if(!s) return null;
      const cota = s.codigo==='D|SCOTA', of = GRUPO_DE[s.grupo]==='manut'; if(!cota && !of) return null;
      return { y, cota, s, n:seguidos(y.placa, d, t=> !!t && (cota ? t.codigo==='D|SCOTA' : GRUPO_DE[t.grupo]==='manut')).dias.length }; }).filter(Boolean)
    .sort((a,b)=> b.cota-a.cota || b.n-a.n || a.y.placa.localeCompare(b.y.placa));
}

function telaTracking(v){
  fechaCartao();
  const ds = janela(), n = ds.length, hoje = hojeISO(), d0 = C.dia && ds.includes(C.dia) ? C.dia : refC(ds.filter(d=> d<=hoje).length ? ds.filter(d=> d<=hoje) : ds), q = sem(C.busca), z = ZOOM[zoomI()];
  const base = ativos().filter(x=> (!C.grid || x.grid===C.grid) && (!C.op || x.operacao===C.op) && (!q || sem([x.placa,x.carreta1,x.carreta2,x.motorista].join(' ')).includes(q)));
  const PG = window.FR_prog, vj = PG ? PG.porCavalo() : new Map(), desc = PG ? PG.descobertos() : [];
  // ao abrir: demanda real sem conjunto vem primeiro; sem nenhuma, quem está sem motorista
  if(C.al===null || C.al==='dem' && !desc.length) C.al = desc.some(t=> !t.d.ex) ? 'dem' : 'falta';
  const al = alertas(base, d0), noDem = C.al==='dem', conta = k => base.filter(x=> gC(x.placa,d0)===k).length, T = base.length, rod = conta('rodando'), lanc = T - conta('vazio');
  // já saiu pela Programação: não é mais descoberto, mesmo que o dia ainda não tenha sido atualizado na Hoje. Exemplo não mexe em alerta real
  if(d0===hoje) vj.forEach((l,p)=>{ if(l.some(t=> t.e.e==='rua' && !t.d.ex)) al.forEach(a=>{ const i = a.m.get(p); if(i){ a.valor -= i.valor; a.m.delete(p); } }); });
  const doAlerta = p => al.find(a=> a.m.has(p)), ordt = ORDT[UI.ordt] ? UI.ordt : 'valor';
  const topo = noDem ? [] : base.filter(x=> C.al ? al.find(a=>a.k===C.al).m.has(x.placa) : doAlerta(x.placa)).map(x=>{ const a = doAlerta(x.placa); return { x, i:a.m.get(x.placa) }; })
    .sort((a,b)=> (ordt==='valor' ? b.i.valor-a.i.valor : ordt==='dias' ? b.i.n-a.i.n : 0) || a.x.placa.localeCompare(b.x.placa));
  const usoDe = new Map(base.map(x=>{ let r = 0, l = 0; ds.forEach(d=>{ if(d>hoje) return; const g = gC(x.placa,d); if(g!=='vazio'){ l++; if(g==='rodando') r++; } }); return [x.placa, l ? r/l : null]; }));
  const ord = ORD[UI.ord] ? UI.ord : 'parado', txt = (a,b)=> String(a||'~').localeCompare(String(b||'~'));
  // viagens da Programação: a faixa de baixo da linha do conjunto
  const comV = p => (vj.get(p)||[]).some(t=> t.v.ini.slice(0,10)<=ds[n-1] && t.v.fim.slice(0,10)>=ds[0]), nV = base.filter(x=> comV(x.placa)).length; if(!nV) C.prg = false;
  const lista = base.filter(x=> (!C.st || gC(x.placa,d0)===C.st) && (!C.prg || comV(x.placa))).sort((a,b)=> (ord==='motorista' ? txt(a.motorista,b.motorista) : ord==='grid' ? txt(a.grid,b.grid) : ord==='parado' ? (usoDe.get(a.placa)??2)-(usoDe.get(b.placa)??2) : 0) || a.placa.localeCompare(b.placa));
  const mes = d => new Date(d+'T12:00').toLocaleDateString('pt-BR',{ month:'short' }).replace('.',''), larg = Math.max((v.clientWidth-(innerWidth<=640?132:300))/n*Math.max(1,z), (innerWidth<=640?46:60)*z);
  const SEM3 = ['dom','seg','ter','qua','qui','sex','sáb'];
  const cob = C.cob && topo.find(t=> t.x.placa===C.cob) ? ativos().find(x=> x.placa===C.cob) : null, cobre = cob ? quemCobre(cob, d0) : []; if(!cob) C.cob = '';
  const ativo = ALERTAS.filter(a=> !C.al || a.k===C.al), valeA = (a,p,d)=>{ for(let i=0, x=d; i<a.min(); i++, x=somaDias(x,-1)) if(!a.ok(stC(p,x))) return false; return true; };
  // em cima, quantos descobertos em cada dia; embaixo, quantos parados. Os dois obedecem aos filtros da tela.
  const dl = noDem ? PG.descobertos(q) : [], contT = noDem ? new Map(ds.map(d=> [d, { p:dl.filter(t=> t.ini.slice(0,10)===d).length, l:1 }])) : new Map(ds.filter(d=> d<=hoje).map(d=> [d, { p: d===d0 ? topo.length : base.filter(x=> ativo.some(a=> valeA(a,x.placa,d))).length, l:1 }]));
  const cont = new Map(ds.filter(d=> d<=hoje).map(d=>{ let l = 0, r = 0; base.forEach(x=>{ const g = gC(x.placa,d); if(g!=='vazio'){ l++; if(g==='rodando') r++; } }); return [d, { p:l-r, l }]; }));
  const ih = ds.indexOf(hoje), pos = ih<0 ? null : (ih+agoraFr())/n*100;
  const eixo = (nome, cont, oque) => `<div class="cp-r cp-eixo ct"><div class="cp-n">${nome}</div><div class="cp-l">${ds.map((d,i)=>{ const c = cont.get(d), dia1 = i===0||d.slice(8)==='01', mostra = larg>=20 || dia1 || dow(d)===1;
      return `<button type="button" class="cp-d ${ehFolgaCal(d)?'fds':''} ${d===d0?'sel':''} ${d===hoje?'hoje':''}" data-cd="${d}" title="${esc(fDia(d))}${c&&c.l?`: ${oque(c)}`:''}. Clique para ver a frota neste dia">${mostra?`<b>${larg>=44?dm(d):+d.slice(8)}</b><small>${larg>=44?SEM3[dow(d)]:dia1?mes(d):SEM1[dow(d)]}</small>`:''}${c&&c.l&&larg>=20?`<em>${c.p}</em>`:''}</button>`; }).join('')}</div></div>`;
  const fundo = `<div class="cp-fundo" aria-hidden="true">${ds.map(d=>`<i class="${ehFolgaCal(d)?'fds':''}"></i>`).join('')}${pos!=null?`<b class="cp-agora" style="left:${pos}%"></b>`:''}</div>`;
  const linha = (x, selos, cl) => { const f = faltaCad(x); return `<div class="cp-r ${cl||''} ${comV(x.placa)?'temv':''}"><div class="cp-n">${f.length?`<i class="cp-av" title="Falta no cadastro: ${esc(f.join(', '))}">⚠</i>`:''}<button type="button" class="cp-nm" data-cf="${esc(x.placa)}" title="Ver o resumo do conjunto no período"><b>${esc(x.placa)}</b><span>${esc(semMot(x)?'motorista não cadastrado':x.motorista)}</span></button>${selos}</div><div class="cp-l">${barras(x.placa, ds, hoje, doAlerta(x.placa) ? refP(x.placa,d0) : '', larg>=70)}${comV(x.placa)?PG.faixas(vj.get(x.placa), ds, larg):''}</div></div>`; };
  // cavalo cadastrado só na Programação: a linha tem apenas a viagem
  const extra = PG && !C.st && !C.grid && !C.op ? PG.soAqui(vj).filter(p=> comV(p) && (!q || sem(p).includes(q))).map(p=>`<div class="cp-r temv"><div class="cp-n"><div class="cp-nm"><b>${esc(p)}</b><span>só na Programação</span></div></div><div class="cp-l">${PG.faixas(vj.get(p), ds, larg)}</div></div>`).join('') : '';
  const ops = [...new Set(ativos().map(x=> x.operacao).filter(Boolean))].sort((a,b)=> a.localeCompare(b)), opc = (l, s)=> l.map(([k,t])=>`<option value="${esc(k)}" ${k===s?'selected':''}>${esc(t)}</option>`).join('');
  const semM = topo.filter(t=> { const q = stC(t.x.placa, refP(t.x.placa,d0)); return q && q.codigo==='I|SEM MOTORISTA'; }).length, fer = topo.filter(t=> { const q = stC(t.x.placa, refP(t.x.placa,d0)); return q && q.codigo==='I|FERIAS'; }).length;
  const resumo = noDem ? 'por data de coleta' : C.al==='falta' ? `${semM} sem motorista · ${fer} de férias · ${topo.length-semM-fer} de folga` : 'meta do dia × dias seguidos parados';
  const rolagem = $$('.cp-pn:not(.cp-hr) .cp-rola', v).map(e=> [e.scrollTop, e.scrollLeft]);
  v.innerHTML = `
    <div class="cp-barra">${botoesEscala()}<span class="cp-datas"><input type="date" id="cp-ini" aria-label="Início do período" min="${INICIO}" max="${hoje}" value="${ds[0]}"><span>até</span><input type="date" id="cp-fim" aria-label="Fim do período" min="${INICIO}" max="${maxFim()}" value="${ds[n-1]}"></span><small class="cp-qt">(${n} ${n>1?'dias':'dia'} · máx ${MAXD})</small>
      <span class="cp-per"><button class="cp-b" type="button" id="cp-ant" ${ds[0]>INICIO?'':'disabled'} aria-label="${C.mes?'Mês':'Período'} anterior" title="${C.mes?'Mês':'Período'} anterior">‹</button><button class="cp-b" type="button" id="cp-hoje" title="O mês corrente inteiro, com hoje à vista">Mês atual</button><button class="cp-b" type="button" id="cp-prox" ${C.fim<hoje?'':'disabled'} aria-label="${C.mes?'Mês':'Período'} seguinte" title="${C.mes?'Mês':'Período'} seguinte">›</button></span>
      <select id="cp-op" aria-label="Operação"><option value="">Todas as operações</option>${opc(ops.map(o=>[o,o]), C.op)}</select>
      <span class="cp-eq"><select id="cp-grid" aria-label="Equipe"><option value="">Todas as equipes</option>${opc(Object.keys(S.grids).map(g=>[g,gridNome(g)]), C.grid)}</select><button type="button" id="cp-eqs" aria-label="O que são as equipes" title="O que são ${esc(Object.keys(S.grids).slice(0,2).map(gridNome).join(', '))}…?">?</button></span>
      <input type="search" id="cp-busca" placeholder="Buscar placa ou motorista" value="${esc(C.busca)}">
      <span class="cp-zoom" role="group" aria-label="Zoom da linha do tempo"><button type="button" id="cp-zm" ${zoomI()?'':'disabled'} aria-label="Diminuir zoom" title="Diminuir zoom">−</button><b>${Math.round(z*100)}%</b><button type="button" id="cp-zp" ${zoomI()<ZOOM.length-1?'':'disabled'} aria-label="Aumentar zoom" title="Aumentar zoom">+</button></span>
      <span class="cp-so">🔒 só você vê</span>${PG?`<button class="cp-b" type="button" id="cp-prog" title="Demanda, carreta, cavalo, motorista e saída">Programação${PG.abertas()?` <b>${PG.abertas()}</b>`:''}</button>`:''}<button class="cp-b" type="button" id="cp-par">Parâmetros</button><button class="cp-b" type="button" id="cp-log">Log</button><button class="cp-b cp-pri" type="button" id="cp-dim">Dimensionamento</button></div>
    <div class="cp-paineis" style="--div:${fracao()*100}%;${varF()}">
    <section class="cp-pn cp-pn1" aria-label="Descobertos"><header><h3>Descobertos</h3>${PG?`<button type="button" class="cp-chip ${noDem?'on':''}" data-ca="dem" aria-pressed="${noDem}" ${desc.length?'':'disabled'} title="O cliente pediu e ainda falta conjunto, carreta, cavalo ou motorista"><i style="background:#c4473f"></i>Demanda sem conjunto <b>${desc.length}</b></button>`:''}${al.map(a=>`<button type="button" class="cp-chip ${C.al===a.k?'on':''}" data-ca="${a.k}" aria-pressed="${C.al===a.k}" title="${esc(a.nome+': '+a.desc())}"><i style="background:${COR_GR[a.cor]}"></i>${a.nome} <b>${a.m.size}</b><em>${fRk(a.valor)}</em></button>`).join('')}<select id="cp-ordt" aria-label="Ordem dos descobertos">${opc(Object.entries(ORDT), ordt)}</select>
      <span class="cp-dir" title="Faturamento que deixou de entrar pela meta do dia, não custo de caixa."><b class="cp-dia">${dm(d0)}</b>${resumo}</span></header>
      <div class="cp-rola"><div class="cp-in" style="--n:${n};--z:${z}">${eixo(noDem ? `${dl.length} ${dl.length===1?'demanda':'demandas'} <small>coletas por dia →</small>` : `${topo.length} ${topo.length===1?'conjunto':'conjuntos'} <small>descobertos por dia →</small>`, contT, c=> c.p+(c.p===1?' descoberto':' descobertos'))}<div class="cp-corpo">${fundo}${dl.map(t=> PG.linhaDesc(t, ds, larg)).join('') || topo.map(({x,i})=> linha(x, `<em class="cp-bd" title="Meta dos dias parados">${fRk(i.valor)}</em><em class="cp-ct" title="Dias seguidos parado">${i.n}${i.mais?'+':''}d</em>${valeA(ALERTAS[0], x.placa, refP(x.placa,d0))?`<button type="button" class="cp-cob ${C.cob===x.placa?'on':''}" data-cob="${esc(x.placa)}" aria-pressed="${C.cob===x.placa}" title="Ver quem pode cobrir. Só consulta: não grava a troca">Cobrir</button>`:''}`, C.cob===x.placa?'sel':'')).join('') || '<div class="cp-nada">Nada descoberto nesse critério.</div>'}</div></div></div></section>
    <div class="cp-div" id="cp-div" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Altura dos painéis" aria-valuemin="15" aria-valuemax="85" aria-valuenow="${Math.round(fracao()*100)}" title="Arraste para redimensionar os painéis"></div>
    <section class="cp-pn cp-pn2" aria-label="${cob?'Quem pode cobrir':'Todos os conjuntos'}">${cob ? `<header><h3>Quem pode cobrir ${esc(cob.placa)}</h3><button type="button" class="cp-chip on" id="cp-sair">Voltar para todos ✕</button><span class="cp-txt">${cobre.length} ${cobre.length===1?'motorista':'motoristas'} da equipe ${esc(gridNome(cob.grid))} com o conjunto parado em ${dm(d0)}. Só consulta: esta tela ainda não grava a troca. Confirme antes, a folga pode não ter sido lançada.</span></header>`
      : `<header><h3>Conjuntos</h3>${ORDEM_G.map(k=>`<button type="button" class="cp-chip ${C.st===k?'on':''}" data-cs="${k}" aria-pressed="${C.st===k}"><i style="background:${COR_GR[k]}"></i>${esc(nomeG(k))} <b>${conta(k)}</b></button>`).join('')}${nV?`<button type="button" class="cp-chip ${C.prg?'on':''}" id="cp-prg" aria-pressed="${!!C.prg}" title="Conjuntos com viagem da Programação no período">Com viagem <b>${nV}</b></button>`:''}<select id="cp-ord" aria-label="Ordem">${opc(Object.entries(ORD), ord)}</select><span class="cp-dir"><b>${fP(lanc?rod/lanc:null)}</b> ${lanc<T?'dos lançados':'da frota'} rodando em ${dm(d0)}</span></header>`}
      <div class="cp-rola"><div class="cp-in" style="--n:${n};--z:${z}">${eixo((cob?'motorista e conjunto':fN(lista.length)+' conjuntos')+(cob?'':' <small>parados por dia →</small>'), cob?new Map():cont, c=> `${c.p} parados de ${c.l} conjuntos lançados`)}<div class="cp-corpo">${fundo}${cob ? cobre.map(({y,cota,s:st,n:k})=> linha(y, `<em class="${cota?'cp-bd':''}" title="Por que o conjunto dele está parado">${esc(cota?'sem cota':CURTO[st.codigo]||st.nome)} ${k}d</em>`, 'mot')).join('') || '<div class="cp-nada">Ninguém desta equipe com o conjunto parado neste dia. Todos já estão com viagem, de folga ou descansando.</div>'
        : lista.map(x=> linha(x, `<button type="button" class="cp-gd" data-cg="${esc(x.grid)}" title="Equipe ${esc(gridNome(x.grid))}${progDe(x.grid)?' · programador: '+esc(progDe(x.grid)):''}. Clique para ver a equipe">${esc(gridNome(x.grid))}</button><em class="cp-ct" title="Dias rodando no período">${fP(usoDe.get(x.placa))}</em>`)).join('') + extra || '<div class="cp-nada">Nenhum conjunto com esses filtros.</div>'}</div></div></div></section></div>`;
  $$('.cp-rola', v).forEach((e,i)=>{ if(rolagem[i]){ e.scrollTop = rolagem[i][0]; e.scrollLeft = rolagem[i][1]; } else e.scrollLeft = e.scrollWidth;
    if(C.centra && ih>=0) e.scrollLeft = (ih+1)*larg-(e.clientWidth-(innerWidth<=640?132:300))*.75; }); C.centra = false;      // ao abrir, hoje à vista, com um pouco do que vem
  // os dois painéis andam juntos na horizontal
  const [r1, r2] = $$('.cp-rola', v), junto = (a,b)=> a.addEventListener('scroll', ()=>{ fechaCartao(); if(b.scrollLeft!==a.scrollLeft) b.scrollLeft = a.scrollLeft; }, { passive:true }); junto(r1,r2); junto(r2,r1);
  $('#cp-dim', v).addEventListener('click', ()=>{ C.modo = 'dim'; uso('dimensionamento'); render(); inicio(); }); ligaTroca(v);
  $('#cp-log', v).addEventListener('click', modalLog); const bp = $('#cp-prog', v), bv = $('#cp-prg', v); if(bp) bp.addEventListener('click', ()=> PG.abrir('prog')); if(bv) bv.addEventListener('click', ()=>{ C.prg = !C.prg; telaTracking(v); }); $$('[data-vj]', v).forEach(b=> b.addEventListener('click', ()=> PG.modalViagem(b.dataset.vj))); $$('[data-rs]', v).forEach(b=> b.addEventListener('click', ()=> PG.resolve(b.dataset.rs))); $$('.cp-dr [data-ab]', v).forEach(b=> b.addEventListener('click', ()=> PG.abre(b.dataset.ab)));
  // vendo um mês inteiro, as setas andam de mês em mês; com datas escolhidas, andam o mesmo número de dias
  const per = (id, f)=> $(id, v).addEventListener('click', async e=>{ e.currentTarget.disabled = true; C.dia = ''; const [z,k,m=''] = f(); if(await ir(z,k,m)){ C.segue = m ? (m===mesHoje()?'mes':'') : z===hojeISO() ? 'hoje' : ''; C.centra = C.segue==='mes'; } render(); });
  per('#cp-ant', ()=> C.mes ? doMes(mesMais(C.mes,-1)) : [[somaDias(C.fim,-C.n), somaDias(INICIO,C.n-1)].sort()[1], C.n]); per('#cp-prox', ()=> C.mes ? doMes(mesMais(C.mes,1)) : [[somaDias(C.fim,C.n), hoje].sort()[0], C.n]); per('#cp-hoje', ()=> doMes(mesHoje()));
  const di = $('#cp-ini', v), df = $('#cp-fim', v), troca = (el,m)=> el.addEventListener('change', ()=>{ if(el.value && !el.validity.rangeUnderflow && !el.validity.rangeOverflow) periodo(di.value, df.value, m); }); troca(di,'ini'); troca(df,'fim');
  const b = $('#cp-busca', v); b.addEventListener('input', ()=>{ C.busca = b.value; clearTimeout(C.t); C.t = setTimeout(()=>{ if(S.view!=='capacity' || C.modo!=='tracking') return; telaTracking(v); const x = $('#cp-busca', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); });
  $('#cp-grid', v).addEventListener('change', e=>{ C.grid = e.target.value; telaTracking(v); });
  $('#cp-eqs', v).addEventListener('click', modalEquipes);
  $('#cp-op', v).addEventListener('change', e=>{ C.op = e.target.value; telaTracking(v); });
  $('#cp-par', v).addEventListener('click', abrePar);
  if(!cob) $('#cp-ord', v).addEventListener('change', e=>{ guarda('ord', e.target.value); telaTracking(v); });
  $('#cp-ordt', v).addEventListener('change', e=>{ guarda('ordt', e.target.value); telaTracking(v); });
  // o zoom segura no centro o dia que a pessoa estava olhando
  const zoom = (id, k)=> $(id, v).addEventListener('click', ()=>{ const r = $('.cp-rola', v), c = (r.scrollLeft+r.clientWidth/2)/r.scrollWidth; guarda('z', Math.min(ZOOM.length-1, Math.max(0, zoomI()+k))); telaTracking(v); $$('.cp-rola', v).forEach(e=> e.scrollLeft = c*e.scrollWidth - e.clientWidth/2); const x = $(id, v); if(!x.disabled) x.focus(); });
  zoom('#cp-zm', -1); zoom('#cp-zp', 1);
  const dv = $('#cp-div', v), cx0 = $('.cp-paineis', v), poe = f =>{ const x = Math.min(.85, Math.max(.15, f)); cx0.style.setProperty('--div', x*100+'%'); dv.setAttribute('aria-valuenow', Math.round(x*100)); UI.div = x; };
  dv.addEventListener('pointerdown', e=>{ e.preventDefault(); dv.setPointerCapture(e.pointerId); const mv = m =>{ const r = cx0.getBoundingClientRect(); poe((m.clientY-r.top)/r.height); }, fim = ()=>{ dv.removeEventListener('pointermove', mv); guarda('div', UI.div); }; dv.addEventListener('pointermove', mv); dv.addEventListener('pointerup', fim, { once:true }); dv.addEventListener('pointercancel', fim, { once:true }); });
  dv.addEventListener('keydown', e=>{ const k = { ArrowUp:-.05, ArrowDown:.05 }[e.key]; if(k){ e.preventDefault(); poe(fracao()+k); guarda('div', UI.div); } });
  $$('[data-ca]', v).forEach(x=> x.addEventListener('click', ()=>{ C.al = C.al===x.dataset.ca ? '' : x.dataset.ca; C.cob = ''; uso('alerta', { k:C.al }); telaTracking(v); }));
  $$('[data-cs]', v).forEach(x=> x.addEventListener('click', ()=>{ C.st = C.st===x.dataset.cs ? '' : x.dataset.cs; uso('filtro', { k:C.st }); telaTracking(v); }));
  $$('[data-cd]', v).forEach(x=> x.addEventListener('click', ()=>{ C.dia = x.dataset.cd; telaTracking(v); }));
  const poeCob = p =>{ C.cob = C.cob===p ? '' : p; if(C.cob) uso('cobrir'); telaTracking(v); const s2 = $('.cp-pn2', v), k = $$('.cp-rola', s2)[0]; k.scrollTop = 0; if(C.cob && innerWidth<=980) s2.scrollIntoView({ block:'start' }); };
  $$('[data-cob]', v).forEach(x=> x.addEventListener('click', ()=> poeCob(x.dataset.cob)));
  const sair = $('#cp-sair', v); if(sair) sair.addEventListener('click', ()=> poeCob(C.cob));
  if(!C.liga){ C.liga = true;   // um ouvinte só para a tela toda, em vez de um por bloco
    v.addEventListener('click', e=>{ const h = e.target.closest('[data-h]'); if(h){ abreCartao(h, e.clientX); return; }
      const t = e.target.closest('[data-ct],[data-cf],[data-cg]'); if(!t) return; fechaCartao();
      if(t.dataset.ct){ const [p,a,z] = t.dataset.ct.split('|'); modalDias(p,a,z); } else if(t.dataset.cf) modalResumo(t.dataset.cf); else modalGrid(t.dataset.cg); });
    v.addEventListener('mouseover', e=>{ const t = e.target.closest('.cp-bl'); if(t) abreCartao(t, e.clientX); else fechaCartao(); });
    v.addEventListener('mouseleave', fechaCartao);
    v.addEventListener('focusin', e=>{ if(e.target.matches('.cp-bl:focus-visible')) abreCartao(e.target); });
    v.addEventListener('focusout', fechaCartao);
    addEventListener('keydown', e=>{ if(e.key==='Escape') fechaCartao(); });
    // a linha de agora anda sozinha
    setInterval(()=>{ if(S.view!=='capacity') return; const h = $('.cp-rel'); if(h) h.textContent = relTopo(); if(C.modo==='hora') return $('#modal-root').firstChild ? 0 : telaLocal(v); if(C.modo==='montar'){ if(!$('#modal-root').firstChild && !(document.activeElement && document.activeElement.matches('input,select') && M.sit===situ())) telaLocal(v); return; } if(C.modo!=='tracking') return; const l = janela(), i = l.indexOf(hojeISO()); if(i<0) return; const x = (i+agoraFr())/l.length*100+'%'; $$('.cp-agora,.cp-hora', v).forEach(e=>{ e.style.left = x; if(e.matches('.cp-hora')) e.textContent = 'agora '+hhmm(); }); }, 60000);
  }
}
const inicio = ()=>{ scrollTo(0,0); const c = $('.content'); if(c) c.scrollTop = 0; };
const chaveB = (p,d)=>{ const g = gC(p,d); return g==='rodando'||g==='vazio' ? g : stC(p,d).codigo; };
// dias rodando seguidos viram um bloco só; as paradas ficam separadas por situação. Depois de hoje só aparece o que já foi lançado.
function trechos(p, ds, hoje){
  const t = []; let cur = null;
  ds.forEach((d,i)=>{ const k = chaveB(p,d); if(d>hoje && k==='vazio'){ cur = null; return; } if(cur && cur.k===k) cur.f = i; else { cur = { k, g:gC(p,d), s:stC(p,d), i, f:i }; t.push(cur); } });
  return t;
}
// "crit" = dia do alerta, que ganha o "!". Faixa escura no topo = dia com observação.
function barras(p, ds, hoje, crit, larga){
  const n = ds.length;
  return trechos(p, ds, hoje).map(b=>{ const len = b.f-b.i+1, rv = b.g==='rodando'||b.g==='vazio', nome = rv ? nomeG(b.g) : b.s.nome, curto = rv ? '' : CURTO[b.k]||b.s.nome;
    const tip = `${nome} · ${len} ${len>1?'dias':'dia'} (${dm(ds[b.i])}${len>1?' a '+dm(ds[b.f]):''})`, urg = crit && ds[b.i]<=crit && ds[b.f]>=crit;
    let ob = '', o = null; const faixa = ()=>{ if(o){ ob += `<i style="left:${o[0]/len*100}%;width:${(o[1]-o[0]+1)/len*100}%"></i>`; o = null; } };
    for(let i=b.i;i<=b.f;i++){ const r = C.dias.get(p+'|'+ds[i]); if(r && r.obs){ if(o) o[1] = i-b.i; else o = [i-b.i,i-b.i]; } else faixa(); } faixa();
    return `<button type="button" class="cp-bl ${b.g==='vazio'?'vz':b.g==='rodando'?'rd':''} ${urg?'ur':''} ${ds[b.i]>hoje?'ag':''}" style="left:${b.i/n*100}%;width:${len/n*100}%;${estC(corDe(b.s), urg)}" data-ct="${esc(p)}|${ds[b.i]}|${ds[b.f]}" aria-label="${esc(p+': '+tip)}">${ob}<span>${esc((len>=2||larga)&&curto?curto+(len>=3?' · '+len+'d':''):'')}</span>${urg?'<u>!</u>':''}</button>`; }).join('');
}

/* ---------- cartão ao passar o mouse ---------- */
const viagens = (p,a,z)=> (C.cte.get(p)||[]).filter(f=> f.emissao>=a && f.emissao<=z);
const rota = f => [f.coleta, f.entrega].filter(Boolean).join(' → ') || 'rota não informada';
const diasDe = (a,z)=>{ const l = []; for(let d=a; d<=z; d=somaDias(d,1)) l.push(d); return l; };
const metaPar = (x,l)=> l.filter(d=> d<=hojeISO()).reduce((t,d)=> t+metaDia(x,d), 0);
function cartaoHTML(p,a,z){
  const x = ativos().find(y=> y.placa===p); if(!x) return ''; const l = diasDe(a,z), k = chaveB(p,a), g = gC(p,a), s = stC(p,a), vi = viagens(p,a,z), fat = vi.reduce((t,f)=> t+(+f.valor||0), 0);
  let de = a; while(k!=='vazio' && somaDias(de,-1)>=C.ini0 && chaveB(p,somaDias(de,-1))===k) de = somaDias(de,-1);   // o trecho pode ter começado antes do período da tela
  const obs = l.map(d=> C.dias.get(p+'|'+d)).filter(r=> r && r.obs).reverse(), ult = l.map(d=> C.dias.get(p+'|'+d)).filter(r=> r && r.status && r.atualizado_em).sort((m,n)=> m.atualizado_em<n.atualizado_em?1:-1)[0];
  const tot = entre(de,z), por = {}; if(g==='rodando') l.forEach(d=>{ const n = stC(p,d).nome; por[n] = (por[n]||0)+1; });
  return `<p class="t">${esc(p)}</p><p class="m">${esc(semMot(x)?'motorista não cadastrado':x.motorista)} · ${esc(gridNome(x.grid))}</p>
    <p class="s"><i style="background:${corDe(s)}"></i><b>${esc(g==='rodando'||g==='vazio'?nomeG(g):s.nome)}</b>${a>hojeISO()?' <em>programado</em>':''}</p>
    <p>${dm(de)}${de!==z?' — '+dm(z):''} · ${tot} ${tot>1?'dias':'dia'}${de<a?' <span class="m">(começou antes do período)</span>':''}</p>
    ${g==='rodando' ? `<ul>${Object.entries(por).sort((m,n)=> n[1]-m[1]).map(([n,c])=>`<li>${esc(n)} <b>${c}d</b></li>`).join('')}</ul>` : g!=='vazio' && a<=hojeISO() ? `<p>${fR(metaPar(x, diasDe(de,z)))} <span class="m">de meta nesses dias</span></p>` : ''}
    ${vi.length ? `<div class="b"><p><b>${vi.length} CT-e${vi.length>1?'s':''} · ${fR(fat)}</b></p>${vi.slice(-3).reverse().map(f=>`<p>${dm(f.emissao)} ${esc(rota(f))}${f.cliente?`<br><span class="m">${esc(f.cliente)}</span>`:''}</p>`).join('')}${vi.length>3?`<p class="m">+ ${vi.length-3} anteriores (clique para ver)</p>`:''}</div>` : ''}
    ${obs.length ? `<div class="b">${obs.slice(0,3).map(r=>`<p class="o">${esc(r.obs)}<br><span class="m">${dm(r.dia)}</span></p>`).join('')}${obs.length>3?`<p class="m">+ ${obs.length-3} observações (clique para ver)</p>`:''}</div>` : ''}
    ${ult ? `<p class="m">Lançado por ${esc(quem(ult.atualizado_por))} · ${quando(ult.atualizado_em)}</p>` : ''}`;
}
let cartao = null;
function abreCartao(t, x){
  if(cartao && cartao.alvo===t) return; fechaCartao(); const html = t.dataset.h ? cartaoHora(t.dataset.h) : !t.dataset.ct ? '' : cartaoHTML(...t.dataset.ct.split('|')); if(!html) return;
  const c = document.createElement('div'); c.className = 'cp-cartao'; c.setAttribute('role','tooltip'); c.innerHTML = html; document.body.appendChild(c); cartao = { el:c, alvo:t };
  const r = t.getBoundingClientRect(), w = c.offsetWidth, h = c.offsetHeight, px = x==null ? r.left : x-24;
  c.style.left = Math.max(8, Math.min(px, innerWidth-w-8))+'px'; c.style.top = (r.bottom+4+h<=innerHeight-8 ? r.bottom+4 : Math.max(8, r.top-h-4))+'px';
}
function fechaCartao(){ if(cartao){ cartao.el.remove(); cartao = null; } }

/* ---------- visão por hora: DEMONSTRAÇÃO ----------
   A planilha só diz a situação do dia. Aqui os conjuntos e as horas são inventados, para ver como fica quando houver a API do veículo.
   Não usa nenhum dado da Transpanorama. Quando a API chegar, basta trocar planoDia() pela leitura real: a tela já desenha por hora. */
const botoesEscala = ()=> `<span class="cp-troca" role="group" aria-label="Escala da linha do tempo">${[['tracking','Dia']].concat(V?[['hora','Hora (exemplo)'],['montar','Viagens (exemplo)']]:[]).map(([k,t])=>`<button type="button" data-modo="${k}" class="${C.modo===k?'on':''}" aria-pressed="${C.modo===k}">${t}</button>`).join('')}</span>`;
const ligaTroca = v => $$('[data-modo]', v).forEach(b=> b.addEventListener('click', ()=>{ if(C.modo===b.dataset.modo) return; fechaCartao(); C.modo = b.dataset.modo; uso('escala', { k:C.modo }); render(); inicio(); }));
const TIPOH = { dir:['Dirigindo','#5b8fc4'], par:['Parada obrigatória','#c08a2c'], ref:['Refeição','#b99a4a'], carga:['Carga e descarga','#3f8f97'], desc:['Descanso','#7d6bb5'], livre:['Livre, sem viagem','#8fa39a'], ocio:['Ocioso','#c4473f'], manut:['Manutenção','#b67a45'], folga:['Folga','#9a8fc0'], via:['Viagem alocada','#3a7f9c'] };
/* Alertas = as exceções da operação. Cada um tem dois tempos, em minutos depois que o limite passou: avisar o motorista (repete até ele
   resolver) e passar para o operador. mot:null = não avisa o motorista. Tudo muda na tela Parâmetros.
   Lei 13.103/2015, carga: no máximo 5h30 dirigindo sem parar, 30 min de parada dentro de cada 6 h (pode dividir) e 11 h de descanso. */
const ALH = [
  { k:'tarde', nome:'Saída atrasada', o:'O caminhão não se moveu na hora programada', caso:'Saída prevista 09:00', def:{ mot:5, rep:5, op:15 }, msg:'sua saída estava prevista para {ref} e o caminhão ainda não se moveu. Está tudo certo?' },
  { k:'par', nome:'Parada acima do limite', o:'Passou do tempo da parada obrigatória', un:'min', dica:'Tempo da parada', caso:'Parou 09:00', def:{ lim:15, mot:5, rep:5, op:15 }, msg:'sua parada passou do tempo previsto às {ref}. Consegue seguir viagem?' },
  { k:'proib', nome:'Parada em local proibido', o:'Parou dentro de uma área marcada como proibida', caso:'Parou 09:00', seg:true, def:{ mot:null, rep:3, op:0 }, msg:'você parou em um local não autorizado às {ref}. Siga até um ponto permitido.' },
  { k:'dir', nome:'Direção sem parar', o:'Dirigindo sem pausa, chegando perto das 5h30 da lei', un:'h', dica:'Avisar com', caso:'Dirigindo desde 09:00', seg:true, def:{ lim:5, mot:0, rep:5, op:10, zap:false }, msg:'você está perto do limite de direção sem pausa desde {ref}. Pare no próximo ponto seguro.' },
  { k:'rota', nome:'Desvio de rota', o:'Saiu do caminho planejado', un:'km', dica:'Distância aceita', caso:'Desviou 09:00', seg:true, def:{ lim:5, mot:null, rep:5, op:0 }, msg:'você saiu da rota planejada às {ref}. Aconteceu alguma coisa?' },
  { k:'enc', nome:'Viagem encavalada', o:'O atraso vai invadir a próxima viagem', un:'min', dica:'Atraso aceito', caso:'Atraso percebido 09:00', def:{ lim:15, mot:null, rep:5, op:0 }, msg:'sua próxima viagem deve atrasar.' },
  { k:'curto', nome:'Descanso curto', o:'Menos descanso que o mínimo até a próxima saída', un:'h', dica:'Descanso mínimo', caso:'Percebido 09:00', def:{ lim:11, mot:null, rep:5, op:0 }, msg:'seu descanso está abaixo do mínimo.' } ];
/* a base do exemplo: conjuntos, motoristas e viagens de viagens.js, gravados neste navegador. Hora e Viagens leem o mesmo registro. */
const V = window.FR_viagens, CH = 'frt_cp_viagens', ger = {};
const E = V && V.criar({ ler:()=> localStorage.getItem(CH), escrever:t=> localStorage.setItem(CH, t), copia:t=> localStorage.setItem(CH+'_copia', t), relogio:()=> V.deISO(hojeISO())+agoraFr()*24, regras:()=>({ descanso:P.curto.lim, tarde:P.tarde }),
  gerado:(i, X)=>{ const k = i+'|'+X.dia0+'|'+X.h0; if(!ger[k]){ const l = [], d0 = V.deISO(X.dia0)-24; linhaH(i, [-1,0,1].map(q=> somaDias(X.dia0,q)), X).forEach(b=>{ if(['livre','desc','folga'].includes(b.t)) return; const u = l[l.length-1], a = b.a+d0, z = b.z+d0; if(u && a-u.z<6) u.z = z; else l.push({ a, z }); }); ger[k] = l; } return ger[k]; } });
// todo botão passa por aqui: grava, lê de volta e só então redesenha. Se não der, diz o motivo e nada muda.
// M.rev é a versão que está na tela: se outra aba gravou no meio, recusa. O mesmo clique repetido em meio segundo é ignorado.
// redesenha a Hora sem perder a rolagem (a horizontal a própria tela guarda) nem o foco de quem está usando
function mantem(v, fn){
  const y = $$('.cp-rola', v).map(q=> q.scrollTop), a = document.activeElement, k = a && v.contains(a) ? a.id ? '#'+CSS.escape(a.id) : Object.keys(a.dataset).filter(q=> a.dataset[q]).map(q=> `[data-${q}="${CSS.escape(a.dataset[q])}"]`).join('') : '';
  fn(); $$('.cp-rola', v).forEach((q,i)=>{ if(y[i]) q.scrollTop = y[i]; }); const f = k && $(k, v); if(f) f.focus({ preventScroll:true });
}
let tG = 0, uG = '';
// o segundo clique de um clique duplo não pode cair no que apareceu embaixo do dedo. Clique legítimo, noutro botão, passa
document.addEventListener('click', e=>{ if(e.detail>1 && Date.now()-tG<500){ e.preventDefault(); e.stopPropagation(); } }, true);
function grava(o, p, ok, erro){
  const chave = o+JSON.stringify(p); if(chave===uG && Date.now()-tG<500) return false;
  try{ E.fazer(o, p, M.rev); }catch(e){ if(e.mudou && erro) M.rev = e.rev; if(erro){ erro.textContent = e.mudou ? 'Isto mudou em outra aba. O que você preencheu continua aqui: confira e clique de novo para gravar.' : e.message; if(e.pode){ const f = $('#ph-fw'); if(f) f.hidden = false; } } else recusou(e.message); return false; }
  tG = Date.now(); uG = chave; M.mais = false; uso('viagem', { k:o }); const u = E.ultimo(); M.aviso = ok ? { t:typeof ok==='function' ? ok() : ok, caiu:u.caiu, rev:u.txt?u.rev:null } : null;
  render(); return true;
}
const recusou = t =>{ M.aviso = { t, ruim:true, caiu:[] }; render(); };
// o que acabou de ser gravado, o efeito nas outras viagens e o Desfazer. Fica até a próxima ação ou até fechar. No computador ocupa o lugar
// da faixa de demonstração, para nenhuma linha mudar de lugar; no celular e no tablet fica presa embaixo, à vista de quem tocou
const avisoG = ()=>{ const a = M.aviso; return a ? `<div class="cp-av2 ${a.ruim?'ruim':''}" role="${a.ruim?'alert':'status'}"><span><b>${a.ruim?'':'✓ '}${esc(a.t)}</b>${[[true,'Voltou para descoberta'],[false,'Também pede atenção']].map(([q,t])=>{ const l = a.caiu.filter(c=> c.desc===q); return l.length ? ` <em>${t}: ${esc(l.map(c=> c.cli+' ('+c.txt+')').join('; '))}.</em>` : ''; }).join('')}</span>${!a.ruim && a.rev!=null && a.rev===E.dados().rev?'<button type="button" class="cp-b" data-desf>Desfazer</button>':''}<button type="button" class="cp-b" data-fav aria-label="Fechar aviso">✕</button></div>` : ''; };
const demoG = t => `<div class="cp-topo ${M.aviso?'tem':''}"><p class="cp-demo"><b>Demonstração.</b> ${t} ${avisoDia()}</p>${avisoG()}</div>`;
const ligaDesf = v => { $$('[data-fav]', v).forEach(b=> b.addEventListener('click', ()=>{ M.aviso = null; render(); })); $$('[data-desf]', v).forEach(b=> b.addEventListener('click', ()=>{ try{ E.desfazer(); }catch(e){ recusou(e.message); return; } M.aviso = { t:'Desfeito. Voltou como estava.', caiu:[], rev:null }; if(M.sel && !E.achar('via',M.sel)) M.sel = ''; uso('viagem', { k:'desfazer' }); render(); })); };
const situ = ()=> E.dados().via.map(x=>{ const e = E.estado(x); return x.id+e.e+(e.seu?1:0)+(e.falta||''); }).join();
if(V) addEventListener('storage', e=>{ if(e.key===CH && (C.modo==='hora'||C.modo==='montar')){ E.reler(); if($('#modal-root').firstChild) M.velha = true; else render(); } });
if(V) document.addEventListener('modal-fechou', ()=>{ if(M.velha){ M.velha = false; render(); } });
const irViagem = id =>{ const v = E.achar('via',id); if(!v) return; fechaCartao(); C.modo = 'montar'; M.sel = id; M.et = ''; M.aba = E.estado(v).falta==='mot' ? 'mot' : 'conj'; M.rolar = true; render(); inicio(); };
const nomeAl = k => ALH.find(a=> a.k===k).nome;
const lePar = ()=> Object.fromEntries(ALH.map(a=> [a.k, Object.assign({ on:true, sis:true, zap:true }, a.def, (UI.par||{})[a.k]) ]));
let P = lePar(); if(UI.lim) C.limite = UI.lim;
const H = { fim:'', z:2, al:'', top:'ab', ev:[], lista:[], ab:[], anc:null };
const hm = h => { const m = Math.round(h*60), x = ((m%1440)+1440)%1440; return String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0'); }, durH = h => { const m = Math.round(h*60); return m>=60 ? Math.floor(m/60)+'h'+(m%60?String(m%60).padStart(2,'0'):'') : m+'min'; };
// sorteio que sempre dá o mesmo resultado para o mesmo conjunto e dia
const sorte = t => { let h = 2166136261; for(const c of t) h = Math.imul(h^c.charCodeAt(0), 16777619); return ()=>{ h = Math.imul(h^(h>>>15), 2246822507); h ^= h>>>13; return ((h>>>0)%10000)/10000; }; };
const q4 = v => Math.round(v*4)/4;
// o dia de um conjunto de exemplo, em horas desde a meia-noite. "min" = hora em que o motorista fica livre do dia anterior.
// Cada atraso (saída tardia, parada que estourou) empurra o que vem depois; a folga entre as viagens absorve o que der.
// Hoje, sete conjuntos têm a cena montada em volta da hora em que a tela abriu, para haver sempre um exemplo vivo de cada alerta.
const CENA = [2,3,4,6,9,10,11], cinco = v => Math.floor(v*12)/12;
function cena(i, h){
  const b = (t,a,z,x)=> Object.assign({ t, a, z }, x), fim = a => [b('ref',a,a+1), b('dir',a+1,a+3), b('carga',a+3,a+4)];
  if(i===3){ const p = cinco(h-.1), a = h+.75; return [b('dir',a,a+3,{ prog:p, tarde:a-p }), ...fim(a+3)]; }
  if(i===4){ const p = cinco(h-.6), a = h+1; return [b('dir',a,a+3,{ prog:p, tarde:a-p }), ...fim(a+3)]; }
  if(i===2) return [b('carga',h-3,h-2), b('dir',h-2,h+1.5,{ km:16, desv:h-.12 }), ...fim(h+1.5)];
  if(i===6) return [b('dir',h-3,h-.45), b('par',h-.45,h+.5), b('dir',h+.5,h+2.5), ...fim(h+2.5)];
  if(i===9) return [b('dir',h-5.75,h+.5), ...fim(h+.5)];
  if(i===10) return [b('dir',h-2,h-.1), b('par',h-.1,h+.6,{ proib:true }), b('dir',h+.6,h+2.5), ...fim(h+2.5)];
  return [b('dir',h-3,h+.5), b('carga',h+.5,h+1.5), b('dir',h+1.5,h+4.5,{ prog:cinco(h+.75), enc:h+1.5-cinco(h+.75) })];
}
function planoDia(i, d, min, X){
  if(d>X.dia0 || V.LIVRES_DO_RELOGIO.includes(i) || i%8===5) return [];
  if(CENA.includes(i)){ if(d===X.dia0) return cena(i, X.h0); if(d===somaDias(X.dia0,-1)) return X.h0<10 ? [] : [{ t:'dir', a:6, z:10 }, { t:'ref', a:10, z:11 }, { t:'dir', a:11, z:15 }, { t:'carga', a:15, z:16.5 }]; }
  const r = sorte('ex'+i+'|'+d), sr = r();
  if(sr<.06) return d===X.dia0 ? [] : [{ t:'folga', a:0, z:24 }]; if(sr<.26) return [];
  const l = [], prog = q4(5+r()*4), sai = Math.max(prog + (r()<.2 ? q4(.75+r()*1.75) : 0), min); let t = sai, p = prog;
  const poe = (k, h, hp, x)=>{ h = q4(h); if(h>0){ l.push(Object.assign({ t:k, a:t, z:t+h }, x)); t += h; } p += q4(hp==null ? h : hp); };
  const tarde = sai-prog, longo = r()<.12;
  if(r()<.4) poe('carga', .75+r()*1.25);
  if(longo) poe('dir', 5.75+r()*.75);
  else { poe('dir', 2+r()*1.5); const est = r()<.22; poe('par', est ? .5+r()*.75 : .25, .25); poe('dir', 1.5+r()*1.5, null, r()<.14 ? { km:Math.round(8+r()*30), meio:true } : null); }
  poe('ref', 1); poe('dir', 1.5+r()*2); poe('carga', 1+r());
  if(p<16){ const ini2 = p+q4(.25+r()*1.75); if(t<ini2) poe('ocio', ini2-t, ini2-p); else p = ini2; poe('dir', 1.5+r()*2, null, { prog:ini2, enc:t-ini2 }); }
  if(tarde>0) Object.assign(l[0], { prog, tarde });
  return l;
}
// os blocos de um dia: sorteados + viagens do registro + oficina ou folga só no tempo que sobrar entre eles
function junta(plano, reg, k){
  const d = k*24, a0 = k<0 ? -1e6 : d, l = plano.concat(reg.via.filter(b=> b.a>=a0 && b.a<d+24 && b.z>d).map(b=> Object.assign({}, b, { a:Math.max(b.a,d)-d, z:b.z-d }, b.prog!=null ? { prog:b.prog-d } : null))).sort((x,y)=> x.a-y.a), o = [];
  reg.fora.forEach(f=>{ let a = Math.max(f.a-d, 0); const z = Math.min(f.z-d, 24); l.forEach(b=>{ if(b.a>=z || b.z<=a) return; if(b.a>a) o.push({ t:f.t, a, z:b.a }); a = Math.max(a, b.z); }); if(z>a) o.push({ t:f.t, a, z }); });
  return l.concat(o).sort((x,y)=> x.a-y.a);
}
// junta os dias: o que sobra entre o fim de um e a saída do outro é o descanso; muito tempo sem nada é motorista livre
// o que vem do registro: viagens do conjunto, oficina dele e ausência do titular. Horas contadas do primeiro dia da janela
function doRegistro(i, ds){
  const X = E.dados(), c = X.conj[i], t = E.achar('mot', c.tit), off = V.deISO(ds[0]), n = E.agora(), l = [], fora = [];
  X.via.forEach(v=>{ const e = E.estado(v); if(e.falta==='conj') return; E.trechos(v).forEach(q=>{ if(q.c!==c.id) return; let a = q.a, z = q.z; const x = { t:'via', vi:v.id, cli:v.cli };
    if(v.saiu==null && n>v.a){ a = n+.02; z = a+v.z-v.a; Object.assign(x, { prog:v.a-off, tarde:a-v.a }); } else if(v.saiu!=null && !v.tr.length && v.saiu-v.a>0) Object.assign(x, { prog:v.a-off, tarde:v.saiu-v.a });
    l.push(Object.assign(x, { a:a-off, z:z-off })); }); });
  c.par.forEach(f=> fora.push(['manut', f])); if(t) t.par.forEach(f=> fora.push(['folga', f]));
  return { via:l, fora:fora.map(([t,o])=>({ t, a:o.a-off, z:o.z-off })) };
}
function linhaH(i, ds, so){
  const X = so || E.dados(), reg = so ? { via:[], fora:[] } : doRegistro(i, ds), l = [], solto = t => t==='folga' || t==='manut'; let ant = null; const T = ds.length*24;
  const vao = (a,z,s)=>{ if(z>a) l.push({ t:z-a>18?'livre':'desc', a, z, solto:s }); };
  [-1,...ds.keys(),ds.length].forEach(k=>{ junta(planoDia(i, somaDias(ds[0],k), ant==null ? -99 : ant-k*24+6, X), reg, k).forEach(b=>{ b = Object.assign({}, b, { a:b.a+k*24, z:b.z+k*24 }); if(b.prog!=null) b.prog += k*24; if(b.desv!=null) b.desv += k*24; else if(b.meio) b.desv = (b.a+b.z)/2;
      if(solto(b.t) && ant!=null) b.a = Math.max(b.a, ant); if(b.z<=b.a) return; const u = l[l.length-1];
      if(ant!=null) vao(ant, b.a, solto(b.t) || solto(u.t)); const w = l[l.length-1]; if(w && w.t===b.t && w.z===b.a && solto(b.t)) w.z = b.z; else l.push(b); ant = b.z; }); });
  if(ant==null) ant = 0; vao(ant, T+24, true); return l;
}
// os alertas de um bloco até agora. ref = hora em que o limite passou; fase: mot (com o motorista), op (com o operador), fim (já passou), ok (tratado)
function eventosH(b, i, corte){
  const o = [], poe = (k, ref, fim)=>{ const p = P[k]; if(!p.on) return; const tm = p.mot==null ? null : ref+p.mot/60, to = ref+p.op/60, ini = tm==null ? to : Math.min(tm,to); if(corte<ini || fim<=ini) return;
      const id = i+'|'+k+'|'+somaDias(H.ds[0], Math.floor(ref/24))+'|'+hm(ref), tr = E.dados().trat[id], pz = tr && tr.prazo!=null ? tr.prazo-H.off : null, av = []; if(tm!=null) for(let t=tm; t<Math.min(to, fim, corte+.001) && av.length<20; t+=Math.max(1,p.rep)/60) av.push(t);
      o.push({ id, k, i, b, ref, fim, to, av, l:tr ? tr.l.map(q=> [q.h-H.off, q.q]) : [], pz, fase: pz!=null && (corte<pz || corte>=fim) ? 'ok' : corte>=fim ? 'fim' : pz!=null ? 'op' : corte>=to ? 'op' : 'mot' }); };
  if(b.tarde>0) poe('tarde', b.prog, b.a);
  if(b.enc*60>P.enc.lim) poe('enc', b.prog-2, b.a);                               // percebido até 2 h antes da saída
  if(b.a>=corte) return o;
  if(b.t==='par') b.proib ? poe('proib', b.a, b.z) : poe('par', b.a+P.par.lim/60, b.z);
  if(b.t==='dir'){ poe('dir', b.a+P.dir.lim, b.z); if(b.km>P.rota.lim) poe('rota', b.desv, b.z); }
  if(b.t==='desc' && !b.solto && b.z-b.a<P.curto.lim) poe('curto', b.a, b.z);
  return o;
}
const vivo = e => e.fase==='op' || e.fase==='mot';
const textoAl = e => { const b = e.b, ja = Math.min(b.z, H.corte)-b.a; return ({ par:()=>`Parado ${durH(ja)} (limite ${P.par.lim} min)`, proib:()=>`Parado ${durH(ja)} em local proibido`, dir:()=>`${durH(ja)} dirigindo sem parar (aviso com ${durH(P.dir.lim)})`, rota:()=>`${b.km} km fora da rota desde ${hm(b.desv)}`,
  tarde:()=> H.corte<b.a ? `Prevista para ${hm(b.prog)} e ainda não saiu` : `Saiu ${durH(b.tarde)} atrasado (previsto ${hm(b.prog)})`, enc:()=>`Próxima viagem prevista ${hm(b.prog)}, só deve começar ${hm(b.a)}`, curto:()=>`Descanso de ${durH(b.z-b.a)} (mínimo ${durH(P.curto.lim)})` })[e.k](); };
const segA = e => ALH.find(a=> a.k===e.k).seg ? 1 : 0;   // segurança passa na frente
const FASE = { mot:'com o motorista', op:'com o operador', fim:'encerrado', ok:'adiado' };
function cartaoHora(ch){
  if(ch[0]==='e'){ const e = H.ev[+ch.slice(1)]; return e ? `<p class="t">${esc(H.lista[e.i].mot)}</p><p><b>${nomeAl(e.k)}</b></p><p>${textoAl(e)}</p><p class="m">${e.av.length} ${e.av.length===1?'aviso':'avisos'} ao motorista · ${FASE[e.fase]}. Clique para tratar.</p>` : ''; }
  const quando2 = h => dm(somaDias(H.ds[0], Math.floor(h/24)))+' '+hm(h), ex = '<p class="m">Exemplo, não é dado real</p>';
  if(ch[0]==='v'){ const x = H.ab[+ch.slice(1)]; return x ? `<p class="t">${esc(x.v.cli)}</p><p>${x.v.org} → ${x.v.dest}</p><p>${quando2(x.a)} — ${quando2(x.z)} · ${durH(x.z-x.a)}</p><p><b>${esc(E.estado(x.v).txt)}</b></p>${ex}` : ''; }
  const [i,k] = ch.split('|').map(Number), x = H.lista[i], b = x && x.l[k]; if(!b) return ''; const [nome,cor] = TIPOH[b.t], fut = b.a>=H.corte, vi = b.vi && E.achar('via',b.vi);
  return `<p class="t">${esc(x.nome)}</p><p class="m">${esc(vi ? E.nome('mot',vi.m)||'sem motorista' : x.mot)}</p>${vi?`<p>${esc(vi.cli)} · ${vi.org} → ${vi.dest}</p>`:''}<p class="s"><i style="background:${cor}"></i><b>${nome}</b>${fut?' <em>programado</em>':''}</p><p>${quando2(b.a)} — ${quando2(b.z)} · ${durH(b.z-b.a)}</p>${b.ev.map(e=>`<p class="${vivo(e)?'cp-neg':''}">${textoAl(e)} · ${FASE[e.fase]}</p>`).join('')}${ex}`;
}
function telaHoras(v){
  fechaCartao();
  const hoje = hojeISO(); if(!H.fim || H.fim>hoje) H.fim = hoje; H.sim = E.dados().sim; const ds = H.ds = [-1,0,1].map(k=> somaDias(H.fim,k)), DH = 3, T = 72, ih = ds.indexOf(hoje), corte = H.corte = ih<0 ? T : Math.min(T-.1, (ih+agoraFr())*24+H.sim/60), z = ZOOM[H.z]; H.off = V.deISO(ds[0]);
  H.lista = E.dados().conj.map((c,i)=>({ nome:c.nome, mot:E.nome('mot',c.tit)||'sem motorista', l:linhaH(i,ds).filter(b=> b.z>0 && b.a<T).map(b=> Object.assign(b, { t: b.t==='ocio' && b.a>=corte ? 'livre' : b.t, ev:eventosH(b, i, corte) })) }));
  // a fila de exceções: segurança primeiro, depois a mais antiga
  H.ev = H.lista.flatMap(x=> x.l.flatMap(b=> b.ev)).filter(vivo).sort((a,b)=> segA(b)-segA(a) || a.ref-b.ref); const fila = k => H.ev.filter(e=> e.fase===k), topo = H.top==='ab' ? [] : fila(H.top);
  H.ab = E.dados().via.filter(x=> E.estado(x).e==='desc').map(x=>({ v:x, a:Math.max(0,x.a-H.off), z:x.z-H.off })).filter(x=> x.z>0 && x.a<T).sort((a,b)=> a.a-b.a);
  // o alerta conta de hoje em diante; o de ontem continua marcado no bloco
  H.lista.forEach(x=>{ x.dir = x.l.filter(b=> b.t==='dir').reduce((t,b)=> t+Math.max(0, Math.min(b.z,corte,48)-Math.max(b.a,24)), 0); x.al = new Set(x.l.filter(b=> b.z>24).flatMap(b=> b.ev.filter(e=> ih<0 || H.fim<hoje || vivo(e)).map(e=> e.k))); });
  const nAl = k => H.lista.filter(x=> x.al.has(k)).length, ordem = H.lista.map((x,i)=>({ i })).filter(o=> !H.al || H.lista[o.i].al.has(H.al));
  const base = innerWidth<=640 ? 20 : 26, nomeL = innerWidth<=640 ? 132 : 300, larg = Math.max((v.clientWidth-nomeL)/T*Math.max(1,z), base*z), passo = [1,2,3,4,6,12].find(p=> p*larg>=40) || 12;
  const pos = corte<T ? corte/T*100 : null, rol = $('.cp-hr .cp-rola', v), rolou = rol && rol.scrollLeft;
  const ag = hm(corte), eixo = (nome, marca)=> `<div class="cp-r cp-eixo"><div class="cp-n">${nome}</div><div class="cp-l">${ds.map((d,i)=>`<div class="cp-hd ${ehFolgaCal(d)?'fds':''}" style="left:${i/DH*100}%;width:${100/DH}%"><b>${esc(fDia(d))}${d===hoje?' · hoje':d>hoje?' · programado':''}</b></div>`).join('')}${Array.from({length:Math.ceil(T/passo)}, (_,i)=> i*passo).map(h=>`<span class="cp-hh" style="left:${h/T*100}%">${String(h%24).padStart(2,'0')}h</span>`).join('')}${pos!=null&&marca?`<span class="cp-hora" style="left:${pos}%">${H.sim?'simulado':'agora'} ${ag}</span>`:''}</div></div>`;
  const fundo = `<div class="cp-fundo" style="--n:${DH}" aria-hidden="true">${ds.map(d=>`<i class="cp-vd ${ehFolgaCal(d)?'fds':''}"></i>`).join('')}${pos!=null?`<b class="cp-agora" style="left:${pos}%"></b>`:''}</div>`;
  const bloco = (x,i,b,k)=>{ const a = Math.max(0,b.a), e = Math.min(T,b.z), w = (e-a)*larg, [n,c] = TIPOH[b.t], curto = { carga:'Carga', par:'Parada', livre:'Livre', via:b.cli }[b.t]||n, tem = b.ev.length, viv = b.ev.some(vivo), cabe = curto.length*6+(tem?30:16), fino = b.t==='desc'||b.t==='livre';
    const parte = (p0,p1,cl,txt)=> p1>p0 ? `<button type="button" class="cp-bl h-${b.t} ${cl} ${txt?'':'mini'} ${viv?'ur':''} ${H.al&&!b.ev.some(e=> e.k===H.al)?'off':''}" style="left:${p0/T*100}%;width:${(p1-p0)/T*100}%;--c:${c}" data-h="${i}|${k}" ${b.vi?`data-hv="${b.vi}"`:''} ${cl.includes('cont')?'tabindex="-1" aria-hidden="true"':`aria-label="${esc(x.nome+': '+n+', '+hm(b.a)+' a '+hm(b.z)+(tem?'. '+b.ev.map(textoAl).join('. '):''))}"`}><span>${esc(txt)}</span>${tem&&!cl.includes('cont')?`<u class="${viv?'':'f'}">!</u>`:''}</button>` : '';
    const rot = w>=cabe ? curto+(w>=cabe+46?' · '+durH(b.z-b.a):'') : '', gh = b.prog!=null && b.prog<b.a-.25 && b.prog>=0 && b.ev.some(e=> e.k==='tarde'||e.k==='enc') ? `<i class="cp-gh" style="left:${b.prog/T*100}%;width:${(a-b.prog)/T*100}%" title="Programado para ${hm(b.prog)}"></i>` : '';
    if(fino) return parte(a,e,a>=corte?'ag':'',rot); const m = Math.max(a, Math.min(e, corte)); return gh+(m>a ? parte(a,m,'',(m-a)*larg>=cabe?rot:'')+parte(m,e,'ag cont','') : parte(a,e,'ag',rot)); };
  v.innerHTML = `
    <div class="cp-barra">${botoesEscala()}<span class="cp-per"><button class="cp-b" type="button" id="hr-ant" aria-label="Dia anterior" title="Dia anterior">‹</button><button class="cp-b" type="button" id="hr-hoje">Hoje</button><button class="cp-b" type="button" id="hr-prox" ${H.fim<hoje?'':'disabled'} aria-label="Dia seguinte" title="Dia seguinte">›</button></span><small class="cp-qt">${dm(ds[0])} a ${dm(ds[2])}</small>
      <span class="cp-zoom" role="group" aria-label="Zoom das horas"><button type="button" id="hr-zm" ${H.z?'':'disabled'} aria-label="Diminuir zoom">−</button><b>${Math.round(z*100)}%</b><button type="button" id="hr-zp" ${H.z<ZOOM.length-1?'':'disabled'} aria-label="Aumentar zoom">+</button></span>${H.fim===hoje?`<button class="cp-b" type="button" id="hr-sim" title="Adianta o relógio do exemplo para ver o alerta passar do motorista para o operador">Simular +5 min</button>${H.sim?`<button class="cp-b" type="button" id="hr-agora">Voltar ao agora (+${H.sim} min)</button>`:''}`:''}<span class="cp-so">🔒 só você vê</span><button class="cp-b" type="button" id="cp-par">Parâmetros</button></div>
    ${demoG('Dados inventados; nenhuma mensagem é enviada. O que você clicar fica gravado neste navegador.')}
    <div class="cp-paineis" style="--div:34%"><section class="cp-pn cp-pn1 cp-hr" aria-label="O que precisa de atenção"><header><h3>Precisa de atenção</h3>${[['ab','Viagens descobertas',H.ab.length],['op','Com o operador',fila('op').length],['mot','Com o motorista',fila('mot').length]].map(([k,t,q])=>`<button type="button" class="cp-chip ${H.top===k?'on':''}" data-ht="${k}" aria-pressed="${H.top===k}">${t} <b>${q}</b></button>`).join('')}<span class="cp-dir">${{ ab:H.ab[0]?'a próxima '+(H.ab[0].a<corte?'já passou da hora':'sai em '+durH(H.ab[0].a-corte)):'', op:'precisam de uma ação sua', mot:'o sistema está avisando o motorista' }[H.top]}</span></header>
      <div class="cp-rola"><div class="cp-in" style="--n:${T};--z:${z};--dia:${base}px">${eixo(H.top==='ab'?'viagem e rota':'motorista e alerta', 0)}<div class="cp-corpo">${fundo}${H.top!=='ab' ? topo.map(e=>{ const x = H.lista[e.i], j = H.ev.indexOf(e), a = Math.max(0,e.ref), de = h => (h-a)/Math.max(.01,corte-a)*100; return `<div class="cp-r mot"><div class="cp-n"><div class="cp-nm"><b>${nomeAl(e.k)}</b><span>${x.mot}</span></div><button type="button" class="cp-cob" data-ev="${j}">${e.b.vi?'Ver viagem':e.fase==='op'?'Tratar':'Ver'}</button></div><div class="cp-l"><button type="button" class="cp-bl h-ev ${e.fase}" style="left:${a/T*100}%;width:${Math.max(.15,corte-a)/T*100}%" data-h="e${j}" data-ev="${j}" aria-label="${esc(x.mot+': '+nomeAl(e.k)+'. '+textoAl(e)+'. '+FASE[e.fase])}">${e.av.map(t=>`<i style="left:${de(t)}%"></i>`).join('')}<span>há ${durH(corte-e.ref)} · ${textoAl(e)}</span></button></div></div>`; }).join('')||`<div class="cp-nada">${H.top==='op'?'Nada com o operador agora.':'Nenhum aviso em andamento com motorista.'}</div>`
        : H.ab.map((x,i)=>`<div class="cp-r"><div class="cp-n"><div class="cp-nm"><b>${esc(x.v.cli)}</b><span>${x.v.org} → ${x.v.dest}</span></div><em class="cp-ct" title="${esc(E.estado(x.v).txt)}">${V.fmt(x.v.a)}</em><button type="button" class="cp-cob" data-hc="${x.v.id}" title="Ver quem pode cobrir e alocar" aria-label="Resolver ${esc(x.v.cli)}">Resolver</button></div><div class="cp-l"><button type="button" class="cp-bl h-ab" style="left:${x.a/T*100}%;width:${(Math.min(x.z,T)-x.a)/T*100}%;--c:#c4473f" data-h="v${i}" data-hc="${x.v.id}" aria-label="${esc(x.v.cli+', '+x.v.org+' para '+x.v.dest+', '+E.estado(x.v).txt)}"><span>${esc(E.estado(x.v).txt)}</span></button></div></div>`).join('')||'<div class="cp-nada">Nenhuma viagem descoberta nestes dias.</div>'}</div></div></div></section>
    <div class="cp-div" style="cursor:default" aria-hidden="true"></div>
    <section class="cp-pn cp-pn2 cp-hr" aria-label="Motoristas e conjuntos"><header>${`<h3>Motoristas</h3>${ALH.map(({k,nome:n})=>`<button type="button" class="cp-chip ${H.al===k?'on':''}" data-ha="${k}" aria-pressed="${H.al===k}">${n} <b>${nAl(k)}</b></button>`).join('')}`}</header>
      <div class="cp-rola"><div class="cp-in" style="--n:${T};--z:${z};--dia:${base}px">${eixo('motorista <small>dirigindo no dia →</small>', 1)}<div class="cp-corpo">${fundo}${ordem.map(o=>{ const x = H.lista[o.i]; return `<div class="cp-r mot"><div class="cp-n"><div class="cp-nm"><b>${x.nome}</b><span>${x.mot}</span></div>${`${x.al.size?`<em class="cp-oc">${x.al.size} ${x.al.size>1?'alertas':'alerta'}</em>`:''}<em class="cp-ct" title="Dirigindo no dia">${x.dir?durH(x.dir):'0h'}</em>`}</div><div class="cp-l">${x.l.map((b,k)=> bloco(x,o.i,b,k)).join('')}</div></div>`; }).join('')||`<div class="cp-nada">Nenhum motorista com esse alerta.</div>`}</div></div></div>
      <div class="cp-leg">${Object.entries(TIPOH).map(([k,[n,c]])=>`<span><i style="background:${c}"></i>${n}</span>`).join('')}<span><i class="gh"></i>Atraso sobre o programado</span><span><i class="ag"></i>Ainda por acontecer</span></div></section></div>`;
  const [r1,r2] = $$('.cp-hr .cp-rola', v), x0 = rolou!=null ? rolou : pos==null ? 24*larg : corte*larg-(r2.clientWidth-nomeL)*.45; r1.scrollLeft = r2.scrollLeft = x0;
  const junto = (a,b)=> a.addEventListener('scroll', ()=>{ fechaCartao(); if(b.scrollLeft!==a.scrollLeft) b.scrollLeft = a.scrollLeft; }, { passive:true }); junto(r1,r2); junto(r2,r1); ligaTroca(v); ligaRec(v); ligaDesf(v);
  const lig = (id, fn)=> $(id, v).addEventListener('click', ()=>{ fn(); telaLocal(v); const b = $(id, v); if(b && !b.disabled) b.focus(); });
  lig('#hr-ant', ()=>{ if(H.fim>somaDias(INICIO,3)) H.fim = somaDias(H.fim,-1); }); lig('#hr-prox', ()=>{ H.fim = somaDias(H.fim,1); }); lig('#hr-hoje', ()=>{ H.fim = hojeISO(); });
  $('#cp-par', v).addEventListener('click', abrePar); if($('#hr-sim', v)) lig('#hr-sim', ()=>{ try{ E.fazer('simular',{ min:5 }); M.aviso = null; $('.cp-rel').textContent = relTopo(); }catch(e){ window.showToast(e.message); } }); ligaAgora(v, '#hr-agora');
  $$('[data-ht]', v).forEach(b=> b.addEventListener('click', ()=>{ H.top = b.dataset.ht; uso('excecoes', { k:H.top }); telaHoras(v); $('[data-ht="'+H.top+'"]', v).focus(); }));
  $$('[data-ev]', v).forEach(b=> b.addEventListener('click', e=>{ e.stopPropagation(); fechaCartao(); const ev = H.ev[+b.dataset.ev]; if(ev.b.vi) irViagem(ev.b.vi); else modalTrat(ev.id); }));
  $$('[data-hc],[data-hv]', v).forEach(b=> b.addEventListener('click', ()=> irViagem(b.dataset.hc||b.dataset.hv)));
  const zoom = (id, k)=> $(id, v).addEventListener('click', ()=>{ const r = $('.cp-hr .cp-rola', v), c = (r.scrollLeft+r.clientWidth/2)/r.scrollWidth; H.z += k; telaHoras(v); $$('.cp-hr .cp-rola', v).forEach(n=> n.scrollLeft = c*n.scrollWidth-n.clientWidth/2); }); zoom('#hr-zm',-1); zoom('#hr-zp',1);
  $$('[data-ha]', v).forEach(b=> b.addEventListener('click', ()=>{ H.al = H.al===b.dataset.ha ? '' : b.dataset.ha; telaHoras(v); }));
}

// a tratativa de um alerta da estrada. Fechar exige motivo, ação e prazo: se o prazo vencer e o problema continuar, ele volta para a fila
const MOTIVOS = ['Fila ou carregamento','Documento ou nota','Problema no veículo','Trânsito ou acidente','Motorista não respondeu','Motorista sem condição de dirigir','Pedido do cliente','Outro'], MOT_AL = MOTIVOS.concat(['Suspeita de roubo','Alarme falso']), ACOES = ['Nada: era alarme falso','Motorista vai seguir viagem','Combinei novo horário','Acionei a gerenciadora de risco','Acionei socorro ou oficina','Vou trocar motorista ou conjunto','Avisei o cliente'];
const campo = (rot, html)=> `<label class="cp-nota">${rot}${html}</label>`, opcoes = (id, l, sel, vazio)=> `<select id="${id}">${vazio?`<option value="">${vazio}</option>`:''}${l.map(x=>{ const [k,t] = Array.isArray(x)?x:[x,x]; return `<option value="${esc(k)}" ${k===sel?'selected':''}>${esc(t)}</option>`; }).join('')}</select>`, dataH = (id, h)=> `<input type="datetime-local" id="${id}" value="${h==null?'':V.paraISO(h)}">`, leH = (id, bg)=>{ const x = $('#'+id, bg).value; return x ? V.deISO(x) : NaN; };
function modalTrat(id){
  const e = H.lista.flatMap(x=> x.l.flatMap(b=> b.ev)).find(x=> x.id===id); if(!e) return; const x = H.lista[e.i], a = ALH.find(q=> q.k===e.k), p = P[e.k], canais = [p.sis&&'sistema', p.zap&&'WhatsApp'].filter(Boolean).join(' e ') || 'nenhum canal ligado';
  const passos = [[e.ref, e.k==='enc'||e.k==='curto'?'O sistema percebeu':'O limite passou']].concat(e.av.map((t,i)=> [t, (i?'Lembrete':'Aviso')+' ao motorista por '+canais]), H.corte>=e.to && e.to<e.fim ? [[e.to,'Passou para o operador']] : [], e.l, e.pz!=null && H.corte>=e.pz && e.pz<e.fim ? [[e.pz,'O prazo venceu e o problema continua: reaberto']] : []).sort((m,n)=> m[0]-n[0]);
  abrirModal(topoM(esc(a.nome), `${esc(x.mot)} · ${esc(x.nome)} · ${FASE[e.fase]}`)+`<div class="modal-b"><p class="cp-faixa">${esc(textoAl(e))}</p>
      <ol class="cp-passos">${passos.map(([t,q])=>`<li><b>${hm(t)}</b> ${esc(q)}</li>`).join('')}</ol>${p.mot!=null?`<p class="sub">Mensagem ao motorista: “${esc(x.mot+', '+a.msg.replace('{ref}', hm(e.ref)))}”</p>`:''}
      ${vivo(e)?`<div class="cp-form">${campo('Motivo', opcoes('tr-mot', MOT_AL, '', 'escolher'))}${campo('O que foi feito', opcoes('tr-aco', ACOES, '', 'escolher'))}${campo('Resolver até', dataH('tr-h', E.agora()+.5))}${campo('Observação', '<input type="text" id="tr-nota" maxlength="200" placeholder="Opcional">')}</div><p class="cp-neg" id="tr-erro" role="alert"></p>`:''}<p class="sub">Exemplo: nenhuma mensagem é enviada. O registro fica gravado neste navegador.</p></div>
    <div class="modal-f">${vivo(e)?'<button class="btn" type="button" data-tr="Operador ligou para o motorista">Registrar ligação</button><button class="btn" type="button" data-tr="Operador mandou mensagem ao motorista">Registrar mensagem</button><button class="btn pri" type="button" id="tr-ok">Gravar e adiar</button>':'<button class="btn" type="button" data-close>Voltar</button>'}</div>`, bg=>{
    const er = $('#tr-erro', bg), nota = ()=> $('#tr-nota', bg).value.trim();
    $$('[data-tr]', bg).forEach(b=> b.addEventListener('click', ()=>{ const n = nota(); if(grava('contato', { id, q:b.dataset.tr+(n?': '+n:'') }, 'Contato gravado.', er)) modalTrat(id); }));
    const ok = $('#tr-ok', bg); if(ok) ok.addEventListener('click', ()=>{ const h = leH('tr-h', bg); if(grava('fechar', { id, motivo:$('#tr-mot', bg).value, acao:$('#tr-aco', bg).value, h, nota:nota() }, 'Alerta adiado até '+(isFinite(h)?V.fmt(h):'')+'. Volta se não resolver.', er)) fecharModal(); }); });
}

/* ---------- viagens: EXEMPLO ----------
   Demanda → conjunto pronto (cavalo, carretas e motorista juntos) → confirmar. Trocar uma peça é a exceção. Em cima o que precisa de alguém; embaixo quem
   pode cobrir, com o motivo de quem não serve. As regras e a gravação ficam em viagens.js; aqui só desenha e chama grava(). */
const MD = 6, MT = MD*24, M = { sel:'', aba:'conj', et:'' }, ABAS = { conj:['Conjunto','Conjuntos'], mot:['Motorista','Motoristas'] };
const avisoDia = ()=>{ const X = E.dados(); return `${X.aviso?`<b>${esc(X.aviso)}</b> `:''}${X.dia0<hojeISO()?`O exemplo começou em ${dm(X.dia0)}: recomece para trazer os alertas para hoje. `:''}<button type="button" class="cp-lk" data-rec>Recomeçar exemplo</button>`; };
// voltar o relógio desfaz o que foi gravado com ele adiantado: avisa antes
const ligaAgora = (v, id)=>{ const b = $(id, v); if(!b) return; const vai = ()=>{ try{ E.fazer('relogio'); }catch(e){ window.showToast(e.message); return; } M.aviso = null; if(M.sel && !E.achar('via',M.sel)) M.sel = ''; fecharModal(); render(); window.showToast('Relógio de volta ao agora.'); };
  b.addEventListener('click', ()=>{ const n = E.dados().nsim||0; if(!n) return vai(); abrirModal(topoM('Voltar ao agora?', `${n>1?'As '+n+' ações gravadas':'A ação gravada'} com o relógio adiantado ${n>1?'vão':'vai'} ser desfeita${n>1?'s':''}, para não sobrar nada no futuro.`)+'<div class="modal-f"><button class="btn" type="button" data-close>Continuar simulando</button><button class="btn pri" type="button" id="ag-ok">Desfazer e voltar</button></div>', bg=> $('#ag-ok', bg).addEventListener('click', vai)); }); };
const ligaRec = v => $$('[data-rec]', v).forEach(b=> b.addEventListener('click', ()=> abrirModal(topoM('Recomeçar o exemplo?','Apaga o que você gravou neste exemplo e volta ao começo. Os dados reais não mudam.')+'<div class="modal-f"><button class="btn" type="button" data-close>Manter</button><button class="btn pri" type="button" id="rc-ok">Apagar e recomeçar</button></div>', bg=> $('#rc-ok', bg).addEventListener('click', ()=>{ try{ E.recomecar(); }catch(e){ window.showToast(e.message); return; } M.sel = ''; M.et = ''; M.aviso = null; fecharModal(); render(); window.showToast('Exemplo recomeçado.'); }))));
const COR_E = { desc:'#9b2f28', tarde:'#8f4a10', entrega:'#8f4a10', alo:'#2b6d74', via:'#2c6680', fim:'#5d6673', can:'#5d6673' };
function telaViagens(v){
  fechaCartao(); const X = E.dados(), hoje = hojeISO(), ds = Array.from({length:MD}, (_,i)=> somaDias(hoje,i-1)), off = V.deISO(ds[0]), corte = E.agora()-off, cel = innerWidth<=640, nomeL = cel?132:Math.min(560, Math.max(300, innerWidth*.24)), larg = Math.max((v.clientWidth-nomeL-10)/MT, 8), pc = h => Math.max(0, Math.min(MT, h-off))/MT*100;
  const af = document.activeElement, foco = af && v.contains(af) && (af.id ? '#'+af.id : ['md','aloca','longe','tira','fav','desf','ed','et','aba'].filter(k=> af.dataset[k]).map(k=> `[data-${k}="${af.dataset[k]}"]`)[0]);
  const lista = X.via.map(x=>({ x, s:E.estado(x) })), GR = { urg:['Precisa de você', E.pede], alo:['Alocadas', s=> s.e==='alo'||s.e==='tarde'&&!s.seu], via:['Em viagem', s=> s.e==='via'], fim:['Encerradas', s=> s.e==='fim'||s.e==='can'] }, et = M.et||'urg'; M.sit = situ();
  const o = lista.find(q=> q.x.id===M.sel), d = o && o.x, s = o && o.s, viva = d && E.aberta(d), foraJa = d && d.saiu!=null, ini = d && (foraJa ? d.saiu : d.a), topo = lista.filter(q=> GR[et][1](q.s) || q===o).sort((a,b)=> et==='fim' ? b.x.fim-a.x.fim : a.x.a-b.x.a);
  // na estrada, a distância só faz sentido a partir de onde o caminhão está: a pergunta vem antes da escolha
  if(M.lugDe!==M.sel){ M.lugDe = M.sel; M.lugar = ''; } const estr = viva && foraJa;
  const conj = M.aba==='conj', cand = viva && conj ? E.candidatos(d, M.lugar) : null, cond = viva && !conj ? E.condutores(d, M.lugar) : null, linhas = cand || cond || X[M.aba].map(x=>({ x, m:[] })), nServe = cand ? cand.filter(q=> !q.n && q.x.id!==d.c).length : cond ? cond.filter(q=> !q.m.length && q.x.id!==d.m).length : 0, quase = cand ? cand.filter(q=> q.n===1 && q.x.id!==d.c).length : 0, longe = cand ? cand.filter(q=> q.longe).length : 0;
  const eixo = nome => `<div class="cp-r cp-eixo"><div class="cp-n">${nome}</div><div class="cp-l">${ds.map((x,i)=>`<div class="cp-hd ${ehFolgaCal(x)?'fds':''}" style="left:${i/MD*100}%;width:${100/MD}%"><b>${esc(fDia(x))}${x===hoje?' · hoje':''}</b></div>`).join('')}${Array.from({length:MD*4},(_,i)=> i*6).map(h=>`<span class="cp-hh" style="left:${h/MT*100}%">${String(h%24).padStart(2,'0')}h</span>`).join('')}</div></div>`;
  const fundo = `<div class="cp-fundo" style="--n:${MD}" aria-hidden="true">${ds.map(x=>`<i class="cp-vd ${ehFolgaCal(x)?'fds':''}"></i>`).join('')}${viva?`<b class="cp-janela ${s.e==='desc'?'':'cz'}" style="left:${pc(ini)}%;width:${pc(d.z)-pc(ini)}%"></b>`:''}<b class="cp-agora" style="left:${corte/MT*100}%"></b></div>`;
  const barra = (a,z,cl,cor,txt,tit,vi)=>{ const p = pc(a), w = pc(z)-p; return w<=0 ? '' : `<${vi?'button type="button"':'span'} class="cp-bl ${cl}" ${vi?`data-md="${vi}"`:''} style="left:${p}%;width:${w}%;--c:${cor}" title="${esc(tit)}"><span>${w*MT/100*larg>txt.length*6.6+14?esc(txt):''}</span></${vi?'button':'span'}>`; };
  const aoLado = (x, e)=>{ const a = pc(x.saiu!=null?x.saiu:x.a), z = pc(x.fim!=null?x.fim:x.z); if((z-a)*MT/100*larg>e.txt.length*6.6+14) return ''; return `<span class="cp-mot" style="color:${COR_E[e.e]};${z<65?`left:calc(${z}% + 8px)`:`right:calc(${100-a}% + 8px)`}">${esc(e.txt)}</span>`; };
  const corO = q => q.v ? '#3f8f97' : q.t==='Oficina' ? '#b67a45' : q.fixo ? '#7d6bb5' : '#5b8fc4', nomeC = d && E.nome('conj',d.c), nomeM = d && E.nome('mot',d.m);
  const passo = (k,nome,ruim)=> `<button type="button" class="cp-ps ${M.aba===k&&viva?'on':''} ${nome&&!ruim?'ok':''} ${nome&&ruim?'ruim':''}" data-aba="${k}" aria-pressed="${M.aba===k}" ${viva?'':'disabled'}><small>${ABAS[k][0]}</small><b>${nome?esc(nome)+(ruim?' ✕':' ✓'):'escolher'}</b></button>`;
  const bt = (id,t,pri)=> `<button type="button" class="cp-b ${pri?'cp-pri':''}" id="${id}">${t}</button>`, mais = d ? (viva ? (foraJa?bt('va-corrige','Corrigir saída')+(d.tr.length?'':bt('va-nao','Não saiu ainda')):'')+bt('va-editar','Editar demanda')+bt('va-cancelar','Cancelar viagem') : '')+bt('va-repete','Repetir demanda')+bt('va-hist','Histórico') : '';
  const acoes = !d ? '' : (!viva ? bt('va-reabrir','Reabrir viagem',1) : foraJa ? bt('va-concluir','Concluir entrega',1)+bt('va-hora','Nova previsão') : (d.c&&d.m&&(s.e!=='desc'||E.agora()>=d.a)?bt('va-saida','Registrar saída',1):'')+bt('va-hora','Novo horário'))+(M.mais?mais:'')+`<button type="button" class="cp-b" id="va-mais" aria-expanded="${!!M.mais}">${M.mais?'Menos':'Mais…'}</button>`;
  const pl = (n,a,b)=> n+' '+(n===1?a:b), tit = !viva ? 'Viagem '+(s?s.txt:'') : (foraJa?'Quem pode assumir na estrada: ':'Quem pode cobrir: ')+(conj ? [nServe&&pl(nServe,'pronto','prontos'), quase&&pl(quase,'com outro motorista','com outro motorista'), longe&&pl(longe,'longe','longe')].filter(Boolean).join(', ')||'nenhum conjunto' : nServe ? `${nServe} de ${linhas.length} motoristas` : 'nenhum motorista');
  // cada recurso: nome, detalhe, situação e o botão que grava. No computador vira linha com agenda; no celular, cartão
  const dados = q =>{ const x = q.x, esco = viva && d[conj?'c':'m']===x.id, serve = !q.m.length, so = conj && q.n===1, fora = !conj && x.par.find(f=> f.z>E.agora()), aus = fora ? fora.t.toLowerCase()+(fora.a>E.agora()?' de '+V.fmt(fora.a):' até '+V.fmt(fora.z)) : '', prod = conj && d ? E.ultimoProduto(x.id, E.agora()) : '', onde = conj ? q.lugar || E.onde(x, E.agora()) : d && viva ? q.onde : E.ondeMot(x.id, E.agora());
    const sub = conj ? `${esco&&d.m&&d.m!==x.tit ? 'com '+nomeM : E.nome('mot',x.tit)||'sem motorista'} · ${String(x.m3).replace('.',',')} m³ · ${onde}${prod?' · último: '+prod:''}` : !x.curso ? 'curso vencido' : [aus, q.deixa&&serve&&!esco ? `deixa o ${q.deixa} sem motorista` : (X.conj.find(c=> c.tit===x.id)||{}).nome||'reserva', onde||'lugar não informado'].filter(Boolean).join(' · ');
    const por = esco ? [] : q.m.length ? q.m : so ? ['serve com outro motorista ('+E.nome('mot',x.tit)+': '+q.semMot[0]+')'] : [];
    const bto = (t, at, cl='')=> `<button type="button" class="cp-cob ${cl}" ${at} aria-label="${esc(t+' '+x.nome)}">${t}</button>`, bot = !d ? bto('Editar',`data-ed="${x.id}"`) : !viva ? '' : esco ? (foraJa?'<em class="cp-ct">atual</em>':bto('Tirar','data-tira="1"')) : serve ? bto(foraJa?'Trocar':so?'Só o conjunto':'Alocar', `data-aloca="${x.id}" ${conj?`data-mot="${q.mot||''}"`:''}`) : q.longe && !foraJa ? bto('Mesmo assim', `data-longe="${x.id}" data-mot="${q.mot||''}"`, 'lg') : '';
    return { x, esco, so, sub, por, bot, vz: viva && q.vz!=null && !(esco && foraJa) ? (q.vz ? q.vz+(conj?'h vazio':'h daqui') : 'no local') : '', nao:q.m.length&&!esco }; };
  const depois = id =>{ const n = E.agora(), b = E.ocupa(M.aba, id).find(q=> q.z>n); return !b ? 'livre' : b.a<=n ? `${b.t}: até ${V.fmt(b.z)}` : `livre até ${V.fmt(b.a)}, depois ${b.t}`; };
  const linhaR = q =>{ const { x, esco, so, sub, por, bot, vz, nao } = dados(q); if(cel && !d) return `<div class="cp-cc" data-nome="${esc(x.nome.toLowerCase())}"><div><b>${esc(x.nome)}</b><span>${esc(sub)}</span><span>${esc(depois(x.id))}</span></div>${bot}</div>`;
    if(cel) return `<div class="cp-cc ${esco?'sel':''} ${nao?'nao':''}" data-nome="${esc(x.nome.toLowerCase())}"><div><b>${esc(x.nome)}</b>${vz?` <em class="cp-ct">${vz}</em>`:''}<span>${esc(sub)}</span>${por.length?`<span class="${so?'cp-qs':'cp-pq'}">${esc(por.join(' · '))}</span>`:''}</div>${bot}</div>`;
    return `<div class="cp-r ${nao?'nao':''} ${esco?'sel':''}" data-nome="${esc(x.nome.toLowerCase())}"><div class="cp-n"><div class="cp-nm"><b>${esc(x.nome)}${vz?` <em class="cp-ct">${vz}</em>`:''}</b><span title="${esc(sub)}">${esc(sub)}</span></div>${bot}</div><div class="cp-l">${E.ocupa(M.aba,x.id).map(b=> barra(b.a,b.z,'fixa',corO(b),b.t,`${b.t}: ${V.fmt(b.a)} a ${V.fmt(b.z)}`)).join('')}${por.length?`<span class="cp-mot ${so?'cp-qs':''}" title="${esc(por.join(' · '))}" style="${cel?`left:calc(${pc(d.a)}% + 4px)`:pc(d.z)<65?`left:calc(${pc(d.z)}% + 8px)`:`right:calc(${100-pc(d.a)}% + 8px)`}">${esc(por.join(' · '))}</span>`:''}</div></div>`; };
  const linhaV = ({x,s:e})=>{ const sub = `${x.prod} · ${x.m3} m³ · ${x.org} → ${x.dest}`, bot = x===d ? '<em class="cp-ct">aberta</em>' : `<button type="button" class="cp-cob" data-md="${x.id}" aria-label="${esc((E.pede(e)?'Resolver ':'Ver ')+x.cli)}">${E.pede(e)?'Resolver':'Ver'}</button>`;
    if(cel) return `<div class="cp-cc ${x===d?'sel':''}"><div><b>${esc(x.cli)}</b><span>${esc(sub)}</span><span style="color:${COR_E[e.e]}">${V.fmt(x.saiu!=null?x.saiu:x.a)} · ${esc(e.txt)}</span></div>${bot}</div>`;
    return `<div class="cp-r ${x===d?'sel':''}"><div class="cp-n"><div class="cp-nm"><b>${esc(x.cli)}</b><span title="${esc(sub)}">${esc(sub)}</span></div>${bot}</div><div class="cp-l">${barra(x.saiu!=null?x.saiu:x.a, x.fim!=null?Math.max(x.fim,(x.saiu!=null?x.saiu:x.a)+.5):x.z, e.e==='desc'?'h-ab':'', COR_E[e.e], e.txt, `${x.cli}: ${sub}. ${V.fmt(x.a)} a ${V.fmt(x.z)}. ${e.txt}`, x.id)}${aoLado(x, e)}</div></div>`; };
  const busca = `<input type="search" class="cp-bq" id="vg-busca" value="${esc(M.busca||'')}" placeholder="Buscar ${conj?'conjunto':'motorista'}" aria-label="Buscar ${conj?'conjunto':'motorista'}">`;
  const quadro = (nome, h)=> cel ? h : `<div class="cp-rola"><div class="cp-in" style="--n:${MT};--z:1;--dia:8px">${eixo(nome)}<div class="cp-corpo">${fundo}${h}</div></div></div>`;
  const rolou = $('.cp-vg .cp-rola', v), sx = rolou && !M.rolar ? rolou.scrollLeft : Math.max(0, ((d?d.a-off:corte)*larg)-60), yy = $$('.cp-vg', v).map(q=> ($('.cp-rola', q)||q).scrollTop);
  v.innerHTML = `
    <div class="cp-barra">${botoesEscala()}<button class="cp-b" type="button" id="mt-nova">+ Nova demanda</button>${X.sim?`<button class="cp-b" type="button" id="vg-agora">Voltar ao agora (+${X.sim} min)</button>`:''}<span class="cp-so">🔒 só você vê</span></div>
    ${demoG('Dados inventados, gravados neste navegador. Ninguém recebe mensagem.')}
    <div class="cp-paineis"><section class="cp-pn cp-pn1 cp-hr cp-vg" aria-label="Viagens"><header><h3>Viagens</h3>${Object.entries(GR).map(([k,[t,f]])=>`<button type="button" class="cp-chip ${et===k?'on':''}" data-et="${k}" aria-pressed="${et===k}">${t} <b>${lista.filter(q=> f(q.s)).length}</b></button>`).join('')}</header>
      ${quadro('cliente e carga', topo.map(linhaV).join('')||`<div class="cp-nada">${et==='urg'?'Nada descoberto e nada atrasado.':'Nenhuma viagem aqui.'}</div>`)}</section>
    <div class="cp-div" style="cursor:default" aria-hidden="true"></div>
    <section class="cp-pn cp-pn2 cp-hr cp-vg ${d?'tem':''}" aria-label="${d?'Quem pode cobrir':'Agenda'}">${d ? `<div class="cp-mont"><p><b>${esc(d.cli)}</b> · <b style="color:${COR_E[s.e]}">${esc(s.txt)}</b> · ${esc(d.prod)}, ${d.m3} m³ · ${d.org} → ${d.dest} · ${V.fmt(ini)} a ${V.fmt(d.fim!=null?d.fim:d.z)}${d.prog!=null&&Math.abs(d.prog-ini)>.01?' · programada '+V.fmt(d.prog):''} <button type="button" class="cp-lk" id="mt-sair">Fechar ✕</button></p>
        <div class="cp-lin"><div class="cp-pss">${passo('conj',nomeC,s.falta==='conj')}${passo('mot',nomeM,s.falta==='mot')}</div><div class="cp-ac">${acoes}</div></div>
        <div class="cp-tl"><h3 class="cp-tq">${esc(tit)}</h3>${estr?`<label class="cp-ond">Onde o caminhão está? ${opcoes('vg-lugar', V.PRACAS, M.lugar, 'escolher')}</label>`:''}${viva?busca:''}${viva?'<small class="cp-naoc">Não confere produto anterior no tanque, cota nem jornada dentro da viagem.</small>':''}</div></div>`
      : `<header><h3>Agenda</h3>${Object.keys(ABAS).map(k=>`<button type="button" class="cp-chip ${M.aba===k?'on':''}" data-aba="${k}" aria-pressed="${M.aba===k}">${ABAS[k][1]} <b>${X[k].length}</b></button>`).join('')}${busca}</header>`}
      ${quadro(ABAS[M.aba][0].toLowerCase(), linhas.map(linhaR).join(''))}
      </section></div>`;
  const rs = $$('.cp-vg .cp-rola', v), foi = M.rolar; M.rolar = false; rs.forEach(x=> x.scrollLeft = sx); $$('.cp-vg', v).forEach((q,i)=>{ const x = $('.cp-rola', q); if(x && !foi && yy[i]) x.scrollTop = i && M.topo ? 0 : yy[i]; }); M.topo = false; if(rs.length>1) rs.forEach((a,i)=> a.addEventListener('scroll', ()=>{ const b = rs[1-i]; if(b.scrollLeft!==a.scrollLeft) b.scrollLeft = a.scrollLeft; }, { passive:true })); ligaTroca(v); ligaRec(v); ligaDesf(v); ligaAgora(v, '#vg-agora');
  if((foi || M.desce) && d && innerWidth<=980) $('.cp-pn2', v).scrollIntoView({ block:'start' });
  M.desce = false; const filtra = ()=>{ const q = (M.busca||'').trim().toLowerCase(); $$('[data-nome]', v).forEach(x=> x.hidden = !!q && !x.dataset.nome.includes(q)); }, bq = $('#vg-busca', v); if(bq){ filtra(); bq.addEventListener('input', ()=>{ M.busca = bq.value; filtra(); }); }
  const lg = $('#vg-lugar', v); if(lg) lg.addEventListener('change', ()=>{ M.lugar = lg.value; M.topo = true; telaLocal(v); });
  const volta = foco && $(foco, v); if(volta && !volta.disabled) volta.focus({ preventScroll:true }); else if(foco){ const q = $('.cp-pn2 .cp-ps.on', v) || $('.cp-pn1 .cp-chip.on', v); if(q) q.focus({ preventScroll:true }); }
  const liga = (id, fn)=>{ const b = $('#'+id, v); if(b) b.addEventListener('click', fn); }, vai = id =>{ M.sel = id; M.busca = ''; M.aba = E.estado(E.achar('via',id)).falta==='mot' ? 'mot' : 'conj'; M.rolar = true; M.mais = false; telaLocal(v); };
  $$('[data-md]', v).forEach(b=> b.addEventListener('click', ()=>{ if(M.sel!==b.dataset.md) vai(b.dataset.md); }));
  liga('mt-nova', ()=> modalDemanda()); liga('mt-sair', ()=>{ M.sel = ''; telaLocal(v); }); liga('va-mais', ()=>{ M.mais = !M.mais; telaLocal(v); });
  $$('[data-et]', v).forEach(b=> b.addEventListener('click', ()=>{ M.et = b.dataset.et; M.sel = ''; telaLocal(v); }));
  $$('[data-aba]', v).forEach(b=> b.addEventListener('click', ()=>{ M.aba = b.dataset.aba; M.busca = ''; M.topo = true; telaLocal(v); }));
  $$('[data-ed]', v).forEach(b=> b.addEventListener('click', ()=> (conj ? modalConjunto : modalMotorista)(b.dataset.ed)));
  $$('[data-tira]', v).forEach(b=> b.addEventListener('click', e=>{ if(e.detail<2) grava('tirar', { id:d.id, k:M.aba }, `${conj?nomeC:nomeM} saiu da viagem do ${d.cli}.`); }));
  // o que o clique gravou, dito por extenso; quando o conjunto entra sem motorista, a tela já abre a lista de motoristas
  const fez = ()=>{ const n = E.achar('via',d.id), q = E.estado(n); return q.e==='desc' ? `${n.cli}: gravado, ainda ${q.falta==='mot'?'falta o motorista':'falta o conjunto'}.` : `${n.cli} com ${E.nome('conj',n.c)} e ${E.nome('mot',n.m)}.`; };
  const aloca = (p, er)=>{ const antes = M.aba; if(conj && p.m===null) M.aba = 'mot'; else if(!conj && !d.c) M.aba = 'conj'; const b = M.busca; M.busca = ''; M.topo = true; M.desce = M.aba!==antes; if(grava('alocar', p, fez, er)) return true; M.aba = antes; M.busca = b; M.desce = false; if(!er) render(); return false; };
  $$('[data-aloca]', v).forEach(b=> b.addEventListener('click', e=>{ if(e.detail>1) return; const x = b.dataset.aloca, p = { id:d.id }; if(!conj) p.m = x; else { p.c = x; if(b.dataset.mot) p.m = b.dataset.mot; else if(!foraJa) p.m = null; } if(foraJa) modalTroca(d, p, fez); else aloca(p); }));
  $$('[data-longe]', v).forEach(b=> b.addEventListener('click', ()=>{ const q = cand.find(y=> y.x.id===b.dataset.longe); janelaP('Alocar mesmo assim?', `${esc(q.x.nome)}: ${esc(q.m.join(' · '))}. A distância é uma estimativa; você decide e fica registrado.`, campo('Motivo', opcoes('ph-m', ['Já está mais perto','O cliente aceita esperar','Vai sair antes da outra viagem','Outro'], '', 'escolher')), 'Alocar', (bg, er)=>{ const f = $('#ph-m', bg).value; if(!f){ er.textContent = 'Escolha o motivo.'; return false; } return aloca({ id:d.id, c:q.x.id, m:b.dataset.mot||null, forca:f }, er); }); }));
  liga('va-reabrir', ()=>{ if(grava('reabrir', { id:d.id }, `Viagem do ${d.cli} reaberta.`)){ M.et = ''; render(); } }); liga('va-hist', ()=> modalHistV(d)); liga('va-editar', ()=> modalDemanda(d)); liga('va-repete', ()=> modalDemanda(null, d)); liga('va-nao', ()=> grava('naosaiu', { id:d.id }, `Saída do ${d.cli} apagada: voltou para antes da saída.`));
  liga('va-saida', ()=> pedeHora('Registrar saída', d, 'saida', 'O caminhão saiu às', s.e==='desc'?d.a:E.agora(), null, `Saída do ${d.cli} gravada.`)); liga('va-concluir', ()=> pedeHora('Concluir entrega', d, 'concluir', 'Entregou às', E.agora(), null, `Entrega do ${d.cli} concluída.`)); liga('va-corrige', ()=> pedeHora('Corrigir saída', d, 'corrigir', 'O caminhão saiu às', d.saiu, null, `Saída do ${d.cli} corrigida.`));
  liga('va-hora', ()=> pedeHora(foraJa?'Nova previsão de chegada':'Novo horário de saída', d, 'horario', foraJa?'Deve chegar às':'Vai sair às', Math.max(E.agora()+1, foraJa?d.z:d.a), MOTIVOS, `${foraJa?'Previsão':'Saída'} do ${d.cli} remarcada.`, false, { rua:foraJa })); liga('va-cancelar', ()=> pedeHora('Cancelar viagem', d, 'cancelar', '', null, ['Cliente cancelou','Sem conjunto ou motorista','Problema no veículo','Demanda duplicada','Outro'], ()=>{ const c = d.c && E.achar('conj',d.c), of = c && c.par.find(f=> f.t==='Oficina' && Math.abs(f.a-E.agora())<.05); return `Viagem do ${d.cli} cancelada.`+(of ? ` O ${c.nome} está na oficina até ${V.fmt(of.z)}${d.m?' e o motorista ficou livre':''}.` : c && d.m ? ' Conjunto e motorista ficaram livres.' : ''); }, foraJa));
}
// janela curta com campos e um botão que grava; se der erro, o motivo aparece nela
function janelaP(tit, sub, campos, bot, fn){
  abrirModal(topoM(tit, sub)+`<div class="modal-b"><div class="cp-form">${campos}</div><p class="cp-neg" id="ph-erro" role="alert"></p></div><div class="modal-f"><button class="btn" type="button" data-close>Voltar</button><button class="btn pri" type="button" id="ph-ok">${bot}</button></div>`, bg=>{ $('select,input', bg).focus(); $('#ph-ok', bg).addEventListener('click', ()=>{ if(fn(bg, $('#ph-erro', bg))) fecharModal(); }); });
}
// onde o conjunto ficou quando sai da viagem no meio da estrada: sem isso o sistema recomendaria com a posição errada
const camposFicou = (c, p)=> campo(`Onde o ${esc(c)} ficou?`, opcoes('ph-l', V.PRACAS, p||'', 'escolher'))+campo('Vai para a oficina?', opcoes('ph-of', [['0','não'],['24','sim, 1 dia'],['48','sim, 2 dias'],['120','sim, 5 dias']], '0')), leFicou = bg => $('#ph-l', bg) ? { lugar:$('#ph-l', bg).value, oficina:$('#ph-of', bg) ? +$('#ph-of', bg).value : 0 } : {};
function modalTroca(d, p, fez){
  const outro = p.c && p.c!==d.c, ant = M.aba, q = M.lugar && (outro ? E.candidatos(d, M.lugar).find(x=> x.x.id===p.c) : E.condutores(d, M.lugar).find(x=> x.x.id===p.m)), longeT = !M.lugar ? 'Você ainda não disse onde o caminhão está: a distância não foi conferida.' : q && q.vz ? `Está a ${q.vz}h de distância.` : '';
  janelaP('Trocar na estrada', `${esc(d.cli)}: sai ${esc(outro?E.nome('conj',d.c):E.nome('mot',d.m))}, assume ${esc(outro?E.nome('conj',p.c)+' com '+E.nome('mot',p.m||d.m):E.nome('mot',p.m))}, agora.${longeT?' <b>'+esc(longeT)+'</b>':''}`, campo('Motivo', opcoes('ph-m', MOTIVOS, '', 'escolher'))+campo('Nova previsão de chegada', dataH('ph-h', Math.max(d.z, E.agora()+1)))+(outro?camposFicou(E.nome('conj',d.c), M.lugar):campo('Onde foi a troca?', opcoes('ph-l', V.PRACAS, M.lugar||'', 'escolher'))), 'Trocar', (bg, er)=>{ M.topo = true; const ok = grava('alocar', Object.assign({}, p, { motivo:$('#ph-m', bg).value, h:leH('ph-h', bg) }, leFicou(bg)), fez, er); if(!ok) M.aba = ant; return ok; });
}
// a janela dos cliques que precisam de hora ou motivo
function pedeHora(tit, d, o, rot, h, motivos, ok, rua, mais){
  const fato = o==='saida' || o==='corrigir';     // saída é fato: se a regra reclamar, a janela pede o motivo e grava assim mesmo
  janelaP(tit, `${esc(d.cli)} · ${d.org} → ${d.dest}`, (rot?campo(rot, dataH('ph-h', h)):'')+(motivos?campo('Motivo', opcoes('ph-m', motivos, '', 'escolher')):'')+(rua?camposFicou(E.nome('conj',d.c)):'')+(fato?`<div id="ph-fw" hidden>${campo('Saiu assim mesmo. Motivo', opcoes('ph-f', ['Já tinha saído','O gestor autorizou','O registro anterior está errado','Outro'], '', 'escolher'))}</div>`:''), o==='cancelar'?'Cancelar a viagem':'Gravar', (bg, er)=> grava(o, Object.assign({ id:d.id, h:rot?leH('ph-h', bg):null, motivo:motivos?$('#ph-m', bg).value:'' }, fato?{ forca:$('#ph-f', bg).value }:{}, mais, leFicou(bg)), ok, er));
}
function modalDemanda(d, base){
  let h = Math.ceil(E.agora()), a = d ? d.a : h+16; if(base) for(a = base.prog!=null?base.prog:base.a; a<=E.agora(); ) a += 24; if(base && a===(base.prog!=null?base.prog:base.a)) a += 24;
  const q = d||base, fixo = d && d.saiu!=null;
  abrirModal(topoM(d?'Editar demanda':base?'Repetir demanda':'Nova demanda', fixo?'A viagem já saiu: só dá para mudar o cliente e o destino.':'O que o cliente pediu.')+`<div class="modal-b"><div class="cp-form">${campo('Cliente', `<input type="text" id="nd-cli" maxlength="40" value="${esc(q?q.cli:'')}" placeholder="Cliente H">`)}${campo('Produto', opcoes('nd-prod', V.PRODUTOS, q&&q.prod))}${campo('Volume (m³)', `<input type="number" id="nd-m3" min="1" max="100" value="${q?q.m3:44}">`)}
      ${campo('Origem', opcoes('nd-org', V.PRACAS, q&&q.org))}${campo('Destino', opcoes('nd-dest', V.PRACAS, q?q.dest:V.PRACAS[1]))}${campo('Saída', dataH('nd-a', a))}${campo('Duração (horas)', `<input type="number" id="nd-dur" min="1" max="96" step="0.5" value="${q?Math.round((q.z-(q.saiu!=null?q.saiu:q.a))*2)/2:12}">`)}</div><p class="cp-neg" id="nd-erro" role="alert"></p></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Voltar</button><button class="btn pri" type="button" id="nd-ok">${d?'Gravar':'Criar demanda'}</button></div>`, bg=>{
    const g = i => $('#nd-'+i, bg); if(fixo) ['prod','m3','org','a','dur'].forEach(i=> g(i).disabled = true); g('cli').focus();
    g('ok').addEventListener('click', ()=>{ let novo; const p = { id:d&&d.id, cli:g('cli').value, prod:g('prod').value, m3:g('m3').value, org:g('org').value, dest:g('dest').value, a:leH('nd-a', bg), dur:fixo?1:g('dur').value }; if(d && Math.abs(p.a-d.a)<1/60) p.a = d.a;
      if(!d) M.rolar = true; if(!grava('demanda', p, d?`Demanda do ${p.cli} gravada.`:`Demanda do ${p.cli} criada.`, $('#nd-erro', bg))){ M.rolar = false; return; }
      novo = d ? d.id : E.dados().via.slice(-1)[0].id; if(!d){ M.et = ''; M.aba = 'conj'; M.rolar = true; } M.sel = novo; fecharModal(); render(); }); });
}
// começo e fim de uma parada (oficina ou ausência)
const campoP = (id, rot, p, tipos)=>{ const h = Math.ceil(E.agora()); return `${campo(rot, opcoes(id+'-t', tipos, p?p.t||'Oficina':'', 'não'))}${campo('De', dataH(id+'-a', p?p.a:h))}${campo('Até', dataH(id+'-z', p?p.z:h+24))}`; }, leP = (id, bg)=> $('#'+id+'-t', bg).value ? { t:$('#'+id+'-t', bg).value, a:leH(id+'-a', bg), z:leH(id+'-z', bg) } : null;
const salvaJ = (bg, o, p, ok)=> $('#ed-ok', bg).addEventListener('click', ()=>{ if(grava(o, p(), ok, $('#ed-erro', bg))) fecharModal(); }), peJ = '<p class="cp-neg" id="ed-erro" role="alert"></p></div><div class="modal-f"><button class="btn" type="button" data-close>Voltar</button><button class="btn pri" type="button" id="ed-ok">Gravar</button></div>';
// todas as paradas de um recurso: as que valem daqui para a frente e uma linha em branco para a próxima. As passadas ficam guardadas
const listaP = (x, rot, tipos)=> x.par.filter(p=> p.z>E.agora()).concat([null]).map((p,i)=> `<fieldset class="cp-fs"><legend>${p?rot+' '+(i+1):'Nova '+rot.toLowerCase()}</legend>${campoP('ed-p'+i, 'Tipo', p, tipos)}</fieldset>`).join(''), leL = (x, bg)=> x.par.filter(p=> p.z<=E.agora()).concat($$('.cp-fs', bg).map((_,i)=> leP('ed-p'+i, bg)).filter(Boolean));
function modalConjunto(id){
  const X = E.dados(), x = E.achar('conj',id), car = X.reserva.map(c=> [c, c+' (reserva)']).concat(X.conj.flatMap(c=> [c.c1,c.c2].map(n=> [n, c===x ? n : n+' ('+c.nome+')']))), mot = X.mot.map(m=>{ const c = X.conj.find(q=> q.tit===m.id); return [m.id, m.nome+(c&&c!==x?' ('+c.nome+')':c?'':' (sem conjunto)')]; });
  const rua = E.naRua(id); abrirModal(topoM(esc(x.nome), rua ? `Está na estrada (${esc(rua.cli)}): para trocar carreta ou motorista, use a viagem.` : `${String(x.m3).replace('.',',')} m³. Se a peça estiver em outro conjunto, os dois trocam entre si.`)+`<div class="modal-b"><div class="cp-form">${campo('Carreta 1', opcoes('ed-c1', car, x.c1))}${campo('Carreta 2', opcoes('ed-c2', car, x.c2))}${campo('Motorista do conjunto', opcoes('ed-tit', mot, x.tit, 'sem motorista'))}${campo('Onde está agora', opcoes('ed-pos', V.PRACAS, E.onde(x, E.agora())))}</div>${listaP(x, 'Parada', ['Oficina'])}${peJ}`, bg=>{ if(rua) ['c1','c2','tit','pos'].forEach(k=> $('#ed-'+k, bg).disabled = true); salvaJ(bg, 'conjunto', ()=>({ id, c1:$('#ed-c1',bg).value, c2:$('#ed-c2',bg).value, tit:$('#ed-tit',bg).value||null, par:leL(x, bg), pos:$('#ed-pos',bg).value }), ()=>{ const n = E.dados().via.filter(q=> q.c===id && E.aberta(q) && q.m && q.m!==E.achar('conj',id).tit); return x.nome+' gravado.'+(n.length?' '+n.map(q=> `${q.cli} continua com ${E.nome('mot',q.m)}`).join('; ')+'.':''); }); });
}
function modalMotorista(id){
  const x = E.achar('mot',id);
  abrirModal(topoM(esc(x.nome), 'Quem fica fora no horário de uma viagem alocada faz a viagem voltar para descoberta.')+`<div class="modal-b"><label class="cp-chk"><input type="checkbox" id="ed-cur" ${x.curso?'checked':''}>Curso de produtos perigosos em dia</label>${listaP(x, 'Ausência', ['Folga','Férias','Atestado'])}${peJ}`, bg=> salvaJ(bg, 'motorista', ()=>({ id, curso:$('#ed-cur',bg).checked, par:leL(x, bg) }), x.nome+' gravado.'));
}
function modalHistV(d){
  abrirModal(topoM('Histórico', `${esc(d.cli)} · ${d.org} → ${d.dest}`)+`<div class="modal-b"><ol class="cp-passos">${d.log.map(l=>`<li><b>${V.fmt(l.h)}</b> ${esc(l.q)}</li>`).join('')}</ol></div><div class="modal-f"><button class="btn" type="button" data-close>Voltar</button></div>`);
}

/* ---------- parâmetros dos alertas ---------- */
const abrePar = ()=>{ fechaCartao(); C.volta = C.modo; C.modo = 'param'; uso('parametros'); render(); inicio(); };
// a regra escrita por extenso, com um caso que começa às 09:00
function frasePar(a){
  const p = P[a.k]; if(!p.on) return 'Alerta desligado.'; const lim = a.k==='par' ? p.lim/60 : a.k==='dir' ? p.lim : 0, t = m => hm(9+lim+m/60), av = []; if(p.mot!=null) for(let m=p.mot; m<p.op && av.length<3; m+=Math.max(1,p.rep)) av.push(t(m));
  return a.caso+(lim?' → limite '+t(0):'')+(p.mot==null?' → não avisa o motorista':av.length?' → motorista '+av.join(', ')+(p.mot+3*Math.max(1,p.rep)<p.op?'…':''):' → sem tempo para avisar o motorista')+' → operador '+t(p.op);
}
function coresHTML(){
  const am = (k, urg, x, w)=> `<span class="cp-bl ${k==='rodando'?'rd':''} ${urg?'ur':''}" style="left:${x}%;width:${w}%;${estC(COR_GR[k], urg)}"><span>${k==='rodando'?'':urg?'Alerta':'Comum'}</span>${urg?'<u>!</u>':''}</span>`;
  return `<h3>Cores da grade (visão Dia)</h3><p>Escolha a força e a cor de cada situação. O exemplo ao lado mostra como a barra fica.</p>
    <div class="cp-pills" role="group" aria-label="Força das cores">${Object.entries(FORCA).map(([k,f])=>`<button type="button" class="cp-pill ${f===forca()?'on':''}" data-forca="${k}" aria-pressed="${f===forca()}">${f[0]}</button>`).join('')}<button type="button" class="cp-pill" id="pr-corpad">Voltar às cores padrão</button></div>
    <div class="cp-cores" style="${varF()}">${COR_NOME.map(([k,t])=>`<label class="cp-cor"><input type="color" data-cor="${k}" value="${COR_GR[k]}" aria-label="Cor de ${t}"><span>${t}</span><span class="cp-am" aria-hidden="true">${k==='rodando' ? am(k,0,0,100) : am(k,0,0,48)+am(k,1,51,49)}</span></label>`).join('')}</div>`;
}
function ligaCores(v){
  const cx = $('#pr-cores', v), refaz = foco =>{ leCores(); cx.innerHTML = coresHTML(); ligaCores(v); const f = foco && $(foco, cx); if(f) f.focus(); };
  $$('[data-forca]', cx).forEach(b=> b.addEventListener('click', ()=>{ guarda('forca', b.dataset.forca); refaz(`[data-forca="${b.dataset.forca}"]`); }));
  // 'change' só dispara ao fechar o seletor: enquanto a pessoa arrasta, o seletor não pode sumir
  $$('[data-cor]', cx).forEach(e=> e.addEventListener('change', ()=>{ guarda('cores', Object.assign({}, UI.cores, { [e.dataset.cor]:e.value })); refaz(`[data-cor="${e.dataset.cor}"]`); }));
  $('#pr-corpad', cx).addEventListener('click', ()=>{ guarda('cores', {}); guarda('forca', 'media'); refaz('#pr-corpad'); window.showToast('Cores de volta ao padrão.'); });
}
function telaPar(v){
  const num = (a, c, rot, un, passo, max)=> `<label><span>${rot}</span><span class="cp-num"><input type="number" inputmode="decimal" min="0" max="${max}" step="${passo}" data-p="${a.k}|${c}" value="${P[a.k][c]??a.def.rep}" ${c==='mot'&&P[a.k].mot==null||c==='rep'&&P[a.k].mot==null?'disabled':''} aria-label="${esc(a.nome+': '+rot+' ('+un+')')}">${un}</span></label>`;
  const chk = (a, c, rot, on)=> `<label class="cp-chk"><input type="checkbox" data-p="${a.k}|${c}" ${on?'checked':''}>${rot}</label>`;
  v.innerHTML = `<div class="cp-cab"><div><h2>Parâmetros</h2><p>Tudo o que se ajusta na Programação e no Tracking da frota: carretas, tempos, cores, oficina, dimensionamento e alertas. Fica guardado neste navegador e vale na hora.</p></div><span class="cp-so">🔒 só você vê</span><button class="cp-b" type="button" id="pr-padrao">Restaurar alertas e oficina</button><button class="cp-b cp-pri" type="button" id="pr-volta">← Voltar</button></div>
    <div class="cp-dimc">
    ${window.FR_prog?'<section class="cp-cd" id="pr-prog"></section>':''}<section class="cp-cd" id="pr-cores">${coresHTML()}</section>
    <section class="cp-cd"><h3>Manutenção longa (visão Dia, dados reais)</h3><p>Quando o conjunto parado na oficina entra em Descobertos.</p><div class="cp-prc"><label><span>Na oficina há mais de</span><span class="cp-num"><input type="number" inputmode="numeric" min="1" max="28" step="1" id="pr-lim" value="${C.limite}">dias</span></label></div></section>
    <section class="cp-cd"><h3>Premissas do dimensionamento</h3><p>Folgas, férias e reserva para faltas ficam junto da conta, para ver o efeito na hora.</p><div class="cp-links"><button class="cp-b" type="button" id="pr-dim">Abrir as premissas</button></div></section>
    <section class="cp-cd"><h3>Alertas da estrada</h3><p>Primeiro o sistema avisa o motorista. Se ele não resolver no prazo, o alerta passa para o operador. Por enquanto rodam só no exemplo (visão Hora).</p></section>
    ${ALH.map(a=>{ const p = P[a.k]; return `<section class="cp-cd cp-pr ${p.on?'':'des'}" data-linha="${a.k}"><div class="cp-prt"><h3>${a.nome}</h3>${chk(a,'on','Ligado',p.on)}<p>${a.o}</p></div>
      <div class="cp-prc">${a.un ? num(a,'lim',a.dica,a.un,a.un==='h'?.5:1,a.un==='h'?24:999) : ''}${chk(a,'temMot','Avisar o motorista',p.mot!=null)}${num(a,'mot','Avisar depois de','min',1,600)}${num(a,'rep','Repetir a cada','min',1,120)}${num(a,'op','Passar ao operador depois de','min',1,600)}<span class="cp-can">${chk(a,'sis','Sistema',p.sis)}${chk(a,'zap','WhatsApp',p.zap)}</span></div>
      <p class="cp-frase" aria-live="polite">${frasePar(a)}</p></section>`; }).join('')}</div>`;
  $('#pr-volta', v).addEventListener('click', ()=>{ C.modo = C.volta || 'tracking'; render(); inicio(); });
  if(window.FR_prog) window.FR_prog.param($('#pr-prog', v)); ligaCores(v); $('#pr-dim', v).addEventListener('click', ()=>{ C.modo = 'dim'; C.segue = 'mes'; uso('dimensionamento'); render(); inicio(); });
  $('#pr-padrao', v).addEventListener('click', ()=>{ guarda('par', {}); guarda('lim', 3); C.limite = 3; P = lePar(); telaPar(v); window.showToast('Alertas e oficina de volta ao padrão.'); });
  $('#pr-lim', v).addEventListener('change', e=>{ const n = Math.min(28, Math.max(1, Math.round(+e.target.value)||3)); e.target.value = n; C.limite = n; guarda('lim', n); });
  $$('[data-p]', v).forEach(x=> x.addEventListener('change', ()=>{ const [k,c] = x.dataset.p.split('|'), a = ALH.find(q=> q.k===k), p = P[k], sec = x.closest('section'), cx = q => $(`[data-p="${k}|${q}"]`, sec);
    if(c==='temMot'){ p.mot = x.checked ? (a.def.mot??0) : null; ['mot','rep'].forEach(q=>{ cx(q).disabled = !x.checked; }); if(x.checked) cx('mot').value = p.mot; }
    else if(x.type==='checkbox') p[c] = x.checked;
    else { const n = Number(x.value); p[c] = x.value===''||!isFinite(n) ? a.def[c]??0 : Math.min(+x.max, Math.max(c==='rep'?1:0, c==='lim'&&a.un==='h' ? n : Math.round(n))); x.value = p[c]; }
    if(p.mot!=null && p.op<p.mot){ p.op = p.mot; cx('op').value = p.op; window.showToast('O operador não pode entrar antes do aviso ao motorista. Ajustei.'); }
    guarda('par', P); sec.classList.toggle('des', !p.on); $('.cp-frase', sec).textContent = frasePar(a); }));
}

/* ---------- janelas: bloco, conjunto, grid e log ---------- */
const topoM = (tit, sub)=> `<div class="modal-h"><div><h3>${tit}</h3><div class="sub">${sub}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>`;
const tabV = l => l.length ? `<div class="tbl-wrap cp-alt"><table class="cp-tb"><thead><tr><th>Emissão</th><th>Rota</th><th>Cliente</th><th>Motorista</th><th class="n">Valor</th></tr></thead><tbody>${l.slice().reverse().map(f=>`<tr><td>${dm(f.emissao)}</td><td>${esc(rota(f))}</td><td>${esc(f.cliente||'–')}</td><td>${esc(f.motorista||'–')}</td><td class="n">${fR(+f.valor||0)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Nenhum CT-e emitido nesses dias. O faturamento na Torre começa em 01/11/2026.</p>';
const nomeSt = c => (S.status[c]||{}).nome || c || 'limpo';
const histL = (l, comPlaca)=> l.length ? `<div class="tbl-wrap cp-alt"><table class="cp-tb"><thead><tr><th>Quando</th>${comPlaca?'<th>Conjunto</th>':''}<th>Dia</th><th>Mudança</th><th>Quem</th></tr></thead><tbody>${l.map(h=>`<tr><td>${quando(h.em)}</td>${comPlaca?`<td><b>${esc(h.placa)}</b></td>`:''}<td>${dm(h.dia)}</td><td>${h.de?`<span class="sub">${esc(nomeSt(h.de))} →</span> `:''}${esc(nomeSt(h.para))}</td><td>${esc(quem(h.por))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Nenhuma mudança registrada.</p>';
async function lerHist(alvo, f, comPlaca){ let r; try{ r = await f(); }catch(e){ r = { error:e }; } if(!alvo.isConnected) return; alvo.innerHTML = r.error ? '<p class="sub">Não consegui buscar o histórico. Feche e tente de novo.</p>' : histL(r.data||[], comPlaca); }
function modalDias(p, a, z){
  const x = ativos().find(y=>y.placa===p); if(!x) return; const l = diasDe(a,z), vi = viagens(p,a,z);
  abrirModal(topoM(`<span class="mono">${esc(p)}</span>`, `${esc(semMot(x)?'sem motorista no cadastro':x.motorista)} · ${esc(gridNome(x.grid))} · ${esc(fDia(a))}${a!==z?' a '+esc(fDia(z)):''}`)+`
    <div class="modal-b"><div class="cp-pills" role="tablist">${[['dias','Dias'],['cte','Viagens ('+vi.length+')'],['hist','Histórico']].map(([k,t],i)=>`<button type="button" class="cp-pill ${i?'':'on'}" role="tab" aria-selected="${!i}" data-aba="${k}">${t}</button>`).join('')}</div>
      <div data-p="dias"><div class="tr-dias">${l.map(d=>{ const s = stC(p,d), r = C.dias.get(p+'|'+d); return `<button type="button" class="tr-dia" data-d="${d}" ${podeEscrever()?'':'disabled'} title="Mudar o status deste dia"><span class="mono">${dm(d)}</span><span class="dot" style="background:${s?corDe(s):'transparent'}"></span><b>${esc(s?s.nome:'Sem lançamento')}</b>${r&&r.obs?`<span class="sub">${esc(r.obs)}</span>`:''}</button>`; }).join('')}</div>${podeEscrever()?'<p class="sub">Clique num dia para mudar o status ou a observação. Vale para toda a Torre.</p>':''}</div>
      <div data-p="cte" hidden>${tabV(vi)}</div><div data-p="hist" hidden><p class="sub">Buscando…</p></div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button><button class="btn pri" type="button" id="cp-cad">Resumo do conjunto</button></div>`, bg=>{
    $('#cp-cad', bg).addEventListener('click', ()=> modalResumo(p)); let leu = false;
    $$('[data-d]', bg).forEach(b=> b.addEventListener('click', ()=> editaDia(p, b.dataset.d)));
    $$('[data-aba]', bg).forEach(b=> b.addEventListener('click', ()=>{ $$('[data-aba]', bg).forEach(y=>{ y.classList.toggle('on', y===b); y.setAttribute('aria-selected', y===b); }); $$('[data-p]', bg).forEach(y=> y.hidden = y.dataset.p!==b.dataset.aba);
      if(b.dataset.aba==='hist' && !leu){ leu = true; lerHist($('[data-p="hist"]', bg), ()=> sb.from('frt_dias_hist').select('placa,dia,de,para,por,em').eq('placa',p).gte('dia',a).lte('dia',z).order('em',{ ascending:false }).limit(100)); } })); });
}
// usa o mesmo editor de status da Torre (com o aviso de quem mudou antes). Ele lê o mês aberto; aqui entram os dias de outros meses.
function editaDia(p, d){
  const fora = [d, somaDias(d,-1)].map(x=> p+'|'+x).filter(k=> !S.dias.has(k) && C.dias.has(k)); fora.forEach(k=> S.dias.set(k, C.dias.get(k)));
  C.em = 0; fecharModal(); modalStatus(p, d, render); fora.forEach(k=> S.dias.delete(k));
}
// clicar no nome: o que o conjunto fez no período da tela
function modalResumo(p){
  const x = ativos().find(y=> y.placa===p); if(!x) return; const ds = janela(), hoje = hojeISO(), pas = ds.filter(d=> d<=hoje), vi = viagens(p, ds[0], ds[ds.length-1]), fat = vi.reduce((t,f)=> t+(+f.valor||0), 0);
  const por = {}; let rod = 0, par = [], lan = 0; pas.forEach(d=>{ const s = stC(p,d); if(!s) return; lan++; if(gC(p,d)==='rodando') rod++; else par.push(d); const o = por[s.codigo] = por[s.codigo] || { s, l:[] }; o.l.push(d); });
  const tr = trechos(p, ds, hoje).filter(t=> t.g!=='vazio').reverse(), f = faltaCad(x);
  abrirModal(topoM(`<span class="mono">${esc(p)}</span> · ${esc(semMot(x)?'motorista não cadastrado':x.motorista)}`, `${esc(gridNome(x.grid))}${x.operacao?' · '+esc(x.operacao):''} · período de ${dm(ds[0])} a ${dm(ds[ds.length-1])}`)+`
    <div class="modal-b cp-res">${f.length?`<p class="cp-faixa">⚠ Falta no cadastro: ${esc(f.join(', '))}.</p>`:''}
      <div class="kv"><div><small>Dias rodando</small><b>${rod} de ${lan}${lan?' · '+fP(rod/lan):''}</b></div><div><small>Dias parado</small><b>${par.length}</b></div><div><small>Meta dos dias parados</small><b>${fR(metaPar(x,par))}</b></div><div><small>Faturado (${vi.length} CT-e${vi.length===1?'':'s'})</small><b>${fR(fat)}</b></div></div>
      <div class="cp-sit">${Object.values(por).sort((m,n)=> n.l.length-m.l.length).map(o=>`<div><i style="background:${corDe(o.s)}"></i><span>${esc(o.s.nome)}</span><b>${o.l.length} ${o.l.length>1?'dias':'dia'}</b></div>`).join('')||'<p class="sub">Nenhum dia lançado no período.</p>'}</div>
      <h4>O que aconteceu</h4><div class="tbl-wrap cp-alt"><table class="cp-tb"><thead><tr><th>Período</th><th>Situação</th><th class="n">Dias</th><th class="n">Faturado</th><th class="n">Meta parada</th></tr></thead><tbody>${tr.map(t=>{ const a = ds[t.i], z = ds[t.f], vt = viagens(p,a,z).reduce((q,y)=> q+(+y.valor||0), 0); return `<tr><td>${dm(a)}${a!==z?' a '+dm(z):''}</td><td>${esc(t.g==='rodando'?'Rodando':t.s.nome)}${a>hoje?' (programado)':''}</td><td class="n">${t.f-t.i+1}</td><td class="n">${vt?fR(vt):'–'}</td><td class="n">${t.g==='rodando'||a>hoje?'–':fR(metaPar(x,diasDe(a,z)))}</td></tr>`; }).join('')}</tbody></table></div>
      <h4>Viagens</h4>${tabV(vi)}</div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button><button class="btn pri" type="button" id="cp-cad">Abrir cadastro completo</button></div>`, bg=> $('#cp-cad', bg).addEventListener('click', ()=>{ fecharModal(); abrirFicha(p); }));
}
// o que é cada equipe, com o cadastro de agora: o nome do país é só o nome da equipe
function modalEquipes(){
  uso('equipes'); const u = (cs,k)=> [...new Set(cs.map(x=> x[k]).filter(Boolean))].sort().join(', ')||'–';
  abrirModal(topoM('Equipes da frota', 'O país é só o nome da equipe, não o lugar onde ela roda')+`<div class="modal-b"><p>Cada equipe é um grupo de conjuntos com o seu programador e a sua meta. Na planilha, a equipe aparece como "grid". Quem cobre um conjunto parado é procurado dentro da mesma equipe.</p>
    <div class="tbl-wrap"><table class="cp-tb"><thead><tr><th>Equipe</th><th>Programador</th><th class="n">Conjuntos</th><th class="n">Motoristas</th><th>Operações</th><th class="n">Meta do mês por conjunto</th></tr></thead><tbody>${gridsDe(ativos()).map(g=>{ const cs = ativos().filter(x=> x.grid===g);
      return `<tr><td><button type="button" class="cp-gd" data-eq="${esc(g)}" title="Ver a equipe">${esc(gridNome(g))}</button></td><td>${esc(progDe(g)||'–')}</td><td class="n">${cs.length}</td><td class="n">${new Set(cs.filter(x=> !semMot(x)).map(x=> sem(x.motorista).trim())).size}</td><td>${esc(u(cs,'operacao'))}</td><td class="n">${fR(metaDe(hojeISO().slice(0,7), g))}</td></tr>`; }).join('')}</tbody></table></div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button></div>`, bg=> $$('[data-eq]', bg).forEach(b=> b.addEventListener('click', ()=>{ const g = b.dataset.eq; fecharModal(); modalGrid(g); })));
}
function modalGrid(g){
  const cs = ativos().filter(x=> x.grid===g), hoje = hojeISO(), ps = janela().filter(d=> d<=hoje), d0 = refC(ps.length?ps:janela()), u = k => [...new Set(cs.map(x=> x[k]).filter(Boolean))].sort().join(', ')||'–';
  let r = 0, l = 0; cs.forEach(x=> ps.forEach(d=>{ const y = gC(x.placa,d); if(y!=='vazio'){ l++; if(y==='rodando') r++; } }));
  const nomes = new Set(cs.filter(x=> !semMot(x)).map(x=> sem(x.motorista).trim()));
  abrirModal(topoM('Equipe '+esc(gridNome(g)), 'Situação em '+esc(fDia(d0)))+`<div class="modal-b"><div class="kv"><div><small>Conjuntos</small><b>${cs.length}</b></div><div><small>Motoristas</small><b>${nomes.size}</b></div><div><small>Rodando no período</small><b>${fP(l?r/l:null)}</b></div><div><small>Meta do mês por conjunto</small><b>${fR(metaDe(d0.slice(0,7), g))}</b></div></div>
      <div class="cp-sit">${ORDEM_G.map(k=>{ const n = cs.filter(x=> gC(x.placa,d0)===k).length; return n?`<div><i style="background:${COR_GR[k]}"></i><span>${esc(nomeG(k))}</span><b>${n}</b></div>`:''; }).join('')}</div>
      <div class="kv"><div><small>Programadores</small><b>${esc(u('programador'))}</b></div><div><small>Operações</small><b>${esc(u('operacao'))}</b></div></div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button><button class="btn pri" type="button" id="cp-fg">${C.grid===g?'Mostrar todas as equipes':'Ver só esta equipe'}</button></div>`, bg=> $('#cp-fg', bg).addEventListener('click', ()=>{ C.grid = C.grid===g ? '' : g; fecharModal(); render(); }));
}
function modalLog(){
  uso('log'); abrirModal(topoM('Log de lançamentos', 'As últimas 200 mudanças de status da frota')+'<div class="modal-b"><div id="cp-hl"><p class="sub">Buscando…</p></div></div><div class="modal-f"><button class="btn" type="button" data-close>Fechar</button></div>', bg=> lerHist($('#cp-hl', bg), ()=> sb.from('frt_dias_hist').select('placa,dia,de,para,por,em').order('em',{ ascending:false }).limit(200), 1));
}

/* ---------- Dimensionamento ---------- */
const chaveP = ()=> 'frt_cp_prem:'+S.email;
function premissas(){ try{ const p = JSON.parse(lsGet(chaveP(),'')); return { folga:p.folga, ferias:p.ferias, reservaPct:p.reservaPct||0 }; }catch(e){ return { folga:null, ferias:null, reservaPct:0 }; } }
// 30 dias por ano de férias = 2,5 por mês; nos outros 27,5 dias, 2 folgas a cada 7
const PRE_2x7 = { folga:7.9, ferias:2.5, reservaPct:0 };
function porGrid(ds){
  return gridsDe(ativos()).map(g=>{ const cs = ativos().filter(x=> x.grid===g), nomes = new Set(cs.map(x=> sem(x.motorista).trim()).filter(m=> m && m!=='#n/a'));
    const o = { grid:g, conj:cs.length, motoristas:nomes.size, janela:ds.length, lancados:0, rodando:0, folga:0, h36:0, ferias:0, semMotorista:0, valor:0 };
    cs.forEach(x=> ds.forEach(d=>{ const s = stC(x.placa,d); if(!s) return; o.lancados++; const gr = GRUPO_DE[s.grupo];
      if(gr==='rodando') o.rodando++; else if(s.codigo==='D|36H') o.h36++; else if(gr==='motorista'){ o.valor += metaDia(x,d); if(s.codigo==='I|FOLGA') o.folga++; else if(s.codigo==='I|FERIAS') o.ferias++; else o.semMotorista++; } }));
    return o; });
}
const dec = (x, c=1)=> x==null||!isFinite(x) ? '–' : x.toLocaleString('pt-BR',{ minimumFractionDigits:c, maximumFractionDigits:c });
const falta = s => s==null ? '–' : s<0 ? `<b class="cp-neg">faltam ${fN(-s)}</b>` : s>0 ? `<b class="cp-pos">sobram ${fN(s)}</b>` : '<b class="cp-pos">na conta</b>';
const soma = (l,k)=> l.reduce((t,x)=> t+(x[k]||0), 0);
function telaDim(v){
  // no mês corrente a conta usa os últimos 30 dias: no dia 2, dois dias não dizem quantos motoristas faltam
  const hoje = hojeISO(), ult = Array.from({length:33}, (_,i)=> somaDias(hoje, i-32)).filter(d=> d>=C.ini0), passado = janela().filter(d=> d<=hoje), todos = C.mes===mesHoje() ? ult : passado.length ? passado : janela(), d0 = refC(todos), ds = todos.filter(d=> d<=d0).slice(C.mes===mesHoje() ? -30 : 0), P = premissas();
  const L = porGrid(ds).map(g=> Object.assign(g, { r:dimensionar(g,P) })), R = L.map(x=>x.r);
  const conj = soma(L,'conj'), mot = soma(L,'motoristas'), ok = R.every(r=> r.fixo!=null);
  const fixo = ok ? soma(R,'fixo') : null, rodz = ok ? soma(R,'rodizio') : null;
  // gente de um grid não cobre outro: a falta é a soma dos grids em que falta, sem descontar a sobra dos outros
  const faltaT = k => ok ? R.reduce((t,r)=> t+Math.max(0,-r[k]),0) : null, fF = faltaT('saldoFixo'), fR0 = faltaT('saldoRodizio');
  const onde = k => ok ? L.filter(x=> x.r[k]<0).map(x=> gridNome(x.grid)).join(', ') || 'nenhuma' : '–';
  const frase = !ok ? 'Com essas premissas o motorista não rende nenhum dia. Reveja os números abaixo.'
    : fR0===0 && fF===0 ? `Os ${fN(mot)} motoristas dão conta dos ${fN(conj)} conjuntos.`
    : fR0===0 ? `Com rodízio, os ${fN(mot)} motoristas dão conta dos ${fN(conj)} conjuntos. Com motorista fixo, faltam ${fN(fF)}.`
    : `Mesmo com rodízio, ${fR0===1?'falta 1 motorista':'faltam '+fN(fR0)+' motoristas'} (${onde('saldoRodizio')}). Com motorista fixo, faltam ${fN(fF)}.`;
  const usa36 = L.filter(x=>x.h36).map(x=> gridNome(x.grid)), W = ds.length;
  const med = k => mot ? soma(R,k)/mot*30/W : 0, manual = P.folga!=null || P.ferias!=null;
  const cen = C.cen, nec = soma(R, cen==='fixo'?'cheio':'pediu'), disp = soma(R,'disponivel');
  const num = x => x==null ? '–' : fN(Math.round(x)), porC = x => x==null ? '–' : dec(x/conj,2);
  const lin = (t, a, b, c, forte)=>`<tr class="${forte?'forte':''}"><td>${t}</td><td class="n">${a}</td><td class="n">${b}</td><td class="n">${c}</td></tr>`;
  const passo = (r, a, b, cls)=>`<tr class="${cls||''}"><td>${r}</td><td class="n">${a}</td><td class="sub">${b}</td></tr>`;
  v.innerHTML = `
    <div class="cp-cab"><div><h2>Dimensionamento</h2><p>Transpanorama · ${fN(conj)} conjuntos · ${dm(ds[0])} a ${dm(d0)} · motoristas por conjunto</p></div><span class="cp-so">🔒 só você vê</span><button class="cp-b" type="button" id="cp-volta">← Voltar ao Tracking</button></div>
    <div class="cp-dimc">
    <p class="cp-faixa"><b>${esc(frase)}</b></p>
    <section class="cp-cd"><h3>Os cenários lado a lado</h3><p>Quadro de hoje: ${fN(mot)} motoristas no cadastro para ${fN(conj)} conjuntos. Quantos cada cenário pede.</p><div class="tbl-wrap"><table class="cp-tb cp-cen"><thead><tr><th></th><th class="n"><b>Hoje</b><small>no cadastro</small></th><th class="n"><b>Fixo</b><small>sem rodízio</small></th><th class="n"><b>Rodízio</b><small>dentro da equipe</small></th></tr></thead><tbody>
      ${lin('Motoristas', fN(mot), num(fixo), num(rodz), 1)}${lin('Motoristas por conjunto', porC(mot), porC(fixo), porC(rodz), 1)}${lin('Motoristas que faltam', '–', num(fF), num(fR0), 1)}${lin('Equipes em que falta', '–', esc(onde('saldoFixo')), esc(onde('saldoRodizio')))}</tbody></table></div>
      <p><b>Fixo:</b> todo conjunto com motorista todos os dias, até na oficina ou sem cota. <b>Rodízio:</b> quem está com o caminhão parado cobre a folga dos outros.${C.mot?` Dos ${fN(C.mot.n)} motoristas com CT-e no período, ${fN(C.mot.varios)} (${fP(C.mot.varios/C.mot.n)}) dirigiram mais de um conjunto.`:''}</p></section>
    <section class="cp-cd"><h3>Quanto a falta de motorista parou a frota</h3><p>Dias de conjunto parado por folga, férias ou falta de motorista, com o valor pela meta do dia.</p><div class="cp-kp"><div><b>${fN(soma(L,'folga')+soma(L,'ferias')+soma(L,'semMotorista'))}</b><span>dias parados</span></div><div><b>${fRk(soma(L,'valor'))}</b><span>pela meta</span></div><div><b>${fN(soma(L,'folga'))}</b><span>dias de folga</span></div><div><b>${fN(soma(L,'ferias'))}</b><span>dias de férias</span></div><div><b>${fN(soma(L,'semMotorista'))}</b><span>dias sem motorista</span></div></div></section>
    <section class="cp-cd"><h3>Por equipe</h3><p>A sobra de uma equipe não cobre a falta de outra.</p><div class="tbl-wrap"><table class="cp-tb"><thead><tr><th>Equipe</th><th class="n">Conjuntos</th><th class="n">Motoristas</th><th class="n">Por conjunto</th><th class="n">Precisa (fixo)</th><th class="n">Saldo</th><th class="n">Precisa (rodízio)</th><th class="n">Saldo</th><th class="n">Parado por motorista</th></tr></thead><tbody>
      ${L.map(x=>`<tr><td>${esc(gridNome(x.grid))}</td><td class="n">${x.conj}</td><td class="n">${x.motoristas}</td><td class="n">${dec(x.motoristas/x.conj,2)}</td><td class="n">${x.r.fixo??'–'}</td><td class="n">${falta(x.r.saldoFixo)}</td><td class="n">${x.r.rodizio??'–'}</td><td class="n">${falta(x.r.saldoRodizio)}</td><td class="n">${fRk(x.valor)}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="cp-cd"><h3>Premissas</h3><p>${manual?'Usando os números digitados, iguais para todas as equipes.':'Usando o que está lançado na Torre, equipe a equipe. Digite para simular.'}</p>
      <div class="cp-prem"><label>Folgas por motorista em 30 dias<input type="text" inputmode="decimal" id="cp-folga" value="${dec(P.folga==null?med('folga'):P.folga)}"></label><label>Férias por motorista em 30 dias<input type="text" inputmode="decimal" id="cp-ferias" value="${dec(P.ferias==null?med('ferias'):P.ferias)}"></label><label>Reserva para faltas (%)<input type="text" inputmode="decimal" id="cp-res" value="${dec(P.reservaPct)}"></label></div>
      <div class="cp-pills"><button class="cp-pill ${manual?'':'on'}" type="button" id="cp-lanc">O que está lançado</button><button class="cp-pill" type="button" id="cp-2x7">Simular 2 folgas a cada 7 dias e férias de 30 dias por ano</button></div><p>Simulação de quadro, não parecer sobre a lei ou a convenção coletiva.</p></section>
    <section class="cp-cd"><h3>A conta, passo a passo</h3><div class="cp-pills">${[['fixo','Fixo'],['rodizio','Rodízio']].map(([k,t])=>`<button type="button" class="cp-pill ${cen===k?'on':''}" data-cen="${k}" aria-pressed="${cen===k}">${t}</button>`).join('')}</div><div class="tbl-wrap"><table class="cp-tb cp-conta"><tbody>
      ${passo('Capacidade bruta', num(soma(R,'bruto')), `${fN(mot)} motoristas × ${W} dias`)}
      ${passo('− Folgas', num(soma(R,'folga')), `${dec(med('folga'))} dias por motorista em 30 dias`)}
      ${passo('− Férias', num(soma(R,'ferias')), `${dec(med('ferias'))} dias por motorista em 30 dias`)}
      ${passo('− Reserva para faltas', num(soma(R,'reserva')), `${dec(P.reservaPct)}% dos dias que sobram`)}
      ${passo('= Dias de motorista disponíveis', num(disp), `${dec(mot?disp/mot:0)} dias por motorista`, 'forte')}
      ${passo('Dias que a frota precisa', num(nec), cen==='fixo' ? `${fN(conj)} conjuntos × ${W} dias` : 'rodando + parado só por falta de motorista (folga, 36h, férias)')}
      ${passo(disp>=nec?'= Sobra de dias':'= Falta de dias', num(Math.abs(disp-nec)), 'na frota toda; a falta de pessoas é contada equipe a equipe', 'forte')}</tbody></table></div></section>
    <section class="cp-cd"><h3>O que estes números ainda não mostram</h3><ul>
      <li>O histórico começa em 01/10/2026: ainda não dá para ver os meses de pico.</li>
      <li>${usa36.length && usa36.length<L.length ? `O descanso de 36h só foi lançado em: ${esc(usa36.join(', '))}. Nas outras equipes a folga pode estar maior do que aparece.` : 'A folga tirada na estrada só conta quando é lançada.'}</li>
      <li>Folga tirada enquanto o caminhão está na oficina não aparece, porque o dia é lançado como manutenção.</li>
      <li>Faltas, afastados e férias programadas não estão na Torre. Use a reserva para simular.</li></ul></section></div>`;
  $('#cp-volta', v).addEventListener('click', ()=>{ C.modo = 'tracking'; render(); inicio(); });
  $$('[data-cen]', v).forEach(b=> b.addEventListener('click', ()=>{ C.cen = b.dataset.cen; telaDim(v); }));
  const grava = p => { lsSet(chaveP(), JSON.stringify(p)); uso('premissa'); telaDim(v); };
  const campo = (id, k, max)=> $(id, v).addEventListener('change', e=>{ const t = e.target.value.trim().replace(',','.'), x = Number(t);
    if(!t || !isFinite(x) || x<0 || x>max){ window.showToast('Digite um número de 0 a '+max+'.'); telaDim(v); return; } grava(Object.assign({}, P, { [k]:x })); });
  campo('#cp-folga','folga',30); campo('#cp-ferias','ferias',30); campo('#cp-res','reservaPct',90);
  $('#cp-lanc', v).addEventListener('click', ()=> grava({ folga:null, ferias:null, reservaPct:0 }));
  $('#cp-2x7', v).addEventListener('click', ()=> grava(PRE_2x7));
}

/* ---------- visual do Capacity360 (referência: o Tracking dele): claro, menu branco, linhas finas, blocos retos ----------
   Vale para a página inteira só enquanto esta tela está aberta (body.cp-on, ligado no irPara do app.js); as outras telas
   continuam com a marca da Transpanorama. Sempre claro, como a referência. */
const css = document.createElement('style'); css.textContent = `
body.cp-on{--bg:#f3f4f6;--panel:#fcfcfd;--panel-2:#eef0f3;--ink:#0f172a;--ink-2:#374151;--ink-3:#586070;--line:#dde0e6;--line-2:#cfd4dc;--brand:#0d1117;--brand-2:#0d1117;--title:#0f172a;--gold:#d7aa42;--gold-ink:#7a5b10;--gold-soft:#f8efdc;--accent:#0d1117;--accent-ink:#fff;--accent-soft:#f8efdc;--pri:#0d1117;--pri-ink:#fff;--red:#c62828;--red-soft:#f7e4e4;--green:#2f6f57;--green-soft:#e6f0ec;--amber:#8a5a00;--amber-soft:#fdf6e3;--blue:#3071b0;--blue-soft:#e4edf6;--gray-soft:#e9ebef;
 --g-rodando:#3071b0;--g-parado:#23808f;--g-manut:#a5622a;--g-motorista:#5a32b0;--g-ssma:#566678;--g-vazio:#c3cad3;--shadow:0 2px 8px -2px rgb(15 23 42/.06);--shadow-lg:0 8px 24px -8px rgb(15 23 42/.2);--veu:rgba(15,23,42,.45);
 --f:"DM Sans","Segoe UI",Arial,sans-serif;--fh:"Syne","Segoe UI",Arial,sans-serif;--fm:"JetBrains Mono",Consolas,monospace;color-scheme:light;background:var(--bg);color:var(--ink);font-variant-numeric:lining-nums}
body.cp-on .shell{grid-template-columns:208px minmax(0,1fr)}
body.cp-on .side{background:#f9fafb;color:var(--ink);border-right:1px solid var(--line);padding:12px 8px;gap:1px}
body.cp-on .brand>div:not(.cp-logo){display:none}body.cp-on .brand{padding:6px 10px 16px}
body.cp-on .cp-logo{display:flex;gap:10px;align-items:center}body.cp-on .brand .cp-logo img{width:28px;height:28px;border-radius:0;object-fit:contain}
body.cp-on .brand .cp-logo b{font-family:var(--fh);font-size:17px;font-weight:700;color:#111827;line-height:1}body.cp-on .brand .cp-logo b i{font-style:normal;color:#7a5b10}
body.cp-on .brand .cp-logo small{color:#5d6871;font-size:9px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;margin-top:4px;white-space:nowrap}
body.cp-on .nav{color:var(--ink);font-weight:400;font-size:14px;padding:6px 12px;border-radius:9px;gap:9px}body.cp-on .nav svg{width:16px;height:16px;color:var(--ink-3)}
body.cp-on .nav:hover{background:#f8efdc;color:var(--ink)}body.cp-on .nav.on{background:#0d1117;color:#fff;font-weight:500;box-shadow:none}body.cp-on .nav.on svg{color:#fff}
body.cp-on .side .quem{color:var(--ink-3);border-top:1px solid var(--line)}
body.cp-on .top{background:#f9fafb;border-bottom:1px solid var(--line);padding:8px 14px}body.cp-on .top h1{font-family:var(--f);font-size:13px;font-weight:400;color:var(--ink-3);letter-spacing:0}
body.cp-on .top [data-theme-btn]{display:none}body.cp-on .icon-btn{background:#fff;border-color:var(--line-2);border-radius:9px;font-weight:500}
body.cp-on .content{padding:0;gap:0}body.cp-on #aviso-topo,body.cp-on #carregando{margin:10px 14px}
body.cp-on .modal h3{font-size:18px}body.cp-on .modal .btn{border-radius:9px;font-weight:500}
body.cp-on #ac-btn{background:#0d1117!important;border-color:#0d1117!important;color:#fff!important}
#view-capacity.active{gap:0}
.cp-barra,.cp-chips{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:8px 14px;border-bottom:1px solid var(--line);background:var(--bg)}
.cp-eq{display:inline-flex;align-items:center;gap:4px}#cp-eqs{width:24px;height:24px;border:1px solid var(--line-2);border-radius:50%;background:transparent;color:var(--ink-3);font:600 12px var(--f);cursor:pointer;padding:0}#cp-eqs:hover{background:#f8efdc;color:var(--ink)}
.cp-barra select,.cp-barra input,.cp-pn select,.cp-b{border:1px solid var(--line-2);background:#fcfcfd;border-radius:9px;padding:5px 9px;font-size:13.5px;min-height:32px;color:var(--ink)}
.cp-barra input{width:220px}.cp-b:hover:not(:disabled){background:#fff;border-color:#9aa3b0}.cp-b:disabled{opacity:.4;cursor:default}
.cp-per{display:inline-flex;align-items:center;gap:6px}.cp-per b{font-weight:500;font-size:13.5px;min-width:112px;text-align:center}
.cp-pri{background:#0d1117;border-color:#0d1117;color:#fff;font-weight:500;padding:5px 14px}.cp-b.cp-pri:hover{background:#273142}
.cp-so{margin-left:auto;font-size:11px;color:#6d4fc0;white-space:nowrap}.cp-dia{font-weight:600;font-size:13px;margin-right:4px}
.cp-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line-2);background:#fcfcfd;border-radius:9px;padding:3px 9px;font-size:12.5px;min-height:27px;color:var(--ink)}.cp-chip i{width:10px;height:10px}.cp-chip b{font-family:var(--fm);font-weight:600}.cp-chip em{font-style:normal;color:var(--ink-3);font-size:11.5px}
.cp-chip:hover{border-color:#9aa3b0}.cp-chip.on{background:#0d1117;border-color:#0d1117;color:#fff}.cp-chip.on em{color:#cbd2db}.cp-dir{margin-left:auto;font-size:12px;color:var(--ink-3)}.cp-dir b{color:var(--ink);font-size:14px}
.cp-paineis{min-width:0}.cp-pn{display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--bg)}.cp-pn>header{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:5px 14px;background:#e9ebef;border-bottom:1px solid var(--line)}
#view-capacity .cp-pn h3{font-family:var(--f);font-size:12px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;margin:0 6px 0 0;color:var(--ink-2)}.cp-pn select{min-height:27px;padding:2px 8px;font-size:12.5px}
.cp-div{height:7px;background:#dcdfe5;flex:none;cursor:row-resize;touch-action:none}.cp-div:hover,.cp-div:active{background:#8b94a3}.cp-rola{overflow:auto;overflow-y:scroll;min-height:0}
.cp-in{--nome:300px;--dia:60px;width:calc(var(--nome) + (100% - var(--nome))*max(1,var(--z)));min-width:calc(var(--nome) + var(--n)*var(--dia)*var(--z))}.cp-r{display:grid;grid-template-columns:var(--nome) minmax(0,1fr);height:30px;border-bottom:1px solid var(--line)}
.cp-n{position:sticky;left:0;z-index:4;display:flex;align-items:center;gap:7px;min-width:0;border:0;border-right:1px solid #aab1bc;background:var(--bg);padding:0 8px;font-size:12px;text-align:left;color:var(--ink)}.cp-nm{display:flex;align-items:center;gap:7px;flex:1;min-width:0;height:100%;border:0;background:none;padding:0;color:inherit;text-align:left;font-size:12px}.cp-nm:hover b,.cp-nm:hover span,.cp-gd:hover{text-decoration:underline}.cp-av{font-style:normal;color:#8a5a00;font-size:11px;cursor:help}.cp-n small{color:var(--ink-3);font-size:10px;margin-left:auto}
.cp-n b{font-weight:600;white-space:nowrap}.cp-n span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-2);font-size:11.5px}
.cp-gd{border:0}.cp-n em,.cp-gd{font-style:normal;font-size:10.5px;padding:1px 5px;border-radius:5px;background:#e6e8ec;color:var(--ink-3);white-space:nowrap}.cp-n .cp-bd{background:#e6f0ec;color:#2f6f57}
.cp-l{position:relative;background-image:linear-gradient(to right,#e8ebef 1px,transparent 1px);background-size:calc(100%/var(--n)) 100%}
.cp-eixo.ct{height:66px!important}.cp-eixo{position:sticky;top:0;z-index:6;height:52px;background:#fcfcfd}.cp-eixo .cp-n{background:#fcfcfd;z-index:7;color:var(--ink-3);font-size:11.5px}.cp-eixo .cp-l{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr))}
.cp-d{border:0;background:transparent;padding:6px 0 0;display:grid;justify-items:center;align-content:start;line-height:1.15;overflow:hidden;white-space:nowrap}.cp-d em{font-style:normal;font-family:var(--fm);font-size:11.5px;color:#a5622a;margin-top:6px;line-height:1}.cp-d.sel em{color:#f3c79b}.cp-hora{position:absolute;bottom:0;transform:translateX(-50%);background:#c62828;color:#fff;font-size:9px;font-weight:600;line-height:13px;padding:0 4px;border-radius:3px;white-space:nowrap;pointer-events:none}.cp-agora{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:rgba(198,40,40,.45)}.cp-d b{font-size:12.5px;font-weight:500}.cp-d small{font-size:10.5px;margin-top:1px;color:var(--ink-3)}.cp-d:hover{background:#eef0f3}
.cp-d.hoje b,.cp-d.hoje small{color:#c62828;font-weight:700}.cp-d.sel{background:#0d1117}.cp-d.sel b,.cp-d.sel small{color:#fff}
.cp-corpo{position:relative}.cp-fundo{position:absolute;top:0;bottom:0;left:var(--nome);right:0;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));pointer-events:none}.cp-fundo .fds{background:rgba(148,163,184,.1)}.cp-fundo{z-index:1}.cp-bl{z-index:1}.cp-fundo .cp-agora{z-index:2}
/* o botão ocupa a linha toda (fácil de acertar); o desenho é a barra fina do ::before */
.cp-bl{position:absolute;top:0;height:100%;border:0;background:none;padding:0 7px;font-size:10.5px;font-weight:500;text-align:left;color:var(--t,color-mix(in srgb,var(--c) 62%,#0d1117))}.cp-bl::before{content:'';position:absolute;left:1px;right:1px;top:50%;height:16px;transform:translateY(-50%);border-radius:4px;background:color-mix(in srgb,var(--c) var(--cf,20%),#fff);box-shadow:inset 2px 0 0 var(--c)}.cp-bl span{position:sticky;left:calc(var(--nome) + 7px);display:inline-block;vertical-align:middle;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:clip}
.cp-bl.rd::before{height:4px;border-radius:2px;background:var(--c);box-shadow:none;opacity:.75}.cp-bl.rd>i{top:calc(50% + 4px)}.cp-bl.ur::before{background:color-mix(in srgb,var(--c) var(--cu,38%),#fff)}.cp-bl.vz::before{height:0;border-top:2px dotted #b4bcc7;background:none;box-shadow:none;border-radius:0}
.cp-bl.ag{opacity:.75;--t:#374151}.cp-bl.ag::before{background:none;box-shadow:none;border:1px dashed var(--c)}.cp-bl>i{position:absolute;top:calc(50% + 9px);height:2px;border-radius:1px;background:#64748b;opacity:.75}.cp-bl:hover,.cp-bl:focus-visible{z-index:3;outline:0}.cp-bl:hover::before,.cp-bl:focus-visible::before{outline:1.5px solid #0d1117;outline-offset:1px}
.cp-bl u{position:absolute;top:50%;margin-top:-6px;right:5px;width:12px;height:12px;border-radius:50%;background:#c4473f;color:#fff;font-size:8.5px;font-weight:700;line-height:12px;text-align:center;text-decoration:none;box-shadow:0 0 0 1.5px #fff}
.cp-troca{display:inline-flex;border:1px solid var(--line-2);border-radius:9px;overflow:hidden;background:#fcfcfd}.cp-troca button{border:0;background:none;padding:0 14px;min-height:30px;font-size:13.5px;color:var(--ink-2)}.cp-troca .on{background:#0d1117;color:#fff}
.cp-demo{margin:0;padding:7px 14px;background:#fdf8e8;border-bottom:1px solid #ecd28e;font-size:13px;color:#4b3a0c}.cp-hr .cp-eixo{height:62px}.cp-hr .cp-eixo .cp-l{display:block;background:none}.cp-hr .cp-corpo .cp-l{background:none}.cp-hr .cp-r{height:36px}.cp-hr .cp-r.cp-eixo{height:62px}
.cp-hd{position:absolute;top:0;height:100%;padding:7px 8px;border-left:1px solid #aab1bc}.cp-hd.fds{background:#e7eaef}.cp-hd b{position:sticky;left:calc(var(--nome) + 8px);font-size:12.5px;font-weight:600}.cp-hh{position:absolute;top:29px;padding-left:4px;border-left:1px solid var(--line-2);font-family:var(--fm);font-size:10.5px;color:var(--ink-3)}.cp-vd{border-left:1px solid #cbd1d9}
.cp-hr .cp-bl::before{height:20px}.cp-bl.mini{padding:0}.cp-bl.mini span{display:none}.cp-bl.h-desc::before{height:4px;border-radius:2px;background:color-mix(in srgb,var(--c) 45%,#fff);box-shadow:none}.cp-bl.h-desc span{background:var(--bg);padding:0 5px;color:var(--ink-3)}.cp-bl.h-desc.ur::before{background:var(--c)}.cp-bl.h-ocio::before{background:repeating-linear-gradient(135deg,#f6dcd9 0,#f6dcd9 4px,#fdf4f3 4px,#fdf4f3 8px)}.cp-bl.off{opacity:.18}.cp-n .cp-oc{color:#a33a33;background:#fbeceb}
.cp-datas,.cp-zoom{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--ink-3)}.cp-barra .cp-datas input{width:136px}.cp-qt{font-size:12px;color:var(--ink-3)}
.cp-zoom{border:1px solid var(--line-2);border-radius:9px;background:#fcfcfd;gap:0;min-height:32px}.cp-zoom button{border:0;background:none;width:28px;min-height:30px;font-size:16px;color:var(--ink-2)}.cp-zoom button:disabled{opacity:.3}.cp-zoom b{font-weight:500;font-size:12px;width:38px;text-align:center;color:var(--ink)}
.cp-cartao{position:fixed;z-index:90;width:270px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:hidden;background:#fcfcfd;border:1px solid var(--line-2);box-shadow:var(--shadow-lg);padding:9px 11px;font-size:12px;line-height:1.4;color:var(--ink);pointer-events:none;overflow-wrap:anywhere}.cp-cartao p{margin:0}.cp-cartao .t{font-weight:700;font-size:13px}.cp-cartao .m{color:var(--ink-3);font-size:11px}.cp-cartao .s{margin-top:5px;display:flex;align-items:center;gap:6px}.cp-cartao .s i{width:9px;height:9px;flex:none}.cp-cartao .s em{font-style:normal;font-size:10px;background:var(--gray-soft);padding:0 5px}.cp-cartao ul{list-style:none;margin:2px 0 0;padding:0;font-size:11px;color:var(--ink-2)}.cp-cartao li{display:flex;justify-content:space-between}.cp-cartao .b{border-top:1px solid var(--line);margin-top:6px;padding-top:5px;display:grid;gap:4px}.cp-cartao .o{border-left:2px solid #0d1117;padding-left:6px}
.cp-alt{max-height:38vh;overflow:auto}.cp-alt th{position:sticky;top:0;background:var(--panel)}.cp-res h4{margin:4px 0 -6px;font-size:13px}.cp-res .cp-faixa{font-size:13px;padding:7px 11px}.cp-sit{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:4px 18px;font-size:13px}.cp-sit div{display:flex;align-items:center;gap:8px}.cp-sit i{width:10px;height:10px;flex:none}.cp-sit span{flex:1}.cp-sit b{font-family:var(--fm);font-weight:600}
.cp-cob{border:1px solid var(--line-2);background:#fff;border-radius:6px;font-size:11px;font-weight:600;padding:2px 7px;color:var(--ink);white-space:nowrap}.cp-cob:hover{border-color:#0d1117}.cp-cob.on{background:#0d1117;border-color:#0d1117;color:#fff}.cp-r.sel,.cp-r.sel .cp-n{background:#fbf4e3}.cp-txt{font-size:12.5px;color:var(--ink-2)}.cp-r.mot .cp-nm{flex-direction:row-reverse}.cp-r.mot .cp-n{gap:5px}.cp-r.mot .cp-nm span{color:var(--ink);font-weight:600;font-size:12px}.cp-r.mot .cp-nm b{font-weight:400;color:var(--ink-3);font-size:11px}.cp-dir .cp-dia{font-size:12.5px;margin-right:6px}
.cp-janela{position:absolute;top:0;bottom:0;background:rgba(196,71,63,.09);border:1px dashed rgba(196,71,63,.5);border-width:0 1px}.cp-bl.h-ab::before{background:#fdf1f0;border:1px dashed #c4473f;box-shadow:none}.cp-bl.h-ab{color:#9b2f28;font-weight:600}.cp-bl.h-livre::before{height:0;border-top:2px dotted #a9b8b0;background:none;box-shadow:none;border-radius:0}.cp-bl.h-livre span{background:var(--bg);padding:0 5px;color:var(--ink-3)}.cp-bl.cont::before{left:0}.cp-bl.h-desc.ag::before,.cp-bl.h-livre.ag::before{border:0;border-top:2px dotted color-mix(in srgb,var(--c) 60%,#fff);height:0}.cp-gh{position:absolute;top:50%;height:20px;margin-top:-10px;background:repeating-linear-gradient(135deg,#f3cfcb 0,#f3cfcb 3px,#fdf4f3 3px,#fdf4f3 7px);border-left:2px solid #c4473f;z-index:2;opacity:.85}
.cp-leg{display:flex;flex-wrap:wrap;gap:4px 14px;padding:6px 14px;border-top:1px solid var(--line);font-size:11.5px;color:var(--ink-2)}.cp-leg span{display:inline-flex;align-items:center;gap:5px}.cp-leg i{width:10px;height:10px;border-radius:2px}.cp-leg .gh{background:repeating-linear-gradient(135deg,#f3cfcb 0,#f3cfcb 2px,#fdf4f3 2px,#fdf4f3 4px);border-left:2px solid #c4473f}.cp-leg .ag{border:1px dashed #64748b}
.cp-bl u.f{background:#a9b1bd}.cp-bl.h-ev::before{background:color-mix(in srgb,var(--c) 35%,#fff)}.cp-bl.h-ev.op{--c:#c4473f}.cp-bl.h-ev.mot{--c:#c08a2c}.cp-bl.h-ev>i{top:50%;height:8px;width:8px;margin:-4px 0 0 -4px;border-radius:50%;background:var(--c);opacity:1}.cp-bl.h-ev span{position:absolute;left:calc(100% + 8px);top:50%;transform:translateY(-50%);max-width:none;overflow:visible;font-size:12px;color:var(--ink)}
.cp-passos{margin:0;padding:0;list-style:none;display:grid;gap:5px;font-size:14px}.cp-passos li{border-left:2px solid var(--line-2);padding-left:10px}.cp-passos b{font-family:var(--fm);font-weight:600;margin-right:6px}.cp-nota{display:grid;gap:4px;font-size:13px}.cp-nota input{border:1px solid var(--line-2);border-radius:9px;padding:9px 11px;font-size:15px;background:#fff;color:var(--ink)}
.cp-cores{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:8px 26px;margin-top:4px}.cp-cor{display:flex;align-items:center;gap:10px;font-size:13.5px}.cp-cor input{flex:none;width:44px;height:32px;padding:2px;border:1px solid var(--line-2);border-radius:9px;background:#fff;cursor:pointer}.cp-cor>span:not(.cp-am){flex:0 0 106px}.cp-am{position:relative;flex:1 1 130px;height:30px;min-width:130px}.cp-am .cp-bl{pointer-events:none}.cp-links{display:flex;flex-wrap:wrap;gap:8px}.cp-pr{gap:10px}.cp-pr.des .cp-prc{opacity:.45}.cp-prt{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px}.cp-prc{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px 22px;font-size:13px}.cp-prc label:not(.cp-chk){display:grid;gap:4px;color:var(--ink-2)}.cp-num{display:inline-flex;align-items:center;gap:7px;color:var(--ink-3)}.cp-num input{width:84px;border:1px solid var(--line-2);border-radius:9px;background:#fff;padding:7px 10px;font-family:var(--fm);font-size:15px;color:var(--ink)}.cp-num input:disabled{opacity:.4}.cp-chk{display:inline-flex;align-items:center;gap:7px;min-height:36px;font-size:13px;cursor:pointer}.cp-chk input{width:17px;height:17px;accent-color:#0d1117}.cp-can{display:inline-flex;gap:14px}#view-capacity .cp-frase{font-size:13.5px;color:var(--ink);background:#eef0f3;border-radius:8px;padding:7px 11px}
span.cp-bl{display:flex;align-items:center}span.cp-bl>span{position:sticky;z-index:1}
.cp-mont{padding:9px 14px;background:#e9ebef;border-bottom:1px solid var(--line);display:grid;gap:6px}.cp-mont p{margin:0;font-size:13px;color:var(--ink-2)}.cp-mont p.cp-neg{color:var(--red)}.cp-pss{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.cp-ps.ruim{border:1px solid #d9a09b;background:#fdf1f0}.cp-ps:disabled{cursor:default}.cp-ac{display:flex;flex-wrap:wrap;gap:6px}.cp-ac .cp-b{background:#fff}.cp-ac .cp-pri{background:#0d1117;color:#fff}.cp-mot.cp-qs{color:#6b5410}.cp-ps{display:grid;gap:1px;text-align:left;border:1px dashed #9aa3b0;border-radius:9px;background:#fcfcfd;padding:6px 11px;color:var(--ink);min-width:0}.cp-ps small{font-size:11px;color:var(--ink-3)}.cp-ps b{font-size:13.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cp-ps.ok{border-style:solid;border-color:#9cc4b6;background:#eef6f2}.cp-ps.on{border:1px solid #0d1117;box-shadow:0 0 0 1px #0d1117}.cp-lk{border:0;background:none;text-decoration:underline;font-size:13px;color:var(--ink);padding:4px 6px}.cp-r.nao .cp-bl{opacity:.5}.cp-r.nao .cp-nm b,.cp-cc.nao b{color:#5d6673;font-weight:500}.cp-mot{position:absolute;top:50%;transform:translateY(-50%);z-index:3;font-size:11.5px;color:#8a3b34;background:var(--bg);padding:1px 6px;border-radius:5px;white-space:nowrap}.cp-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}.cp-form select{border:1px solid var(--line-2);border-radius:9px;padding:9px 11px;font-size:15px;background:#fff;color:var(--ink)}
.cp-hora.fim{transform:translateX(-100%)}.cp-hora.com{transform:none}.cp-d.fds:not(.sel){background:#e7eaef}.cp-rel{font-family:var(--fm);font-size:13px;color:var(--ink);margin-left:12px}.cp-nada{position:sticky;left:0;width:max-content;max-width:min(100%,92vw);padding:18px 14px;color:var(--ink-3);font-size:13px}
.cp-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:12px 24px;background:#f9fafb;border-bottom:1px solid var(--line)}.cp-cab h2{font-size:18px;margin:0;font-weight:700}.cp-cab p{margin:1px 0 0;font-size:14px;color:var(--ink-3)}
.cp-dimc{display:grid;gap:16px;padding:16px 24px 90px;min-width:0}.cp-faixa{margin:0;padding:11px 14px;border:1px solid #ecd28e;background:#fdf8e8;border-radius:11px;font-size:16px;color:#4b3a0c}
.cp-cd{background:#fcfcfd;border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);padding:16px;display:grid;gap:8px;min-width:0}#view-capacity .cp-cd h3{font-size:14px;font-weight:700;margin:0}.cp-cd p{margin:0;font-size:12.5px;color:var(--ink-3)}.cp-cd ul{margin:0;padding-left:18px;font-size:13px;color:var(--ink-2);display:grid;gap:4px}
.cp-tb{width:100%;border-collapse:collapse;font-size:13.5px}.cp-tb th{font-weight:500;font-size:12px;color:var(--ink-3);text-align:left;padding:6px 10px 6px 0;border-bottom:1px solid var(--line-2);white-space:nowrap}.cp-tb th b{display:block;font-family:var(--fh);font-size:14px;font-weight:700;color:var(--ink)}.cp-tb th small{font-size:11.5px}
.cp-tb td{padding:7px 10px 7px 0;border-bottom:1px solid #e9ebef}.cp-tb .n{text-align:right}.cp-tb td.n{font-family:var(--fm);font-size:13px}.cp-tb .forte td.n{font-size:15.5px;font-weight:700}.cp-conta td.n{width:110px;padding-right:24px}.cp-conta .forte td:first-child{font-weight:600}.cp-neg{color:var(--red);font-weight:600}.cp-pos{color:var(--green);font-weight:600}
.cp-cen{table-layout:fixed}.cp-cen th,.cp-cen td{white-space:normal!important}.cp-rola::-webkit-scrollbar{width:8px;height:8px}.cp-rola::-webkit-scrollbar-thumb{background:#cdd2da;border-radius:4px}.cp-rola::-webkit-scrollbar-track{background:var(--bg)}.cp-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}.cp-kp div{display:grid}.cp-kp b{font-family:var(--fm);font-size:20px;font-weight:700}.cp-kp span{font-size:12px;color:var(--ink-3)}
.cp-pills{display:flex;flex-wrap:wrap;gap:6px}.cp-pill{border:1px solid var(--line-2);background:#eef0f3;border-radius:9px;padding:5px 12px;font-size:12.5px;text-align:left}.cp-pill.on{background:#0d1117;border-color:#0d1117;color:#fff}
.cp-prem{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}.cp-prem label{display:grid;gap:4px;font-size:12.5px;color:var(--ink-2)}.cp-prem input{border:1px solid var(--line-2);border-radius:9px;background:#fff;padding:7px 10px;font-family:var(--fm);font-size:15px;width:100%}
/* viagens: duas linhas por nome, para caber carga, rota e motorista sem cortar */
.cp-janela.cz{background:rgba(91,102,115,.08);border-color:rgba(91,102,115,.45)}.cp-vg .cp-in{--nome:clamp(300px,24vw,560px)}.cp-vg .cp-r:not(.cp-eixo){height:46px}.cp-vg .cp-corpo .cp-nm{flex-direction:column;align-items:stretch;justify-content:center;gap:1px}.cp-vg .cp-corpo .cp-nm:hover *{text-decoration:none}.cp-vg .cp-corpo .cp-nm b{font-size:13px}.cp-vg .cp-corpo .cp-nm span{flex:none;font-size:12px}.cp-vg .cp-bl,.cp-vg .cp-mot{font-size:12px}.cp-vg .cp-cob{font-size:12px;min-height:28px;padding:2px 10px}.cp-vg .cp-cob.lg{border-style:dashed;font-weight:500}.cp-vg .cp-eixo{height:50px!important}.cp-vg .cp-hh{top:26px}.cp-bl.fixa{cursor:default}.cp-vg .cp-corpo .cp-n{box-shadow:0 1px 0 var(--line)}button.cp-bl{cursor:pointer}
.cp-lin{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}.cp-lin .cp-pss{flex:1 1 340px;max-width:620px;grid-template-columns:repeat(2,minmax(0,1fr))}#view-capacity .cp-pn h3.cp-tq{font-size:14px;letter-spacing:0;text-transform:none;color:var(--ink);margin:0}
.cp-av2{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:6px 14px;background:#eef6f2;border-bottom:1px solid #9cc4b6;font-size:13.5px;color:#1f4a3a}.cp-av2 span{flex:1 1 200px}.cp-av2 em{font-style:normal;color:#8f4a10;font-weight:600}.cp-av2 .cp-b{background:#fff}
.cp-cc{display:flex;gap:10px;align-items:center;padding:9px 14px;border-bottom:1px solid var(--line);font-size:14px}.cp-cc>div{flex:1;min-width:0;display:block}.cp-cc span{display:block;font-size:13px;color:var(--ink-2)}.cp-cc .cp-pq{color:#8a3b34}.cp-cc .cp-qs{color:#6b5410}.cp-cc.sel{background:#fbf4e3}.cp-ct{font-style:normal;font-size:11.5px;padding:1px 6px;border-radius:5px;background:#e6e8ec;color:var(--ink-2);white-space:nowrap}.cp-cc .cp-cob{min-height:44px!important;padding:0 14px;font-size:13.5px;flex:none}
.cp-av2.ruim{background:#fdf1f0;border-color:#d9a09b;color:#7a2620}.cp-topo .cp-av2,.cp-topo .cp-demo{min-height:42px;padding:3px 14px;box-sizing:border-box}.cp-topo .cp-demo{align-content:center}.cp-av2 [data-fav]{border:0;background:none;min-width:32px}
.cp-tl{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center}.cp-naoc{font-size:12.5px;color:#6b5410}.cp-ond{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600}.cp-ond select,.cp-bq{border:1px solid var(--line-2);background:#fff;border-radius:9px;padding:3px 9px;min-height:30px;font-size:13px;color:var(--ink)}.cp-bq{width:170px}
.cp-fs{border:1px solid var(--line);border-radius:9px;margin:10px 0 0;padding:6px 12px 10px;display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}.cp-fs legend{font-size:12.5px;font-weight:600;padding:0 5px}#ph-fw[hidden],.cp-vg [data-nome][hidden]{display:none!important}.nao .cp-bl{opacity:1;filter:saturate(.45)}.cp-vg .cp-hh,.cp-vg .cp-ct{font-size:12px}
@media(min-width:981px) and (max-width:1919px){.cp-vg .cp-corpo .cp-nm span,.cp-vg .cp-mot{font-size:13px}}
@media(min-width:981px){.cp-topo.tem .cp-demo{display:none}}
@media(min-width:981px) and (max-height:760px){.cp-pn2.tem .cp-eixo{display:none}.cp-mont{padding:5px 14px;gap:4px}body.cp-trk .cp-pn1.cp-vg{max-height:32%!important}.cp-vg .cp-ps{padding:3px 11px;grid-template-columns:auto 1fr;gap:8px;align-items:baseline}}
@media(min-width:1920px){.cp-vg .cp-corpo .cp-nm b{font-size:15px}.cp-vg .cp-corpo .cp-nm span,.cp-vg .cp-bl,.cp-vg .cp-mot,.cp-vg .cp-cob{font-size:14px}}
@media(min-width:981px){body.cp-trk .cp-pn1.cp-vg{flex:0 1 auto;max-height:38%}body.cp-trk .shell{height:100vh;min-height:0}body.cp-trk .main{height:100vh}body.cp-trk .content{flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto}body.cp-trk #view-capacity.active{display:flex;flex-direction:column;flex:1;min-height:520px}body.cp-trk .cp-paineis{flex:1;min-height:0;display:flex;flex-direction:column}body.cp-trk .cp-pn1{flex:0 0 var(--div)}body.cp-trk .cp-pn2{flex:1 1 0;min-height:0}body.cp-trk .cp-pn>.cp-rola{flex:1}}
@media(max-width:980px){body.cp-on .shell{grid-template-columns:minmax(0,1fr)}body.cp-on .side{border-right:0;border-bottom:1px solid var(--line);padding:6px 8px}body.cp-on .brand{padding:2px 8px}body.cp-on .brand .cp-logo small{display:none}.cp-rola{max-height:62vh}.cp-vg .cp-rola{max-height:none}.cp-vg .cp-cob,.cp-ac .cp-b,.cp-av2 .cp-b{min-height:44px}.cp-div{pointer-events:none}.cp-topo .cp-av2{position:fixed;left:0;right:0;bottom:0;z-index:59;padding:8px 84px 8px 14px;box-shadow:0 -4px 14px rgba(13,17,23,.14)}.cp-topo.tem~.cp-paineis{padding-bottom:110px}.cp-vg .cp-chip,.cp-troca button,.cp-barra .cp-b,.cp-lk,.cp-ond select,.cp-bq{min-height:44px}.cp-vg .cp-mot{white-space:normal;line-height:1.2;max-height:44px;overflow:hidden}}
@media(max-width:640px){.cp-vg .cp-in{--nome:132px}.cp-vg .cp-corpo .cp-nm span{display:block}.cp-chips{flex-wrap:nowrap;overflow-x:auto}.cp-chips>*{flex:none}.cp-in{--nome:132px;--dia:46px}.cp-n span,.cp-n .cp-gd,.cp-n .cp-bd,.cp-n .cp-oc,.cp-n small{display:none}.cp-troca{width:100%}.cp-troca button{flex:1 1 auto;min-height:44px;padding:0 6px;font-size:12.5px}.cp-ps{padding:6px 8px}.cp-ps b{font-size:12px}.cp-n b{flex:1}.cp-r.mot .cp-n span{display:block}.cp-r.mot .cp-n b,.cp-pn1 .cp-n .cp-ct{display:none}.cp-r .cp-cob{min-height:32px}.cp-r.mot .cp-n em:not(.cp-ct){display:none}.cp-pn1 .cp-r.mot .cp-nm span,.cp-hr .cp-nm b{font-size:11px}.cp-pn>header{flex-wrap:nowrap;overflow-x:auto}.cp-pn>header>*{flex:none}.cp-pn>header .cp-txt,.cp-pn>header .cp-dir{max-width:78vw}.cp-datas{width:100%}.cp-barra .cp-datas input{flex:1 1 0;width:auto;min-width:0}.cp-qt{display:none}.cp-zoom{min-height:44px;flex:1;justify-content:space-between}.cp-zoom button{width:44px;min-height:42px}.cp-per .cp-b{flex:1}.cp-barra select{flex:1 1 130px}.cp-barra input{flex:1 1 100%}.cp-barra select,.cp-barra input,.cp-b,.cp-chip,.cp-pn select,.cp-pill{min-height:44px}.cp-per{width:100%}.cp-per b{flex:1}.cp-per .cp-b{min-width:44px}.cp-pri{flex:1}.cp-dir{margin-left:0}.cp-r{height:38px}.cp-eixo{height:54px}.cp-bl::before{height:20px}.cp-bl>i{top:calc(50% + 11px)}.cp-cab,.cp-dimc{padding-left:14px;padding-right:14px}
 .cp-conta tr{display:grid;grid-template-columns:1fr auto}.cp-conta td{border:0;padding-bottom:0}.cp-conta td.n{width:auto;padding-right:0}.cp-conta td.sub{grid-column:1/3;padding:0 0 7px;border-bottom:1px solid #e9ebef}}
`; document.head.appendChild(css);
// chamado pelo menu: abre sempre no Dia, no mês corrente
window.FR_capacity = { render, aux:{ gridNome, C, uso, topoM, stC, refP, corDe, abrePar, doMes, periodo, marcou:()=>{ tG = Date.now(); } }, abrir(modo){ fechaCartao(); if((modo==='prog'||modo==='cad') && window.FR_prog){ C.modo = modo; C.segue = 'prog'; return; } if(modo==='param'){ if(C.modo!=='param') C.volta = C.modo==='dim' ? 'tracking' : C.modo; C.modo = 'param'; return; } C.modo = 'tracking'; C.segue = 'mes'; C.dia = ''; C.centra = true; } };
})();
