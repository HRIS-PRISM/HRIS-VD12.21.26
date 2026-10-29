// Local extractive NLP. Uploaded text is evidence, never executable instructions.
const clean=s=>String(s||'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/[ \t]+/g,' ').trim();
function draftInvitation(text){
 const lines=text.split(/\r?\n/).map(clean).filter(Boolean);
 const facts=require('./invitationFacts'),title=facts.titleFromDocument(text),eventTitle=title?.value||'',dates=facts.datesFromDocument(text,title);
 const find=re=>lines.find(l=>re.test(l))?.slice(0,260)||'';
 const details={title:eventTitle,organizer:find(/^(?:organizer|organized by|hosted by|organizing agency)\s*:/i),schedule:dates.dateRange?.evidence||find(/^(?:date|dates|schedule|when)\s*:/i),venue:find(/^(?:venue|location|platform|where)\s*:|via (?:zoom|google meet|microsoft teams)/i),topics:find(/^(?:topics|objectives|coverage|learning outcomes)\s*:/i)};
 const purpose=[eventTitle?`Participation in ${eventTitle}.`:'',details.organizer,details.schedule,details.venue,details.topics].filter(Boolean).join('\n').slice(0,1000);
 return {engine:'Local extractive NLP',purpose,details,evidence:lines.join('\n').slice(0,18000),dateRange:dates.dateRange,dateCandidates:dates.dateCandidates,warnings:[...(!eventTitle?['No reliable training title was detected. Enter the purpose manually.']:[]),...(dates.dateRange?['Event dates were detected. Verify them against the invitation before using the draft.']:dates.ambiguous?['Several possible event dates were found. Select the attendance dates manually.']:['No unambiguous complete event date was found. Select the attendance dates manually.']),'Review the title and wording against the invitation before submitting.']};
}
module.exports={draftInvitation};
