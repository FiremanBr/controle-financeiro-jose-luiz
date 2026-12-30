/* Leitura do PDF da fatura: devolve cartão, mês do vencimento e compras parceladas.
   Tudo acontece no próprio aparelho; o PDF e a senha não são enviados nem guardados. */
const FAT_MES={jan:1,fev:2,mar:3,abr:4,mai:5,jun:6,jul:7,ago:8,set:9,out:10,nov:11,dez:12};
const FAT_MESES='jan(?:eiro)?|fev(?:ereiro)?|mar(?:[çc]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?';
const fatPlain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
async function fatLines(file,password){
 const base=new URL('.',location.href),lib=await import(new URL('pdf.min.js',base).href);
 lib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.js',base).href;
 const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),password:password||undefined,isEvalSupported:false});
 try{
  const doc=await task.promise,lines=[];
  for(let p=1;p<=doc.numPages;p++){
   const page=await doc.getPage(p),content=await page.getTextContent(),rows=[];
   content.items.filter(i=>i.str&&i.str.trim()).forEach(i=>{
    const x=i.transform[4],y=i.transform[5],h=Math.abs(i.transform[3])||i.height||8;
    let row=rows.find(r=>Math.abs(r.y-y)<=Math.min(3,h*.35));if(!row)rows.push(row={y,cells:[]});row.cells.push({x,w:i.width,h,s:i.str});
   });
   rows.sort((a,b)=>b.y-a.y).forEach(r=>{let text='',end=null;r.cells.sort((a,b)=>a.x-b.x).forEach(c=>{text+=(end!=null&&c.x-end>c.h*.15?' ':'')+c.s;end=c.x+c.w});lines.push(text.replace(/\s+/g,' ').trim())});
  }
  return lines;
 }finally{task.destroy()}
}
function fatCard(text){
 const t=fatPlain(text),count=re=>(t.match(re)||[]).length;
 const score=[['SICREDI - 03',count(/sicredi/g)],['Inter - 07',count(/banco inter\b|bancointer|\binter\.co|cartao inter\b/g)],['Nubank',count(/nubank|nu pagamentos/g)],['Amazon (Bradesco) - 05',count(/bradescard|bradesco/g)],['BTG Pactual',count(/btg ?pactual|banco btg/g)],['Mercado Pago',count(/mercado ?pago instituicao|cartao (?:de credito )?mercado ?pago|mercadopago\.com/g)]].sort((a,b)=>b[1]-a[1]);
 return score[0][1]?score[0][0]:'';
}
function fatMonth(lines){
 const num=/(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/,word=new RegExp(`(\\d{1,2})\\s*(?:de\\s+|/)?(${FAT_MESES})\\b\\.?\\s*(?:de\\s+|/)?(\\d{4})`,'i');
 const read=s=>{let m=s.match(num),mo;if(m)mo=+m[2];else if(m=s.match(word))mo=FAT_MES[fatPlain(m[2]).slice(0,3)];return m&&mo>=1&&mo<=12?`${m[3].length===2?'20'+m[3]:m[3]}-${String(mo).padStart(2,'0')}`:''};
 for(let i=0;i<lines.length;i++){const at=fatPlain(lines[i]).search(/vencimento|vence em|vence dia/);if(at<0||/proxim/.test(fatPlain(lines[i])))continue;const found=read(lines[i].slice(at))||read(lines[i])||read(lines[i+1]||'')||read(lines[i+2]||'');if(found)return found}
 return '';
}
const FAT_NOT=/vencimento|fechamento|melhor dia|saldo|limite|encargos|juros|\biof\b|\bcet\b|total|minimo|emissao|postagem|proxima fatura|periodo|rotativo|autentica/;
function fatName(s){
 s=s.replace(/[•*·]{2,}\s*\d{0,4}/g,' ').replace(/\b\d{2}:\d{2}(?::\d{2})?\b/g,' ').replace(/\b(?:parcela|parc(?!\s+\p{L}))\b\.?/giu,' ').replace(/R\$/g,' ').replace(/\*/g,' ').replace(/[(\[]\s*[)\]]?\s*$/,'').replace(/\s+/g,' ').replace(/^[\s\-–—.,:;|)]+|[\s\-–—.,:;|(]+$/g,'');
 s=s.replace(/^(?:porto alegre|s[ãa]o paulo|canoas|viam[ãa]o|alvorada|gravata[íi]|cachoeirinha|novo hamburgo|s[ãa]o leopoldo|osasco|barueri|rio de janeiro|curitiba|florian[óo]polis|bras[íi]lia|belo horizonte)\s+(?=.*\p{L}{3})/iu,'');
 return s.toLowerCase().replace(/(^|[\s.\-\/])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()).slice(0,60);
}
// Lê um trecho que termina em um valor. Parcela pode vir como "2/10", "(02/10)", "Parcela 2 de 10". Data no começo não é parcela.
function fatSegment(seg){
 seg=seg.replace(/\b\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2})\b/g,' \u0001 ').replace(new RegExp(`(?<!\\d)\\d{1,2}\\s*(?:de\\s+|/|-)?\\s*(?:${FAT_MESES})\\b\\.?(?:\\s*(?:de\\s+|/)?\\s*20\\d{2}\\b)?`,'gi'),' \u0001 ');
 const dated=seg.includes('\u0001');if(dated&&/\p{L}/u.test(seg.slice(seg.lastIndexOf('\u0001'))))seg=seg.slice(seg.lastIndexOf('\u0001')+1);seg=seg.replace(/\u0001/g,' ');
 const valid=m=>+m[1]>=1&&+m[2]>=2&&+m[1]<=+m[2]&&+m[2]<=99;
 let m=[...seg.matchAll(/parc(?:ela)?s?\.?\s*:?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})(?!\d)/gi)].filter(valid).pop(),labeled=!!m,start=0;
 const pairs=[...seg.matchAll(/(?<![\d\/,.])(\d{1,2})\s*(?:\/|\bde\b)\s*(\d{1,2})(?![\d\/,])/gi)];
 if(!m){
  m=pairs[pairs.length-1];if(!m||!valid(m))return null;
  const before=seg.slice(0,m.index);if(!dated&&pairs.length<2&&!/\p{L}{2}/u.test(before))return null;
 }
 const prior=pairs.filter(p=>p.index+p[0].length<=m.index).pop();if(prior)start=prior.index+prior[0].length;
 const before=seg.slice(start,m.index),after=seg.slice(m.index+m[0].length),name=fatName(/\p{L}{2}/u.test(before)?before:after);
 if(!name||!labeled&&FAT_NOT.test(fatPlain(before)))return null;
 return {name,current:+m[1],total:+m[2]};
}
function fatParse(lines){
 const MONEY=/([+\-−]?)(\s*)(?:R\$)?\s*([\-−]?)(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(?!\d)\s*([\-−](?=\s|$))?/g,items=[];let future=false;
 lines.forEach((line,i)=>{
  if(/^\W*(compras parceladas\s*[-–]?\s*)?(proximas? faturas?|lancamentos futuros)/.test(fatPlain(line)))future=true;
  // No Nubank o resumo "Próximas faturas" vem antes das compras desta fatura.
  else if(/^transacoes de \d/.test(fatPlain(line)))future=false;
  let monies=[...line.matchAll(MONEY)];
  if(!monies.length){const next=lines[i+1]||'';if(!fatSegment(line)||fatSegment(next)||/^\d{1,2}[\/ ]/.test(next))return;const m=[...next.matchAll(MONEY)];if(!m.length)return;line+=' '+next;monies=[...line.matchAll(MONEY)]}
  let from=0,found=false;
  const add=(seg,m)=>{const x=fatSegment(seg);if(!x)return;const amount=+(m[4].replace(/\./g,'')+'.'+m[5]);if(!(amount>0))return;found=true;
   const credit=m[1]==='+'||!!m[3]||!!m[6]||!!m[1]&&!m[2]&&!/[-−]\s/.test(m[0]);
   items.push({...x,amount,future,on:!credit&&!/estorno|cancelad|pagamento/.test(fatPlain(x.name))})};
  monies.forEach(m=>{add(line.slice(from,m.index),m);from=m.index+m[0].length});
  if(!found&&monies.length===1)add(line.replace(monies[0][0],' '),monies[0]);
 });
 // O quadro "próximas faturas" repete a mesma compra com a parcela seguinte: fica só a desta fatura.
 return items.filter(x=>!(x.future&&items.some(y=>!y.future&&y.total===x.total&&Math.abs(y.amount-x.amount)<.011&&x.current>y.current)));
}
// O Inter mostra quanto cada compra vai custar na fatura seguinte (centavos podem mudar). Só vale se a soma bater com o total impresso.
function fatNext(lines,items){
 const from=lines.findIndex(l=>/^proxima fatura/.test(fatPlain(l))),to=lines.findIndex((l,i)=>i>from&&/saldo total de compras parceladas/.test(fatPlain(l)));if(from<0||to<0)return;
 const val=s=>{const m=s.match(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})/);return m?+(m[1].replace(/\./g,'')+'.'+m[2]):NaN};
 const next=lines.slice(from,to).join(' ').split(/\(Parcela\b/i).slice(1).map(val),total=val(lines[to]);
 if(!next.length||!(Math.abs(next.reduce((a,b)=>a+b,0)-total)<.011))return;
 [.011,.02].forEach((tol,i)=>items.forEach(x=>{if(x.next||x.future||x.current>=x.total)return;const at=next.findIndex(v=>Math.abs(v-x.amount)<=(i?x.amount*tol:tol));if(at>=0)x.next=next.splice(at,1)[0]}));
}
async function lerFatura(file,password){const lines=await fatLines(file,password),card=fatCard(lines.join('\n')),items=fatParse(lines);fatNext(lines,items);if(card==='SICREDI - 03')items.forEach(x=>{x.name=sicrediName(x.name)});return {card,month:fatMonth(lines),items,empty:lines.join('').length<40}}
