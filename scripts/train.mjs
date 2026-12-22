import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { fitIDF,criterionFeatures,trainLogistic,probability,assess,classificationMetrics,FEATURE_NAMES } from '../src/engine.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const raw=fs.readFileSync(path.join(root,'data/benchmark.json'),'utf8');
const dataset=JSON.parse(raw);
const train=dataset.questions.filter(q=>q.split==='train'),test=dataset.questions.filter(q=>q.split==='test');
if(!train.length||!test.length||new Set(dataset.questions.map(q=>q.id)).size!==dataset.questions.length)throw Error('Invalid question group split');
for(const q of dataset.questions){if(q.criteria.length!==2||q.examples.some(e=>e.labels.length!==q.criteria.length||e.labels.some(y=>y!==0&&y!==1)))throw Error('Invalid labels: '+q.id);}
const idf=fitIDF(train.flatMap(q=>[q.source,...q.criteria.flatMap(c=>[c.label,...c.aliases]),...q.examples.map(e=>e.answer)]));
const trainingRows=train.flatMap(q=>q.examples.flatMap(e=>q.criteria.map((c,i)=>({x:criterionFeatures(e.answer,c,idf).vector,y:e.labels[i]}))));
const version='1.0.0';
const model={version,description:'L2 regularized logistic regression over transparent lexical features; trained on synthetic question groups.',idf,featureNames:FEATURE_NAMES,...trainLogistic(trainingRows),trainingQuestionIds:train.map(q=>q.id),datasetSHA256:crypto.createHash('sha256').update(raw).digest('hex')};
const expected=[],baseline=[],learned=[],selectiveExpected=[],selectivePred=[],perQuestion=[];
let acceptedAnswers=0,totalAnswers=0,exactAccepted=0,falseFullCredit=0,abstainedAnswers=0;
for(const q of test){
 const gold=[],base=[],ml=[];
 let review=0,exact=0,fullFalse=0;
 for(const e of q.examples){
  const a=assess({answer:e.answer,criteria:q.criteria,source:q.source,model});
  totalAnswers++;
  let preds=[];
  q.criteria.forEach((c,i)=>{
    const f=criterionFeatures(e.answer,c,idf),y=e.labels[i];
    const p=e.answer.trim()?Number(probability(f.vector,model).p>=0.5):0;
    // Fixed transparent baseline, decided before evaluation: >= 65% best alias token coverage.
    const b=Number(f.vector[0]>=0.65);
    expected.push(y);baseline.push(b);learned.push(p);gold.push(y);base.push(b);ml.push(p);preds.push(p);
    if(a.rows[i].decision!=='review'){selectiveExpected.push(y);selectivePred.push(p);}
  });
  const same=preds.every((p,i)=>p===e.labels[i]);
  if(same)exact++;
  if(a.requiresReview){review++;abstainedAnswers++;}
  else {acceptedAnswers++;if(same)exactAccepted++;if(a.suggestedPoints===q.criteria.length&&e.labels.some(y=>y===0)){falseFullCredit++;fullFalse++;}}
 }
 perQuestion.push({id:q.id,domain:q.domain,question:q.question,answers:q.examples.length,review,exact,acceptedFalseFullCredit:fullFalse,baseline:classificationMetrics(gold,base),learned:classificationMetrics(gold,ml)});
}
const results={version,datasetSHA256:model.datasetSHA256,train:{questions:train.length,answers:train.reduce((s,q)=>s+q.examples.length,0),criteria:trainingRows.length,ids:train.map(q=>q.id)},test:{questions:test.length,answers:totalAnswers,criteria:expected.length,ids:test.map(q=>q.id)},baseline:{description:'Best rubric alias weighted-token coverage >= 0.65; no learned parameters or negation rule.',...classificationMetrics(expected,baseline)},learned:{description:'Logistic threshold 0.50, before abstention; no confidence calibration.',...classificationMetrics(expected,learned)},selective:{...classificationMetrics(selectiveExpected,selectivePred),coverage:selectiveExpected.length/expected.length,acceptedAnswers,reviewAnswers:abstainedAnswers,answerCoverage:acceptedAnswers/totalAnswers,exactAcceptedAnswers:exactAccepted,acceptedAnswerExactMatch:acceptedAnswers?exactAccepted/acceptedAnswers:0,acceptedFalseFullCreditAnswers:falseFullCredit},perQuestion,limitations:['Synthetic questions and labels, authored with AI assistance. No real student samples or independent human adjudication.','Held-out groups are unseen questions, but share domain vocabulary and authored templates.','Lexical features can be gamed by copied keywords and fail on novel paraphrases or nuanced contradictions.','Review flags are heuristics; model scores are not calibrated probabilities of correctness.','Do not use for consequential academic grading.']};
fs.writeFileSync(path.join(root,'data/model.json'),JSON.stringify(model,null,2)+'\n');
fs.writeFileSync(path.join(root,'data/results.json'),JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({train:results.train,test:results.test,baseline:results.baseline,learned:results.learned,selective:results.selective},null,2));
