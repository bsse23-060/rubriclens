import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {tokenize,fitIDF,criterionFeatures,trainLogistic,probability,chunkSource,retrieve,assess,classificationMetrics,parseReviewReport} from '../src/engine.mjs';
const raw=fs.readFileSync(new URL('../data/benchmark.json',import.meta.url),'utf8'), data=JSON.parse(raw);
const model=JSON.parse(fs.readFileSync(new URL('../data/model.json',import.meta.url),'utf8'));
const results=JSON.parse(fs.readFileSync(new URL('../data/results.json',import.meta.url),'utf8'));
const dns=data.questions.find(q=>q.id==='dns');
test('normalization removes stopwords and preserves negation cues',()=>{
 assert.deepEqual(tokenize("The DNS answers.",{content:true}),['dns','answer']);
 assert.ok(tokenize("It doesn't work.").includes('not'));
});
test('IDF discounts ubiquitous tokens',()=>{const d=fitIDF(['one common','two common','three common']);assert.ok(d.one>d.common)});
test('feature vector preserves lexical match and local negation',()=>{
 const positive=criterionFeatures('TTL bounds cache lifetime',dns.criteria[1],model.idf);
 assert.equal(positive.vector[0],1);assert.equal(positive.vector[3],1);
 assert.equal(criterionFeatures('TTL does not bound cache lifetime',dns.criteria[1],model.idf).negated,true);
});
test('learned weights separate simple synthetic examples',()=>{
 const tiny=trainLogistic([{x:[0,0],y:0},{x:[0.1,0],y:0},{x:[0.9,1],y:1},{x:[1,1],y:1}]);
 assert.ok(probability([1,1],tiny).p>.75);assert.ok(probability([0,0],tiny).p<.25);
});
test('BM25 returns matching passages with original text and ID',()=>{
 const source='A GPU renders images.\n\nTTL limits cached DNS answers.';
 const rows=retrieve(source,'DNS TTL');assert.equal(rows[0].id,'P2');assert.equal(rows[0].text,'TTL limits cached DNS answers.');
 assert.deepEqual(retrieve(source,'volcanic eruption'),[]);
});
test('long source chunks preserve all words',()=>{
 const source=Array(250).fill('word').join(' ')+'.',parts=chunkSource(source);
 assert.ok(parts.length>1);assert.equal(parts.map(p=>p.text).join(' '),source);
});
test('empty answer earns zero rather than fabricated evidence of student understanding',()=>{
 const a=assess({answer:'  ',criteria:dns.criteria,source:dns.source,model});
 assert.equal(a.suggestedPoints,0);assert.equal(a.requiresReview,false);assert.ok(a.rows.every(r=>r.modelScore===0));
});
test('contradictions are routed to review',()=>{
 const a=assess({answer:'DNS does not avoid repeated queries; TTL never expires.',criteria:dns.criteria,source:dns.source,model});
 assert.equal(a.requiresReview,true);assert.ok(a.rows.some(r=>r.reasons.some(s=>s.includes('Negation'))));
});
test('missing source results in review',()=>{
 const a=assess({answer:'TTL limits cache lifetime.',criteria:dns.criteria,source:'',model});
 assert.equal(a.requiresReview,true);assert.ok(a.rows.every(r=>!r.evidence.length));
});
test('criterion suggestions are binary and explanations bounded',()=>{
 const a=assess({answer:dns.examples[0].answer,criteria:dns.criteria,source:dns.source,model});
 assert.ok(a.suggestedPoints>=0&&a.suggestedPoints<=dns.criteria.length);
 assert.ok(a.rows.every(r=>r.modelScore>=0&&r.modelScore<=1&&r.features.length===model.weights.length&&r.evidence.length<=2));
});
test('group holdout is disjoint and raw benchmark is version bound',()=>{
 const train=data.questions.filter(q=>q.split==='train'),held=data.questions.filter(q=>q.split==='test');
 assert.ok(train.length>=10&&held.length>=4);assert.ok(!held.some(q=>model.trainingQuestionIds.includes(q.id)));
 assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),model.datasetSHA256);assert.equal(results.datasetSHA256,model.datasetSHA256);
});
test('reported metrics match fresh inference on held-out questions',()=>{
 const gold=[],pred=[],selectedGold=[],selectedPred=[];
 for(const q of data.questions.filter(q=>q.split==='test'))for(const e of q.examples){
  const a=assess({answer:e.answer,criteria:q.criteria,source:q.source,model});
  q.criteria.forEach((c,i)=>{gold.push(e.labels[i]);pred.push(a.rows[i].suggestion);if(a.rows[i].decision!=='review'){selectedGold.push(e.labels[i]);selectedPred.push(a.rows[i].suggestion);}});
 }
 const m=classificationMetrics(gold,pred),s=classificationMetrics(selectedGold,selectedPred);
 for(const k of Object.keys(m))assert.equal(m[k],results.learned[k]);
 assert.equal(s.accuracy,results.selective.accuracy);assert.equal(s.n/gold.length,results.selective.coverage);
});
test('prototype-like tokens do not pollute IDF or scores',()=>{
 const d=fitIDF(['constructor constructor prototype __proto__']);
 assert.equal(Object.getPrototypeOf(d),Object.prototype);
 assert.ok(criterionFeatures('constructor', {label:'constructor',aliases:[]},d).vector.every(Number.isFinite));
});

const reportFixture=()=>({schema:'rubriclens.report.v1',modelVersion:model.version,datasetSHA256:model.datasetSHA256,question:'DNS?',answer:'TTL bounds cache lifetime',source:'DNS TTL',criteria:[{label:'TTL',aliases:['cache lifetime']}],suggestedPoints:999,humanReview:{reviewerSelectedTotal:99,items:[{criterionIndex:1,points:1,rationale:'Check source',complete:true}]}});
test('report import ignores derived totals and model predictions',()=>{const r=parseReviewReport(JSON.stringify(reportFixture()),model);assert.equal(r.items[0].complete,false);assert.equal(r.items[0].rationale,'Check source');assert.equal(r.suggestedPoints,undefined);assert.equal(r.humanReview,undefined);});
test('report import rejects mismatched versions and invalid inputs or choices',()=>{for(const alter of [r=>r.modelVersion='unknown',r=>r.datasetSHA256='invalid',r=>r.criteria=[{label:'one | two',aliases:[]}],r=>r.humanReview.items[0].points=2,r=>r.humanReview.items[0].criterionIndex=2,r=>r.answer='x'.repeat(6001)]){const r=reportFixture();alter(r);assert.throws(()=>parseReviewReport(JSON.stringify(r),model));}assert.throws(()=>parseReviewReport('bad json',model));});

test('risk and coverage count only unflagged rows and handle no retained rows',async()=>{
 const {riskCoverage}=await import('../src/engine.mjs');
 const r=riskCoverage([{score:.9,suggestion:1,expected:1,flagged:false},{score:.2,suggestion:0,expected:1,flagged:false},{score:.98,suggestion:1,expected:0,flagged:true}],[.5,.85,1]);
 assert.deepEqual(r,[{threshold:.5,accepted:2,total:3,wrong:1,coverage:2/3,risk:.5},{threshold:.85,accepted:1,total:3,wrong:0,coverage:1/3,risk:0},{threshold:1,accepted:0,total:3,wrong:0,coverage:0,risk:null}]);
});
test('risk-coverage audit agrees with stored benchmark at default floor and coverage decreases monotonically',async()=>{
 const {riskCoverage,diagnosticRows}=await import('../src/engine.mjs');
 const challenge=JSON.parse(fs.readFileSync(new URL('../data/challenge.json',import.meta.url),'utf8'));
 const audit=JSON.parse(fs.readFileSync(new URL('../data/audit.json',import.meta.url),'utf8'));
 const d=diagnosticRows(data,challenge,model),a=riskCoverage(d.holdout),b=riskCoverage(d.challenge);
 assert.equal(a[0].coverage,results.selective.coverage);assert.ok(Math.abs(1-a[0].risk-results.selective.accuracy)<1e-12);
 assert.equal(b[0].coverage,audit.unflagged.coverage);assert.ok(Math.abs(1-b[0].risk-audit.unflagged.accuracy)<1e-12);
 for(const seq of [a,b])assert.ok(seq.every((x,i)=>!i||x.coverage<=seq[i-1].coverage));
});

test('duplicate criterion labels cannot award repeated points or be imported',()=>{
 const r=reportFixture();r.criteria=[{label:'FIFO',aliases:[]},{label:' fifo ',aliases:[]}];r.humanReview.items=[{criterionIndex:1,points:1,rationale:''},{criterionIndex:2,points:1,rationale:''}];
 assert.throws(()=>assess({answer:'FIFO',criteria:r.criteria,source:'FIFO',model}),/distinct labels/);
 r.criteria[1].label='fifo';assert.throws(()=>parseReviewReport(JSON.stringify(r),model),/distinct labels/);
});
test('reviewed feedback refuses incomplete reviews and recomputes the total',async()=>{
 const {reviewedFeedback}=await import('../src/engine.mjs');
 const report={question:'Queue order?',answer:'private answer',source:'private source',rows:[{criterion:'FIFO',decision:'review',suggestion:0}],humanReview:{reviewerSelectedTotal:99,items:[{criterionIndex:1,points:1,rationale:''}]}};
 assert.throws(()=>reviewedFeedback(report),/rationales/);
 report.humanReview.items[0].rationale='Correct arrival order.';
 const output=reviewedFeedback(report);assert.match(output,/Reviewer-selected total: 1 \/ 1/);assert.match(output,/Correct arrival order/);assert.ok(!output.includes('private'));
});

test('retrieved quotations preserve repeated punctuation, quotes and spacing',()=>{
 const source='Does a cache expire?! Yes... sometimes. “Use a cache.”  Never share tokens.';
 const parts=chunkSource(source);
 assert.equal(parts[0].text,source);
 assert.equal(retrieve(source,'cache tokens')[0].text,source);
 const long='DNS TTL '+Array(140).fill('cached').join('  ')+'?!';
 const chunks=chunkSource(long);
 assert.ok(chunks.length>1);
 assert.ok(chunks.every(p=>long.includes(p.text)));
 assert.ok(chunks.at(-1).text.endsWith('?!'));
});
