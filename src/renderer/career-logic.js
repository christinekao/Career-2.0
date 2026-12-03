// This module runs locally, including when the saved workspace is opened offline.
(function (root) {
  'use strict';
  const text = value => Array.isArray(value) ? value.map(text).filter(Boolean).join(' · ') : typeof value === 'string' ? value.trim() : '';
  const english = value => !!text(value) && /[a-z]{2}/i.test(value) && !/\p{Script=Han}/u.test(value);
  const linesOf = value => text(value).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const newId = () => crypto.randomUUID();
  const heading = /^(?:#{1,5}\s+|(?:project|專案|項目)\s*[:：])/i;
  const labels = {
    problem: /^(?:problem|challenge|context|background|背景|問題|需求|挑戰)\s*[:：]\s*/i,
    technical_contribution: /^(?:implementation|actions?|solution|contribution|做法|我的貢獻|技術貢獻|職責|解法)\s*[:：]\s*/i,
    business_value: /^(?:impact|outcomes?|results?|成效|成果|效益|結果)\s*[:：]\s*/i,
    skills: /^(?:tools|skills|tech stack|技能|工具|技術)\s*[:：]\s*/i,
    en: /^(?:english|cv bullet|英文履歷句|英文)\s*[:：]\s*/i
  };
  function draft(group, source) {
    const content = group.map(p => p.line).join('\n');
    const fields = Object.fromEntries(Object.keys(labels).map(k => [k, []]));
    const englishFacts = [];
    for (const [i, {line}] of group.entries()) {
      if (!line || (i === 0 && group.length > 1 && (group[0].heading || line.split(/\s+/).length < 6) && !Object.values(labels).some(re=>re.test(line)))) continue;
      const field = Object.keys(labels).find(k => labels[k].test(line));
      if (field) fields[field].push(line.replace(labels[field], ''));
      else if (/reduced|increased|improved|saved|節省|提升|減少|縮短/i.test(line)) fields.business_value.push(line);
      else fields.technical_contribution.push(line);
      const fact = field ? line.replace(labels[field], '') : line;
      if (english(fact) && (!field || ['technical_contribution','business_value'].includes(field))) englishFacts.push(fact);
    }
    return {
      id: newId(), title: group[0].line.replace(heading,'').trim() || group[0].line,
      problem: fields.problem.join('\n'), technical_contribution: fields.technical_contribution.join('\n'),
      business_value: fields.business_value.join('\n'), skills: fields.skills.flatMap(s=>s.split(/[,、;；]/)).map(s=>s.trim()).filter(Boolean),
      en: (fields.en.length ? fields.en : englishFacts).join(' '), originalText: content,
      sources: [source + ' · 段落 ' + group[0].n + '–' + group.at(-1).n], status: '待確認'
    };
  }
  function groups(paragraphs,source) {
    const result = [];
    let group = [], gap = false;
    function finish() { if (group.length) result.push(draft(group,source)); group=[]; }
    for (const p of paragraphs) {
      if (!p.line) {gap=true; continue;}
      if (p.heading || (gap && !group[0]?.heading)) finish();
      group.push(p); gap=false;
    }
    finish();
    if (!result.length) throw Error('找不到可整理的文字。');
    return result;
  }
  function digest(input, source='手動輸入') {
    return groups(String(input).split(/\r?\n/).map((value,i)=>{
      const line=value.trim(); return {line,n:i+1,heading:heading.test(line)};
    }),source);
  }
  async function readWord(file) {
    const invalid = () => Error('無法讀取此 Word 文件，請選擇有效的 .docx。');
    const limit = 8*1024*1024;
    if (file.size > 32*1024*1024) throw Error('Word 檔案上限為 32 MB。');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view=new DataView(bytes.buffer), u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
    const decoder=new TextDecoder();
    let end=bytes.length-22, min=Math.max(0,end-65535);
    while(end>=min && (u32(end)!==0x06054b50 || end+22+u16(end+20)!==bytes.length)) end--;
    if(end<min) throw invalid();
    let cursor=u32(end+16);
    for(let i=0;i<u16(end+10);i++) {
      if(cursor+46>end || u32(cursor)!==0x02014b50) throw invalid();
      const nameEnd=cursor+46+u16(cursor+28);
      const next=nameEnd+u16(cursor+30)+u16(cursor+32);
      if(next>end) throw invalid();
      if(decoder.decode(bytes.subarray(cursor+46,nameEnd))==='word/document.xml') {
        const local=u32(cursor+42), size=u32(cursor+24), method=u16(cursor+10);
        if(size>limit || local+30>cursor || u32(local)!==0x04034b50 || (u16(cursor+8)&1)) throw invalid();
        const start=local+30+u16(local+26)+u16(local+28), stop=start+u32(cursor+20);
        if(stop>cursor || ![0,8].includes(method)) throw invalid();
        let stream=new Blob([bytes.subarray(start,stop)]).stream();
        if(method===8) stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader(), parts=[]; let length=0;
        while(true) {
          const {done,value}=await reader.read(); if(done) break;
          length+=value.length;
          if(length>size || length>limit) {await reader.cancel();throw invalid();}
          parts.push(value);
        }
        if(length!==size) throw invalid();
        const xml=new DOMParser().parseFromString(await new Blob(parts).text(),'application/xml');
        if(xml.querySelector('parsererror')) throw invalid();
        const ns=xml.documentElement.namespaceURI;
        const pList=Array.from(xml.getElementsByTagNameNS(ns,'p'));
        return groups(pList.map((p,n)=>{
          const nodes=Array.from(p.getElementsByTagNameNS(ns,'*'));
          const line=nodes.filter(node=>['t','tab','br','cr'].includes(node.localName)).map(node=>node.localName==='t'?node.textContent:' ').join('').trim();
          const style=nodes.find(node=>node.localName==='pStyle')?.getAttributeNS(ns,'val') || '';
          return {line,n:n+1,heading:heading.test(line)||/^(?:Heading\d*|Title|標題\d*)$/i.test(style)||nodes.some(node=>node.localName==='outlineLvl')};
        }),file.name);
      }
      cursor=next;
    }
    throw invalid();
  }
  const stop = new Set('about across all an and are as at be by candidate company develop developing engineer engineering experience experienced for from have in including is it job of on or our project projects qualification qualifications relevant requirement required requirements responsibilities role strong successful support team technical the their this through to tool tools use used using we will with work working years you your'.split(' '));
  const synonyms = [
    ['evaluation', /evaluat|benchmark|accuracy|評估|評測|準確度/i],
    ['integration', /integrat|synchroni|串接|整合|同步/i],
    ['analytics', /analy[st]|dashboard|analytics|分析|儀表板/i],
    ['automation', /automat|workflow|自動化/i],
    ['payroll', /payroll|薪資/i],
    ['chatbot', /chatbot|conversational|聊天機器人|對話機器人/i],
  ];
  function tokens(s) {
    const t=text(s).normalize('NFKC').toLowerCase();
    const result=new Set((t.match(/[a-z][a-z0-9+#-]*/g)||[]).filter(w=>w.length>1&&!stop.has(w)));
    for(const [key,re] of synonyms) if(re.test(t)) result.add(key);
    if(Intl.Segmenter) for(const part of new Intl.Segmenter('zh-Hant',{granularity:'word'}).segment(t)) {
      if(part.isWordLike && part.segment.length>1 && /\p{Script=Han}/u.test(part.segment)) result.add(part.segment);
    }
    return result;
  }
  function spoken(line) {
    return /^(?:built|served|developed|designed|reduced|evaluated|reviewed|integrated|implemented|led|managed|maintained|created|tested|worked|supported|owned|contributed|delivered|established|used|ran|automated|partnered|coordinated|drove|introduced|synced)\b/i.test(line) ? 'I '+line[0].toLowerCase()+line.slice(1) : line;
  }
  function generate(job,cards,stories=[],profile={}) {
    if(!text(job.jd)) throw Error('請先輸入職缺說明。');
    const query=tokens(job.jd), role=tokens(job.role);
    const candidates=cards.filter(card=>!['待確認','待審閱','draft'].includes(card.status)&&english(card.en)).map(card=>({
      card, keys:tokens([card.title,card.en,card.skills,card.technical_contribution,card.business_value])
    }));
    const freq=new Map();
    for(const {keys} of candidates) for(const k of keys) freq.set(k,(freq.get(k)||0)+1);
    const score=(keys,q)=>[...q].reduce((sum,k)=>sum+(keys.has(k)?1+Math.log((1+candidates.length)/(1+freq.get(k))):0),0);
    const ranked=candidates.map(c=>({...c,score:score(c.keys,query)+score(c.keys,role)*.35})).filter(c=>c.score>0).sort((a,b)=>b.score-a.score).slice(0,5);
    if(!ranked.length) throw Error('尚無相符且已審閱的英文成果。請在素材中確認或補上相關英文履歷句。');
    const sources=[],questions=[],skills=new Set();
    const passages=text(job.jd).split(/\n|(?<=[.!?。])\s+/).map(s=>s.replace(/^[-•\s]+/,'').trim()).filter(Boolean);
    const cvLines=[];
    for(const {card,keys} of ranked) {
      const en=text(card.en);
      cvLines.push('• '+en);
      for(const skill of Array.isArray(card.skills)?card.skills:[]) if(english(skill)) skills.add(skill);
      sources.push({id:card.id,title:card.title,source:text(card.sources)});
      const req=[...passages].sort((a,b)=>score(keys,tokens(b))-score(keys,tokens(a)))[0];
      const prompt=english(req)?'The position calls for “'+req.replace(/[.!?]$/,'')+'”. How does your experience apply?':'Which example from your experience best prepares you for this responsibility?';
      questions.push({question:prompt,answer:spoken(en),sourceId:card.id,requirement:req});
    }
    const matchedIds=new Set(ranked.map(r=>r.card.id));
    const story=stories.filter(s=>Array.isArray(s.refs)&&s.refs.some(id=>matchedIds.has(id))&&english(s.en))
      .sort((a,b)=>score(tokens(b.en),query)-score(tokens(a.en),query))[0];
    if(story) questions.push({question:(Array.isArray(story.questions)?story.questions:[]).find(english)||'Could you walk me through a relevant example in more detail?',answer:story.en,sourceId:story.refs.find(id=>matchedIds.has(id)),storyId:story.id});
    const contact = text(profile.contact) || [profile.email,profile.location].map(text).filter(Boolean).join(' · ');
    const experience = text(profile.experience);
    const cvText=[text(profile.name),contact,text(job.role),'','Selected Experience',...(experience?[experience]:[]),...cvLines,...(skills.size?['','Skills',[...skills].slice(0,12).join(' · ')]:[])].join('\n').trim();
    return {cvText,questions,sources,createdAt:new Date().toISOString()};
  }
  const api={digest,readWord,generate};
  root.Career=api;
  if(typeof module==='object' && module.exports) module.exports=api;
})(globalThis);
