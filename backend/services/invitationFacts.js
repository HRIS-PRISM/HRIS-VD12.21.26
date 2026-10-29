const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const M='(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?';
const D='(\\d{1,2})(?:st|nd|rd|th)?',Y='(20\\d{2})',SEP='\\s*(?:-|–|—|to|through|until)\\s*';
const month=s=>months[s.toLowerCase().slice(0,3)];
function iso(y,m,d){const v=new Date(Date.UTC(Number(y),Number(m)-1,Number(d)));return v.getUTCFullYear()===Number(y)&&v.getUTCMonth()===Number(m)-1&&v.getUTCDate()===Number(d)?v.toISOString().slice(0,10):null;}
const event=/\b(training|workshop|seminar|conference|webinar|symposium|course|forum|summit|convention|orientation)\b/i;
const tidy=s=>s.replace(/\s+/g,' ').replace(/^[\s"“”'‘’:-]+|[\s"“”'‘’]+$/g,'').trim();
function titleFromDocument(text){
 const lines=text.split(/\r?\n/).map(tidy).filter(Boolean),candidates=[];let offset=0;
 const add=(value,score,index)=>{value=tidy(value);if(/^(?:(?:day\s*\d+\s+)?entry\s+pass|day\s*\d+\s+pass|registration\s+code|workshop\s+chair|admission\s+pass|organizing\s+committee)\b/i.test(value))return;if(value.length>=6&&value.length<=250)candidates.push({value,score,index});};
 for(const m of text.matchAll(/(?:entitled|titled|with the theme|theme\s*:|title\s*:)\s*["“]([^"”]{6,250})["”]/gi))add(m[1],40,m.index);
 for(const m of text.matchAll(/\binvited\s+to\s+(?:attend|participate\s+in)\s+(?:the\s+)?([\s\S]{6,250}?)(?=\s+(?:on\s+(?:\d|January|February|March|April|May|June|July|August|September|October|November|December)|scheduled|to\s+be\s+held|at\s+the|will\s+be\s+held)|[.!?](?:\s|$))/gi))if(event.test(m[1]))add(m[1],38,m.index);
 for(let i=0;i<lines.length;i++){
  const line=lines[i],pos=text.indexOf(line,offset);offset=Math.max(offset,pos+line.length);
  const labelled=line.match(/^(?:(?:training|seminar|webinar|event|workshop)\s+)?(?:title|topic|theme)\s*:\s*(.+)$/i);if(labelled)add(labelled[1],35,pos);if(/^(?:(?:training|seminar|webinar|event|workshop)\s+)?(?:title|topic|theme)\s*:\s*$/i.test(line)&&lines[i+1])add(lines[i+1],35,pos);
  const body=line.match(/\b(?:seminar|workshop|training|webinar|conference)\s+(?:on|entitled|titled|called)\s+["“]?(.+?)(?=\s+(?:scheduled|to be held|which|will be|on\s+(?:\d|January|February|March|April|May|June|July|August|September|October|November|December))|["”]|$)/i);if(body)add(body[1].replace(/[.,;:]$/,''),28,pos);
  const subject=line.match(/^subject\s*:\s*(.+)$/i);if(subject&&!/^(?:invitation|request|reminder|notice)\b/i.test(subject[1])&&event.test(text))add(subject[1],9,pos);
  const excluded=/^(?:republic|eulogio|institute|university|college|department of|office of|dear|sincerely|respectfully|invitation\b|registration\b|register\b|contact\b|subject\s*:|date[s]?\s*:|venue\s*:|https?:|email\b)/i.test(line);
  if(!excluded&&event.test(line)&&line.length<=220){let value=line;if(/^(?:a\s+)?(?:seminar|training|workshop|webinar)(?:\s+on)?\s*:?$/i.test(line)&&lines[i+1])value+=' '+lines[i+1];add(value,(lines.filter(l=>l===line).length>1?26:12)-(/\byou\b|please|invited|deadline|registration|schedule|organizer/i.test(line)?12:0),pos);}
  const upper=line===line.toUpperCase()&&/[A-Z]{3}/.test(line)&&line.length>=10;
  if(upper&&!excluded&&!/^\d|\b(?:AM|PM)\b/.test(line)&&event.test(lines.slice(Math.max(0,i-2),i+4).join(' '))){let value=line;for(let j=i+1;j<Math.min(i+3,lines.length);j++){if(lines[j]!==lines[j].toUpperCase()||!/[A-Z]{3}/.test(lines[j])||event.test(lines[j])||/\d|INVITATION|REGISTR|VENUE|CONTACT/.test(lines[j]))break;value+=' '+lines[j];}add(value,22,pos);}
 }
 candidates.sort((a,b)=>b.score-a.score||a.index-b.index);return candidates[0]?.score>0?candidates[0]:null;
}
function datesFromDocument(text,title){
 const found=[],spans=[];
 const add=(match,start,end,range)=>{if(spans.some(s=>match.index>=s[0]&&match.index<s[1]))return;spans.push([match.index,match.index+match[0].length]);if(!start||!end||start>end||(Date.parse(end)-Date.parse(start))/86400000>365)return;
  const prior=text.slice(Math.max(0,match.index-130),match.index);const prefix=prior.split(/[\n;!?]/).slice(-2).join(' ');const after=text.slice(match.index+match[0].length,match.index+match[0].length+70).split(/[\n;!?]/)[0];
  const neg=[...prefix.matchAll(/\b(deadline|register by|registration (?:closes|ends|until|period)|rsvp|issued|date of (?:letter|issuance)|payment due|reply by|application deadline)\b/gi)].at(-1)?.index??-1;
  const pos=[...prefix.matchAll(/\b(held|scheduled|takes? place|conducted|event dates?|training dates?|when)\b/gi)].at(-1)?.index??-1;
  const negative=neg>=0&&neg>pos||/^\s*(?:is the (?:registration )?deadline|deadline|last day to register)/i.test(after);
  const eventExplicit=pos>=0||event.test(prefix);
  let score=(range?4:1)+(/\b(held|scheduled|takes? place|conducted|event dates?|training dates?|when|dates?\s*:|duration)\b/i.test(prefix)?10:0)+(event.test(prefix)?6:0);
  if(title&&match.index>title.index&&match.index-title.index<400)score+=3;
  if(negative)score=-100;
  found.push({startDate:start,endDate:end,evidence:match[0],score,eventExplicit,index:match.index});
 };
 const scan=(pattern,fn,range=true)=>{for(const match of text.matchAll(new RegExp(pattern,'gi'))){const dates=fn(match);add(match,...dates,range);}};
 scan(`\\b${Y}-(\\d{2})-(\\d{2})${SEP}${Y}-(\\d{2})-(\\d{2})\\b`,m=>[iso(m[1],m[2],m[3]),iso(m[4],m[5],m[6])]);
 scan(`\\b(${M})\\s+${D}${SEP}(${M})\\s+${D}(?:,\\s*|\\s+)${Y}\\b`,m=>[iso(m[5],month(m[1]),m[2]),iso(m[5],month(m[3]),m[4])]);
 scan(`\\b(${M})\\s+${D}(?:,\\s*|\\s+)${Y}${SEP}(${M})\\s+${D}(?:,\\s*|\\s+)${Y}\\b`,m=>[iso(m[3],month(m[1]),m[2]),iso(m[6],month(m[4]),m[5])]);
 scan(`\\b(${M})\\s+${D}${SEP}${D}(?:,\\s*|\\s+)${Y}\\b`,m=>[iso(m[4],month(m[1]),m[2]),iso(m[4],month(m[1]),m[3])]);
 scan(`\\b${D}${SEP}${D}\\s+(${M})(?:,\\s*|\\s+)${Y}\\b`,m=>[iso(m[4],month(m[3]),m[1]),iso(m[4],month(m[3]),m[2])]);
 scan(`\\b${D}\\s+(${M})${SEP}${D}\\s+(${M})(?:,\\s*|\\s+)${Y}\\b`,m=>[iso(m[5],month(m[2]),m[1]),iso(m[5],month(m[4]),m[3])]);
 scan(`\\b(${M})\\s+${D}(?:,\\s*|\\s+)${Y}\\b`,m=>{const d=iso(m[3],month(m[1]),m[2]);return[d,d];},false);
 scan(`\\b${D}\\s+(${M})(?:,\\s*|\\s+)${Y}\\b`,m=>{const d=iso(m[3],month(m[2]),m[1]);return[d,d];},false);
 scan(`\\b${Y}-(\\d{2})-(\\d{2})\\b`,m=>{const d=iso(m[1],m[2],m[3]);return[d,d];},false);
 const unique=new Map();for(const f of found.filter(f=>f.score>=4)){const key=f.startDate+f.endDate;if(!unique.has(key)||unique.get(key).score<f.score)unique.set(key,f);}const ranked=[...unique.values()].sort((a,b)=>b.score-a.score);
 const ambiguous=ranked.length>1&&(ranked[0].score-ranked[1].score<5||ranked[0].eventExplicit&&ranked[1].eventExplicit);
 const chosen=!ambiguous&&ranked[0];return {dateRange:chosen?{startDate:chosen.startDate,endDate:chosen.endDate,confidence:chosen.score>=10?'high':'medium',evidence:chosen.evidence}:null,dateCandidates:ranked.map(({startDate,endDate,evidence})=>({startDate,endDate,evidence})),ambiguous};
}
module.exports={titleFromDocument,datesFromDocument};
