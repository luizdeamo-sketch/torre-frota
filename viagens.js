/* Regras da viagem (Capacity360, exemplo). Só regra e gravação: não desenha nada e não depende de IA.
   Cada clique da tela vira UMA operação (OPS). A operação lê a versão mais nova do que está guardado, confere se pode, grava e lê de volta;
   se algo falhar, nada muda e a tela mostra o motivo. O que está descoberto é sempre calculado do registro, nunca digitado.
   Onde grava é trocável (ler/escrever): hoje o navegador; no banco, a operação inteira precisa ir para o servidor (trava contra dois ao mesmo tempo). Testes: testes/viagens.teste.js
   Tempo: horas desde 01/01/2026 00:00, no relógio do computador. */
(function(){
'use strict';
const BASE = Date.UTC(2026,0,1), PRACAS = ['Praça A','Praça B','Praça C','Praça D','Praça E','Praça F'], PRODUTOS = ['Diesel S10','Diesel S500','Etanol','Gasolina','Biodiesel'];
const dois = n => String(n).padStart(2,'0');
const deISO = t => { const [d,h] = t.split('T'), [a,m,x] = d.split('-').map(Number), [q,w] = (h||'00:00').split(':').map(Number); return (Date.UTC(a,m-1,x)-BASE)/36e5 + q + w/60; };
const paraISO = h => new Date(BASE + Math.round(h*60)*6e4).toISOString().slice(0,16);
const fmt = h => { const t = paraISO(h); return t.slice(8,10)+'/'+t.slice(5,7)+' '+t.slice(11); };
const dur = h => { const m = Math.round(h*60); return m<60 ? m+'min' : Math.floor(m/60)+'h'+(m%60?dois(m%60):''); };
const vazio = (p,q)=> Math.abs(PRACAS.indexOf(p)-PRACAS.indexOf(q))*2;               // horas rodando vazio entre praças (inventado)
// volume de cada carreta (inventado): o do conjunto é a soma das duas, então trocar a carreta muda o que ele leva
const volume = n => { const k = /(\d+)[AB]$/.exec(n); return k && (k[1]-1)%3===2 ? 22.5 : 30; };
const ANO = 366*24;
const LIVRES_DO_RELOGIO = [12,15];                                                     // conjuntos que só têm viagem do registro, nada sorteado

function semear(dia, h){
  const d = deISO(dia), a1 = d+24, a2 = d+48, h0 = Math.floor(h*12)/12, letra = i => String.fromCharCode(65+i);
  const X = { v:1, rev:0, dia0:dia, h0:h, sim:0, seq:9, trat:{}, reserva:['CARRETA R1','CARRETA R2'],
    conj: Array.from({length:16}, (_,i)=>({ id:'c'+(i+1), nome:'CONJUNTO '+dois(i+1), c1:`CARRETA ${dois(i+1)}A`, c2:`CARRETA ${dois(i+1)}B`, m3:i%3===2?45:60, base:PRACAS[i%6], tit:'m'+(i+1), par:[] })),
    mot: Array.from({length:18}, (_,i)=>({ id:'m'+(i+1), nome:'Motorista '+letra(i), curso:i!==10 && i!==17, par:[] })), via:[] };
  X.conj[5].par = [{ t:'Oficina', a:d, z:a2+12 }]; X.conj[13].par = [{ t:'Oficina', a:d, z:a1+10 }];
  X.mot[7].par = [{ t:'Folga', a:a1, z:a1+24 }]; X.mot[5].par = [{ t:'Férias', a:d-72, z:d+240 }];
  const v = (id,cli,prod,m3,org,dest,a,h,x)=> X.via.push(Object.assign({ id, cli, prod, m3, org:PRACAS[org], dest:PRACAS[dest], a, z:a+h, c:null, m:null, tr:[], log:[{ h:Math.min(a-12, d+h0-1), q:'Demanda recebida' }] }, x));
  v('v1','Cliente A','Diesel S10',58,0,3,a1+6,14); v('v2','Cliente B','Etanol',44,1,2,a1+8,10,{ c:'c8', m:'m8' }); v('v3','Cliente C','Gasolina',60,5,0,a1+13,12);
  v('v4','Cliente D','Diesel S500',42,2,4,a1+15,12,{ c:'c15', m:'m15' }); v('v5','Cliente E','Biodiesel',55,4,1,a2+5,16);
  v('v6','Cliente F','Diesel S10',50,0,5,d+h0-4,9,{ c:'c13', m:'m13', saiu:d+h0-4 }); v('v7','Cliente G','Etanol',54,3,1,d+h0-1/12,8,{ c:'c16', m:'m16' });
  return X;
}

/* op: { ler(), escrever(texto), relogio() = hora de agora, gerado(i, X) = [{a,z}] ocupação sorteada do conjunto i, regras() = { descanso, tarde:{on,mot,op} } } */
function criar(op){
  let X = null;
  const num = Number.isFinite, lista = Array.isArray;
  const valido = t => !!t && t.v===1 && num(t.rev) && num(t.h0) && num(t.sim) && num(t.seq) && typeof t.dia0==='string' && !!t.trat && lista(t.reserva) && lista(t.conj) && t.conj.length===16 && lista(t.mot) && t.mot.length>0 && lista(t.via)
    && t.conj.every(c=> c.id && c.nome && c.c1 && c.c2 && num(c.m3)) && t.mot.every(m=> m.id && m.nome)
    && t.via.every(v=> v.id && typeof v.cli==='string' && num(v.a) && num(v.z) && Math.abs(v.a)<1e5 && Math.abs(v.z)<1e5 && lista(v.tr) && lista(v.log) && [v.saiu,v.fim,v.de,v.prog].every(h=> h==null || num(h)) && v.tr.every(q=> q && num(q.a) && num(q.z)) && PRACAS.includes(v.org) && PRACAS.includes(v.dest));
  const le = ()=>{ let t = null; try{ t = JSON.parse(op.ler()||'null'); }catch(e){ t = null; } if(!valido(t)) return null;
    // formato anterior: uma parada só por recurso (of, aus). Agora é lista
    t.conj.forEach(c=>{ if(!lista(c.par)) c.par = c.of ? [{ t:'Oficina', a:c.of.a, z:c.of.z }] : []; delete c.of; }); t.mot.forEach(m=>{ if(!lista(m.par)) m.par = m.aus ? [m.aus] : []; delete m.aus; }); return t; };
  const guarda = n => { const txt = JSON.stringify(n); let ok = false; try{ op.escrever(txt); ok = op.ler()===txt; }catch(e){ ok = false; } if(!ok) throw new Error('Não consegui gravar neste navegador. Nada foi mudado.'); X = n; };
  const novo = ()=>{ const r = op.relogio(); return semear(paraISO(r).slice(0,10), r-Math.floor(r/24)*24); };
  const dados = ()=>{ if(!X){ X = le(); if(!X){ const n = novo(); let velho = null; try{ velho = op.ler(); }catch(e){} if(velho){ n.aviso = 'Não consegui ler o exemplo que estava guardado. Guardei uma cópia dele e comecei outro.'; if(op.copia) try{ op.copia(velho); }catch(e){} } try{ guarda(n); }catch(e){ X = n; } } } return X; };
  const agora = ()=> op.relogio()+dados().sim/60, achar = (k,id)=> dados()[k].find(x=> x.id===id), nome = (k,id)=> (achar(k,id)||{}).nome || '';
  const aberta = v => !v.can && v.fim==null;
  // os trechos de uma viagem: quem dirigiu o quê e de quando até quando (troca no meio da viagem gera outro trecho).
  // Quem está na estrada continua ocupado até alguém concluir a entrega, mesmo que a previsão já tenha passado
  function trechos(v){
    if(v.can && v.saiu==null) return []; const n = agora(), ini = v.saiu!=null ? v.saiu : v.a, fim = v.fim!=null ? v.fim : v.saiu!=null ? Math.max(v.z, n+.25) : n>v.a ? v.z+n-v.a : v.z;
    return v.tr.concat([{ c:v.c, m:v.m, a:v.de!=null ? v.de : ini, z:fim, ult:true, lugar:v.can ? v.lugar||v.org : v.dest }]).map(t=> Object.assign({ v:v.id, cli:v.cli, saiu:v.saiu!=null, dest:t.lugar||v.org, naRua:!!t.ult && v.saiu!=null && aberta(v) }, t));
  }
  // tudo o que ocupa um conjunto ('conj') ou um motorista ('mot')
  function ocupa(k, id, menos){
    const x = achar(k,id), l = []; if(!x) return l; x.par.forEach(f=> l.push(Object.assign({ fixo:true }, f)));
    const i = X[k].indexOf(x); if(i<X.conj.length) op.gerado(i, X).forEach(g=> l.push({ a:g.a, z:g.z, t:'Em viagem', ger:true }));
    X.via.forEach(v=>{ if(v.id!==menos) trechos(v).forEach(t=>{ if(t[k==='conj'?'c':'m']===id) l.push({ a:t.a, z:t.z, t:t.cli, v:v.id, saiu:t.saiu, dest:t.dest, org:v.org, naRua:t.naRua, prog:v.a, c:t.c, m:t.m }); }); });
    return l.sort((a,b)=> a.a-b.a);
  }
  const janela = v => { const n = agora(); return v.saiu!=null ? { a:n, z:Math.max(v.z, n+.25) } : n>v.a ? { a:n, z:v.z+n-v.a } : { a:v.a, z:v.z }; };
  // onde o conjunto está: o destino da última viagem, ou o lugar que alguém informou depois dela
  const onde = (c, t, menos)=>{ const l = ocupa('conj', c.id, menos).filter(o=> o.v && o.z<=t), u = l[l.length-1]; return c.pos && c.pos.h<=t+.001 && (!u || c.pos.h>=u.z-.001) ? c.pos.p : u ? u.dest : c.base; };
  // onde o motorista está: o fim da última viagem dele; sem viagem, junto do conjunto dele (se ninguém o levou). '' = ninguém informou
  function ondeMot(id, t, menos){ const u = ocupa('mot', id, menos).filter(o=> o.v && o.z<=t).pop(); if(u) return u.dest; const c = X.conj.find(q=> q.tit===id); if(!c) return ''; const w = ocupa('conj', c.id, menos).filter(o=> o.v && o.z<=t).pop(); return w && w.m!==id ? c.base : onde(c, t, menos); }
  const prog = v => ({ a:v.a, z:v.saiu!=null ? v.z-v.saiu+v.a : v.z });                 // a janela combinada, sem o atraso
  /* Por que este recurso não serve para a viagem (lista vazia = serve). É a única regra de conflito: alocar, sair, corrigir e reabrir passam por aqui.
     conferir = olhar quem já está alocado. Aí só derruba o que tem preferência (já está na estrada ou foi combinado antes) e o que atinge o horário
     combinado: o atraso de uma viagem não derruba ela mesma. w = janela a testar (na saída, a hora que a pessoa informou). */
  function motivos(k, id, v, conferir, w, cj){
    const x = achar(k,id), m = [], lim = op.regras().descanso, g = prog(v); w = w || janela(v); if(!x) return ['não existe mais'];
    const antes = o => o.v ? o.saiu || o.prog<v.a || o.prog===v.a && o.v<v.id : o.a<=w.a || o.a<v.a || o.a<g.z && o.z>g.a;
    const l = ocupa(k, id, v.id).filter(o=> !conferir || (v.saiu!=null && !o.fixo ? false : antes(o))), bate = l.find(o=> o.a<w.z && o.z>w.a), ant = l.filter(o=> o.z<=w.a).pop(), dep = l.find(o=> o.a>=w.z);
    if(k==='conj' && x.m3<v.m3) m.push(`leva ${String(x.m3).replace('.',',')} m³, precisa de ${v.m3}`); if(k==='mot' && !x.curso) m.push('curso de produtos perigosos vencido');
    if(bate) m.push(bate.naRua ? `na viagem do ${bate.t}, ainda sem entrega registrada` : (bate.v ? 'na viagem do '+bate.t : bate.t.toLowerCase())+' até '+fmt(bate.z));
    else if(k==='conj' && v.saiu==null && v.longe!==id){
      const d = vazio(onde(x, w.a, v.id), v.org), pos = x.pos && x.pos.h<=w.a+.001 ? x.pos.h : -1e9, livre = Math.max(ant ? ant.z : -1e9, conferir ? pos : agora()); if(d && livre+d>w.a+.001) m.push(`a ${d}h de distância, só chega ${fmt(livre+d)}`);
      if(!conferir && dep && dep.v && w.z+vazio(v.dest, dep.org)>dep.a) m.push('não volta a tempo da viagem do '+dep.t);
    } else if(k==='mot'){
      // o descanso conta de verdade: ir vazio buscar a carga é direção. cj = conjunto que ele vai levar (se já está escolhido)
      const a = l.filter(o=> !o.fixo && o.z<=w.a).pop(), z = l.find(o=> !o.fixo && o.a>=w.z), c = achar('conj', cj===undefined ? v.c : cj), d = c && v.saiu==null && v.longe!==c.id ? vazio(onde(c, w.a, v.id), v.org) : 0, com = h => h ? `, contando ${h}h vazio` : '';
      if(a && w.a-d-a.z<lim-.001) m.push(`só ${dur(Math.max(0, w.a-d-a.z))} de descanso antes${com(d)} (mínimo ${dur(lim)})`);
      if(!conferir && z){ const q = z.v && achar('conj', z.c), e = q ? vazio(c && z.c===c.id ? v.dest : onde(q, z.a, z.v), z.org) : 0; if(z.a-e-w.z<lim-.001) m.push(`só ${dur(Math.max(0, z.a-e-w.z))} de descanso depois${com(e)} (mínimo ${dur(lim)})`); } }
    return m;
  }
  const soLonge = m => m.length>0 && m.every(t=> /de distância|não volta a tempo/.test(t));    // distância é estimativa: quem decide é o operador
  // e: desc (descoberta), tarde (não saiu na hora), entrega (passou da previsão), alo (alocada), via (em viagem), fim, can
  function estado(v){
    if(v.can) return { e:'can', txt:'cancelada' }; if(v.fim!=null) return { e:'fim', txt:'entregue '+fmt(v.fim) };
    if(v.saiu!=null){           // já saiu: nunca volta para descoberta. O que não bate vira aviso, e só o que a pessoa ainda não assumiu chama a atenção dela
      const n = agora(), l = [['conj',v.c],['mot',v.m]].flatMap(([k,id])=> motivos(k, id, v, true).map(t=> nome(k,id)+': '+t)), novo = l.find(t=> !(v.ciente||[]).includes(t)), nota = novo || (v.ciente||[])[0], q = nota ? (novo?' · atenção, ':' · saiu com ')+nota : '';
      return n>v.z ? { e:'entrega', av:!!novo, txt:`entrega ${dur(n-v.z)} atrasada${q}` } : { e:'via', av:!!novo, txt:'chega '+fmt(v.z)+q };
    }
    if(!v.c) return { e:'desc', falta:'conj', txt:'falta conjunto' }; const c = motivos('conj', v.c, v, true); if(c.length) return { e:'desc', falta:'conj', txt:nome('conj',v.c)+': '+c[0] };
    if(!v.m) return { e:'desc', falta:'mot', txt:'falta motorista' }; const m = motivos('mot', v.m, v, true); if(m.length) return { e:'desc', falta:'mot', txt:nome('mot',v.m)+': '+m[0] };
    const n = agora(), r = op.regras().tarde;
    if(r.on && n>=v.a+Math.min(r.mot==null?r.op:r.mot, r.op)/60-1e-6){ const seu = n>=v.a+r.op/60-1e-6; return { e:'tarde', seu, txt:`não saiu, ${dur(n-v.a)} de atraso · ${seu?'com o operador':'no prazo do motorista'}` }; }
    return { e:'alo', txt:'sai '+fmt(v.a) };
  }
  const pede = s => s.e==='desc' || s.e==='entrega' || !!s.av || s.e==='tarde' && !!s.seu, urgente = v => pede(estado(v));      // enquanto o prazo é do motorista, não é com o operador
  // os conjuntos prontos para a viagem: primeiro o que serve com o próprio motorista, depois o mais perto e o que sobra menos.
  // lugar = onde o caminhão está, quando a viagem já saiu: é dali que se mede a distância de quem vai assumir
  function candidatos(v, lugar){
    const ref = v.saiu!=null ? lugar||'' : v.org, naVia = v.saiu!=null;
    return X.conj.map(x=>{ const serve = id => motivos('mot', id, v, false, undefined, x.id), m = motivos('conj', x.id, v), pref = naVia ? [v.m, x.tit] : [x.tit, v.m], q = pref.find(id=> id && !serve(id).length) || null, t = q ? [] : x.tit ? serve(x.tit) : ['sem motorista'], p = onde(x, janela(v).a, v.id);
      return { x, m, mot:q, semMot:t, lugar:p, vz:ref ? vazio(p, ref) : null, longe:soLonge(m), n: m.length ? (soLonge(m) ? 2 : 2+m.length) : q ? 0 : 1 }; }).sort((a,b)=> a.n-b.n || (a.vz||0)-(b.vz||0) || a.x.m3-b.x.m3);
  }
  // quem pode dirigir: primeiro o dono do conjunto da viagem, depois quem não deixa nenhum conjunto parado (reserva, ou conjunto na oficina), e o mais perto
  function condutores(v, lugar){ const w = janela(v), ref = v.saiu!=null ? lugar||'' : v.org; return X.mot.map(x=>{ const c = X.conj.find(q=> q.tit===x.id), of = c && c.par.some(f=> f.a<w.z && f.z>w.a), deixa = c && c.id!==v.c && !of ? c.nome : '', p = ondeMot(x.id, w.a, v.id);
    return { x, m:motivos('mot', x.id, v), deixa, onde:p, vz:p && ref ? vazio(p, ref) : null, n: c && c.id===v.c ? 0 : !c ? 1 : of ? 2 : 3 }; }).sort((a,b)=> a.m.length-b.m.length || a.n-b.n || (a.vz==null?99:a.vz)-(b.vz==null?99:b.vz)); }
  const ultimoProduto = (id, t)=>{ const u = ocupa('conj', id).filter(o=> o.v && o.saiu && o.a<=t).pop(); return u ? achar('via', u.v).prod : ''; };

  /* ---------- as operações: uma por clique ---------- */
  const nega = t => { throw new Error(t); }, texto = (t, q)=> String(t||'').trim() || nega(q), hora = h => !Number.isFinite(h) ? nega('Preencha a data e a hora.') : Math.abs(h-agora())>ANO ? nega('Essa data está a mais de um ano de hoje.') : h;
  const pega = (id, viva)=>{ const v = achar('via',id) || nega('Essa viagem não existe mais.'); if(viva && !aberta(v)) nega('Essa viagem já foi encerrada.'); return v; };
  const anota = (v, q)=> v.log.push({ h:agora(), q });
  // Saída é fato: confere com a hora informada. Outra viagem sem baixa recusa; o resto (descanso, folga, curso) pede um motivo e fica escrito na viagem.
  // A distância não entra: é estimativa, e o caminhão já saiu
  function sai(v, h, c, m, forca, fim){
    const w = { a:h, z:fim!=null ? fim : h+v.z-(v.saiu!=null ? v.saiu : v.a) }, livre = Object.assign({}, v, { saiu:null }), l = [['conj',c],['mot',m]].flatMap(([k,id])=> motivos(k, id, k==='conj' ? Object.assign({}, livre, { longe:c }) : livre, true, w, c).map(t=>({ q:nome(k,id), t }))), trava = l.find(o=> /na viagem|em viagem/.test(o.t));
    if(trava) nega(`${trava.q}: ${trava.t}. Registre antes o que aconteceu naquela viagem.`); const f = String(forca||'').trim();
    if(l.length && !f){ const e = new Error(`${l[0].q}: ${l[0].t}. Se saiu assim mesmo, diga o motivo.`); e.pode = true; throw e; }
    v.ciente = l.map(o=> o.q+': '+o.t); if(!l.length) delete v.ciente; else anota(v, `Saiu assim mesmo (${l.map(o=> o.q+': '+o.t).join('; ')}): ${f}`);
  }
  const lugarOk = p => PRACAS.includes(p) ? p : nega('Diga onde o conjunto ficou.');
  const oficina = (id, h)=>{ if(h>0) achar('conj',id).par.push({ t:'Oficina', a:agora(), z:agora()+Math.min(h,240) }); };
  // novas paradas: a lista inteira (p.par), ou uma só no lugar das que havia
  const paradas = (x, l)=>{ l = l.map(f=>({ t:String(f.t||'Oficina'), a:hora(f.a), z:hora(f.z) })); if(l.some(f=> f.z<=f.a)) nega('O fim precisa ser depois do começo.'); x.par = l.sort((a,b)=> a.a-b.a); };
  const naRua = id => X.via.find(v=> aberta(v) && v.saiu!=null && v.c===id);
  const OPS = {
    demanda(p){ const cli = texto(p.cli,'Preencha o cliente.'), m3 = +p.m3, h = +p.dur, v = p.id && pega(p.id, true), n = agora();
      if(!PRODUTOS.includes(p.prod)) nega('Escolha o produto.'); if(!(m3>0 && m3<=100)) nega('O volume precisa ficar entre 1 e 100 m³.'); if(!(h>0 && h<=96)) nega('A duração precisa ficar entre 1 e 96 horas.');
      if(!PRACAS.includes(p.org) || !PRACAS.includes(p.dest)) nega('Escolha a origem e o destino.'); if(p.org===p.dest) nega('A origem e o destino precisam ser diferentes.');
      if(v && v.saiu!=null){ if(m3!==v.m3 || p.org!==v.org || p.prod!==v.prod) nega('A viagem já saiu: só dá para mudar o cliente e o destino.'); v.cli = cli; v.dest = p.dest; anota(v,'Demanda editada'); return v.id; }
      if(!(v && v.a===p.a)) hora(p.a); if(p.a<n && !(v && v.a===p.a)) nega('A saída precisa ser daqui para a frente.');
      const d = { cli, prod:p.prod, m3, org:p.org, dest:p.dest, a:p.a, z:p.a+h }; if(v){ if(['org','dest','a','z'].some(k=> d[k]!==v[k])) delete v.longe;       // o “mesmo assim” valia para aquela rota e aquele horário
         Object.assign(v, d); anota(v,'Demanda editada'); return v.id; }
      const id = 'v'+X.seq++; X.via.push(Object.assign({ id, c:null, m:null, tr:[], log:[] }, d)); anota(achar('via',id),'Demanda recebida'); return id; },
    alocar(p){ const v = pega(p.id, true), c = p.c||v.c, m = p.m!==undefined ? p.m : v.m, rua = v.saiu!=null; if(rua && (!c || !m)) nega('A viagem já está na estrada: escolha antes um motorista que possa assumir.');
      const w = rua && Number.isFinite(p.h) && p.h>agora() ? { a:agora(), z:p.h } : undefined;       // na troca, confere até a nova previsão de chegada
      if(p.c){ const r = motivos('conj', c, v, false, w), f = soLonge(r) && String(p.forca||'').trim(); if(r.length && !f) nega(nome('conj',c)+' não serve: '+r[0]+'.'); if(f){ v.longe = c; anota(v, `${nome('conj',c)} alocado mesmo assim (${r[0]}): ${f}`); } else if(c!==v.c) delete v.longe; }
      if(p.m){ const r = motivos('mot', m, p.forca && soLonge(motivos('conj', c, v)) ? Object.assign({}, v, { longe:c }) : v, false, w, c); if(r.length) nega(nome('mot',m)+' não serve: '+r[0]+'.'); }
      if(c===v.c && m===v.m) return v.id; const de = [nome('conj',v.c), nome('mot',v.m)].filter(Boolean).join(' com ');
      if(rua){ const n = agora(), a = v.de!=null ? v.de : v.saiu, q = texto(p.motivo,'Escolha o motivo da troca.'), h = hora(p.h), t = { c:v.c, m:v.m, a, z:n }; if(h<=n) nega('A nova previsão de chegada precisa ser daqui para a frente.');
        if(p.lugar) t.lugar = lugarOk(p.lugar); if(c!==v.c){ t.lugar = lugarOk(p.lugar); achar('conj',v.c).pos = { p:t.lugar, h:n }; oficina(v.c, p.oficina); } if(n>a) v.tr.push(t); v.de = n; v.z = h; v.prev = true; v.c = c; v.m = m; delete v.ciente;
        anota(v, `Troca na estrada: ${nome('conj',c)} com ${nome('mot',m)} (antes: ${de})${t.lugar?', na '+t.lugar:''}. ${q}. Nova previsão ${fmt(h)}`); return v.id; }
      v.c = c; v.m = m; anota(v, 'Alocado: '+[nome('conj',c), nome('mot',m)].filter(Boolean).join(' com ')+(de?' (antes: '+de+')':'')); return v.id; },
    tirar(p){ const v = pega(p.id, true); if(v.saiu!=null) nega('A viagem já saiu: troque em vez de tirar.'); if(!(p.k==='mot' ? v.m : v.c||v.m)) nega('Não há nada para tirar.'); const q = [nome('conj',v.c), p.k==='mot' ? '' : nome('mot',v.m)].filter(Boolean).join(' com '); anota(v, 'Tirado: '+(p.k==='mot'?nome('mot',v.m):q)); v.m = null; if(p.k!=='mot'){ v.c = null; delete v.longe; } },
    saida(p){ const v = pega(p.id, true), h = hora(p.h); if(v.saiu!=null) nega('A saída já foi registrada.'); if(!v.c || !v.m) nega('Ainda descoberta: '+(v.c?'falta motorista':'falta conjunto')+'.'); if(h>agora()+.02) nega('A saída não pode ser no futuro.'); if(h<v.a-12) nega('A saída não pode ser mais de 12h antes do programado.');
      sai(v, h, v.c, v.m, p.forca); const t = v.z-v.a; v.prog = v.prog!=null ? v.prog : v.a; v.saiu = h; v.z = h+t; v.dur = t; delete v.prev; anota(v,'Saída registrada às '+fmt(h)); },
    corrigir(p){ const v = pega(p.id, true), h = hora(p.h), t = v.tr[0]; if(v.saiu==null) nega('A saída ainda não foi registrada.'); if(h>agora()+.02) nega('A saída não pode ser no futuro.'); if(h<v.a-12) nega('A saída não pode ser mais de 12h antes do programado.'); if(!t && v.prev && h>=v.z) nega('A saída precisa ser antes da previsão de chegada.'); if(t && h>=t.z) nega('A saída precisa ser antes da troca na estrada.');
      sai(v, h, t?t.c:v.c, t?t.m:v.m, p.forca, t?t.z:v.prev?v.z:null); anota(v, `Saída corrigida de ${fmt(v.saiu)} para ${fmt(h)}`); if(t) t.a = h; else if(!v.prev) v.z += h-v.saiu;     // previsão digitada por alguém não muda sozinha
      v.saiu = h; },
    naosaiu(p){ const v = pega(p.id, true); if(v.saiu==null) nega('A saída ainda não foi registrada.'); if(v.tr.length) nega('Já houve troca na estrada: cancele a viagem ou corrija a hora.'); v.z = v.a+(v.dur||v.z-v.saiu); delete v.prev; anota(v, `Saída de ${fmt(v.saiu)} apagada: o caminhão não saiu`); delete v.saiu; delete v.ciente; },
    horario(p){ const v = pega(p.id, true); if(p.rua!==undefined && p.rua!==(v.saiu!=null)) nega('A situação da viagem mudou. Feche esta janela e confira.'); const h = hora(p.h), q = texto(p.motivo,'Escolha o motivo.'); if(h<=agora()) nega('O novo horário precisa ser daqui para a frente.');
      if(v.saiu!=null){ if(h-v.saiu>240) nega('Previsão longe demais.'); v.z = h; v.prev = true; anota(v,'Nova previsão de chegada '+fmt(h)+': '+q); } else { const t = v.z-v.a; v.prog = v.prog!=null ? v.prog : v.a; delete v.longe; v.a = h; v.z = h+t; anota(v,'Saída remarcada para '+fmt(h)+': '+q); } },
    concluir(p){ const v = pega(p.id, true), h = hora(p.h); if(v.saiu==null) nega('Registre a saída antes de concluir.'); if(h>agora()+.02) nega('A entrega não pode ser no futuro.'); if(h<=(v.de!=null?v.de:v.saiu)) nega('A entrega precisa ser depois da saída ou da última troca.'); v.fim = h; anota(v,'Entrega concluída às '+fmt(h)); },
    cancelar(p){ const v = pega(p.id, true), q = texto(p.motivo,'Escolha o motivo.'); if(v.saiu!=null){ v.lugar = lugarOk(p.lugar); const x = achar('conj',v.c); v.antes = { pos:x.pos||null, par:x.par.slice() }; x.pos = { p:v.lugar, h:agora() }; oficina(v.c, p.oficina); v.antes.fica = JSON.stringify([x.pos,x.par]); } v.can = true; v.fim = agora(); anota(v,'Cancelada: '+q+(v.lugar?'. O conjunto ficou na '+v.lugar:'')); },
    reabrir(p){ const v = pega(p.id); if(aberta(v)) nega('A viagem já está aberta.'); 
      if(v.saiu!=null) [['conj','c'],['mot','m']].forEach(([k,q])=> X.via.forEach(o=>{ if(o!==v && o.saiu!=null && trechos(o).some(t=> t[q]===v[q] && t.z>(v.de!=null?v.de:v.saiu)+.001)) nega(`Não dá para reabrir: ${nome(k,v[q])} já saiu na viagem do ${o.cli}.`); }));
      const era = v.fim, b = v.antes, x = v.c && achar('conj',v.c); if(b && x && JSON.stringify([x.pos,x.par])===b.fica){ x.pos = b.pos; x.par = b.par; } delete v.antes; delete v.longe; delete v.can; delete v.fim; delete v.lugar; anota(v,'Reaberta');
      if(v.saiu==null) [['mot','m'],['conj','c']].forEach(([k,q])=>{ if(v[q] && ocupa(k, v[q], v.id).some(o=> o.v && o.a<v.z && o.z>Math.max(v.a, agora()))){ anota(v, nome(k,v[q])+' já está em outra viagem: ficou de fora'); v[q] = null; } }); return era; },
    conjunto(p){ const x = achar('conj',p.id) || nega('Conjunto não encontrado.'); if(!p.c1 || !p.c2 || p.c1===p.c2) nega('Escolha duas carretas diferentes.'); if(p.pos && !PRACAS.includes(p.pos)) nega('Praça não encontrada.');
      const parado = c =>{ const v = naRua(c.id); if(v) nega(`${c.nome} está na estrada (${v.cli}): troque pela viagem.`); };
      // carreta ou motorista que está em outro conjunto troca de lugar com o que sai daqui: nada fica duplicado
      [['c1',p.c1],['c2',p.c2]].forEach(([k,n])=>{ const o = x[k]; if(o===n) return; parado(x); const i = X.reserva.indexOf(n); if(i>=0) X.reserva[i] = o; else { const y = X.conj.find(q=> q.c1===n || q.c2===n) || nega('Carreta não encontrada.'); parado(y); y[y.c1===n?'c1':'c2'] = o; y.m3 = volume(y.c1)+volume(y.c2); } x[k] = n; x.m3 = volume(x.c1)+volume(x.c2); });
      if((p.tit||null)!==x.tit){ parado(x); if(p.tit && !achar('mot',p.tit)) nega('Motorista não encontrado.'); const y = p.tit && X.conj.find(q=> q.tit===p.tit); if(y){ parado(y); y.tit = x.tit; } x.tit = p.tit||null; } if(p.par) paradas(x, p.par); else if(p.of!==undefined) paradas(x, p.of ? [Object.assign({ t:'Oficina' }, p.of)] : []);
      if(p.pos && p.pos!==onde(x, agora())){ parado(x); x.pos = { p:p.pos, h:agora() }; } },
    motorista(p){ const x = achar('mot',p.id) || nega('Motorista não encontrado.'); if(p.par) paradas(x, p.par); else if(p.aus!==undefined) paradas(x, p.aus ? [p.aus] : []); x.curso = !!p.curso; },
    // alerta da visão Hora: registrar contato, ou fechar com motivo, ação e prazo (vencido o prazo sem resolver, reabre)
    contato(p){ const t = X.trat[p.id] = X.trat[p.id] || { l:[] }; t.l.push({ h:agora(), q:p.q }); },
    fechar(p){ const q = texto(p.motivo,'Escolha o motivo.'), s = texto(p.acao,'Escolha o que foi feito.'), h = hora(p.h); if(h<=agora()) nega('O prazo precisa ser daqui para a frente.'); const t = X.trat[p.id] = X.trat[p.id] || { l:[] }; t.prazo = h; t.l.push({ h:agora(), q:`Adiado: ${q}. ${s}. Volta ${fmt(h)} se não resolver${p.nota?'. '+p.nota:''}` }); },
    // simular guarda como estava: voltar ao agora desfaz o que foi gravado com o relógio adiantado, senão ficaria coisa registrada no futuro
    simular(p){ if(!X.sim){ delete X.antes; X.antes = JSON.stringify(X); X.nsim = 0; } X.sim = Math.max(0, X.sim+p.min); },
    relogio(){ const a = X.antes, rev = X.rev; if(a){ X = JSON.parse(a); X.rev = rev; } X.sim = 0; delete X.antes; delete X.nsim; }
  };
  /* visto = número da versão que a pessoa estava vendo. Se outra aba gravou no meio, recusa em vez de passar por cima. */
  let ult = null;
  function fazer(o, p, visto){
    const antes = dados(), base = JSON.parse(JSON.stringify(le() || antes)); if(visto!=null && base.rev!==visto){ X = base; const e = new Error('Isto mudou em outra aba. Atualizei a tela: confira e clique de novo.'); e.mudou = true; e.rev = base.rev; throw e; }
    X = base; const txt = JSON.stringify(base), eram = {}; X.via.forEach(v=> { const e = estado(v); eram[v.id] = e.av ? 'av' : e.e; });
    try{ const r = OPS[o](p||{}), sozinho = o==='simular' || o==='relogio'; if(X.sim && !sozinho) X.nsim = (X.nsim||0)+1; delete X.aviso; X.rev = base.rev+1; guarda(X);
      // o efeito nas outras viagens: quem voltou para descoberta por causa deste clique
      ult = { rev:X.rev, txt:sozinho ? null : txt, caiu:sozinho ? [] : X.via.filter(v=> v.id!==(p||{}).id && eram[v.id] && !/desc|av/.test(eram[v.id]) && (estado(v).e==='desc' || estado(v).av)).map(v=>({ id:v.id, cli:v.cli, txt:estado(v).txt, desc:estado(v).e==='desc' })) }; return r;
    }catch(e){ X = le() || antes; throw e; }
  }
  // desfaz o último clique, se nada mais foi gravado depois dele
  function desfazer(){
    const h = le(); if(!ult || !ult.txt || !h || h.rev!==ult.rev) throw new Error('Já houve outra mudança depois. Corrija pela viagem.'); const n = JSON.parse(ult.txt); n.rev = h.rev+1;
    n.via.forEach(v=>{ const d = h.via.find(q=> q.id===v.id); if(d && d.log.length>v.log.length) v.log = d.log.concat([{ h:agora(), q:'Desfeito' }]); }); guarda(n); ult = null;
  }
  return { dados, agora, achar, nome, trechos, ocupa, motivos, estado, urgente, candidatos, condutores, aberta, onde, ondeMot, ultimoProduto, pede, naRua, fazer, desfazer, ultimo:()=> ult, reler(){ X = null; return dados(); }, recomecar(){ const n = novo(), h = le(); if(!h && op.copia) try{ const t = op.ler(); if(t) op.copia(t); }catch(e){} n.rev = (h||dados()).rev+1; ult = null; guarda(n); } };
}
const API = { criar, semear, deISO, paraISO, fmt, dur, vazio, volume, PRACAS, PRODUTOS, LIVRES_DO_RELOGIO };
if(typeof module!=='undefined' && module.exports) module.exports = API; else window.FR_viagens = API;
})();
