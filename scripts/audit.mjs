import fs from 'node:fs';
import { assess,classificationMetrics } from '../src/engine.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
const benchmark=read('../data/benchmark.json'), model=read('../data/model.json'), challenge=read('../data/challenge.json');
const actual=[],predicted=[],selectedActual=[],selectedPredicted=[],cases=[];
for(const e of challenge.examples){
 const q=benchmark.questions.find(q=>q.id===e.group);
 if(!q||q.split!=='test'||model.trainingQuestionIds.includes(q.id))throw Error('Stress example must belong to a held-out question group.');
 if(e.labels.length!==q.criteria.length)throw Error('Label count mismatch');
 const a=assess({answer:e.answer,source:q.source,criteria:q.criteria,model});
 const labels=a.rows.map(r=>r.suggestion);e.labels.forEach((y,i)=>{actual.push(y);predicted.push(labels[i]);if(a.rows[i].decision!=='review'){selectedActual.push(y);selectedPredicted.push(labels[i]);}});
 cases.push({id:e.id,group:e.group,category:e.category,answer:e.answer,expected:e.labels,predicted:labels,review:a.requiresReview,exact:e.labels.every((y,i)=>y===labels[i]),falseFullCredit:labels.every(y=>y===1)&&e.labels.some(y=>y===0)});
}
const out={modelVersion:model.version,datasetSHA256:model.datasetSHA256,description:challenge.description,answers:cases.length,raw:classificationMetrics(actual,predicted),unflagged:{...classificationMetrics(selectedActual,selectedPredicted),coverage:selectedActual.length/actual.length,answers:cases.filter(c=>!c.review).length,incorrectFullCredit:cases.filter(c=>!c.review&&c.falseFullCredit).length},cases};
fs.writeFileSync(new URL('../data/audit.json',import.meta.url),JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify({raw:out.raw,unflagged:out.unflagged,errors:cases.filter(c=>!c.exact).map(({id,category,expected,predicted,review})=>({id,category,expected,predicted,review}))},null,2));
