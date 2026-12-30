import { assess, compareReviews, reviewComplete, parseReviewReport, riskCoverage, diagnosticRows, reviewedFeedback } from './src/engine.mjs';
const $=id=>document.getElementById(id);
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const pct=x=>(x*100).toFixed(1)+'%';
const score=x=>x.toFixed(2);
const plus=x=>(x>=0?'+':'')+x.toFixed(2);
let revision=0,uploadSequence=0, peerSequence=0,peer=null;
let dataset,model,results,challenge,audit,last=null,activeQuestion=null,activeExample=null,appReady=false;
const elements=['question','source','rubric','answer'].map($);
const fetchJSON=async path=>{
 const response=await fetch(path,{cache:'no-cache'});
 if(!response.ok)throw Error(path+' unavailable ('+response.status+')');
 return response.json();
};
function criteriaText(criteria){return criteria.map(c=>[c.label,...c.aliases].join(' | ')).join('\n');}
function parseCriteria(s){
 const rows=s.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(line=>{
  const [label,...aliases]=line.split('|').map(t=>t.trim());return {label,aliases:aliases.filter(Boolean)};
 });
 if(!rows.length||rows.length>8||rows.some(c=>!c.label))throw Error('Enter between one and eight non-empty rubric criteria, one per line.');
 return rows;
}
function invalidate(){
 revision++; clearPeer(); $('peer-file').disabled=true;
 last=null;$('import-status').textContent='';$('human-summary').hidden=true;$('export-note').hidden=true;$('download').disabled=true;$('feedback-download').disabled=true;$('compare').disabled=true;$('comparison').hidden=true;
 $('score-number').textContent='—';$('score-total').textContent=' / —';$('score-message').textContent='Inputs changed. Evaluate to refresh the results.';
 $('score-label').textContent='SUGGESTED POINTS';$('review-badge').textContent='READY';$('review-badge').className='badge';
 $('score-icon').textContent='◎';$('criteria-results').replaceChildren();
 $('status').textContent=appReady?'Ready to evaluate.':'Loading model…';
 $('char-count').textContent=$('answer').value.length+' / 6000 characters';
}
function examplesFor(q){return [...q.examples,...challenge.examples.filter(e=>e.group===q.id)];}
function populateAnswerOptions(q){
 const select=$('answer-picker');select.replaceChildren();
 examplesFor(q).forEach((e,i)=>{const option=make('option',e.id.startsWith('challenge-')?'Stress case · '+e.category:'Example '+(i+1)+(e.answer.trim()?'':' · blank'));option.value=e.id;select.append(option);});
 select.disabled=false;
}
function setExample(q,e){
 activeQuestion=q;activeExample=e;
 $('question-picker').value=q.id;$('answer-picker').value=e.id;
 $('question').value=q.question;$('source').value=q.source;$('rubric').value=criteriaText(q.criteria);$('answer').value=e.answer;
 $('sample-domain').textContent=q.domain+' · '+(q.split==='test'?'held-out test group':'training group')+(e.id.startsWith('challenge-')?' · frozen-model stress case':' · authored benchmark example')+' · not student data';
 invalidate();
}
function loadQuestion(id){
 if(id==='custom'){
  activeQuestion=null;activeExample=null;$('sample-domain').textContent='Custom input · not part of benchmark';
  $('answer-picker').replaceChildren(make('option','Custom answer'));$('answer-picker').disabled=true;
  for(const el of elements)el.value='';invalidate();return;
 }
 const q=dataset.questions.find(q=>q.id===id);if(!q)return;
 populateAnswerOptions(q);setExample(q,q.examples[0]);
}
function checkExampleMatch(){
 return activeQuestion&&activeExample&&$('question').value===activeQuestion.question&&$('source').value===activeQuestion.source&&$('rubric').value===criteriaText(activeQuestion.criteria)&&$('answer').value===activeExample.answer;
}
function updateHumanReview(){
 if(!last)return;
 revision++;
 const review=last.humanReview;
 review.items=review.items.map(item=>{const row=last.rows[item.criterionIndex-1];return {...item,complete:reviewComplete(row,item)};});
 review.reviewedCriteria=review.items.filter(item=>item.complete).length;review.maxCriteria=review.items.length;
 review.status=review.reviewedCriteria===review.maxCriteria?'reviewer-completed':'incomplete';
 review.reviewerSelectedTotal=review.status==='reviewer-completed'?review.items.reduce((sum,item)=>sum+item.points,0):null;
 $('feedback-download').disabled=review.reviewerSelectedTotal===null;
 if(peer)renderPeer();
 $('human-summary').hidden=false;$('review-count').textContent=review.reviewedCriteria+' / '+review.maxCriteria+' complete';
 $('review-message').textContent=review.reviewerSelectedTotal===null?'No reviewed total yet. For flagged criteria or overrides, add a short rationale to complete the review.':'Reviewer-selected total: '+review.reviewerSelectedTotal+' / '+review.maxCriteria+' (separate from model suggestions).';
}
function showCriterion(row){
 const card=make('article',undefined,'criterion');
 const heading=make('div',undefined,'criterion-head');
 heading.append(make('h4',row.index+'. '+row.criterion));
 const tagClass=row.decision==='review'?'review':row.decision==='supported'?'supported':'missing';
 heading.append(make('span',row.decision,'tag '+tagClass));card.append(heading);
 const meta=make('div',undefined,'criterion-meta');meta.append(make('span','Candidate points '+row.suggestion+'/1'),make('span','Model score '+score(row.modelScore)));
 card.append(meta);
 const track=make('div',undefined,'score-track'),prog=make('progress');prog.max=1;prog.value=row.modelScore;prog.setAttribute('aria-label','Model score, not calibrated confidence: '+score(row.modelScore));track.append(prog);card.append(track);
 if(row.reasons.length){const reasons=make('ul',undefined,'reasons');row.reasons.forEach(s=>reasons.append(make('li',s)));card.append(reasons);}
 const matches=make('p',row.matched.length?'Matched rubric tokens: '+row.matched.join(', '):'No direct rubric tokens matched.','help');card.append(matches);
 if(row.evidence.length){
  for(const item of row.evidence){const ev=make('div',undefined,'evidence');ev.append(make('span','REFERENCE · '+item.id+' · MATCH SCORE '+item.score.toFixed(2),'ref'),make('blockquote',item.text));card.append(ev);}
 }else{card.append(make('p','No matching reference passage.','help'));}
 const detail=make('details');detail.append(make('summary','Inspect model features'));
 detail.append(make('p','Closest reference phrase: '+row.variant+'. Contributions are signed logit effects, not percentages.','help'));
 for(const feat of row.features){const f=make('div',undefined,'feature-row');f.append(make('span',feat.name),make('span',feat.value.toFixed(2)+' / '+plus(feat.contribution)));detail.append(f);}
 card.append(detail);
 const feedback=make('p',row.decision==='review'?'Candidate feedback: check whether the answer actually demonstrates this criterion before awarding credit.':row.suggestion?'Candidate feedback: the answer includes terms consistent with this criterion; verify the meaning.':'Candidate feedback: explain how your answer addresses this criterion, rather than just listing keywords.','help candidate-feedback');card.append(feedback);
 const reviewer=make('div',undefined,'reviewer');reviewer.append(make('strong','Human review (optional)','reviewer-title'));
 const select=make('select'),sid='review-choice-'+row.index;select.id=sid;const sl=make('label','Decision for criterion '+row.index);sl.htmlFor=sid;sl.className='sr-only';select.append(...[['','Not reviewed'],['1','Award 1 point'],['0','Award 0 points']].map(([value,label])=>{const o=make('option',label);o.value=value;return o;}));reviewer.append(sl,select);
 const rid='review-note-'+row.index,rl=make('label','Rationale for criterion '+row.index),note=make('textarea');rl.htmlFor=rid;rl.className='sr-only';note.id=rid;note.rows=2;note.maxLength=400;note.placeholder='Reviewer rationale (required for flags or overrides)';reviewer.append(rl,note);
 select.addEventListener('change',()=>{if(!last)return;last.humanReview.items[row.index-1].points=select.value===''?null:Number(select.value);updateHumanReview();});note.addEventListener('input',()=>{if(!last)return;last.humanReview.items[row.index-1].rationale=note.value;updateHumanReview();});card.append(reviewer);return card;
}
function evaluate(){
 $('error').textContent='';
 if(last){$('status').textContent='Evaluation unchanged; existing human review preserved.';return;}
 $('comparison').hidden=true;
 try{
  const question=$('question').value.trim(),answer=$('answer').value,source=$('source').value,criteria=parseCriteria($('rubric').value);
  if(!question)throw Error('Enter a question before evaluating.');
  if(question.length>4000||$('rubric').value.length>8000||answer.length>6000||source.length>20000)throw Error('Input exceeds the supported length.');
  const assessment=assess({answer,criteria,source,model});
  last={schema:'rubriclens.report.v1',modelVersion:model.version,datasetSHA256:model.datasetSHA256,question,answer,source,criteria,...assessment,humanReview:{status:'incomplete',reviewedCriteria:0,maxCriteria:assessment.rows.length,reviewerSelectedTotal:null,items:assessment.rows.map(r=>({criterionIndex:r.index,points:null,rationale:'',complete:false}))}};
  $('score-number').textContent=String(assessment.suggestedPoints);$('score-total').textContent=' / '+assessment.maxPoints;
  $('score-message').textContent=assessment.empty?'Blank answer; zero candidate points.':assessment.requiresReview?'Provisional only. Review the flagged criteria.':'No heuristic flags; a human should still check meaning.';
  $('review-badge').textContent=assessment.requiresReview?'REVIEW':'SUGGESTION';
  $('review-badge').className='badge '+(assessment.requiresReview?'review':'good');
  $('score-icon').textContent=assessment.requiresReview?'!':'✓';
  $('criteria-results').replaceChildren(...assessment.rows.map(showCriterion));
  $('status').textContent='Evaluation finished locally · '+assessment.rows.length+' criteria · model v'+model.version;
  $('peer-file').disabled=false;updateHumanReview();$('export-note').hidden=false;$('download').disabled=false;$('compare').disabled=!checkExampleMatch();
 }catch(err){invalidate();$('error').textContent=err.message??'Evaluation failed.';}
}
function compareLabels(){
 if(!last||!checkExampleMatch())return;
 const preds=last.rows.map(r=>r.suggestion),gold=activeExample.labels;
 $('comparison-text').textContent='Illustrative expected labels: '+gold.join(' / ')+'. Raw suggestions: '+preds.join(' / ')+'. '+(gold.every((g,i)=>g===preds[i])?'They agree on every criterion.':'They differ on at least one criterion; inspect the rubric and evidence.');
 $('comparison').hidden=false;
}
function download(){
 if(!last)return;
 const blob=new Blob([JSON.stringify(last,null,2)+'\n'],{type:'application/json'});
 const a=make('a');a.href=URL.createObjectURL(blob);a.download='rubriclens-assessment.json';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function metric(label,value,description){const card=make('div',undefined,'metric');card.append(make('small',label),make('strong',value),make('p',description));return card;}
function bar(label,value,cls=''){const group=make('div',undefined,'bar-row');const name=make('div',undefined,'bar-label');name.append(make('span',label),make('strong',pct(value)));const p=make('progress',undefined,'progress-large '+cls);p.max=1;p.value=value;p.setAttribute('aria-label',label+' '+pct(value));group.append(name,p);return group;}
function renderBenchmark(){
 renderRiskCoverage();
 $('hero-accuracy').textContent=pct(results.learned.accuracy);
 $('hero-baseline').textContent=pct(results.baseline.accuracy);
 $('hero-n').textContent=pct(audit.raw.accuracy);
 $('metric-cards').replaceChildren(metric('Learned accuracy',pct(results.learned.accuracy),results.learned.n+' held-out criterion labels'),metric('Baseline accuracy',pct(results.baseline.accuracy),'Fixed weighted-token rule'),metric('Unflagged accuracy',pct(results.selective.accuracy),'Only criteria not flagged for review'),metric('Coverage',pct(results.selective.coverage),'Fraction of criteria not flagged'));
 $('bars').replaceChildren(bar('Baseline accuracy',results.baseline.accuracy,'baseline'),bar('Learned accuracy',results.learned.accuracy),bar('Baseline F1',results.baseline.f1,'baseline'),bar('Learned F1',results.learned.f1));
 $('review-chart').replaceChildren(bar('Criterion coverage',results.selective.coverage),bar('Answers with at least one review flag',1-results.selective.answerCoverage,'review-progress'),bar('Unflagged answer exact match',results.selective.acceptedAnswerExactMatch));
 $('review-detail').textContent=results.selective.acceptedAnswers+' of '+results.test.answers+' answers had no review flags; '+results.selective.acceptedFalseFullCreditAnswers+' still received incorrect full-credit suggestions. Review does not eliminate mistakes.';
 $('group-table').replaceChildren(...results.perQuestion.map(q=>{const tr=make('tr');for(const v of [q.question,pct(q.baseline.accuracy),pct(q.learned.accuracy),q.review+' / '+q.answers])tr.append(make('td',v));return tr;}));
 $('limits').textContent=results.train.questions+' training groups / '+results.test.questions+' held-out groups. '+results.limitations.join(' ');
 $('stress-metrics').replaceChildren(metric('Raw accuracy',pct(audit.raw.accuracy),audit.raw.n+' challenge criterion labels'),metric('Unflagged accuracy',pct(audit.unflagged.accuracy),audit.unflagged.n+' criterion labels not flagged'),metric('Unflagged coverage',pct(audit.unflagged.coverage),'Proportion of criterion suggestions not flagged'),metric('Wrong full credit',String(audit.unflagged.incorrectFullCredit),'Unflagged answers incorrectly awarded all candidate points'));
 const failed=audit.cases.filter(c=>!c.exact);
 $('stress-table').replaceChildren(...failed.map(c=>{const tr=make('tr');for(const v of [c.category,c.expected.join(' / '),c.predicted.join(' / '),c.review?'Yes':'No'])tr.append(make('td',v));const cell=make('td'),button=make('button','Inspect','button secondary audit-button');button.type='button';button.addEventListener('click',()=>{loadQuestion(c.group);const e=examplesFor(activeQuestion).find(x=>x.id===c.id);if(e){setExample(activeQuestion,e);evaluate();compareLabels();document.getElementById('workspace').scrollIntoView({block:'start'});}});cell.append(button);tr.append(cell);return tr;}));
}
$('question-picker').addEventListener('change',e=>loadQuestion(e.target.value));
$('answer-picker').addEventListener('change',e=>{if(activeQuestion){const ex=examplesFor(activeQuestion).find(x=>x.id===e.target.value);if(ex)setExample(activeQuestion,ex);}});
for(const el of elements)el.addEventListener('input',()=>{invalidate();$('error').textContent='';});
$('clear-answer').addEventListener('click',()=>{$('answer').value='';invalidate();$('answer').focus();});
$('reset-demo').addEventListener('click',()=>{if(appReady){loadQuestion('overfit');evaluate();}});
$('evaluate').addEventListener('click',evaluate);
$('compare').addEventListener('click',compareLabels);
$('download').addEventListener('click',download);
$('feedback-download').addEventListener('click',()=>{
 if(!last)return;
 try{
  const blob=new Blob([reviewedFeedback(last)],{type:'text/plain;charset=utf-8'}),a=make('a');
  a.href=URL.createObjectURL(blob);a.download='rubriclens-reviewed-feedback.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }catch(e){$('error').textContent=e.message;}
});
$('docs-example').addEventListener('click',()=>{
 if(!appReady)return;
 $('question-picker').value='custom';loadQuestion('custom');
 $('question').value='Explain queue ordering and why collections.deque is preferable to a Python list for queues.';
 // Factual paraphrases, Python documentation §5.1.2, not student records.
 $('source').value='A queue removes elements in arrival order. Removing an element at the front of a Python list moves all subsequent elements. collections.deque supports efficient insertion and removal at either end. See https://docs.python.org/3/tutorial/datastructures.html#using-lists-as-queues';
 $('rubric').value='FIFO ordering | first element added leaves first | arrival order\nEfficient deque operations | list shifts subsequent elements | deque efficient at both ends';
 $('answer').value='';
 $('sample-domain').textContent='Python documentation–based custom rubric · no student data';
 invalidate();$('answer').focus();
});
$('source-file').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 const seq=++uploadSequence,started=revision;e.target.value='';
 try{
  if(!/\.(txt|md)$/i.test(file.name)||file.size>100000)throw Error('Choose a plain .txt or .md file below 100 KB.');
  const txt=await file.text();if(seq!==uploadSequence||started!==revision)return;if(txt.length>20000)throw Error('Reference text must be at most 20,000 characters.');
  $('source').value=txt;invalidate();$('error').textContent='';
 }catch(err){if(seq===uploadSequence&&started===revision)$('error').textContent=err.message;}
});
$('report-file').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 const seq=++uploadSequence,started=revision;e.target.value='';
 try{
  if(!appReady)throw Error('Wait for the local model to finish loading.');
  if(file.size>500000)throw Error('Choose a report under 500 KB.');
  const raw=await file.text();if(seq!==uploadSequence||started!==revision)return;
  const imported=parseReviewReport(raw,model);
  $('question-picker').value='custom';loadQuestion('custom');
  $('question').value=imported.question;$('answer').value=imported.answer;
  $('source').value=imported.source;$('rubric').value=criteriaText(imported.criteria);
  invalidate();evaluate();
  if(!last)throw Error('Could not recompute the imported assessment.');
  last.humanReview.items=imported.items;
  last.humanReview.importedDecisions=true;
  for(const item of imported.items){$('review-choice-'+item.criterionIndex).value=item.points===null?'':String(item.points);$('review-note-'+item.criterionIndex).value=item.rationale;}
  updateHumanReview();
  $('sample-domain').textContent='Imported report - model recomputed';
  $('import-status').textContent='Report restored locally. Reviewer notes came from the file; verify them before relying on any total.';
 }catch(err){if(seq===uploadSequence)$('import-status').textContent=err.message;}
});
function clearPeer(){
 ++peerSequence;peer=null;
 $('peer-rows').replaceChildren();$('clear-peer').hidden=true;$('peer-status').textContent='';
}
function renderPeer(){
 const diff=compareReviews(last,peer);
 const summary=diff.agree+' agree · '+diff.disagree+' disagree · '+diff.incomplete+' incomplete. Only decisions complete on both sides count toward agreement.';
 if($('peer-status').textContent!==summary)$('peer-status').textContent=summary;
 const description=(name,item,row)=>name+': '+(item.points===null?'not marked':item.points+'/1'+(!reviewComplete(row,item)?' (rationale needed)':''))+' · '+(item.rationale.trim()||'No rationale.');
 $('peer-rows').replaceChildren(...diff.rows.map((r,i)=>{
  const li=make('li');li.append(make('strong',r.criterion+' · '+r.state),make('p',description('This review',r.local,last.rows[i])),make('p',description('Second review',r.other,last.rows[i])));return li;
 }));
 $('clear-peer').hidden=false;
}
$('clear-peer').addEventListener('click',()=>{clearPeer();$('peer-status').textContent='Comparison removed. Your review is unchanged.';$('peer-file').focus();});
$('peer-file').addEventListener('change',async e=>{
 const f=e.target.files[0];if(!f||!last)return;
 e.target.value='';clearPeer();const seq=peerSequence;
 $('peer-status').textContent='Reading second review locally…';
 try{
  if(f.size>500000)throw Error('Choose a report under 500 KB.');
  const raw=await f.text();if(seq!==peerSequence||!last)return;
  peer=parseReviewReport(raw,model);renderPeer();
 }catch(error){
  if(seq!==peerSequence)return;
  clearPeer();$('peer-status').textContent=error.message;
 }
});
async function main(){
 try{
  [dataset,model,results,challenge,audit]=await Promise.all([fetchJSON('./data/benchmark.json'),fetchJSON('./data/model.json'),fetchJSON('./data/results.json'),fetchJSON('./data/challenge.json'),fetchJSON('./data/audit.json')]);
  if(model.datasetSHA256!==results.datasetSHA256||model.datasetSHA256!==audit.datasetSHA256)throw Error('Model and benchmark fingerprints do not match.');
  const picker=$('question-picker');picker.replaceChildren();
  for(const split of ['test','train']){const group=make('optgroup');group.label=split==='test'?'Held-out test groups':'Training groups';for(const q of dataset.questions.filter(q=>q.split===split)){const opt=make('option',q.domain+' · '+q.question);opt.value=q.id;group.append(opt);}picker.append(group);}
  const custom=make('option','Custom question / rubric');custom.value='custom';picker.append(custom);
  appReady=true;$('evaluate').disabled=false;renderBenchmark();loadQuestion('overfit');evaluate();
 }catch(err){$('status').textContent='Could not load local model. Start the provided local server or use the GitHub Pages site.';$('error').textContent=err.message;}
}
main();

function renderRiskCoverage(){
 const examples=diagnosticRows(dataset,challenge,model),sets=['holdout','challenge'].map(k=>riskCoverage(examples[k]));
 $('risk-table').replaceChildren(...sets[0].map((a,i)=>{
  const b=sets[1][i],row=make('tr');row.append(make('th',pct(a.threshold)));
  row.firstChild.scope='row';
  for(const s of [a,b]){row.append(make('td',s.accepted+'/'+s.total+' ('+pct(s.coverage)+')'),make('td',s.risk===null?'N/A (none accepted)':s.wrong+'/'+s.accepted+' ('+pct(s.risk)+')'));}
  return row;
 }));
}
