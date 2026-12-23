/* Regras da Programação (Capacity360, pedido do Luiz em 23/12/2026): demanda do cliente → carreta → cavalo → motorista → pronto → saiu → entregue.
   Só regra e gravação: não desenha nada e não depende de IA. Cada clique vira UMA operação (OPS): lê o que está guardado, confere, grava e lê de volta;
   se algo falhar, nada muda e a tela mostra o motivo. A etapa de cada viagem é sempre calculada, nunca digitada.
   Fora da regra TRAVA sempre. Informação que falta no cadastro só AVISA (decisão do piloto; no futuro será obrigatória).
   Os cadastros partem da frota da Torre (base(), só leitura) e guardam aqui só o que foi acrescentado ou mudado.
   Onde grava é trocável (ler/escrever): hoje o navegador; no banco, a operação inteira precisa ir para o servidor. Testes: testes/programacao.teste.js
   Tempo: texto local 'AAAA-MM-DDTHH:MM'. */
(function(){
'use strict';
const dois = n => String(n).padStart(2,'0');
const sem = s => String(s==null?'':s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
const min = t => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(t||''); if(!m) return NaN; const u = Date.UTC(+m[1], m[2]-1, +m[3], +(m[4]||0), +(m[5]||0)), d = new Date(u); return d.getUTCDate()===+m[3] && d.getUTCMonth()===m[2]-1 && +(m[4]||0)<24 && +(m[5]||0)<60 ? u/6e4 : NaN; };
const iso = m => new Date(Math.round(m)*6e4).toISOString().slice(0,16);
const mais = (t,h)=> iso(min(t)+h*60), horas = (a,z)=> (min(z)-min(a))/60;
const fmt = t => t ? t.slice(8,10)+'/'+t.slice(5,7)+(t.length>10?' '+t.slice(11,16):'') : '', fmtD = t => t ? t.slice(8,10)+'/'+t.slice(5,7)+'/'+t.slice(0,4) : '';
const dur = h => { const m = Math.round(h*60); return m<60 ? m+'min' : Math.floor(m/60)+'h'+(m%60?dois(m%60):''); };
const br = n => n==null ? '–' : (+n).toLocaleString('pt-BR',{ maximumFractionDigits:2 });
const placa = t => String(t==null?'':t).toUpperCase().replace(/[^A-Z0-9]/g,'');
const chaveM = t => sem(t).toUpperCase();
const UNIDADES = ['m³','t','paletes','unidades'], CNHS = ['C','D','E'], TRACOES = ['4x2','6x2','6x4','8x2','8x4'];
const ETAPAS = [['dem','Demanda'],['imp','Carreta'],['cav','Cavalo'],['mot','Motorista'],['pronto','Pronto para sair']];
const NOMEK = { imp:'carreta', cav:'cavalo', mot:'motorista' };

const PADRAO = ()=>({ vel:60, carga:2, descarga:2, cont:5.5, parada:0.5, dirDia:10, descanso:11,
  produtos:[['Etanol hidratado','m³',1],['Etanol anidro','m³',1],['Diesel S10','m³',1],['Diesel S500','m³',1],['Gasolina','m³',1],['Biodiesel B100','m³',1],['Metanol','m³',1]].map(([nome,un,p])=>({ nome, un, perigoso:!!p })),
  tipos:[{ id:'9E', nome:'9 eixos', un:'m³', cap:60, tracao:['6x4'], cnh:'E', produtos:['Etanol hidratado','Etanol anidro','Diesel S10','Diesel S500','Gasolina','Biodiesel B100','Metanol'] }] });

// o mesmo produto aparece com muitas grafias nos fretes: devolve o nome da lista padrão, ou '' quando não dá para ter certeza
function produtoPadrao(t, lista){
  const s = sem(t), nomes = lista.map(p=> p.nome), igual = nomes.find(n=> sem(n)===s); if(igual) return igual; if(!s) return '';
  const r = /biodiesel|\bb[ .-]?100\b/.test(s) ? 'Biodiesel B100' : /metanol/.test(s) ? 'Metanol' : /anidro/.test(s) ? 'Etanol anidro' : /hidratado/.test(s) ? 'Etanol hidratado' : /gasolina/.test(s) ? 'Gasolina' : /s[ -]?500\b/.test(s) ? 'Diesel S500' : /s[ -]?10\b/.test(s) ? 'Diesel S10' : '';
  return nomes.includes(r) ? r : '';
}
// horas de estrada: direção pela velocidade média, a parada a cada período contínuo e o descanso quando passa do limite de direção do dia
function estrada(km, p){
  let falta = km/p.vel, t = 0;
  while(falta>1e-9){ const bloco = Math.min(falta, p.dirDia); t += bloco + Math.max(0, Math.ceil(bloco/p.cont-1e-9)-1)*p.parada; falta -= bloco; if(falta>1e-9) t += p.descanso; }
  return t;
}
const horarios = (ini, km, p)=>{ const sai = mais(ini, p.carga), che = mais(sai, estrada(km, p)); return { ini, sai, che, fim:mais(che, p.descarga) }; };

/* ---------- planilhas ---------- */
const COL = {
  dem:{ cli:['cliente','nome do cliente'], prod:['produto','carga','tipo de produto'], qtd:['volume','quantidade','qtd','m3','m³','metros','volume (m3)','volume (m³)'], org:['coleta','origem','local de coleta','carregar em'], dest:['entrega','destino','local de entrega','descarregar em'], km:['km','distancia','distancia (km)'], ini:['data','data da coleta','data de coleta','coletar em','data e hora','inicio'], hora:['hora','horario','hora da coleta'], lim:['entregar ate','prazo','data de entrega','limite'], obs:['observacao','obs'] },
  imp:{ p1:['placa','placa 1','placa1','carreta','carreta 1','carreta1','placa da carreta'], p2:['placa 2','placa2','carreta 2','carreta2'], tipo:['tipo','tipo de carreta','implemento'], cap:['capacidade','volume','m3','m³'] },
  cav:{ placa:['placa','cavalo','placa do cavalo'], tracao:['tracao','eixos','configuracao','tipo'], imp:['carreta','carreta 1','carreta1','carreta habitual','placa da carreta'], mot:['motorista','motorista habitual'] },
  mot:{ nome:['nome','motorista','nome do motorista'], cnh:['cnh','categoria','categoria da cnh','cnh categoria'], cnhVal:['validade da cnh','cnh validade','vencimento da cnh','validade cnh'], moppVal:['mopp','validade do mopp','mopp validade','vencimento do mopp','validade mopp'], tipos:['tipos','tipos que dirige','carretas que dirige'] } };
const PRECISA = { dem:['cli','prod','qtd','org','dest','km','ini'], imp:['p1'], cav:['placa'], mot:['nome'] };
const MODELO = { dem:[['Cliente','Produto','Volume','Coleta','Entrega','Km','Data da coleta','Hora','Entregar até','Observação'],['Cliente Exemplo','Etanol hidratado','180','Cidade A','Cidade B','590','30/12/2026','08:00','01/01/2027 18:00','']],
  imp:[['Placa','Placa 2','Tipo','Capacidade'],['ABC1D23','ABC1D24','9 eixos','60']], cav:[['Placa','Tração','Carreta','Motorista'],['ABC1D25','6x4','ABC1D23','Nome do Motorista']],
  mot:[['Nome','CNH','Validade da CNH','Validade do MOPP','Tipos que dirige'],['Nome do Motorista','E','31/12/2027','30/06/2027','9 eixos']] };
// a unidade sai antes de ler ('60 m3' é 60, não 603). Com dois números no texto, ou em litros, não adivinha: NaN
const numero = x => { if(typeof x==='number') return x; const c = String(x==null?'':x).replace(/m\s*[3³]/gi,' ').replace(/(\d)[ \u00a0](?=\d{3}(?!\d))/g,'$1'), m = /^[^\d-]*(-?\d[\d.,]*)[^\d]*$/.exec(c); if(!m || /litro|\d\s*l\b/i.test(c)) return NaN; const s = m[1].replace(/[.,]+$/,''); return Number(s.includes(',') ? s.replace(/\./g,'').replace(',','.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g,'') : s); };
// data do Excel (Date), 'dd/mm/aaaa hh:mm' ou 'aaaa-mm-dd'. Devolve '' quando vazio e null quando não entende
function data(x, comHora){
  if(x==null || x==='') return ''; let d = '', h = '';
  if(x instanceof Date){ if(isNaN(x)) return null; const y = new Date(x.getTime()+30000); d = `${y.getFullYear()}-${dois(y.getMonth()+1)}-${dois(y.getDate())}`; if(y.getHours()||y.getMinutes()) h = dois(y.getHours())+':'+dois(y.getMinutes()); }
  else { const s = String(x).trim(), a = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})/.exec(s), b = /^(\d{4})-(\d\d)-(\d\d)/.exec(s), m = a||b; if(!m) return null;
    if(a){ d = `${a[3].length===2?'20'+a[3]:a[3]}-${dois(a[2])}-${dois(a[1])}`; } else d = `${b[1]}-${b[2]}-${b[3]}`;
    const r = s.slice(m[0].length); if(/^\d/.test(r)) return null; if(comHora){ h = horaDe(r.replace(/^[\sT,;-]*((às|as|a partir das)\s+)?/i,'')); if(h===null) return null; } }
  const r = comHora ? d+'T'+(h||'') : d; return isNaN(min(d)) || h && isNaN(min(d+'T'+h)) ? null : r;
}
// '' = vazio; null = não entendeu (vira erro da linha, em vez de virar 08:00)
const horaDe = x => { if(x==null || String(x).trim()==='') return ''; if(typeof x==='number' && x>=1 && x<24 && x%1===0) x = String(x); if(x instanceof Date){ const y = new Date(x.getTime()+30000); return dois(y.getHours())+':'+dois(y.getMinutes()); } if(typeof x==='number' && x>=0 && x<1){ const m = Math.round(x*1440); return dois(Math.floor(m/60)%24)+':'+dois(m%60); } const m = /^(\d{1,2})(?:\s*[:h.]\s*(\d{2}))?(?::\d\d(?:\.\d+)?Z?)?\s*(?:h|hs|hrs?|horas?|min)?\.?$/i.exec(String(x).trim()); return m && +m[1]<24 && +(m[2]||0)<60 ? dois(m[1])+':'+(m[2]||'00') : null; };
// texto CSV em linhas; separador é ; ou , (o que mais aparece no cabeçalho)
function csv(t){
  t = t.replace(/^\ufeff/,''); const cab = t.split(/\r?\n/,1)[0], s = (cab.match(/;/g)||[]).length >= (cab.match(/,/g)||[]).length ? ';' : ','; const o = [[]]; let c = '', asp = false;
  for(let i=0;i<t.length;i++){ const k = t[i]; if(asp){ if(k==='"'){ if(t[i+1]==='"'){ c += '"'; i++; } else asp = false; } else c += k; } else if(k==='"' && c==='') asp = true; else if(k===s){ o[o.length-1].push(c); c = ''; } else if(k==='\n'){ o[o.length-1].push(c.replace(/\r$/,'')); c = ''; o.push([]); } else c += k; }
  o[o.length-1].push(c); return o;
}
// linhas da planilha → objetos do sistema. Colunas que não estão na lista (CPF, número da CNH, telefone) não são lidas
function planilha(k, linhas){
  const mapa = COL[k], acha = l => { const u = new Set(); return Object.fromEntries(Object.entries(mapa).map(([c,n])=>{ const i = (l||[]).findIndex((x,j)=> !u.has(j) && n.includes(sem(x).replace(/[:*]/g,'').trim())); if(i>=0) u.add(i); return [c,i]; })); };
  const hi = linhas.slice(0,15).findIndex(l=>{ const m = acha(l); return PRECISA[k].every(c=> m[c]>=0); });
  if(hi<0){ const melhor = acha(linhas.slice(0,15).sort((a,b)=> Object.values(acha(b)).filter(i=>i>=0).length-Object.values(acha(a)).filter(i=>i>=0).length)[0]||[]); throw new Error('Faltam colunas na planilha: '+PRECISA[k].filter(c=> !(melhor[c]>=0)).map(c=> MODELO[k][0].find(t=> mapa[c].includes(sem(t))) || mapa[c][0]).join(', ')+'. Baixe o modelo para ver os nomes.'); }
  const m = acha(linhas[hi]);
  return linhas.slice(hi+1).map((l,i)=>({ linha:hi+i+2, l })).filter(x=> x.l && x.l.some(c=> c!=null && String(c).trim()!=='')).map(({linha,l})=>{
    const g = c => m[c]>=0 ? l[m[c]] : null, t = c => String(g(c)==null?'':g(c)).trim(); let d;
    if(k==='dem'){ const h = horaDe(g('hora')); let ini = data(g('ini'), true), lim = data(g('lim'), true); if(h===null) ini = null; if(ini && ini.endsWith('T')) ini += h||'08:00'; if(lim && lim.endsWith('T')) lim += '23:59'; d = { cli:t('cli'), prod:t('prod'), qtd:numero(g('qtd')), org:t('org'), dest:t('dest'), km:numero(g('km')), ini, lim, obs:t('obs') }; }
    else if(k==='imp') d = { placas:[t('p1'),t('p2')], tipo:t('tipo'), cap:t('cap')===''?null:numero(g('cap')) };
    else if(k==='cav') d = { placa:t('placa'), tracao:t('tracao'), imp:t('imp'), mot:t('mot') };
    else d = { nome:t('nome'), cnh:t('cnh'), cnhVal:data(g('cnhVal')), moppVal:data(g('moppVal')), tipos:t('tipos').split(/[,;|]/).map(x=>x.trim()).filter(Boolean) };
    return { linha, d };
  });
}

/* op: { ler(), escrever(texto), agora() = 'AAAA-MM-DDTHH:MM', base() = { cav, imp, mot } da Torre,
         situ(k, id, ini, fim) = { trava:[], aviso:[] } o que a Torre sabe do cavalo ou do motorista nesses dias } */
function criar(op){
  let X = null, ult = null;
  const lista = Array.isArray, nega = t => { throw new Error(t); };
  const valido = t => !!t && t.v===1 && Number.isFinite(t.rev) && Number.isFinite(t.seq) && t.par && lista(t.par.tipos) && lista(t.par.produtos) && t.cad && ['imp','cav','mot'].every(k=> t.cad[k] && typeof t.cad[k]==='object') && lista(t.dem) && lista(t.via)
    && t.dem.every(d=> d.id && d.cli && d.qtd>0 && !isNaN(min(d.ini))) && t.via.every(v=> v.id && t.dem.some(d=> d.id===v.dem) && ['ini','sai','che','fim'].every(k=> !isNaN(min(v[k]))) && lista(v.log));
  const novo = ()=>{ const h = iso(Math.ceil(min(op.agora())/60)*60), dia = n => mais(h.slice(0,10)+'T08:00', n*24), X0 = { v:1, rev:0, seq:4, par:PADRAO(), cad:{ imp:{}, cav:{}, mot:{} }, via:[],
    dem:[['Cliente A','Etanol hidratado',180,'Cidade A','Cidade B',590,1],['Cliente B','Diesel S10',60,'Cidade C','Cidade D',320,1],['Cliente C','Etanol anidro',45,'Cidade A','Cidade E',1100,2]].map(([cli,prod,qtd,org,dest,km,n],i)=>({ id:'d'+(i+1), cli, prod, un:'m³', qtd, org, dest, km, ini:dia(n), lim:'', obs:'', ex:true, log:[{ h:op.agora(), q:'Demanda de exemplo' }] })) }; return X0; };
  const le = ()=>{ let t = null; try{ t = JSON.parse(op.ler()||'null'); }catch(e){} return valido(t) ? t : null; };
  const guarda = n => { const txt = JSON.stringify(n); let ok = false; try{ op.escrever(txt); ok = op.ler()===txt; }catch(e){} if(!ok) nega('Não consegui gravar neste navegador. Nada foi mudado.'); X = n; };
  const dados = ()=>{ if(!X){ X = le(); if(!X){ let velho = null; try{ velho = op.ler(); }catch(e){} if(velho && op.copia) try{ op.copia(velho); }catch(e){} const n = novo(); if(velho) n.aviso = 'Não consegui ler o que estava guardado. Fiz uma cópia e comecei de novo.'; try{ guarda(n); }catch(e){ X = n; } } } return X; };
  const agora = ()=> op.agora(), dem = id => dados().dem.find(d=> d.id===id), via = id => dados().via.find(v=> v.id===id);

  /* ---------- cadastros: a frota da Torre + o que foi mudado aqui ---------- */
  // t = mudança sobre um registro da Torre. Se ele sai de lá, sobra só a mudança: fica marcado (sumiu), com nome e placas, e não serve para viagem
  function cad(k){ const o = dados().cad[k], m = new Map(); (op.base()[k]||[]).forEach(b=>{ if(b.id && !m.has(b.id)) m.set(b.id, Object.assign({ torre:true }, b, o[b.id])); }); Object.entries(o).forEach(([id,x])=>{ if(!m.has(id)) m.set(id, Object.assign({ id }, k==='imp'?{ placas:id.split('+') }:k==='mot'?{ nome:id }:{}, x, x.t || k==='imp'&&!x.placas || k==='mot'&&!x.nome ? { sumiu:true } : {})); }); return m; }
  let cache = {}; const C = k => cache[k] || (cache[k] = cad(k)), limpa = ()=>{ cache = {}; }, item = (k,id)=> id ? C(k).get(id) || null : null;
  const nomeDe = (k,id)=>{ const x = item(k,id); return !id ? '' : !x ? id : k==='imp' ? x.placas.join(' + ') : k==='cav' ? x.id : x.nome; };
  const tipo = id => dados().par.tipos.find(t=> t.id===id) || null, prod = n => dados().par.produtos.find(p=> p.nome===n) || null, tipoDe = i => i ? tipo(i.tipo) : null, capDe = i => i ? (i.cap>0 ? i.cap : (tipoDe(i)||{}).cap||null) : null;

  /* ---------- as regras: trava = não sai; aviso = falta informação ---------- */
  function regra(k, id, v){
    const d = dem(v.dem), x = item(k,id), trava = [], aviso = []; if(!x) return { trava:['não está mais no cadastro'], aviso }; if(x.fora) trava.push('fora de uso no cadastro'); if(x.sumiu) trava.push('saiu do cadastro da Torre');
    const i = k==='imp' ? x : item('imp', v.imp), t = tipoDe(i), p = prod(d.prod);
    if(k==='imp'){ const cap = capDe(x);
      if(!x.tipo) aviso.push('tipo de carreta não informado'); else if(!t) aviso.push(`tipo ${x.tipo} sem regra nos Parâmetros`);
      else { if(!t.produtos.includes(d.prod)) trava.push(`${t.nome} não leva ${d.prod}`); if(t.un!==d.un) trava.push(`${t.nome} mede em ${t.un}, o pedido é em ${d.un}`); }
      if(!cap) aviso.push('capacidade não informada'); else if(v.qtd>cap) trava.push(`leva ${br(cap)} ${d.un}, a viagem tem ${br(v.qtd)}`); }
    if(k==='cav'){ if(!x.tracao) aviso.push('tração não informada'); else if(t && t.tracao.length && !t.tracao.includes(x.tracao)) trava.push(`é ${x.tracao}, ${t.nome} exige ${t.tracao.join(' ou ')}`); }
    if(k==='mot'){ const fim = v.fim.slice(0,10), pede = t ? t.cnh : 'E';
      if(!x.cnh) aviso.push('categoria da CNH não informada'); else if(CNHS.indexOf(x.cnh)<CNHS.indexOf(pede)) trava.push(`CNH ${x.cnh}, precisa ser ${pede}`);
      if(!x.cnhVal) aviso.push('validade da CNH não informada'); else if(x.cnhVal<fim) trava.push('CNH vence em '+fmtD(x.cnhVal)+', antes do fim da viagem');
      if(!p || p.perigoso){ if(!x.moppVal) aviso.push('MOPP não informado'); else if(x.moppVal<fim) trava.push('MOPP vence em '+fmtD(x.moppVal)+', antes do fim da viagem'); }
      if(!(x.tipos||[]).length) aviso.push('tipos que dirige não informados'); else if(t && !x.tipos.includes(t.id)) trava.push('não está habilitado para '+t.nome); }
    return { trava, aviso };
  }
  const viva = v => !v.can && !v.ent;
  // até quando a viagem ocupa: quem está na estrada continua ocupado até alguém registrar a entrega
  const ate = v => v.ent || (v.saiu && min(v.fim)<min(agora())+15 ? iso(min(agora())+15) : v.fim);
  /* conflito com outras viagens. conferir = olhar quem já está escolhido: só perde para quem já saiu ou começa antes, para as duas não caírem juntas */
  // a mesma placa pode estar em duas carretas do cadastro: vale a placa, não o par
  const mesma = (k,a,b)=> a===b || k==='imp' && !!a && !!b && a.split('+').some(q=> b.split('+').includes(q));
  function agenda(k, id, v, conferir){
    const o = []; if(!id) return o; const lim = dados().par.descanso, a = min(v.ini), z = min(ate(v));
    dados().via.forEach(w=>{ if(w.id===v.id || w.can || !mesma(k,w[k],id)) return; if(conferir && (v.saiu || !(w.saiu || w.ini<v.ini || w.ini===v.ini && +w.id.slice(1)<+(v.id||'v1e9').slice(1)))) return;
      const wa = min(w.ini), wz = min(ate(w)), cli = dem(w.dem).cli; if(wa<z && wz>a){ o.push(`na viagem do ${cli} até ${fmt(iso(wz))}`); return; }
      if(k==='mot'){ const vao = wz<=a ? a-wz : wa-z; if(vao<lim*60-.5) o.push(`só ${dur(vao/60)} de descanso ${wz<=a?'depois':'antes'} da viagem do ${cli} (mínimo ${dur(lim)})`); } }); return o;
  }
  /* volta vazia: o cavalo termina uma viagem num lugar e carrega a seguinte em outro. Só avisa, porque pode haver outra carga no meio.
     Quem já está escolhido olha a viagem anterior; a sugestão olha também a seguinte */
  const kmDe = (p,q)=>{ const x = dados().dem.find(d=> sem(d.org)===sem(p) && sem(d.dest)===sem(q) || sem(d.org)===sem(q) && sem(d.dest)===sem(p)); return x ? x.km : null; };
  function vazio(a, z, h){ const p = dem(a.dem).dest, q = dem(z.dem).org; if(sem(p)===sem(q)) return ''; const km = kmDe(p,q); if(!km) return h>72 ? '' : `a viagem anterior termina em ${p} e a seguinte carrega em ${q}: confira o tempo da volta`;
    const desc = a.mot && a.mot===z.mot, pede = estrada(km, dados().par)+(desc?dados().par.descanso:0); return h>=pede-1e-6 ? '' : `volta vazia de ${p} a ${q}, ${br(km)} km: precisa de ${dur(pede)}${desc?' com o descanso':''} e só há ${dur(h)}`; }
  function voltas(v, conferir){
    if(!v.cav || v.saiu) return []; const l = dados().via.filter(w=> w.id!==v.id && !w.can && w.cav===v.cav), o = []; let ant = null, dep = null;
    l.forEach(w=>{ if(ate(w)<=v.ini){ if(!ant || ate(w)>ate(ant)) ant = w; } else if(w.ini>=v.fim && (!dep || w.ini<dep.ini)) dep = w; });
    if(ant) o.push(vazio(ant, v, horas(ate(ant),v.ini))); if(dep && !conferir) o.push(vazio(v, dep, horas(v.fim,dep.ini))); return o.filter(Boolean);
  }
  function confere(k, id, v, conferir){ const r = regra(k,id,v), s = k==='imp' || v.saiu ? null : op.situ(k, id, v.ini, v.fim); return { trava:r.trava.concat(agenda(k,id,v,conferir), s?s.trava:[]), aviso:r.aviso.concat(k==='cav'?voltas(v,conferir):[], s?s.aviso:[]) }; }
  // onde a viagem está: a primeira peça que falta ou que não serve. Depois de sair ela não volta de coluna: o que não bate vira aviso
  function estado(v){
    const p = Object.fromEntries(['imp','cav','mot'].map(k=> [k, v[k] ? confere(k, v[k], v, true) : { trava:[], aviso:[] }])), aviso = ['imp','cav','mot'].flatMap(k=> p[k].aviso.map(t=> NOMEK[k]+': '+t));
    if(v.can) return { e:'can', p, aviso:[] }; if(v.ent) return { e:'ent', p, aviso:[] };
    if(v.saiu) return { e:'rua', p, aviso, tarde:min(agora())>min(v.fim) }; const d = dem(v.dem);
    if(d.lim && v.che>d.lim) aviso.push('chega '+fmt(v.che)+', depois do prazo do cliente ('+fmt(d.lim)+')');
    for(const k of ['imp','cav','mot']){ if(!v[k]) return { e:k, p, aviso, txt:'escolha '+(k==='imp'?'a ':'o ')+NOMEK[k] }; if(p[k].trava.length) return { e:k, p, aviso, ruim:true, txt:nomeDe(k,v[k])+': '+p[k].trava[0] }; }
    return { e:'pronto', p, aviso, tarde:min(agora())>min(v.sai) };
  }
  const daDem = id => dados().via.filter(v=> v.dem===id && !v.can), usado = (id, menos)=> daDem(id).reduce((t,v)=> v.id===menos ? t : t+v.qtd, 0), falta = (d, menos)=> Math.max(0, Math.round((d.qtd-usado(d.id,menos))*100)/100);
  // capacidade de referência: a maior carreta que leva o produto. É com ela que o pedido grande é dividido em viagens
  const capRef = d => Math.max(0, ...dados().par.tipos.filter(t=> t.un===d.un && t.produtos.includes(d.prod)).map(t=> t.cap||0)) || null, quantas = d => { const c = capRef(d), f = falta(d); return f ? c ? Math.ceil(f/c-1e-9) : 1 : 0; };
  const ensaio = (d, x)=> Object.assign({ id:null, dem:d.id, qtd:0, imp:null, cav:null, mot:null }, horarios(d.ini, d.km, dados().par), x);
  const qtdPara = (d, i, menos)=> Math.min(falta(d,menos), capDe(i)||capRef(d)||Infinity);
  // volume ajustado à mão não se perde ao trocar a carreta: só diminui se a nova levar menos
  const qtdV = (v, i)=>{ const q = qtdPara(dem(v.dem), i, v.id); return v.qm ? Math.min(v.qtd, q) : q; };
  // os conjuntos já formados, com o que serve primeiro. n = 0 serve, 1 não serve
  function conjuntos(d){
    return [...C('cav').values()].filter(c=> c.imp && c.mot && item('imp',c.imp) && item('mot',c.mot) && !c.fora).map(c=>{ const i = item('imp',c.imp), v = ensaio(d,{ imp:c.imp, cav:c.id, mot:c.mot, qtd:qtdPara(d,i) }), r = ['imp','cav','mot'].map(k=> confere(k, v[k], v));
      const trava = r.flatMap((q,j)=> q.trava.map(t=> ['carreta','cavalo','motorista'][j]+': '+t)), aviso = r.flatMap((q,j)=> q.aviso.map(t=> ['carreta','cavalo','motorista'][j]+': '+t)), cap = capDe(i); return { cav:c.id, imp:c.imp, mot:c.mot, cap, leva:v.qtd, sobra:cap ? cap-v.qtd : null, trava, aviso, longe:voltas(v).length>0, n:trava.length?1:0 }; })
      .sort((a,b)=> a.n-b.n || !a.cap-!b.cap || a.longe-b.longe || (op.ordem ? op.ordem(a.cav,d)-op.ordem(b.cav,d) : 0) || (a.sobra??1e9)-(b.sobra??1e9) || a.aviso.length-b.aviso.length || a.cav.localeCompare(b.cav));
  }
  // as opções de uma peça para a viagem. par = a que já anda junto com o que está escolhido
  function opcoes(k, v){
    const d = dem(v.dem), junto = x => k==='imp' ? !!v.cav && (item('cav',v.cav)||{}).imp===x.id : k==='cav' ? !!v.imp && x.imp===v.imp : !!v.cav && (item('cav',v.cav)||{}).mot===x.id;
    return [...C(k).values()].filter(x=> !x.fora).map(x=>{ const w = Object.assign({}, v, { [k]:x.id }); if(k==='imp') w.qtd = qtdV(v, x); const r = confere(k, x.id, w); return { x, id:x.id, nome:nomeDe(k,x.id), par:junto(x), trava:r.trava, aviso:r.aviso, leva:w.qtd, n:r.trava.length?1:0 }; })
      .sort((a,b)=> a.n-b.n || b.par-a.par || (k==='cav' && op.ordem ? op.ordem(a.id,d)-op.ordem(b.id,d) : 0) || a.aviso.length-b.aviso.length || a.nome.localeCompare(b.nome));
  }

  /* ---------- as operações: uma por clique ---------- */
  const anota = (v,q)=> v.log.push({ h:agora(), q }), txt = (t,q)=> String(t||'').trim().slice(0,120) || nega(q);
  const pv = id => { const v = via(id) || nega('Essa viagem não existe mais.'); if(!viva(v)) nega('Essa viagem já foi encerrada.'); return v; }, pd = id => dem(id) || nega('Essa demanda não existe mais.');
  const hora = (t,q)=> isNaN(min(t)) || t.length<16 ? nega(q||'Preencha a data e a hora.') : Math.abs(horas(agora(),t))>366*24 ? nega('Essa data está a mais de um ano de hoje.') : t.slice(0,16);
  // confere um pedido digitado ou importado, sem gravar
  function leDem(p){
    const pr = produtoPadrao(p.prod, dados().par.produtos) || nega(String(p.prod||'').trim() ? `O produto "${String(p.prod).trim()}" não está na lista dos Parâmetros.` : 'Escolha o produto.'), q = Math.round(+p.qtd*100)/100, km = +p.km, d = { cli:txt(p.cli,'Preencha o cliente.'), prod:pr, un:prod(pr).un };
    if(!(q>0 && q<=100000)) nega('Preencha o volume só com o número, maior que zero.'); if(q>5000 && ['m³','t'].includes(d.un)) nega(`O volume de ${br(q)} ${d.un} parece alto demais. Para decimais, use vírgula.`); d.qtd = q; d.org = txt(p.org,'Preencha o local de coleta.'); d.dest = txt(p.dest,'Preencha o local de entrega.'); if(sem(d.org)===sem(d.dest)) nega('A coleta e a entrega precisam ser em lugares diferentes.');
    if(!(km>0 && km<=6000)) nega('Preencha a distância, de 1 a 6.000 km.'); d.km = Math.round(km); if(p.ini===null) nega('Não entendi a data ou a hora da coleta.'); d.ini = hora(p.ini,'Preencha a data e a hora da coleta.'); d.lim = p.lim===null ? nega('Não entendi o prazo de entrega.') : p.lim ? hora(p.lim) : ''; if(d.lim && d.lim<=d.ini) nega('O prazo de entrega precisa ser depois da coleta.'); d.obs = String(p.obs||'').trim().slice(0,300); return d;
  }
  const igualDem = d => dados().dem.find(x=> !x.can && ['prod','qtd','ini'].every(k=> x[k]===d[k]) && ['cli','org','dest'].every(k=> sem(x[k])===sem(d[k])));
  const acharTipo = t => { const s = sem(t); if(!s) return ''; const x = dados().par.tipos.find(q=> sem(q.id)===s || sem(q.nome)===s); return x ? x.id : nega(`O tipo de carreta "${t}" não está nos Parâmetros.`); };
  const dataOk = (t,q)=> t===null || t && isNaN(min(t)) ? nega(q) : t ? t.slice(0,10) : '';
  // confere um cadastro digitado ou importado. id vem quando é edição. Campo que não veio (undefined) fica como está
  function leCad(k, p, id){
    const d = {}, tem = c => p[c]!==undefined; let ch = id;
    if(k==='imp'){ if(!id || tem('placas')){ const pl = (p.placas||[]).map(placa).filter(Boolean); if(!pl.length) nega('Preencha a placa da carreta.'); if(pl.some(x=> x.length<5||x.length>8)) nega('A placa precisa ter de 5 a 8 letras e números.'); if(new Set(pl).size<pl.length) nega('As duas placas são iguais.'); d.placas = id ? id.split('+') : pl;
        // o par invertido é a mesma carreta; uma placa só, ou com outro par, é engano
        if(!id){ const l = [...C('imp').values()].filter(i=> !i.sumiu), ig = l.find(i=> i.placas.length===pl.length && pl.every(q=> i.placas.includes(q))), rep = !ig && pl.map(q=> [q, l.find(i=> i.placas.includes(q))]).find(x=> x[1]); if(rep) nega(`A placa ${rep[0]} já está em outra carreta: ${rep[1].placas.join(' + ')}.`); ch = ig ? ig.id : pl.join('+'); if(ig) d.placas = ig.placas; } }
      if(tem('tipo')) d.tipo = acharTipo(p.tipo); if(tem('cap')){ const c = p.cap; if(c===null || c==='') d.cap = null; else if(+c>0 && +c<=1000) d.cap = +c; else nega('A capacidade precisa ser maior que zero.'); } }
    if(k==='cav'){ if(!id){ ch = placa(p.placa); if(ch.length<5||ch.length>8) nega('A placa precisa ter de 5 a 8 letras e números.'); }
      if(tem('tracao')){ const t = String(p.tracao||'').toLowerCase().replace(/\s/g,''); if(t && !TRACOES.includes(t)) nega(`Tração "${p.tracao}": use ${TRACOES.join(', ')}.`); d.tracao = t; }
      if(tem('imp')){ const pl = placa(p.imp), x = p.imp && (item('imp',p.imp) || [...C('imp').values()].find(i=> i.placas.includes(pl) || i.placas.join('')===pl)); if(p.imp && !x) nega(`A carreta "${p.imp}" não está no cadastro.`); d.imp = x ? x.id : ''; }
      if(tem('mot')){ const x = p.mot && item('mot', chaveM(p.mot)); if(p.mot && !x) nega(`O motorista "${p.mot}" não está no cadastro.`); d.mot = x ? x.id : ''; } }
    if(k==='mot'){ if(!id){ d.nome = txt(p.nome,'Preencha o nome do motorista.'); ch = chaveM(d.nome); if(ch.length<3) nega('Preencha o nome do motorista.'); }
      if(tem('cnh')){ const c = String(p.cnh||'').toUpperCase().replace(/[^A-Z]/g,''); if(c && !/^A?[BCDE]$/.test(c)) nega('A categoria da CNH precisa ser C, D ou E.'); d.cnh = c.slice(-1); }
      if(tem('cnhVal')) d.cnhVal = dataOk(p.cnhVal,'Não entendi a validade da CNH.'); if(tem('moppVal')) d.moppVal = dataOk(p.moppVal,'Não entendi a validade do MOPP.'); if(tem('tipos')) d.tipos = [...new Set((p.tipos||[]).map(acharTipo).filter(Boolean))]; }
    if(tem('fora')) d.fora = !!p.fora; return { id:ch, d };
  }
  // o que mudou não pode derrubar a própria viagem: recusa se aparecer uma trava que não havia
  const semPiora = (v, faz)=>{ const t = ()=> ['imp','cav','mot'].flatMap(k=> v[k] ? confere(k,v[k],v).trava.map(q=> nomeDe(k,v[k])+': '+q) : []), a = t().length ? new Set(t().map(q=> q.replace(/\d+/g,''))) : new Set(); faz(); const n = t().find(q=> !a.has(q.replace(/\d+/g,''))); if(n) nega(n+'. Nada foi mudado.'); };
  const poeH = (v,h)=> Object.assign(v, { ini:h.ini, sai:h.sai, che:h.che, fim:h.fim });
  const novaV = (d, x)=>{ const v = ensaio(d, x); v.id = 'v'+X.seq++; v.log = []; X.via.push(v); return v; };
  // guarda só o que é diferente da Torre: campo igual continua seguindo o que mudar lá
  const nada = x => x==null || x==='' || x===false || lista(x) && !x.length, mesmo = (a,b)=> nada(a) ? nada(b) : JSON.stringify(a)===JSON.stringify(b);
  function poeCad(k, id, d){
    const b = (op.base()[k]||[]).find(x=> x.id===id), ja = item(k,id), o = Object.assign({}, X.cad[k][id], d); delete o.t;
    if(b){ Object.keys(o).forEach(c=>{ if(mesmo(o[c],b[c])) delete o[c]; }); if(!Object.keys(o).length){ delete X.cad[k][id]; return; } o.t = 1; }
    else if(ja && ja.sumiu){ if(k==='imp') o.placas = ja.placas; if(k==='mot') o.nome = ja.nome; }      // salvar mantém o registro só aqui
    X.cad[k][id] = o;
  }
  const OPS = {
    demanda(p){ const d = leDem(p); if(!p.id){ if(min(d.ini)<min(agora())) nega('A coleta precisa ser daqui para a frente.'); const n = Object.assign({ id:'d'+X.seq++, log:[] }, d); anota(n,'Demanda recebida'); X.dem.push(n); return n.id; }
      const o = pd(p.id), vs = daDem(o.id), rua = vs.some(v=> v.saiu), mudou = ['org','dest','km','ini'].some(k=> d[k]!==o[k]); if(vs.length && d.prod!==o.prod) nega('Já há viagem montada: para trocar o produto, tire as viagens antes.'); if(d.ini!==o.ini && min(d.ini)<min(agora())) nega('A coleta precisa ser daqui para a frente.');
      if(rua && mudou) nega('Uma viagem desta demanda já saiu: a rota e a data não mudam mais.'); if(d.qtd<usado(o.id)) nega(`Já há ${br(usado(o.id))} ${o.un} em viagens: o volume não pode ficar menor.`);
      const km = d.km!==o.km || d.ini!==o.ini; Object.assign(o, d); delete o.ex; anota(o,'Demanda editada'); if(km) vs.forEach(v=>{ delete v.mao; poeH(v, horarios(o.ini, o.km, X.par)); anota(v,'Horários recalculados: a demanda mudou'); }); return o.id; },
    // conferido = a pessoa já viu na tela o que se repete
    demandas(p){ let n = 0; p.itens.forEach(q=>{ const d = leDem(q); if(!p.conferido && igualDem(d)) return; if(min(d.ini)<min(agora())) nega('A coleta precisa ser daqui para a frente.'); const o = Object.assign({ id:'d'+X.seq++, log:[] }, d); anota(o,'Demanda importada de planilha'); X.dem.push(o); n++; }); return n; },
    cancdem(p){ const d = pd(p.id); if(daDem(d.id).some(v=> v.saiu)) nega('Uma viagem desta demanda já saiu.'); const q = txt(p.motivo,'Escolha o motivo.'); daDem(d.id).forEach(v=>{ v.can = agora(); anota(v,'Demanda cancelada'); }); d.can = agora(); anota(d,'Cancelada: '+q); },
    volta(p){ const d = pd(p.id); if(!d.can) nega('A demanda já está aberta.'); delete d.can; anota(d,'Reaberta'); },
    exemplos(){ const t = new Set(X.dem.filter(d=> d.ex && !X.via.some(v=> v.dem===d.id && viva(v) && v.saiu)).map(d=> d.id)); X.dem = X.dem.filter(d=> !t.has(d.id)); X.via = X.via.filter(v=> !t.has(v.dem)); },
    // usa conjuntos prontos: uma viagem para cada um, até cobrir o pedido
    montar(p){ const d = pd(p.dem); if(d.can) nega('A demanda foi cancelada.'); if(!(p.conj||[]).length) nega('Escolha pelo menos um conjunto.');
      return p.conj.map(c=>{ const f = falta(d); if(!f) nega('A demanda já está coberta: escolha menos conjuntos.'); const v = ensaio(d,{ imp:c.imp, cav:c.cav, mot:c.mot, qtd:qtdPara(d, item('imp',c.imp)) }); ['imp','cav','mot'].forEach(k=>{ const r = confere(k, v[k], v); if(r.trava.length) nega(nomeDe(k,v[k])+' não serve: '+r.trava[0]+'.'); });
        const n = novaV(d, { imp:v.imp, cav:v.cav, mot:v.mot, qtd:v.qtd }); anota(n, `Conjunto pronto: ${nomeDe('cav',v.cav)} com ${nomeDe('imp',v.imp)} e ${nomeDe('mot',v.mot)}`); return n.id; }); },
    peca0(p){ const d = pd(p.dem); if(d.can) nega('A demanda foi cancelada.'); if(!falta(d)) nega('A demanda já está coberta.'); const v = novaV(d, { qtd:qtdPara(d,null) }); anota(v,'Viagem aberta para montar peça por peça'); return v.id; },
    peca(p){ const v = pv(p.id), k = p.k; if(v.saiu) nega('A viagem já saiu.'); if(!NOMEK[k]) nega('Peça desconhecida.'); const era = nomeDe(k,v[k]);
      if(!p.val){ if(!v[k]) nega('Não há nada para tirar.'); v[k] = null; anota(v,'Tirado: '+NOMEK[k]+' '+era); return v.id; }
      const w = Object.assign({}, v, { [k]:p.val }); if(k==='imp') w.qtd = qtdV(v, item('imp',p.val)); const r = confere(k, p.val, w); if(r.trava.length) nega(nomeDe(k,p.val)+' não serve: '+r.trava[0]+'.');
      v[k] = p.val; v.qtd = w.qtd; anota(v, `${NOMEK[k][0].toUpperCase()+NOMEK[k].slice(1)}: ${nomeDe(k,p.val)}${era&&era!==nomeDe(k,p.val)?' (antes: '+era+')':''}`); return v.id; },
    volume(p){ const v = pv(p.id), d = dem(v.dem), q = Math.round(+p.qtd*100)/100, cap = capDe(item('imp',v.imp)); if(v.saiu) nega('A viagem já saiu.'); if(!(q>0)) nega('Preencha o volume.'); if(q>falta(d,v.id)) nega(`O pedido só tem ${br(falta(d,v.id))} ${d.un} para esta viagem.`); if(cap && q>cap) nega(`A carreta leva ${br(cap)} ${d.un}.`); if(q!==v.qtd){ v.qtd = q; v.qm = true; anota(v,`Volume ajustado para ${br(q)} ${d.un}`); } },
    horario(p){ const v = pv(p.id), h = Object.fromEntries(['ini','sai','che','fim'].map(k=> [k, v.saiu && (k==='ini'||k==='sai') ? v[k] : hora(p[k])])); if(!(h.ini<=h.sai && h.sai<h.che && h.che<=h.fim)) nega('Os horários precisam estar em ordem: carga, saída, chegada e fim da descarga.'); if(!v.saiu && h.ini!==v.ini && min(h.ini)<min(agora())) nega('O começo da carga precisa ser daqui para a frente.');
      if(['ini','sai','che','fim'].every(k=> h[k]===v[k])) return; semPiora(v, ()=> poeH(v,h)); v.mao = true; anota(v,`Horários ajustados: sai ${fmt(v.sai)}, chega ${fmt(v.che)}`); },
    recalcular(p){ const v = pv(p.id), d = dem(v.dem); if(v.saiu) nega('A viagem já saiu.'); semPiora(v, ()=> poeH(v, horarios(d.ini, d.km, X.par))); delete v.mao; anota(v,'Horários recalculados'); },
    // Saiu: o fato entra com a hora real e a chegada anda junto. Fora da regra não sai
    saida(p){ const v = pv(p.id), h = hora(p.h), e = estado(v); if(v.saiu) nega('A saída já foi registrada.'); if(e.e!=='pronto') nega('Ainda não está pronta: '+(e.txt||'')+'.'); if(min(h)>min(agora())+1) nega('A saída não pode ser no futuro.'); if(horas(h,v.sai)>48) nega('A saída não pode ser mais de 48h antes do programado.');
      const antes = { ini:v.ini, sai:v.sai, che:v.che, fim:v.fim }, dif = horas(v.sai,h), w = Object.assign({}, v, { sai:h, ini:h<v.ini?h:v.ini, che:mais(v.che,dif), fim:mais(v.fim,dif) }); for(const k of ['imp','cav','mot']){ const r = confere(k, v[k], w, true); if(r.trava.length) nega(nomeDe(k,v[k])+': '+r.trava[0]+'.'); }
      poeH(v,w); v.saiu = h; v.antes = antes; anota(v,'Saiu às '+fmt(h)+(e.aviso.length?'. Sem conferir: '+e.aviso.join('; '):'')); },
    entrega(p){ const v = pv(p.id), h = hora(p.h); if(!v.saiu) nega('Registre a saída antes.'); if(min(h)>min(agora())+1) nega('A entrega não pode ser no futuro.'); if(h<=v.saiu) nega('A entrega precisa ser depois da saída.'); v.ent = h; anota(v,'Entregue às '+fmt(h)); },
    // desfaz o último fato: a entrega, ou a saída
    desfato(p){ const v = via(p.id) || nega('Essa viagem não existe mais.'); if(v.can) nega('Essa viagem foi tirada.');
      if(v.ent){ const o = X.via.find(w=> w!==v && !w.can && w.saiu && ['imp','cav','mot'].some(k=> mesma(k,w[k],v[k])) && ate(w)>v.ent); if(o) nega(`Não dá para reabrir: uma peça já saiu na viagem do ${dem(o.dem).cli}.`); delete v.ent; anota(v,'Entrega desfeita'); } else if(v.saiu){ poeH(v, v.antes||v); delete v.antes; delete v.saiu; anota(v,'Saída desfeita'); } else nega('Não há nada para desfazer.'); },
    tirar(p){ const v = pv(p.id), q = v.saiu ? txt(p.motivo,'Escolha o motivo.') : String(p.motivo||'').trim(); v.can = agora(); anota(v, v.saiu ? 'Cancelada na estrada: '+q : 'Viagem tirada: o volume voltou para a demanda'); },
    cadastro(p){ const { id, d } = leCad(p.k, p.d, p.id); const ja = item(p.k,id); if(!p.id && ja && !ja.sumiu) nega('Já está no cadastro: '+nomeDe(p.k,id)+'.'); if(p.id && !item(p.k,p.id)) nega('Não está mais no cadastro.'); poeCad(p.k, id, d); return id; },
    cadastros(p){ p.itens.forEach(q=>{ limpa(); const { id, d } = leCad(p.k, q), ja = item(p.k,id); Object.keys(d).forEach(c=>{ if(d[c]==='' || d[c]==null || lista(d[c])&&!d[c].length) delete d[c]; }); if(ja && p.k==='mot') delete d.nome;      // célula vazia não apaga o que já se sabe
        poeCad(p.k, id, d); }); return p.itens.length; },
    // cadastro da Torre não se apaga aqui: volta a ser o que está na Torre. O que foi criado aqui sai, se ninguém usa
    descadastro(p){ const x = item(p.k,p.id) || nega('Não está mais no cadastro.'); if(!x.torre){ if(X.via.some(v=> v[p.k]===p.id)) nega('Já foi usado em viagem: marque como fora de uso.'); const c = p.k!=='cav' && [...C('cav').values()].find(q=> q[p.k]===p.id); if(c) nega('Está no conjunto do cavalo '+c.id+': troque lá antes.'); } delete X.cad[p.k][p.id]; },
    tipo(p){ const nome = txt(p.nome,'Preencha o nome do tipo.'), cap = +p.cap, o = p.id && tipo(p.id); if(p.id && !o) nega('Esse tipo não existe mais.'); if(X.par.tipos.some(t=> t!==o && (sem(t.nome)===sem(nome) || sem(t.id)===sem(nome)))) nega('Já existe um tipo com esse nome.'); if(!UNIDADES.includes(p.un)) nega('Escolha a unidade.'); if(!(cap>0 && cap<=1000)) nega('Preencha a capacidade, de 1 a 1.000.'); if(!CNHS.includes(p.cnh)) nega('Escolha a categoria da CNH.');
      const pr = (p.produtos||[]).filter(prod); if(!pr.length) nega('Marque pelo menos um produto.'); if(pr.some(n=> prod(n).un!==p.un)) nega('Um dos produtos marcados é medido em outra unidade.'); const d = { nome, un:p.un, cap, tracao:(p.tracao||[]).filter(t=> TRACOES.includes(t)), cnh:p.cnh, produtos:pr }; if(o) Object.assign(o,d); else { let id = p.cod ? String(p.cod).trim() : 'T'+X.seq++; X.par.tipos.push(Object.assign({ id }, d)); } },
    tiratipo(p){ const t = tipo(p.id) || nega('Esse tipo não existe mais.'); if([...C('imp').values()].some(i=> i.tipo===t.id)) nega('Há carretas desse tipo no cadastro.'); X.par.tipos = X.par.tipos.filter(q=> q!==t); Object.values(X.cad.mot).forEach(m=>{ if(m.tipos) m.tipos = m.tipos.filter(q=> q!==t.id); }); },
    produto(p){ const nome = txt(p.nome,'Preencha o nome do produto.'); if(!UNIDADES.includes(p.un)) nega('Escolha a unidade.'); if(X.par.produtos.some(q=> sem(q.nome)===sem(nome))) nega('Esse produto já está na lista.'); X.par.produtos.push({ nome, un:p.un, perigoso:!!p.perigoso }); },
    tiraproduto(p){ if(X.dem.some(d=> d.prod===p.nome)) nega('Há demanda com esse produto.'); if(X.par.tipos.some(t=> t.produtos.length===1 && t.produtos[0]===p.nome)) nega('É o único produto de um tipo de carreta: ajuste o tipo antes.'); X.par.produtos = X.par.produtos.filter(q=> q.nome!==p.nome); X.par.tipos.forEach(t=> t.produtos = t.produtos.filter(n=> n!==p.nome)); },
    tempo(p){ const L = { vel:[10,110,'A velocidade média'], carga:[0,48,'O tempo de carga'], descarga:[0,48,'O tempo de descarga'], cont:[1,5.5,'A direção sem parar'], parada:[0.25,5,'A parada'], dirDia:[1,12,'A direção por dia'], descanso:[11,48,'O descanso'] }[p.k] || nega('Parâmetro desconhecido.'), n = +p.val; if(p.val==='' || !(n>=L[0] && n<=L[1])) nega(`${L[2]} precisa ficar entre ${br(L[0])} e ${br(L[1])}.`); X.par[p.k] = n; }
  };
  /* visto = versão que a pessoa estava vendo. Se outra aba gravou no meio, recusa em vez de passar por cima */
  function fazer(o, p, visto){
    const antes = dados(), base = JSON.parse(JSON.stringify(le()||antes)); if(visto!=null && base.rev!==visto){ X = base; limpa(); const e = new Error('Isto mudou em outra aba. Atualizei a tela: confira e clique de novo.'); e.mudou = true; throw e; }
    const t = JSON.stringify(base), eram = {}; X = base; limpa(); X.via.forEach(v=>{ eram[v.id] = estado(v).e; });
    try{ const r = OPS[o](p||{}); limpa(); delete X.aviso; X.rev++; guarda(X); ult = { rev:X.rev, t, caiu:X.via.filter(v=> eram[v.id]==='pronto' && v.id!==(p||{}).id && ['imp','cav','mot'].includes(estado(v).e)).map(v=> dem(v.dem).cli+': '+estado(v).txt) }; return r; }
    catch(e){ X = le()||antes; limpa(); throw e; }
  }
  function desfazer(){ const h = le(); if(!ult || !h || h.rev!==ult.rev) nega('Já houve outra mudança depois. Corrija pela viagem.'); const n = JSON.parse(ult.t); n.rev = h.rev+1; n.seq = h.seq; guarda(n); ult = null; limpa(); }
  // confere as linhas de uma planilha sem gravar: o que entra, o que já existe e o que tem erro
  // ja = já está no sistema; rep = linha igual a outra do mesmo arquivo (pode ser outra viagem: quem importa decide)
  function ensaia(k, itens){ const vistos = new Set(), pls = new Map(); return itens.map(({linha,d})=>{ try{ if(k==='dem'){ const q = leDem(d), c = JSON.stringify([sem(q.cli),q.prod,q.qtd,sem(q.org),sem(q.dest),q.ini]); const v = vistos.has(c); vistos.add(c); if(!v && igualDem(q)) return { linha, d:q, ja:true }; if(min(q.ini)<min(agora())) nega('A data da coleta já passou.'); return v ? { linha, d:q, rep:true } : { linha, d:q }; } const q = leCad(k,d); if(k==='imp' && !item(k,q.id)) q.d.placas.forEach(x=>{ if(pls.has(x)) nega(`A placa ${x} se repete na linha ${pls.get(x)}.`); }); if(k==='imp') q.d.placas.forEach(x=> pls.set(x,linha)); return { linha, d, id:q.id, muda:!!item(k,q.id) }; }catch(e){ return { linha, d, erro:e.message }; } }); }
  return { dados, agora, dem, via, cad:C, item, nomeDe, tipo, tipoDe, capDe, regra, confere, estado, daDem, usado, falta, capRef, quantas, conjuntos, opcoes, ensaio, ate, viva, fazer, desfazer, ensaia, ultimo:()=> ult, reler(){ X = null; limpa(); return dados(); }, esquece:limpa };
}
const API = { criar, produtoPadrao, estrada, horarios, planilha, csv, data, numero, min, iso, mais, horas, fmt, fmtD, dur, br, placa, chaveM, sem, PADRAO, ETAPAS, NOMEK, UNIDADES, CNHS, TRACOES, MODELO };
if(typeof module!=='undefined' && module.exports) module.exports = API; else window.FR_programacao = API;
})();
