/**
 * Shared, dependency-free NLP engine. Training uses only groups labeled train.
 * Browser and Node benchmark import this exact module.
 * Outputs are suggestions for review, never final grades.
 */
const STOP=new Set('a an the of and or to in for on with is are was were be been being as by at from it its this that these those can could may might would should will then than into also does do did has have had their they them you your our we he she his her if when which who what only'.split(' '));
const NEG=new Set('not no never neither cannot without false incorrect wrong impossible nothing none'.split(' '));
export function tokenize(text, {content=false}={}) {
  let tokens=String(text??'').normalize('NFKC').toLowerCase()
    .replace(/[’']/g,"'").replace(/\bcan't\b/g,'cannot').replace(/\bwon't\b/g,'will not')
    .replace(/n't\b/g,' not').match(/[\p{L}\p{N}]+/gu)??[];
  if (content) tokens=tokens.filter(t=>!STOP.has(t)&&!NEG.has(t));
  return tokens.map(t=>t.length>5&&t.endsWith('ies')?t.slice(0,-3)+'y':
    t.length>4&&t.endsWith('s')&&!t.endsWith('ss')&&!t.endsWith('us')?t.slice(0,-1):t);
}
export function fitIDF(texts) {
  const counts=new Map();
  for (const text of texts) for (const t of new Set(tokenize(text,{content:true}))) counts.set(t,(counts.get(t)??0)+1);
  return Object.fromEntries([...counts.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([t,n])=>[t,Number((1+Math.log((texts.length+1)/(n+1))).toFixed(10))]));
}
const weight=(token,idf)=>Object.hasOwn(idf,token)?idf[token]:1;
const unique=t=>new Set(t);
const total=(set,idf)=>Array.from(set).reduce((s,t)=>s+weight(t,idf),0);
function overlap(a,b,idf) {
  const hits=[...b].filter(t=>a.has(t)), shared=total(hits,idf);
  const wa=total(a,idf),wb=total(b,idf);
  return {coverage:wb?shared/wb:0,cosine:wa&&wb?shared/Math.sqrt(wa*wb):0,jaccard:(wa+wb-shared)?shared/(wa+wb-shared):0,hits};
}
function hasPhrase(hay,needle) {
  if (!needle.length) return false;
  return hay.some((_,i)=>needle.every((t,j)=>hay[i+j]===t));
}
export function criterionFeatures(answer,criterion,idf={}) {
  const tokens=tokenize(answer,{content:true}), a=unique(tokens), all=tokenize(answer);
  const variants=[criterion.label,...(criterion.aliases??[])];
  const terms=new Set(variants.flatMap(v=>tokenize(v,{content:true})));
  const rows=variants.map(v=>{
    const toks=tokenize(v,{content:true});
    return {...overlap(a,unique(toks),idf), phrase:hasPhrase(tokens,toks), text:v};
  });
  const strongest=rows.reduce((best,r)=>r.coverage+r.cosine>best.coverage+best.cosine?r:best,rows[0]);
  const max=f=>Math.max(0,...rows.map(r=>r[f]));
  const negated=all.some((t,i)=>NEG.has(t)&&all.slice(Math.max(0,i-2),i+8).some(x=>terms.has(x)));
  const allNegation=all.some(t=>NEG.has(t));
  const matched=[...terms].filter(t=>a.has(t));
  const vector=[max('coverage'),max('cosine'),max('jaccard'),rows.some(r=>r.phrase)?1:0,
    terms.size?matched.length/terms.size:0,negated?1:0,Math.min(tokens.length/35,1)];
  return {vector,matched,variant:strongest?.text??criterion.label,negated,allNegation};
}
export const FEATURE_NAMES=['best reference coverage','weighted token cosine','weighted Jaccard','contiguous content phrase','rubric vocabulary coverage','local negation cue','normalized answer length'];
export function sigmoid(z) {return 1/(1+Math.exp(-Math.max(-40,Math.min(40,z))));}
export function probability(vector,model) {
  const standardized=vector.map((x,i)=>(x-model.mean[i])/model.scale[i]);
  const contributions=standardized.map((x,i)=>x*model.weights[i]);
  return {p:sigmoid(model.bias+contributions.reduce((s,x)=>s+x,0)),contributions};
}
export function trainLogistic(samples,{epochs=1400,rate=0.13,l2=0.025}={}) {
  if (!samples.length) throw new Error('No training samples');
  const n=samples[0].x.length,N=samples.length;
  const mean=Array.from({length:n},(_,j)=>samples.reduce((s,r)=>s+r.x[j],0)/N);
  const scale=mean.map((m,j)=>Math.max(1e-8,Math.sqrt(samples.reduce((s,r)=>s+(r.x[j]-m)**2,0)/N)));
  const xs=samples.map(r=>({x:r.x.map((x,i)=>(x-mean[i])/scale[i]),y:r.y}));
  const weights=Array(n).fill(0);let bias=0;
  for(let epoch=0;epoch<epochs;epoch++) {
    const grad=Array(n).fill(0);let gb=0;
    for(const r of xs){
      const p=sigmoid(bias+r.x.reduce((s,x,i)=>s+x*weights[i],0));
      const err=p-r.y; gb+=err; for(let j=0;j<n;j++)grad[j]+=err*r.x[j];
    }
    const step=rate/Math.sqrt(1+epoch/300);
    for(let j=0;j<n;j++) weights[j]-=step*(grad[j]/N+l2*weights[j]);
    bias-=step*gb/N;
  }
  const rounded=x=>Number(x.toFixed(10));
  return {mean:mean.map(rounded),scale:scale.map(rounded),weights:weights.map(rounded),bias:rounded(bias),hyperparameters:{epochs,rate,l2}};
}
/** Split source into displayable chunks. IDs refer only to the supplied text. */
export function chunkSource(source) {
  const paras=String(source??'').trim().split(/\n\s*\n|\n+/).filter(p=>p.trim());
  const out=[];
  for(const p of paras) {
    // Keep punctuation runs and original inter-sentence whitespace in each
    // retrieved passage; it must be a contiguous quotation of the input.
    const sentences=p.trim().match(/[^.!?]+[.!?]*|[.!?]+/g)??[p];
    let current='';
    for(const sentence of sentences) {
      if(!sentence.trim())continue;
      if(current.length+sentence.length>360&&current){out.push(current.trim());current='';}
      if(sentence.trim().length>500){
        if(current){out.push(current.trim());current='';}
        const words=sentence.match(/\s*\S+/g)??[];let seg='';
        for(const w of words){if(seg.length+w.length>360&&seg){out.push(seg.trim());seg='';}seg+=w;}
        if(seg)out.push(seg.trim());
      }
      else current+=sentence;
    }
    if(current.trim())out.push(current.trim());
  }
  return out.map((text,i)=>({id:'P'+(i+1),text,tokens:tokenize(text,{content:true})})).filter(p=>p.tokens.length);
}
export function retrieve(source,query,{limit=3}={}) {
  const chunks=chunkSource(source), q=[...new Set(tokenize(query,{content:true}))], N=chunks.length;
  if(!N||!q.length)return [];
  const avg=chunks.reduce((s,c)=>s+c.tokens.length,0)/N;
  const df=new Map(q.map(t=>[t,chunks.filter(c=>c.tokens.includes(t)).length]));
  const scored=chunks.map(c=>{
    let score=0,matched=[];
    for(const t of q){let f=c.tokens.filter(x=>x===t).length;if(!f)continue;matched.push(t);
      const idf=Math.log(1+(N-df.get(t)+0.5)/(df.get(t)+0.5));
      score+=idf*f*2.2/(f+1.2*(0.25+0.75*c.tokens.length/avg));}
    return {id:c.id,text:c.text,score,matched};
  });
  return scored.filter(c=>c.score>0).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,limit);
}
export function validateDistinctCriteria(criteria){
 const keys=criteria.map(c=>c.label.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US'));
 if(new Set(keys).size!==keys.length)throw Error('Rubric criteria must have distinct labels; duplicate points cannot be awarded.');
}
export function assess({answer,criteria,source='',model}) {
  if(!model?.weights||!Array.isArray(criteria)||!criteria.length||criteria.length>8)throw new Error('Provide 1–8 criteria and a fitted model.');
  validateDistinctCriteria(criteria);
  const empty=!String(answer??'').trim(), normalized=String(answer??'').trim();
  const rows=criteria.map((criterion,i)=>{
    const f=criterionFeatures(normalized,criterion,model.idf??{}), {p,contributions}=probability(f.vector,model);
    const evidence=retrieve(source,[criterion.label,...(criterion.aliases??[])].join(' '),{limit:2});
    const suggestion=!empty&&p>=0.5?1:0;
    const reasons=[];
    if(!empty&&p>0.30&&p<0.70)reasons.push('Model score is close to the decision boundary.');
    if(!empty&&f.allNegation)reasons.push('Negation or contrast may change the meaning; the model cannot verify it.');
    if(!empty&&!evidence.length)reasons.push('No matching source passage was retrieved.');
    if(!empty&&suggestion&&!f.matched.length)reasons.push('No matching rubric terms were found.');
    return {criterion:criterion.label,index:i+1,suggestion,modelScore:empty?0:p,decision:reasons.length?'review':suggestion?'supported':'not demonstrated',
      reasons,evidence,matched:f.matched,variant:f.variant,features:FEATURE_NAMES.map((name,j)=>({name,value:f.vector[j],contribution:contributions[j]}))};
  });
  return {suggestedPoints:rows.reduce((s,r)=>s+r.suggestion,0),maxPoints:rows.length,requiresReview:rows.some(r=>r.decision==='review'),empty,rows,
    warning:'Candidate scoring only; confirm meaning and evidence with a human reviewer. Model scores are not calibrated probabilities of correctness.'};
}
// Import only original inputs and human-entered review fields. Saved model
// predictions, derived totals and completion flags are never trusted.
export function parseReviewReport(text,model){
 if(typeof text!=='string'||text.length>500000)throw Error('Choose a report under 500 KB.');
 let report;try{report=JSON.parse(text)}catch{throw Error('Invalid report JSON.')}
 if(report?.schema!=='rubriclens.report.v1')throw Error('Unsupported report format.');
 if(report.modelVersion!==model.version||report.datasetSHA256!==model.datasetSHA256)throw Error('Report belongs to a different model or benchmark.');
 const validText=(value,max)=>typeof value==='string'&&value.length<=max;
 const phrase=value=>validText(value,8000)&&value.trim()===value&&value.length>0&&!/[|\r\n]/.test(value);
 const {question,answer,source,criteria}=report;
 if(!validText(question,4000)||!question.trim()||!validText(answer,6000)||!validText(source,20000)||!Array.isArray(criteria)||criteria.length<1||criteria.length>8||!criteria.every(c=>c&&phrase(c.label)&&Array.isArray(c.aliases)&&c.aliases.every(phrase)))throw Error('Invalid assessment inputs.');
 validateDistinctCriteria(criteria);
 if(criteria.map(c=>[c.label,...c.aliases].join(' | ')).join('\n').length>8000)throw Error('Rubric exceeds the supported length.');
 const items=report.humanReview?.items;
 if(!Array.isArray(items)||items.length!==criteria.length||!items.every((r,i)=>r&&r.criterionIndex===i+1&&[null,0,1].includes(r.points)&&validText(r.rationale,400)))throw Error('Invalid reviewer decisions.');
 return {question,answer,source,criteria:criteria.map(c=>({label:c.label,aliases:[...c.aliases]})),items:items.map(r=>({criterionIndex:r.criterionIndex,points:r.points,rationale:r.rationale,complete:false}))};
}
export function classificationMetrics(expected,predicted) {
  const counts={tp:0,tn:0,fp:0,fn:0};for(let i=0;i<expected.length;i++){
    counts[expected[i]===1?(predicted[i]===1?'tp':'fn'):(predicted[i]===1?'fp':'tn')]++;
  }
  const {tp,tn,fp,fn}=counts, safe=(a,b)=>b?a/b:0,p=safe(tp,tp+fp),r=safe(tp,tp+fn);
  return {...counts,n:expected.length,accuracy:safe(tp+tn,expected.length),precision:p,recall:r,f1:safe(2*p*r,p+r),balancedAccuracy:(r+safe(tn,tn+fp))/2};
}

// Descriptive reject-option audit on frozen labeled rows; never tune using this table.
export function riskCoverage(rows, thresholds=[.5,.6,.7,.8,.9,1]){
 if(!rows.length)throw Error('Expected labeled criteria.');
 return thresholds.map(threshold=>{
  const accepted=rows.filter(r=>!r.flagged&&Math.max(r.score,1-r.score)>=threshold);
  const wrong=accepted.filter(r=>r.suggestion!==r.expected).length;
  return {threshold,accepted:accepted.length,total:rows.length,wrong,coverage:accepted.length/rows.length,risk:accepted.length?wrong/accepted.length:null};
 });
}
export function diagnosticRows(dataset,challenge,model){
 const score=(q,e)=>assess({answer:e.answer,criteria:q.criteria,source:q.source,model}).rows.map((r,i)=>({score:r.modelScore,suggestion:r.suggestion,expected:e.labels[i],flagged:r.decision==='review'}));
 return {holdout:dataset.questions.filter(q=>q.split==='test').flatMap(q=>q.examples.flatMap(e=>score(q,e))),
 challenge:challenge.examples.flatMap(e=>score(dataset.questions.find(q=>q.id===e.group),e))};
}

// A suggested score, a missing decision, and a completed zero are distinct.
export function reviewComplete(row,item){
 return [0,1].includes(item.points) && typeof item.rationale==='string' &&
   ((row.decision!=='review' && item.points===row.suggestion) || Boolean(item.rationale.trim()));
}

// Caller supplies a freshly evaluated workspace and a peer validated by parseReviewReport.
// Never compare rows by label alone: different answers, references or aliases can change a mark.
export function compareReviews(current,peer){
 const mismatches=['question','answer','source'].filter(k=>current[k]!==peer[k]);
 if(current.criteria.length!==peer.criteria.length || !current.criteria.every((a,i)=>{
   const b=peer.criteria[i];
   return a.label===b.label && a.aliases.length===b.aliases.length && a.aliases.every((v,j)=>v===b.aliases[j]);
 }))mismatches.push('rubric');
 if(mismatches.length)throw Error('Cannot compare: '+mismatches.join(', ')+' differs from the current assessment.');
 const rows=current.rows.map((row,i)=>{
   const local=current.humanReview.items[i], other=peer.items[i];
   const state=!reviewComplete(row,local)||!reviewComplete(row,other)?'Incomplete':
       local.points===other.points?'Agree':'Disagree';
   return {criterion:row.criterion,state,local,other};
 });
 const count=state=>rows.filter(r=>r.state===state).length;
 return {rows,agree:count('Agree'),disagree:count('Disagree'),incomplete:count('Incomplete')};
}

// Plain-text review output deliberately excludes source text, answer and model
// scores. Recompute completion rather than trusting derived flags or totals.
export function reviewedFeedback(report){
 const rows=report?.rows,items=report?.humanReview?.items;
 if(!Array.isArray(rows)||!rows.length||!Array.isArray(items)||items.length!==rows.length)throw Error('Complete all reviewer decisions first.');
 const total=items.reduce((sum,item,i)=>{
   const row=rows[i],note=item.rationale;
   if(item.criterionIndex!==i+1||!reviewComplete(row,item))throw Error('Complete all reviewer decisions and required rationales first.');
   return sum+item.points;
 },0);
 return ['RUBRIC REVIEW — human-entered decisions (not authenticated)',report.question,'Reviewer-selected total: '+total+' / '+rows.length,'',...rows.flatMap((row,i)=>[String(i+1)+'. '+row.criterion+' — '+items[i].points+'/1',items[i].rationale.trim()||'No additional rationale.',''])].join('\n');
}
