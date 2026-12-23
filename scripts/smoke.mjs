import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe'],windowsHide:true});
let browser;
try {
 const url=await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Local demo server timed out')),12000);
  let output='';
  server.stdout.on('data',s=>{output+=s;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timeout);resolve(match[0]);}});
  server.once('exit',code=>{clearTimeout(timeout);reject(Error('Local server exited '+code));});
 });
 const launch={headless:true};if(process.env.PLAYWRIGHT_CHANNEL)launch.channel=process.env.PLAYWRIGHT_CHANNEL;
 browser=await chromium.launch(launch);
 const page=await browser.newPage({viewport:{width:1440,height:1050},deviceScaleFactor:1,acceptDownloads:true});
 const errors=[],unexpectedRequests=[];
 page.on('pageerror',err=>errors.push(err.message));
 page.on('request',req=>{if(!req.url().startsWith(url)&&!req.url().startsWith('blob:')&&!req.url().startsWith('data:'))unexpectedRequests.push(req.url());});
 await page.goto(url);
 await page.getByRole('button',{name:'Evaluate answer'}).waitFor({state:'visible'});
 await page.getByText('Evaluation finished locally',{exact:false}).waitFor();
 assert.equal(await page.locator('.criterion').count(),2);
 assert.equal(await page.locator('#hero-accuracy').textContent(),'82.2%');
 assert.equal(await page.locator('#hero-n').textContent(),'55.0%');
 await page.locator('.risk-detail summary').click();assert.equal(await page.locator('#risk-table tr').count(),6);assert.match(await page.locator('#risk-table tr').first().textContent(),/59[/]90.*5[/]59.*15[/]40.*8[/]15/);await page.locator('.risk-detail summary').click();
 await page.getByRole('button',{name:'Inspect',exact:true}).first().click();
 assert.match(await page.locator('#sample-domain').textContent(),/stress case/);
 assert.match(await page.locator('#comparison-text').textContent(),/differ/);
 await page.getByRole('button',{name:'Reset demo'}).click();
 await page.getByRole('button',{name:'Compare example labels'}).click();
 assert.match(await page.locator('#comparison-text').textContent(),/expected labels/);
 await page.locator('#comparison').waitFor({state:'visible'});
 await page.getByRole('button',{name:'Reset demo'}).click();
 if(process.env.CAPTURE==='1'){
  await fs.mkdir(path.join(root,'docs'),{recursive:true});
  await page.screenshot({path:path.join(root,'docs','preview.png'),fullPage:false,animations:'disabled'});
  await page.screenshot({path:path.join(root,'docs','dashboard.png'),fullPage:true,animations:'disabled'});
 }
 // A new source and custom rubric. Verify text stays local, including markup-like content.
 await page.getByLabel('Sample question').selectOption('custom');
 await page.getByLabel('Question',{exact:true}).fill('What does a cache do?');
 await page.locator('#source-file').setInputFiles({name:'reference.txt',mimeType:'text/plain',buffer:Buffer.from('A cache reduces repeated lookups. Cache entries expire.')});
 await page.getByLabel('Rubric criteria').fill('Avoid repeated lookups | reduces repeated lookups\nCache expires | entries expire');
 await page.getByLabel('Student answer').fill('A cache reduces repeated lookups, but entries never expire. <script>alert(1)</script>');
 await page.getByRole('button',{name:'Evaluate answer'}).click();
 await page.getByText('Evaluation finished locally',{exact:false}).waitFor();
 assert.match(await page.locator('#review-badge').textContent(),/REVIEW/);
 assert.ok(await page.locator('.evidence').count()>0);
 await page.getByLabel('Decision for criterion 1').selectOption('1');
 await page.getByLabel('Decision for criterion 2').selectOption('0');
 assert.match(await page.locator('#review-message').textContent(),/No reviewed total/);
 await page.getByLabel('Rationale for criterion 1').fill('The first criterion is stated correctly.');
 await page.getByLabel('Rationale for criterion 2').fill('The second statement incorrectly claims no expiration.');
 assert.match(await page.locator('#review-message').textContent(),/Reviewer-selected total: 1 \/ 2/);
 // Repeated evaluation of identical inputs is idempotent and must not erase reviewer decisions.
 await page.getByRole('button',{name:'Evaluate answer'}).click();
 assert.match(await page.locator('#review-message').textContent(),/Reviewer-selected total: 1 \/ 2/);
 assert.match(await page.locator('#status').textContent(),/human review preserved/);
 const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Export report'}).click();
 const download=await downloading,filename=await download.path(),report=JSON.parse(await fs.readFile(filename,'utf8'));
 assert.equal(report.schema,'rubriclens.report.v1');assert.equal(report.requiresReview,true);assert.equal(report.rows.length,2);assert.equal(report.humanReview.status,'reviewer-completed');assert.equal(report.humanReview.reviewerSelectedTotal,1);assert.equal(report.humanReview.items[1].rationale,'The second statement incorrectly claims no expiration.');
 // Restore only inputs/decisions; a forged total must never be accepted.
 report.suggestedPoints=99;report.humanReview.reviewerSelectedTotal=99;
 await page.locator('#report-file').setInputFiles({name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(report))});
 await page.getByText('Report restored locally.',{exact:false}).waitFor();
 assert.equal(await page.getByLabel('Question',{exact:true}).inputValue(),'What does a cache do?');
 assert.match(await page.locator('#review-message').textContent(),/Reviewer-selected total: 1 \/ 2/);
 assert.notEqual(await page.locator('#score-number').textContent(),'99');
 report.modelVersion='mismatched';await page.locator('#report-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(report))});
 await page.getByText('Report belongs to a different model',{exact:false}).waitFor();
 assert.match(await page.locator('#review-message').textContent(),/Reviewer-selected total: 1 \/ 2/);
 // A delayed read must not overwrite the user's subsequent edits.
 await page.evaluate(()=>{const read=File.prototype.text;File.prototype.text=function(){return new Promise(resolve=>{window.finishRead=async()=>resolve(await read.call(this));});};});
 await page.locator('#source-file').setInputFiles({name:'stale.txt',mimeType:'text/plain',buffer:Buffer.from('Stale source')});
 await page.waitForFunction(()=>typeof window.finishRead==='function');
 await page.getByLabel('Reference notes').fill('Newer source');
 await page.evaluate(()=>window.finishRead());
 assert.equal(await page.getByLabel('Reference notes').inputValue(),'Newer source');
 await page.getByLabel('Rubric criteria').fill('| only alias');
 await page.getByRole('button',{name:'Evaluate answer'}).click();
 assert.match(await page.locator('#error').textContent(),/non-empty rubric criteria/);
 await page.getByLabel('Rubric criteria').fill('Avoid repeated lookups | reduces repeated lookups\nCache expires | entries expire');
 await page.getByRole('button',{name:'Clear answer'}).click();
 await page.getByRole('button',{name:'Evaluate answer'}).click();
 assert.equal(await page.locator('#score-number').textContent(),'0');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpectedRequests,[]);
 const mobile=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await mobile.goto(url);await mobile.getByText('Evaluation finished locally',{exact:false}).waitFor();
 assert.equal(await mobile.locator('.criterion').count(),2);
 const fit=await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
 assert.equal(fit,true,'Mobile page must not overflow horizontally');
 if(process.env.CAPTURE==='1')await mobile.screenshot({path:path.join(root,'docs','mobile.png'),fullPage:true,animations:'disabled'});
 console.log('Browser smoke passed: default demo, synthetic labels, custom notes upload, review flags and rationale-gated reviewer decisions, report export, empty answer, desktop/mobile layout, no external requests.');
}finally{if(browser)await browser.close();server.kill();}
