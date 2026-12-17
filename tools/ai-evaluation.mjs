// Evaluate user-supplied, consented weighed meals or transcribed labels against saved AI drafts.
// No network calls or images are uploaded by this reporting tool.
// Give a fixture `baselineDraft` (the same photo estimated with the previous prompt) to compare prompts,
// and `category` (such as soup-noodles, fried-noodles or small-portion) to see where the error sits.
import {readFile,writeFile} from 'node:fs/promises';

const [input,output]=process.argv.slice(2);
if(!input||!output)throw new Error('Usage: node tools/ai-evaluation.mjs fixtures.json report.json');
const fixtures=JSON.parse(await readFile(input,'utf8'));
if(!Array.isArray(fixtures)||fixtures.length===0)throw new Error('Supply at least one measured reference fixture.');

const caloriesOf=draft=>draft.foods.reduce((sum,food)=>{
  if(!Number.isFinite(food.calories)||food.calories<0)throw new Error('Invalid AI calories.');
  return sum+food.calories;
},0);
const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
const measure=(estimate,reference)=>({
  estimatedCalories:estimate,
  error:estimate-reference,
  absoluteError:Math.abs(estimate-reference),
  absolutePercentError:100*Math.abs(estimate-reference)/reference,
});
/** A positive mean error means the estimates run high; the absolute figures alone cannot show that. */
const summarize=(rows,key)=>({
  count:rows.length,
  meanCalorieError:mean(rows.map(row=>row[key].error)),
  meanPercentError:mean(rows.map(row=>100*row[key].error/row.referenceCalories)),
  meanAbsoluteCalorieError:mean(rows.map(row=>row[key].absoluteError)),
  meanAbsolutePercentError:mean(rows.map(row=>row[key].absolutePercentError)),
  overestimated:rows.filter(row=>row[key].error>0).length,
});
/** Both prompts are compared only on the meals that have both drafts. */
const compare=rows=>{
  const paired=rows.filter(row=>row.baseline);
  return {...summarize(rows,'current'),...(paired.length?{comparison:{current:summarize(paired,'current'),baseline:summarize(paired,'baseline')}}:{})};
};

const rows=fixtures.map(fixture=>{
  if(!fixture.id||!['weighed-meal','nutrition-label'].includes(fixture.referenceType)||!Number.isFinite(fixture.referenceCalories)||fixture.referenceCalories<=0||!Array.isArray(fixture.aiDraft?.foods))
    throw new Error('Every fixture needs id, referenceType, positive referenceCalories and aiDraft.foods.');
  if(fixture.baselineDraft!==undefined&&!Array.isArray(fixture.baselineDraft?.foods))throw new Error('A baselineDraft needs foods.');
  return {
    id:fixture.id,
    referenceType:fixture.referenceType,
    category:fixture.category??'uncategorized',
    referenceCalories:fixture.referenceCalories,
    current:measure(caloriesOf(fixture.aiDraft),fixture.referenceCalories),
    ...(fixture.baselineDraft?{baseline:measure(caloriesOf(fixture.baselineDraft),fixture.referenceCalories)}:{}),
  };
});
const categories=[...new Set(rows.map(row=>row.category))].sort();
const report={
  ...compare(rows),
  categories:Object.fromEntries(categories.map(category=>[category,compare(rows.filter(row=>row.category===category))])),
  rows,
  limitation:'Accuracy applies only to these fixtures. Photo portion estimates are not measurements or a validated clinical method.',
};
await writeFile(output,JSON.stringify(report,null,2));
console.log(`Wrote ${rows.length} measured fixture results.`);
