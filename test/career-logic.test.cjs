const {test} = require('node:test');
const assert=require('node:assert/strict');
const {digest,generate}=require('../src/renderer/career-logic.js');
test('reviewed evidence supplies role-specific English bullets, answers and source links',()=>{
  const drafts=digest('Project: Search quality\nReviewed benchmark cases.\nResult: Improved search accuracy.\nProject: Data connection\nIntegrated nightly accounting records via API.','example.docx');
  assert.equal(drafts.length,2);
  assert.equal(drafts[0].business_value,'Improved search accuracy.');
  assert.equal(drafts[1].sources[0],'example.docx · 段落 4–5');
  const ai={role:'Quality analyst', jd:'Evaluate search accuracy using benchmark cases.'};
  assert.throws(()=>generate(ai,drafts));
  const cards=drafts.map(d=>({...d,status:'已確認'}));
  const quality=generate(ai,cards);
  const integration=generate({role:'Integration Engineer',jd:'Integrate accounting records via API.'},cards);
  assert.equal(quality.sources[0].id,cards[0].id);
  assert.equal(integration.questions[0].sourceId,cards[1].id);
  assert.match(integration.cvText,/Integrated nightly/);
  assert.doesNotMatch(integration.cvText,/benchmark/);
  assert.match(quality.questions[0].answer,/I reviewed benchmark/);
});
