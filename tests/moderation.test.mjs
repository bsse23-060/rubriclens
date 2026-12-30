import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assess, compareReviews, parseReviewReport, reviewComplete} from '../src/engine.mjs';

const read=p=>JSON.parse(fs.readFileSync(new URL('../data/'+p,import.meta.url)));
const model=read('model.json'), {questions}=read('benchmark.json');
function saved(q=questions[0],answer=q.examples[0].answer){
 const inputs={question:q.question,source:q.source,criteria:q.criteria,answer};
 const evaluation=assess({...inputs,model});
 return {schema:'rubriclens.report.v1',modelVersion:model.version,datasetSHA256:model.datasetSHA256,
  ...inputs,...evaluation,humanReview:{items:evaluation.rows.map(r=>({criterionIndex:r.index,points:r.suggestion,rationale:'Synthetic test review.'}))}};
}
const peer=r=>parseReviewReport(JSON.stringify(r),model);
test('paired review identity holds across all 153 benchmark answers',()=>{
 let n=0;
 for(const q of questions)for(const e of q.examples){
  const a=saved(q,e.answer),b=peer(a);const d=compareReviews(a,b);
  assert.deepEqual([d.agree,d.disagree,d.incomplete],[q.criteria.length,0,0]);++n;
 }
 assert.equal(n,153);
});
test('matching totals can conceal two disagreements; comparison ignores saved totals',()=>{
 const a=saved(),b=structuredClone(a);
 a.humanReview.items[0].points=0;a.humanReview.items[1].points=1;
 b.humanReview.items[0].points=1;b.humanReview.items[1].points=0;
 b.humanReview.reviewerSelectedTotal=100;b.rows=[];b.humanReview.items.forEach(item=>item.complete=false);
 const before=JSON.stringify(a);const d=compareReviews(a,peer(b));
 assert.deepEqual(d.rows.map(r=>r.state),['Disagree','Disagree']);
 assert.equal(JSON.stringify(a),before);
});
test('incomplete decisions and missing required rationale are not disagreements or zeros',()=>{
 const a=saved();const b=peer(a);
 b.items[0].points=null;b.items[1].points=1-a.rows[1].suggestion;b.items[1].rationale=' ';
 assert.equal(compareReviews(a,b).incomplete,2);
 assert.ok(reviewComplete({decision:'supported',suggestion:0},{points:0,rationale:''}));
 assert.ok(!reviewComplete({decision:'review',suggestion:0},{points:0,rationale:''}));
});
test('exact input binding rejects changed question, source, answer, rubric order, label or aliases',()=>{
 const a=saved();
 for(const key of ['question','source','answer']){
  const b=peer(a);b[key]+='.';assert.throws(()=>compareReviews(a,b),new RegExp(key+' differs'));
 }
 for(const mutate of [b=>b.criteria.reverse(),b=>b.criteria[0].label+='.',b=>b.criteria[0].aliases.reverse(),b=>b.criteria[0].aliases.push('extra')]){
  const b=peer(a);mutate(b);assert.throws(()=>compareReviews(a,b),/rubric differs/);
 }
});
