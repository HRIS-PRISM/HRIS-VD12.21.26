const test=require('node:test'),assert=require('node:assert/strict');
const {draftInvitation}=require('../services/soInvitationDraft');
test('finds a quoted event title and seminar date in the body, ignoring a generic subject/deadline',()=>{
 const d=draftInvitation('October 15, 2026\nSubject: Invitation to attend\nWe invite you to a seminar entitled “Digital Safety for Public Servants” which will be held on November 5-7, 2026.\nRegistration deadline: October 31, 2026');
 assert.equal(d.details.title,'Digital Safety for Public Servants');assert.equal(d.dateRange.startDate,'2026-11-05');assert.equal(d.dateRange.endDate,'2026-11-07');
});
test('recognizes poster headings without a seminar keyword in the title',()=>{
 const d=draftInvitation('INVITATION\nBUILDING DIGITAL TRUST\nFOR PUBLIC EMPLOYEES\nA professional development seminar\nDates: November 5-6, 2026');assert.equal(d.details.title,'BUILDING DIGITAL TRUST FOR PUBLIC EMPLOYEES');assert.equal(d.dateRange.endDate,'2026-11-06');
});
for(const [value,start,end]of [
 ['October 26-30,2026','2026-10-26','2026-10-30'],
 ['October 26–30, 2026','2026-10-26','2026-10-30'],
 ['October 30 to November 2, 2026','2026-10-30','2026-11-02'],
 ['26-30 October 2026','2026-10-26','2026-10-30'],
 ['30 October to 2 November 2026','2026-10-30','2026-11-02'],
 ['Nov. 5, 2026','2026-11-05','2026-11-05'],
 ['2026-11-05 to 2026-11-07','2026-11-05','2026-11-07'],
 ['December 30, 2026 to January 2, 2027','2026-12-30','2027-01-02'],
 ])test('event date extraction: '+value,()=>{const d=draftInvitation('Training Title: Digital Evidence Workshop\nThe workshop will be held on '+value);assert.ok(d.dateRange);assert.equal(d.dateRange.startDate,start);assert.equal(d.dateRange.endDate,end);});
test('does not auto-fill multiple sessions, deadlines, missing years, invalid or ambiguous numeric dates',()=>{
 for(const source of ['Training Title: Digital Workshop\nSession 1 will be held on November 5, 2026.\nSession 2 will be held on November 12, 2026.','Training Title: Digital Workshop\nRegistration deadline: November 5, 2026','Training Title: Digital Workshop\nThe workshop is on November 5-7.','Training Title: Digital Workshop\nDates: February 30-31, 2026','Training Title: Digital Workshop\nDates: 05/06/2026'])assert.equal(draftInvitation(source).dateRange,null,source);
});

test('letter issuance dates and an earlier deadline in the paragraph do not displace event dates',()=>{
 const d=draftInvitation('Date: October 15, 2026\nSubject: Invitation\nPlease register by October 31, 2026; our seminar entitled "Digital Safety Workshop" will be held on November 5-7, 2026.');assert.equal(d.dateRange.startDate,'2026-11-05');assert.equal(d.dateRange.endDate,'2026-11-07');
 assert.equal(draftInvitation('Seminar Title:\nDATA PRIVACY FOR GOVERNMENT\nDates: November 5, 2026').details.title,'DATA PRIVACY FOR GOVERNMENT');
});

test('invitation sentence spans a wrapped year; entry-pass labels are never the workshop title',()=>{
 const text='INVITATION LETTER\nYou are officially invited to attend the IEEE MTT-S BPC Engage South-East Asia Workshop\n2026 on November 5-6, 2026 at the MERALCO Multimedia Lecture Hall.\nIEEE MTT-S BPC Engage South-East Asia Workshop 2026\nDAY 1 ENTRY PASS\nSample Participant\nNovember 5-6, 2026\nIEEE MTT-S BPC Engage South-East Asia Workshop 2026\nDAY 2 ENTRY PASS';
 const d=draftInvitation(text);assert.equal(d.details.title,'IEEE MTT-S BPC Engage South-East Asia Workshop 2026');assert.equal(d.dateRange.startDate,'2026-11-05');assert.equal(d.dateRange.endDate,'2026-11-06');assert.doesNotMatch(d.purpose,/ENTRY PASS/);
});
