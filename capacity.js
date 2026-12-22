/* Capacity360 by Capacity Case dentro da Torre Frota (pedido do Luiz, 22/12/2026).
   Tela "Tracking da frota": uma linha por conjunto, 30 dias corridos (atravessa o mês), alertas de parada, e o botão
   Dimensionamento (motoristas por conjunto, pelo Método Capacity). Código novo: não reaproveita arquivo do Smart Escala.
   Só o Luiz vê (FR_int.ehDono) até ele liberar. Só lê o banco: nada aqui grava em frt_*. */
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
const { S, sb, $, $$, esc, iso, somaDias, dow, ehFolgaCal, fDia, fR, fRk, fP, fN, sem, metaDe, diasDoMes, GRUPO_DE, ICO, ORDEM_G, nomeG, abrirModal, fecharModal, abrirFicha, buscarTudo, hojeISO, lsGet, lsSet, dm } = FI;
const SEM1 = ['D','S','T','Q','Q','S','S'], N = 30, INICIO = '2026-10-01', ATRAS = 30;   // ATRAS: dias a mais para contar há quanto tempo está parado
const C = { fim:'', em:0, dias:new Map(), mot:null, modo:'tracking', al:'', st:'', ord:'parado', dia:'', grid:'', busca:'', limite:3, cen:'rodizio', pedido:0, erro:'' };
const uso = (a, d) => window.FR_uso && window.FR_uso('capacity', a, d||{});

/* ---------- dados ---------- */
async function carregar(fim){
  const n = ++C.pedido, ini = [somaDias(fim, -(N+ATRAS-1)), INICIO].sort()[1], blocos = [];
  // blocos de 4 dias em paralelo: cada um cabe numa página de 1.000 linhas
  for(let a=ini; a<=fim; a=somaDias(a,4)) blocos.push([a, [somaDias(a,3), fim].sort()[0]]);
  const [dias, cte] = await Promise.all([
    Promise.all(blocos.map(([a,b])=> buscarTudo(()=> sb.from('frt_dias').select('placa,dia,status,obs').gte('dia',a).lte('dia',b).order('dia').order('placa')))),
    buscarTudo(()=> sb.from('frt_faturamento').select('id,placa,motorista').gte('emissao', somaDias(fim,-(N-1))).lte('emissao', fim).order('id')) ]);
  if(n!==C.pedido) return false;                                    // chegou atrasado: outro período já foi pedido
  C.dias = new Map(); dias.flat().forEach(r=> C.dias.set(r.placa+'|'+r.dia, r));
  C.ini0 = ini; C.fim = fim; C.em = Date.now(); C.vivo = fim===hojeISO();   // vivo = período que termina hoje: acompanha a virada do dia
  const por = {}, frota = new Set(S.veic.map(x=>x.placa));
  cte.forEach(f=>{ const m = sem(f.motorista).trim(); if(m && frota.has(f.placa)) (por[m] = por[m] || new Set()).add(f.placa); });
  const l = Object.values(por); C.mot = l.length ? { n:l.length, varios:l.filter(s=> s.size>1).length } : null;
  return true;
}
const stC = (p,d)=>{ const r = C.dias.get(p+'|'+d); return r && r.status ? S.status[r.status] || null : null; };
const gC = (p,d)=>{ const s = stC(p,d); return s ? GRUPO_DE[s.grupo] : 'vazio'; };
const janela = ()=> Array.from({length:N}, (_,i)=> somaDias(C.fim, i-N+1)).filter(d=> d>=INICIO);
// dia de referência: o último com mais da metade da frota lançada (de manhã, hoje ainda está em branco)
function refC(ds){ return ds.slice().reverse().find(d=> S.veic.filter(x=> stC(x.placa,d)).length > S.veic.length/2) || ds[ds.length-1]; }
// conjunto ainda sem status no dia: vale o último lançado (até 2 dias antes), para a parada não sumir do alerta por atraso no lançamento
const refP = (p,d)=> [d, somaDias(d,-1), somaDias(d,-2)].find(x=> stC(p,x)) || d;
const metaDia = (x,d)=> metaDe(d.slice(0,7), x.grid)/diasDoMes(d.slice(0,7));
// há quantos dias seguidos vale a condição, contando do dia d para trás
function seguidos(p, d, ok){ const out = []; let a = d; while(a>=C.ini0 && ok(stC(p,a))){ out.push(a); a = somaDias(a,-1); } return { dias:out, mais: out.length>0 && a<C.ini0 && C.ini0>INICIO }; }
const ALERTAS = [
  { k:'manut', cor:'manut', nome:'Manutenção longa', ok:s=> !!s && GRUPO_DE[s.grupo]==='manut', min:()=> C.limite+1, desc:()=> 'parado há mais de '+C.limite+' dias' },
  { k:'semmot', cor:'motorista', nome:'Sem motorista', ok:s=> !!s && s.codigo==='I|SEM MOTORISTA', min:()=>1, desc:()=> 'conjunto pronto, sem ninguém para dirigir' },
  { k:'cota', cor:'parado', nome:'Parado sem cota', ok:s=> !!s && s.codigo==='D|SCOTA', min:()=>1, desc:()=> 'conjunto e motorista prontos, sem carga' } ];
function alertas(veic, d0){
  return ALERTAS.map(a=>{ const m = new Map(); let dias = 0, valor = 0;
    veic.forEach(x=>{ const q = seguidos(x.placa, refP(x.placa,d0), a.ok); if(q.dias.length < a.min()) return;
      const v = q.dias.reduce((t,d)=> t+metaDia(x,d), 0); m.set(x.placa, { n:q.dias.length, mais:q.mais, valor:v }); dias += q.dias.length; valor += v; });
    return Object.assign({}, a, { m, dias, valor }); });
}

/* ---------- tela ---------- */
async function render(){
  const v = $('#view-capacity'); if(!v || !FI.ehDono()) return;
  if(!S.veic.length){ v.innerHTML = '<div class="card empty">Sem conjuntos para mostrar.</div>'; return; }
  const fim = C.fim && !C.vivo ? C.fim : hojeISO();
  if(C.fim!==fim || Date.now()-C.em > 110000){ if(!C.fim) v.innerHTML = '<div class="card carregando" role="status"><span class="carr-gira" aria-hidden="true"></span><div><b>Carregando o Tracking…</b><div class="sub">Buscando os dias de cada conjunto.</div></div></div>'; if(!await ir(fim)) return; }
  if(S.view!=='capacity') return;
  document.body.classList.toggle('cp-trk', C.modo!=='dim');
  $('#top-titulo').textContent = 'Capacity360 › ' + (C.modo==='dim' ? 'Dimensionamento' : 'Tracking da frota');
  if(C.modo==='dim') telaDim(v); else telaTracking(v);
}
// troca o período; se a leitura falhar, avisa e mantém o que estava na tela
async function ir(fim){
  try{ return await carregar(fim); }
  catch(e){ const v = $('#view-capacity'); if(C.fim) window.showToast('Não consegui buscar os dados. Tente de novo.');
    else { v.innerHTML = '<div class="card empty">Não consegui buscar os dados.<br><br><button class="btn pri" type="button" id="cp-denovo">Tentar de novo</button></div>'; $('#cp-denovo', v).addEventListener('click', render); }
    return false; }
}
const gridNome = g => (S.grids[g]||{}).nome || g || 'Sem grid';
const gridsDe = l => { const u = [...new Set(l.map(x=>x.grid))]; return Object.keys(S.grids).filter(g=> u.includes(g)).concat(u.filter(g=> !S.grids[g])); };

// cores no jeito do Tracking do Capacity360: blocos retos e cada situação com o seu tom. Vermelho só no "!" e na linha de hoje.
const COR = { 'D|SCOTA':'#23808f', 'D|36H':'#417f6b', 'I|MNT|CORR':'#a5622a', 'I|MNT|PREV':'#8a6b1c', 'I|AFERICOES':'#7d6a3e', 'I|TECNOLOGIA':'#75624f',
  'I|FOLGA':'#5a32b0', 'I|FERIAS':'#8450b3', 'I|SEM MOTORISTA':'#ab2fa3', 'I|SSMA':'#566678', 'I|SSMA|TREIN':'#6b7a8b' };
const COR_GR = { rodando:'#3071b0', parado:'#23808f', manut:'#a5622a', motorista:'#5a32b0', ssma:'#566678', vazio:'#c3cad3' };
const CURTO = { 'I|MNT|CORR':'Corretiva', 'I|MNT|PREV':'Preventiva', 'I|AFERICOES':'Aferição', 'I|TECNOLOGIA':'Tecnologia', 'I|FOLGA':'Folga', 'I|FERIAS':'Férias', 'I|SEM MOTORISTA':'Sem motorista', 'I|SSMA':'SSMA', 'I|SSMA|TREIN':'Treino', 'D|SCOTA':'Sem cota', 'D|36H':'36h' };
const ORD = { parado:'Mais dias parados', placa:'Placa', motorista:'Motorista', grid:'Grid' };

function telaTracking(v){
  const ds = janela(), n = ds.length, hoje = hojeISO(), d0 = C.dia && ds.includes(C.dia) ? C.dia : refC(ds), q = sem(C.busca);
  const base = S.veic.filter(x=> (!C.grid || x.grid===C.grid) && (!q || sem([x.placa,x.carreta1,x.carreta2,x.motorista].join(' ')).includes(q)));
  const al = alertas(base, d0), conta = k => base.filter(x=> gC(x.placa,d0)===k).length, T = base.length, rod = conta('rodando'), lanc = T - conta('vazio');
  const doAlerta = p => al.find(a=> a.m.has(p));
  const topo = base.filter(x=> C.al ? al.find(a=>a.k===C.al).m.has(x.placa) : doAlerta(x.placa)).map(x=>{ const a = doAlerta(x.placa); return { x, i:a.m.get(x.placa) }; }).sort((a,b)=> b.i.valor-a.i.valor || a.x.placa.localeCompare(b.x.placa));
  const usoDe = new Map(base.map(x=>{ let r = 0, l = 0; ds.forEach(d=>{ const g = gC(x.placa,d); if(g!=='vazio'){ l++; if(g==='rodando') r++; } }); return [x.placa, l ? r/l : null]; }));
  const ord = ORD[C.ord] ? C.ord : 'parado', txt = (a,b)=> String(a||'~').localeCompare(String(b||'~'));
  const lista = base.filter(x=> !C.st || gC(x.placa,d0)===C.st).sort((a,b)=> (ord==='motorista' ? txt(a.motorista,b.motorista) : ord==='grid' ? txt(a.grid,b.grid) : ord==='parado' ? (usoDe.get(a.placa)??2)-(usoDe.get(b.placa)??2) : 0) || a.placa.localeCompare(b.placa));
  const mes = d => new Date(d+'T12:00').toLocaleDateString('pt-BR',{ month:'short' }).replace('.','');
  const eixo = nome => `<div class="cp-r cp-eixo"><div class="cp-n">${nome}</div><div class="cp-l">${ds.map((d,i)=>`<button type="button" class="cp-d ${d===d0?'sel':''} ${d===hoje?'hoje':''}" data-cd="${d}" title="${esc(fDia(d))}: ver a frota neste dia"><b>${+d.slice(8)}</b><small>${i===0||d.slice(8)==='01' ? mes(d) : SEM1[dow(d)]}</small></button>`).join('')}</div></div>`;
  const fundo = `<div class="cp-fundo" aria-hidden="true">${ds.map(d=>`<i class="${ehFolgaCal(d)?'fds':''} ${d===hoje?'hoje':''}"></i>`).join('')}</div>`;
  const linha = (x, selos) => `<div class="cp-r"><button type="button" class="cp-n" data-cf="${esc(x.placa)}" title="${esc(x.placa+' · '+(x.motorista||'sem motorista no cadastro')+' · '+gridNome(x.grid))}: abrir o cadastro"><b>${esc(x.placa)}</b><span>${esc(x.motorista||'sem motorista')}</span>${selos}</button><div class="cp-l">${barras(x.placa, ds, hoje, doAlerta(x.placa) ? refP(x.placa,d0) : '')}</div></div>`;
  const rolagem = $$('.cp-rola', v).map(e=> [e.scrollTop, e.scrollLeft]);
  v.innerHTML = `
    <div class="cp-barra"><span class="cp-per"><button class="cp-b" type="button" id="cp-ant" ${ds[0]>INICIO?'':'disabled'} aria-label="30 dias anteriores">‹</button><b>${dm(ds[0])} até ${dm(ds[n-1])}</b><button class="cp-b" type="button" id="cp-prox" ${C.fim<hoje?'':'disabled'} aria-label="30 dias seguintes">›</button></span>
      <select id="cp-grid" aria-label="Grid"><option value="">Todos os grids</option>${Object.keys(S.grids).map(g=>`<option value="${esc(g)}" ${g===C.grid?'selected':''}>${esc(gridNome(g))}</option>`).join('')}</select>
      <select id="cp-lim" aria-label="Limite de manutenção longa">${[1,3,7,15].map(d=>`<option value="${d}" ${d===C.limite?'selected':''}>Oficina: mais de ${d} ${d>1?'dias':'dia'}</option>`).join('')}</select>
      <input type="search" id="cp-busca" placeholder="Buscar placa ou motorista" value="${esc(C.busca)}">
      <span class="cp-so">🔒 só você vê</span><button class="cp-b cp-pri" type="button" id="cp-dim">Dimensionamento</button></div>
    <div class="cp-chips"><b class="cp-dia">${esc(fDia(d0))}</b>${ORDEM_G.map(k=>`<button type="button" class="cp-chip ${C.st===k?'on':''}" data-cs="${k}" aria-pressed="${C.st===k}"><i style="background:${COR_GR[k]}"></i>${esc(nomeG(k))} <b>${conta(k)}</b></button>`).join('')}<span class="cp-dir"><b>${fP(lanc?rod/lanc:null)}</b> ${lanc<T?'dos lançados':'da frota'} rodando</span></div>
    <section class="cp-pn cp-pn1" aria-label="Conjuntos parados que pedem ação"><header><h3>⚠ Parados que pedem ação</h3>${al.map(a=>`<button type="button" class="cp-chip ${C.al===a.k?'on':''}" data-ca="${a.k}" aria-pressed="${C.al===a.k}" title="${esc(a.nome+': '+a.desc())}">${a.nome} <b>${a.m.size}</b><em>${fRk(a.valor)}</em></button>`).join('')}<span class="cp-dir" title="Faturamento que deixou de entrar pela meta, não custo de caixa. Sem cota não entra no custo da parada do Painel.">meta do dia × dias seguidos parados</span></header>
      <div class="cp-rola"><div class="cp-in" style="--n:${n}">${eixo(`${topo.length} ${topo.length===1?'conjunto':'conjuntos'}`)}<div class="cp-corpo">${fundo}${topo.map(({x,i})=> linha(x, `<em class="cp-bd" title="Meta dos dias parados">${fRk(i.valor)}</em><em class="cp-ct" title="Dias seguidos parado">${i.n}${i.mais?'+':''}d</em>`)).join('') || '<div class="cp-nada">Nenhum conjunto parado nesse critério.</div>'}</div></div></div></section>
    <section class="cp-pn cp-pn2" aria-label="Todos os conjuntos"><header><h3>Conjuntos</h3><select id="cp-ord" aria-label="Ordem">${Object.entries(ORD).map(([k,t])=>`<option value="${k}" ${k===ord?'selected':''}>${t}</option>`).join('')}</select>${C.st?`<button type="button" class="cp-chip on" id="cp-x">${esc(nomeG(C.st))} ✕</button>`:''}<span class="cp-dir">${fN(lista.length)} conjuntos no período</span></header>
      <div class="cp-rola"><div class="cp-in" style="--n:${n}">${eixo('% dos dias rodando')}<div class="cp-corpo">${fundo}${lista.map(x=> linha(x, `<em class="cp-gd">${esc(gridNome(x.grid))}</em><em class="cp-ct" title="Dias rodando no período">${fP(usoDe.get(x.placa))}</em>`)).join('') || '<div class="cp-nada">Nenhum conjunto com esses filtros.</div>'}</div></div></div></section>`;
  $$('.cp-rola', v).forEach((e,i)=>{ if(rolagem[i]){ e.scrollTop = rolagem[i][0]; e.scrollLeft = rolagem[i][1]; } else e.scrollLeft = e.scrollWidth; });
  // os dois painéis andam juntos na horizontal (celular)
  const [r1, r2] = $$('.cp-rola', v), junto = (a,b)=> a.addEventListener('scroll', ()=>{ if(b.scrollLeft!==a.scrollLeft) b.scrollLeft = a.scrollLeft; }, { passive:true }); junto(r1,r2); junto(r2,r1);
  $('#cp-dim', v).addEventListener('click', ()=>{ C.modo = 'dim'; uso('dimensionamento'); render(); inicio(); });
  const per = (id, f)=> $(id, v).addEventListener('click', async e=>{ e.currentTarget.disabled = true; C.dia = ''; await ir(f()); render(); });
  per('#cp-ant', ()=> somaDias(C.fim,-N)); per('#cp-prox', ()=> [somaDias(C.fim,N), hoje].sort()[0]);
  const b = $('#cp-busca', v); b.addEventListener('input', ()=>{ C.busca = b.value; clearTimeout(C.t); C.t = setTimeout(()=>{ if(S.view!=='capacity' || C.modo!=='tracking') return; telaTracking(v); const x = $('#cp-busca', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); });
  $('#cp-grid', v).addEventListener('change', e=>{ C.grid = e.target.value; telaTracking(v); });
  $('#cp-lim', v).addEventListener('change', e=>{ C.limite = +e.target.value; telaTracking(v); });
  $('#cp-ord', v).addEventListener('change', e=>{ C.ord = e.target.value; telaTracking(v); });
  $$('[data-ca]', v).forEach(x=> x.addEventListener('click', ()=>{ C.al = C.al===x.dataset.ca ? '' : x.dataset.ca; uso('alerta', { k:C.al }); telaTracking(v); }));
  $$('[data-cs]', v).forEach(x=> x.addEventListener('click', ()=>{ C.st = C.st===x.dataset.cs ? '' : x.dataset.cs; uso('filtro', { k:C.st }); telaTracking(v); }));
  $$('[data-cd]', v).forEach(x=> x.addEventListener('click', ()=>{ C.dia = x.dataset.cd; telaTracking(v); }));
  $$('[data-cf]', v).forEach(x=> x.addEventListener('click', ()=> abrirFicha(x.dataset.cf)));
  $$('[data-ct]', v).forEach(x=> x.addEventListener('click', ()=>{ const [p,a,z] = x.dataset.ct.split('|'); modalDias(p,a,z); }));
  const cx = $('#cp-x', v); if(cx) cx.addEventListener('click', ()=>{ C.st = ''; telaTracking(v); });
}
const inicio = ()=>{ scrollTo(0,0); const c = $('.content'); if(c) c.scrollTop = 0; };
// dias rodando seguidos viram um bloco só; as paradas ficam separadas por situação. "crit" = dia do alerta, que ganha o "!"
function barras(p, ds, hoje, crit){
  const n = ds.length, t = []; let cur = null;
  ds.forEach((d,i)=>{ if(d>hoje) return; const g = gC(p,d), s = stC(p,d), k = g==='rodando'||g==='vazio' ? g : s.codigo; if(cur && cur.k===k){ cur.f = i; } else { cur = { k, g, s, i, f:i }; t.push(cur); } });
  return t.map(b=>{ const len = b.f-b.i+1, nome = b.g==='rodando'||b.g==='vazio' ? nomeG(b.g) : b.s.nome, curto = b.g==='rodando' ? 'Rodando' : b.g==='vazio' ? '' : CURTO[b.k]||b.s.nome;
    const tip = `${nome} · ${len} ${len>1?'dias':'dia'} (${dm(ds[b.i])}${len>1?' a '+dm(ds[b.f]):''})`, urg = crit && ds[b.i]<=crit && ds[b.f]>=crit;
    return `<button type="button" class="cp-bl ${b.g==='vazio'?'vz':''}" style="left:${b.i/n*100}%;width:${len/n*100}%;${b.g==='vazio'?'':'background-color:'+(b.g==='rodando'?COR_GR.rodando:COR[b.k]||COR_GR[b.g])}" data-ct="${esc(p)}|${ds[b.i]}|${ds[b.f]}" title="${esc(tip)}" aria-label="${esc(p+': '+tip)}"><span>${esc(len>=2?curto+(len>=3?' · '+len+'d':''):'')}</span>${urg?'<u>!</u>':''}</button>`; }).join('');
}
function modalDias(p, a, z){
  const x = S.veic.find(y=>y.placa===p); if(!x) return; const ds = []; for(let d=a; d<=z; d=somaDias(d,1)) ds.push(d);
  abrirModal(`<div class="modal-h"><div><h3 class="mono">${esc(p)}</h3><div class="sub">${esc(x.motorista||'sem motorista no cadastro')} · ${esc(gridNome(x.grid))} · ${esc(fDia(a))}${a!==z?' a '+esc(fDia(z)):''}</div></div><button class="x" data-close aria-label="Fechar">✕</button></div>
    <div class="modal-b"><div class="tr-dias">${ds.map(d=>{ const s = stC(p,d), r = C.dias.get(p+'|'+d); return `<div class="tr-dia" style="cursor:default"><span class="mono">${dm(d)}</span><span class="dot" style="background:${s?(GRUPO_DE[s.grupo]==='rodando'?COR_GR.rodando:COR[s.codigo]||COR_GR[GRUPO_DE[s.grupo]]):'transparent'}"></span><b>${esc(s?s.nome:'Sem lançamento')}</b>${r&&r.obs?`<span class="sub">${esc(r.obs)}</span>`:''}</div>`; }).join('')}</div></div>
    <div class="modal-f"><button class="btn" type="button" data-close>Fechar</button><button class="btn pri" type="button" id="cp-cad">Abrir o cadastro do conjunto</button></div>`, bg=> $('#cp-cad', bg).addEventListener('click', ()=>{ fecharModal(); abrirFicha(p); }));
}

/* ---------- Dimensionamento ---------- */
const chaveP = ()=> 'frt_cp_prem:'+S.email;
function premissas(){ try{ const p = JSON.parse(lsGet(chaveP(),'')); return { folga:p.folga, ferias:p.ferias, reservaPct:p.reservaPct||0 }; }catch(e){ return { folga:null, ferias:null, reservaPct:0 }; } }
// 30 dias por ano de férias = 2,5 por mês; nos outros 27,5 dias, 2 folgas a cada 7
const PRE_2x7 = { folga:7.9, ferias:2.5, reservaPct:0 };
function porGrid(ds){
  return gridsDe(S.veic).map(g=>{ const cs = S.veic.filter(x=> x.grid===g), nomes = new Set(cs.map(x=> sem(x.motorista).trim()).filter(m=> m && m!=='#n/a'));
    const o = { grid:g, conj:cs.length, motoristas:nomes.size, janela:ds.length, lancados:0, rodando:0, folga:0, h36:0, ferias:0, semMotorista:0, valor:0 };
    cs.forEach(x=> ds.forEach(d=>{ const s = stC(x.placa,d); if(!s) return; o.lancados++; const gr = GRUPO_DE[s.grupo];
      if(gr==='rodando') o.rodando++; else if(s.codigo==='D|36H') o.h36++; else if(gr==='motorista'){ o.valor += metaDia(x,d); if(s.codigo==='I|FOLGA') o.folga++; else if(s.codigo==='I|FERIAS') o.ferias++; else o.semMotorista++; } }));
    return o; });
}
const dec = (x, c=1)=> x==null||!isFinite(x) ? '–' : x.toLocaleString('pt-BR',{ minimumFractionDigits:c, maximumFractionDigits:c });
const falta = s => s==null ? '–' : s<0 ? `<b class="cp-neg">faltam ${fN(-s)}</b>` : s>0 ? `<b class="cp-pos">sobram ${fN(s)}</b>` : '<b class="cp-pos">na conta</b>';
const soma = (l,k)=> l.reduce((t,x)=> t+(x[k]||0), 0);
function telaDim(v){
  const todos = janela(), d0 = refC(todos), ds = todos.filter(d=> d<=d0), P = premissas();
  const L = porGrid(ds).map(g=> Object.assign(g, { r:dimensionar(g,P) })), R = L.map(x=>x.r);
  const conj = soma(L,'conj'), mot = soma(L,'motoristas'), ok = R.every(r=> r.fixo!=null);
  const fixo = ok ? soma(R,'fixo') : null, rodz = ok ? soma(R,'rodizio') : null;
  // gente de um grid não cobre outro: a falta é a soma dos grids em que falta, sem descontar a sobra dos outros
  const faltaT = k => ok ? R.reduce((t,r)=> t+Math.max(0,-r[k]),0) : null, fF = faltaT('saldoFixo'), fR0 = faltaT('saldoRodizio');
  const onde = k => ok ? L.filter(x=> x.r[k]<0).map(x=> gridNome(x.grid)).join(', ') || 'nenhum' : '–';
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
    <section class="cp-cd"><h3>Os cenários lado a lado</h3><p>Quadro de hoje: ${fN(mot)} motoristas no cadastro para ${fN(conj)} conjuntos. Quantos cada cenário pede.</p><div class="tbl-wrap"><table class="cp-tb cp-cen"><thead><tr><th></th><th class="n"><b>Hoje</b><small>no cadastro</small></th><th class="n"><b>Fixo</b><small>sem rodízio</small></th><th class="n"><b>Rodízio</b><small>dentro do grid</small></th></tr></thead><tbody>
      ${lin('Motoristas', fN(mot), num(fixo), num(rodz), 1)}${lin('Motoristas por conjunto', porC(mot), porC(fixo), porC(rodz), 1)}${lin('Motoristas que faltam', '–', num(fF), num(fR0), 1)}${lin('Grids em que falta', '–', esc(onde('saldoFixo')), esc(onde('saldoRodizio')))}</tbody></table></div>
      <p><b>Fixo:</b> todo conjunto com motorista todos os dias, até na oficina ou sem cota. <b>Rodízio:</b> quem está com o caminhão parado cobre a folga dos outros.${C.mot?` Dos ${fN(C.mot.n)} motoristas com CT-e no período, ${fN(C.mot.varios)} (${fP(C.mot.varios/C.mot.n)}) dirigiram mais de um conjunto.`:''}</p></section>
    <section class="cp-cd"><h3>Quanto a falta de motorista parou a frota</h3><p>Dias de conjunto parado por folga, férias ou falta de motorista, com o valor pela meta do dia.</p><div class="cp-kp"><div><b>${fN(soma(L,'folga')+soma(L,'ferias')+soma(L,'semMotorista'))}</b><span>dias parados</span></div><div><b>${fRk(soma(L,'valor'))}</b><span>pela meta</span></div><div><b>${fN(soma(L,'folga'))}</b><span>dias de folga</span></div><div><b>${fN(soma(L,'ferias'))}</b><span>dias de férias</span></div><div><b>${fN(soma(L,'semMotorista'))}</b><span>dias sem motorista</span></div></div></section>
    <section class="cp-cd"><h3>Por grid</h3><p>A sobra de um grid não cobre a falta de outro.</p><div class="tbl-wrap"><table class="cp-tb"><thead><tr><th>Grid</th><th class="n">Conjuntos</th><th class="n">Motoristas</th><th class="n">Por conjunto</th><th class="n">Precisa (fixo)</th><th class="n">Saldo</th><th class="n">Precisa (rodízio)</th><th class="n">Saldo</th><th class="n">Parado por motorista</th></tr></thead><tbody>
      ${L.map(x=>`<tr><td>${esc(gridNome(x.grid))}</td><td class="n">${x.conj}</td><td class="n">${x.motoristas}</td><td class="n">${dec(x.motoristas/x.conj,2)}</td><td class="n">${x.r.fixo??'–'}</td><td class="n">${falta(x.r.saldoFixo)}</td><td class="n">${x.r.rodizio??'–'}</td><td class="n">${falta(x.r.saldoRodizio)}</td><td class="n">${fRk(x.valor)}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="cp-cd"><h3>Premissas</h3><p>${manual?'Usando os números digitados, iguais para todos os grids.':'Usando o que está lançado na Torre, grid a grid. Digite para simular.'}</p>
      <div class="cp-prem"><label>Folgas por motorista em 30 dias<input type="text" inputmode="decimal" id="cp-folga" value="${dec(P.folga==null?med('folga'):P.folga)}"></label><label>Férias por motorista em 30 dias<input type="text" inputmode="decimal" id="cp-ferias" value="${dec(P.ferias==null?med('ferias'):P.ferias)}"></label><label>Reserva para faltas (%)<input type="text" inputmode="decimal" id="cp-res" value="${dec(P.reservaPct)}"></label></div>
      <div class="cp-pills"><button class="cp-pill ${manual?'':'on'}" type="button" id="cp-lanc">O que está lançado</button><button class="cp-pill" type="button" id="cp-2x7">Simular 2 folgas a cada 7 dias e férias de 30 dias por ano</button></div><p>Simulação de quadro, não parecer sobre a lei ou a convenção coletiva.</p></section>
    <section class="cp-cd"><h3>A conta, passo a passo</h3><div class="cp-pills">${[['fixo','Fixo'],['rodizio','Rodízio']].map(([k,t])=>`<button type="button" class="cp-pill ${cen===k?'on':''}" data-cen="${k}" aria-pressed="${cen===k}">${t}</button>`).join('')}</div><div class="tbl-wrap"><table class="cp-tb cp-conta"><tbody>
      ${passo('Capacidade bruta', num(soma(R,'bruto')), `${fN(mot)} motoristas × ${W} dias`)}
      ${passo('− Folgas', num(soma(R,'folga')), `${dec(med('folga'))} dias por motorista em 30 dias`)}
      ${passo('− Férias', num(soma(R,'ferias')), `${dec(med('ferias'))} dias por motorista em 30 dias`)}
      ${passo('− Reserva para faltas', num(soma(R,'reserva')), `${dec(P.reservaPct)}% dos dias que sobram`)}
      ${passo('= Dias de motorista disponíveis', num(disp), `${dec(mot?disp/mot:0)} dias por motorista`, 'forte')}
      ${passo('Dias que a frota precisa', num(nec), cen==='fixo' ? `${fN(conj)} conjuntos × ${W} dias` : 'rodando + parado só por falta de motorista (folga, 36h, férias)')}
      ${passo(disp>=nec?'= Sobra de dias':'= Falta de dias', num(Math.abs(disp-nec)), 'na frota toda; a falta de pessoas é contada grid a grid', 'forte')}</tbody></table></div></section>
    <section class="cp-cd"><h3>O que estes números ainda não mostram</h3><ul>
      <li>O histórico começa em 01/10/2026: ainda não dá para ver os meses de pico.</li>
      <li>${usa36.length && usa36.length<L.length ? `O descanso de 36h só foi lançado em: ${esc(usa36.join(', '))}. Nos outros grids a folga pode estar maior do que aparece.` : 'A folga tirada na estrada só conta quando é lançada.'}</li>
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
.cp-barra select,.cp-barra input,.cp-pn select,.cp-b{border:1px solid var(--line-2);background:#fcfcfd;border-radius:9px;padding:5px 9px;font-size:13.5px;min-height:32px;color:var(--ink)}
.cp-barra input{width:220px}.cp-b:hover:not(:disabled){background:#fff;border-color:#9aa3b0}.cp-b:disabled{opacity:.4;cursor:default}
.cp-per{display:inline-flex;align-items:center;gap:6px}.cp-per b{font-weight:500;font-size:13.5px;min-width:112px;text-align:center}
.cp-pri{background:#0d1117;border-color:#0d1117;color:#fff;font-weight:500;padding:5px 14px}.cp-b.cp-pri:hover{background:#273142}
.cp-so{margin-left:auto;font-size:11px;color:#6d4fc0;white-space:nowrap}.cp-dia{font-weight:600;font-size:13px;margin-right:4px}
.cp-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line-2);background:#fcfcfd;border-radius:9px;padding:3px 9px;font-size:12.5px;min-height:27px;color:var(--ink)}.cp-chip i{width:10px;height:10px}.cp-chip b{font-family:var(--fm);font-weight:600}.cp-chip em{font-style:normal;color:var(--ink-3);font-size:11.5px}
.cp-chip:hover{border-color:#9aa3b0}.cp-chip.on{background:#0d1117;border-color:#0d1117;color:#fff}.cp-chip.on em{color:#cbd2db}.cp-dir{margin-left:auto;font-size:12px;color:var(--ink-3)}.cp-dir b{color:var(--ink);font-size:14px}
.cp-pn{display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--bg)}.cp-pn>header{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:5px 14px;background:#e9ebef;border-bottom:1px solid var(--line)}
#view-capacity .cp-pn h3{font-family:var(--f);font-size:12px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;margin:0 6px 0 0;color:var(--ink-2)}.cp-pn select{min-height:27px;padding:2px 8px;font-size:12.5px}
.cp-pn1{border-bottom:7px solid #dcdfe5}.cp-rola{overflow:auto;min-height:0}
.cp-in{--nome:300px;min-width:calc(var(--nome) + var(--n)*26px)}.cp-r{display:grid;grid-template-columns:var(--nome) minmax(0,1fr);height:30px;border-bottom:1px solid var(--line)}
.cp-n{position:sticky;left:0;z-index:4;display:flex;align-items:center;gap:7px;min-width:0;border:0;border-right:1px solid #aab1bc;background:var(--bg);padding:0 8px;font-size:12px;text-align:left;color:var(--ink)}button.cp-n:hover{background:#fff}
.cp-n b{font-weight:600;white-space:nowrap}.cp-n span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-2);font-size:11.5px}
.cp-n em{font-style:normal;font-size:10.5px;padding:1px 5px;border-radius:5px;background:#e6e8ec;color:var(--ink-3);white-space:nowrap}.cp-n .cp-bd{background:#e6f0ec;color:#2f6f57}
.cp-l{position:relative;background-image:linear-gradient(to right,#e2e5ea 1px,transparent 1px);background-size:calc(100%/var(--n)) 100%}
.cp-eixo{position:sticky;top:0;z-index:6;height:34px;background:#fcfcfd}.cp-eixo .cp-n{background:#fcfcfd;z-index:7;color:var(--ink-3);font-size:11.5px}.cp-eixo .cp-l{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr))}
.cp-d{border:0;background:transparent;padding:2px 0;display:grid;justify-items:center;align-content:center;line-height:1.15}.cp-d b{font-size:12px;font-weight:500}.cp-d small{font-size:9.5px;color:var(--ink-3)}.cp-d:hover{background:#eef0f3}
.cp-d.hoje b,.cp-d.hoje small{color:#c62828;font-weight:700}.cp-d.sel{background:#0d1117}.cp-d.sel b,.cp-d.sel small{color:#fff}
.cp-corpo{position:relative}.cp-fundo{position:absolute;top:0;bottom:0;left:var(--nome);right:0;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));pointer-events:none}.cp-fundo .fds{background:rgba(148,163,184,.17)}.cp-fundo .hoje{border-left:2px solid #c96a6a}
.cp-bl{position:absolute;top:3px;height:23px;border:0;padding:0 6px;color:#fff;font-size:10.5px;font-weight:500;line-height:23px;text-align:left;box-shadow:inset 0 0 0 1px rgba(0,0,0,.1)}.cp-bl span{display:block;overflow:hidden;white-space:nowrap;text-overflow:clip}
.cp-bl:hover{z-index:2;filter:brightness(1.1);box-shadow:0 0 0 2px #0d1117}.cp-bl.vz{background:repeating-linear-gradient(135deg,#dfe3e8 0,#dfe3e8 4px,#f3f4f6 4px,#f3f4f6 9px)}
.cp-bl u{position:absolute;top:-3px;right:0;width:12px;height:12px;background:#c62828;color:#fff;font-size:8px;font-weight:700;line-height:12px;text-align:center;text-decoration:none}
.cp-nada{padding:18px 14px;color:var(--ink-3);font-size:13px}
.cp-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:12px 24px;background:#f9fafb;border-bottom:1px solid var(--line)}.cp-cab h2{font-size:18px;margin:0;font-weight:700}.cp-cab p{margin:1px 0 0;font-size:14px;color:var(--ink-3)}
.cp-dimc{display:grid;gap:16px;padding:16px 24px 90px;min-width:0}.cp-faixa{margin:0;padding:11px 14px;border:1px solid #ecd28e;background:#fdf8e8;border-radius:11px;font-size:16px;color:#4b3a0c}
.cp-cd{background:#fcfcfd;border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);padding:16px;display:grid;gap:8px;min-width:0}#view-capacity .cp-cd h3{font-size:14px;font-weight:700;margin:0}.cp-cd p{margin:0;font-size:12.5px;color:var(--ink-3)}.cp-cd ul{margin:0;padding-left:18px;font-size:13px;color:var(--ink-2);display:grid;gap:4px}
.cp-tb{width:100%;border-collapse:collapse;font-size:13.5px}.cp-tb th{font-weight:500;font-size:12px;color:var(--ink-3);text-align:left;padding:6px 10px 6px 0;border-bottom:1px solid var(--line-2);white-space:nowrap}.cp-tb th b{display:block;font-family:var(--fh);font-size:14px;font-weight:700;color:var(--ink)}.cp-tb th small{font-size:11.5px}
.cp-tb td{padding:7px 10px 7px 0;border-bottom:1px solid #e9ebef}.cp-tb .n{text-align:right}.cp-tb td.n{font-family:var(--fm);font-size:13px}.cp-tb .forte td.n{font-size:15.5px;font-weight:700}.cp-conta td.n{width:110px;padding-right:24px}.cp-conta .forte td:first-child{font-weight:600}.cp-neg{color:var(--red);font-weight:600}.cp-pos{color:var(--green);font-weight:600}
.cp-cen{table-layout:fixed}.cp-cen th,.cp-cen td{white-space:normal!important}.cp-rola::-webkit-scrollbar{width:8px;height:8px}.cp-rola::-webkit-scrollbar-thumb{background:#cdd2da;border-radius:4px}.cp-rola::-webkit-scrollbar-track{background:var(--bg)}.cp-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}.cp-kp div{display:grid}.cp-kp b{font-family:var(--fm);font-size:20px;font-weight:700}.cp-kp span{font-size:12px;color:var(--ink-3)}
.cp-pills{display:flex;flex-wrap:wrap;gap:6px}.cp-pill{border:1px solid var(--line-2);background:#eef0f3;border-radius:9px;padding:5px 12px;font-size:12.5px;text-align:left}.cp-pill.on{background:#0d1117;border-color:#0d1117;color:#fff}
.cp-prem{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}.cp-prem label{display:grid;gap:4px;font-size:12.5px;color:var(--ink-2)}.cp-prem input{border:1px solid var(--line-2);border-radius:9px;background:#fff;padding:7px 10px;font-family:var(--fm);font-size:15px;width:100%}
@media(min-width:981px){body.cp-trk .shell{height:100vh;min-height:0}body.cp-trk .main{height:100vh}body.cp-trk .content{flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto}body.cp-trk #view-capacity.active{display:flex;flex-direction:column;flex:1;min-height:520px}body.cp-trk .cp-pn1{flex:0 1 auto;max-height:44%}body.cp-trk .cp-pn2{flex:1 1 0;min-height:180px}}
@media(max-width:980px){body.cp-on .shell{grid-template-columns:minmax(0,1fr)}body.cp-on .side{border-right:0;border-bottom:1px solid var(--line);padding:6px 8px}body.cp-on .brand{padding:2px 8px}body.cp-on .brand .cp-logo small{display:none}.cp-rola{max-height:62vh}}
@media(max-width:640px){.cp-chips{flex-wrap:nowrap;overflow-x:auto}.cp-chips>*{flex:none}.cp-in{--nome:132px}.cp-n span,.cp-n .cp-gd,.cp-n .cp-bd{display:none}.cp-n b{flex:1}.cp-barra select{flex:1 1 130px}.cp-barra input{flex:1 1 100%}.cp-barra select,.cp-barra input,.cp-b,.cp-chip,.cp-pn select,.cp-pill{min-height:44px}.cp-per{width:100%}.cp-per b{flex:1}.cp-per .cp-b{min-width:44px}.cp-pri{flex:1}.cp-dir{margin-left:0}.cp-r{height:38px}.cp-eixo{height:38px}.cp-bl{height:29px;line-height:29px;top:4px}.cp-cab,.cp-dimc{padding-left:14px;padding-right:14px}
 .cp-conta tr{display:grid;grid-template-columns:1fr auto}.cp-conta td{border:0;padding-bottom:0}.cp-conta td.n{width:auto;padding-right:0}.cp-conta td.sub{grid-column:1/3;padding:0 0 7px;border-bottom:1px solid #e9ebef}}
`; document.head.appendChild(css);
window.FR_capacity = { render };
})();
