import 'server-only';
import prisma from '@/lib/db';
import {randomUUID} from 'node:crypto';
import {AlignmentType,Document,Paragraph,TextRun,Packer,HeadingLevel} from 'docx';
import {upgradeDocxBufferToNativeThai} from '@/lib/export/thaiDocxPolish';
import {analyze,buildAutoDraftSections,sections,normalizeName} from './engine.mjs';
import {proposeAnalysisSection} from './ai.mjs';
import {knowledge} from './knowledge.mjs';
import {storageRead,storageWrite,storageRemove,storageSignedRead} from './storage.mjs';
import {fail,hash,assertOwner,assertAssignment,cleanInput,validateCitations,invalidateDocument,boundedAppend,invalidateSource} from './safety.mjs';
import {CIRCULAR_2456_SOURCE,isSubGeneralLevel,resolveJobTier} from './subGeneralToInspectorData.mjs';
import {evaluateDeepReasoningRules} from './deepReasoningData.mjs';
import {searchAndComparePerson} from './personSearch.mjs';
const id=()=>randomUUID();
const now=()=>new Date().toISOString();
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIMES={pdf:'application/pdf',docx:DOCX,xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',txt:'text/plain',md:'text/plain',csv:'text/plain',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'};

function autoEnrichJobFromKnowledge(data,k){
 if(!k||!data)return data;
 data.references=Array.isArray(data.references)?[...data.references]:[];
 data.facts=Array.isArray(data.facts)?[...data.facts]:[];
 const fp=k.summary?.fingerprint||null;
 if(fp){
  data.bundle_version=k.summary.version;
  data.bundle_fingerprint=fp;
  data.references=data.references.map(r=>r.bundle_fingerprint&&r.bundle_fingerprint!==fp?{...r,bundle_fingerprint:fp}:r);
 }
 const tier=resolveJobTier(data);
 const normSubj=normalizeName(data.subject_name);
 if(normSubj&&tier!=='discipline_appeal'){
  let senMatches=(k.seniority||[]).filter(s=>normalizeName(s.source_name)===normSubj&&(!data.level||s.source_level===data.level)&&(!data.account||s.source_account===data.account));
  if(!senMatches.length){
   senMatches=(k.seniority||[]).filter(s=>normalizeName(s.source_name)===normSubj);
  }
  if(senMatches.length===1){
   const m=senMatches[0];
   if(!data.level&&m.source_level)data.level=m.source_level;
   if(!data.account&&m.source_account)data.account=m.source_account;
   if(!data.rank_position&&m.source_position)data.rank_position=m.source_position;
   if(!data.analysis_tier)data.analysis_tier=isSubGeneralLevel(data.level)?'sub_general_to_inspector':'general';
   if(!data.references.some(r=>r.kind==='seniority'&&normalizeName(r.label)===normSubj)){
    const pdf=k.summary.sources.find(s=>s.filename===m.source_pdf);
    data.references.push({...m,reviewed:true,reviewed_at:now(),auto_attached:true,role:'reference_data',source_sha256:pdf?.sha256||'',bundle_fingerprint:fp});
   }
  }
  const apptMatches=(k.appointments||[]).filter(a=>normalizeName(a.label||a.source_name||'')===normSubj);
  for(const a of apptMatches.slice(0,2)){
   if(!data.references.some(r=>r.id===a.id)){
    const pdf=k.summary.sources.find(s=>s.filename===a.source_pdf);
    data.references.push({...a,reviewed:true,reviewed_at:now(),auto_attached:true,role:'reference_data',source_sha256:pdf?.sha256||'',bundle_fingerprint:fp});
   }
  }
 }
 const hasLaw=data.references.some(r=>r.kind==='law'&&r.reviewed);
 if(!hasLaw&&k.all){
  let baselineIds=[];
  if(tier==='discipline_appeal'){
   baselineIds=[
    'order-515-2569-intro',
    'order-515-2569-clause-01',
    'order-515-2569-clause-02',
    'order-515-2569-clause-03',
    'order-515-2569-clause-06',
    'order-515-2569-clause-11',
    'order-515-2569-clause-12',
    'order-515-2569-clause-14',
    'order-515-2569-clause-15',
    'order-515-2569-clause-18',
    'order-515-2569-clause-19',
    'police-act-2565-sec-105',
    'police-act-2565-sec-112',
    'police-act-2565-sec-115',
    'police-act-2565-sec-116',
    'police-act-2565-sec-117',
    'police-act-2565-sec-119',
    'police-act-2565-sec-120',
    'police-act-2565-sec-124',
    'police-act-2565-sec-125',
    'police-act-2565-sec-126',
    'police-act-2565-sec-127',
    'police-act-2565-sec-131',
    'police-act-2565-sec-137',
    'police-act-2565-sec-138',
    'police-act-2565-sec-141',
    'police-act-2565-sec-142',
    'police-act-2565-sec-144',
    'kpkt-appeal-2567-rule-3',
    'kpkt-appeal-2567-rule-30',
    'kpkt-appeal-2567-rule-50',
    'kpkt-appeal-2567-rule-51',
    'kpkt-appeal-2567-rule-52',
    'ktr-discipline-2569-rule-2',
    'ktr-discipline-2569-rule-10',
    'ktr-discipline-2569-rule-36',
    'ktr-discipline-2569-rule-46',
    'ktr-discipline-2569-rule-65',
    'ktr-discipline-2569-rule-68',
    'ktr-discipline-2569-rule-75',
    'ktr-discipline-2569-rule-81',
    'ktr-discipline-2569-rule-102',
    'ktr-discipline-2569-rule-110',
    'ktr-discipline-2569-rule-113',
   ];
  }else{
   baselineIds=tier==='sub_general_to_inspector'
    ?['police-appointment-regulation-2567-p0007','police-appointment-regulation-2567-p0017','police-appointment-regulation-2567-p0021','police-appointment-regulation-2567-p0034','police-appointment-regulation-2567-p0039','police-appointment-regulation-2567-p0046','circular-2456-2569-intro','circular-2456-2569-clause-01','circular-2456-2569-clause-02','circular-2456-2569-clause-08','circular-2456-2569-clause-11','kpkt-grievance-2567-rule-8','kpkt-grievance-2567-rule-40','kpkt-grievance-2567-rule-63','kpkt-grievance-2567-rule-67']
    :['police-appointment-regulation-2567-p0007','police-appointment-regulation-2567-p0017','police-appointment-regulation-2567-p0026','police-appointment-regulation-2567-p0034','police-appointment-regulation-2567-p0038','police-appointment-regulation-2567-p0046','kpkt-grievance-2567-rule-8','kpkt-grievance-2567-rule-40','kpkt-grievance-2567-rule-63','kpkt-grievance-2567-rule-67'];
   const actChunks=(k.chunks||[]).filter(c=>c.document_id==='police-act-2565'&&/(มาตรา\s*(77|78|79|80|81|82|85|87|147|๗๗|๗๘|๗๙|๘๐|๘๑|๘๒|๘๕|๘๗|๑๔๗))/.test(`${c.label||''} ${c.text||''}`)).slice(0,5);
   for(const act of actChunks)baselineIds.unshift(act.id);
   const deepMatch=evaluateDeepReasoningRules(data,data.references);
   if(deepMatch.matched){
    for(const did of deepMatch.baselineIds){
     if(!baselineIds.includes(did))baselineIds.push(did);
    }
   }
  }
  for(const refId of baselineIds){
   const r=k.all.get(refId);
   if(r&&!data.references.some(x=>x.id===r.id)){
    const pdf=k.summary.sources.find(s=>s.filename===r.source_pdf);
    data.references.push({...r,reviewed:true,reviewed_at:now(),auto_attached:true,role:r.role||'law',source_sha256:pdf?.sha256||r.source_sha256||'',bundle_fingerprint:fp});
   }
  }
 }
 return data;
}

function dto(row){return {id:row.id,title:row.title,version:row.version,case_id:row.caseId,created_at:row.createdAt,updated_at:row.updatedAt,...row.contents};}
async function load(jobId,actor){const row=await prisma.analysisWorkspace.findUnique({where:{id:jobId}});assertOwner(row,actor);if(row.caseId&&actor.role!=='REGISTRY_OFFICER')assertAssignment(await prisma.case.findUnique({where:{id:row.caseId}}),actor);return row;}
async function save(row,j,actor,inputChange=false,event='UPDATED'){
 assertOwner(row,actor);
 if(j.data.external_case_ref!==row.contents.data.external_case_ref&&row.caseId)fail('งานที่เชื่อมสำนวนต้องคงเลขอ้างอิงเดิม');
 j.events=[{at:now(),actor:actor.id,kind:event},...(j.events||[])];if(j.events.length>1000)fail('ประวัติงานถึงขีดจำกัด กรุณาเริ่มงานต่อเนื่องใหม่',409);
 const {data,documents,revisions,runs,proposals,exports,events}=j;
 const result=await prisma.analysisWorkspace.updateMany({where:{id:row.id,lockRevision:row.lockRevision,ownerKey:row.ownerKey},data:{title:data.title,version:{increment:inputChange?1:0},lockRevision:{increment:1},contents:JSON.parse(JSON.stringify({data,documents,revisions,runs,proposals,exports,events}))}});
 if(result.count!==1)fail('งานถูกแก้ในหน้าต่างอื่น กรุณาเปิดงานใหม่ก่อนบันทึก',409);
 return dto(await load(row.id,actor));
}
function expected(p,j){if(p.version!==j.version)fail('ข้อมูลรุ่นเดิม กรุณาเปิดงานใหม่ก่อนบันทึก',409);}
function item(data){return {id:id(),created_at:now(),data};}
async function word(jobId,r){const draft=r.data;const FONT='TH SarabunPSK';const children=[new Paragraph({heading:HeadingLevel.TITLE,children:[new TextRun({text:'ร่างเบื้องต้น — ต้องตรวจทาน',font:FONT,size:36,bold:true})]}),new Paragraph({children:[new TextRun({text:draft.title||'',font:FONT,size:36,bold:true})]}),new Paragraph({children:[new TextRun({text:'เลขอ้างอิง '+(draft.external_case_ref||'-'),font:FONT,size:32})]}),new Paragraph({children:[new TextRun({text:'งาน '+jobId+' / ฉบับ '+r.id,font:FONT,size:32})]})];
 for(const name of sections){children.push(new Paragraph({heading:HeadingLevel.HEADING_1,children:[new TextRun({text:name,font:FONT,size:36,bold:true})]}));for(const line of String(draft.sections[name]||'ยังไม่มีข้อความ').split('\n'))children.push(new Paragraph({alignment:AlignmentType.THAI_DISTRIBUTE,children:[new TextRun({text:line,font:FONT,size:36})]}));}
 children.push(new Paragraph({heading:HeadingLevel.HEADING_1,children:[new TextRun({text:'แหล่งอ้างอิงและข้อมูลที่ยังขาด',font:FONT,size:36,bold:true})]}));
 for(const ref of draft.references)children.push(new Paragraph({children:[new TextRun({text:(ref.id||'')+' · '+(ref.label||'')+' · '+(ref.source_pdf||'')+' หน้า '+(ref.page||'-')+' · '+(ref.reviewed?'ตรวจข้อความแล้ว':'ยังไม่ตรวจ'),font:FONT,size:32})]}));
 for(const gap of draft.gaps)children.push(new Paragraph({children:[new TextRun({text:'ต้องตรวจ: '+gap,font:FONT,size:32})]}));
 const raw=await Packer.toBuffer(new Document({creator:'GPC',title:draft.title,description:'ร่างสำหรับตรวจทาน ไม่ใช่คำวินิจฉัยทางการ',styles:{default:{document:{run:{font:FONT,size:36}}}},sections:[{children}]}));
 return upgradeDocxBufferToNativeThai(raw,{fontFamily:FONT,sizePt:18});
}
async function exportRevision(row,j,revisionId,actor){
 const r=j.revisions.find(r=>r.id===revisionId);if(!r)fail('ไม่พบฉบับร่างของงานนี้',404);
 const existing=j.exports.find(e=>e.revision_id===r.id);if(existing)return existing;
 const bytes=await word(row.id,r),key='jobs/'+row.id+'/exports/'+id()+'.docx';
 await storageWrite(key,bytes,DOCX);
 const e={id:id(),revision_id:r.id,created_at:now(),sha256:hash(bytes),object_key:key};
 try{boundedAppend(j.exports,e);await save(row,j,actor,false,'DOCX_EXPORTED');return e;}catch(error){await storageRemove(key).catch(()=>console.error('ANALYSIS_EXPORT_ORPHAN'));throw error;}
}
export async function analysisService(parts,method,p,url,actor){
 if(parts[0]==='case-documents'&&parts.length===3&&method==='GET'){const c=await prisma.case.findUnique({where:{id:parts[1]}});assertAssignment(c,actor);const d=await prisma.caseDocument.findFirst({where:{id:parts[2],caseId:c.id,storageProvider:'supabase_analysis_storage'}});if(!d||!d.fileUrl.startsWith('jobs/'))fail('ไม่พบเอกสาร',404);const workspace=await prisma.analysisWorkspace.findUnique({where:{id:d.fileUrl.split('/')[1]}});if(!workspace||workspace.caseId!==c.id)fail('เอกสารไม่ตรงสำนวน',403);const exported=workspace.contents.exports.find(e=>e.object_key===d.fileUrl);if(!exported)fail('ไม่พบข้อมูลรับรองไฟล์',404);const bytes=await storageRead(d.fileUrl);if(hash(bytes)!==exported.sha256)fail('ไฟล์ไม่ผ่านการตรวจความครบถ้วน',503);return new Response(bytes,{headers:{'Content-Type':DOCX,'Content-Disposition':'attachment; filename="analysis-draft.docx"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
 if(parts[0]==='knowledge'&&method==='GET'){const k=await knowledge();if(parts[1]==='person-search'){return searchAndComparePerson(k,{q:url.searchParams.get('q')||'',level:url.searchParams.get('level')||'',account:url.searchParams.get('account')||'',order:url.searchParams.get('order')||'',birth_date:url.searchParams.get('birth_date')||'',tenure_date:url.searchParams.get('tenure_date')||'',current_position:url.searchParams.get('current_position')||'',previous_position:url.searchParams.get('previous_position')||''});}if(parts[1]==='search')return {results:k.search(url.searchParams.get('q'),url.searchParams.get('kind'))};if(parts[1]==='source'){const name=url.searchParams.get('name');const bytes=await k.source(name);const src=k.summary.sources.find(s=>s.filename===name);if(src?.object_key){const signed=await storageSignedRead(src.object_key);return new Response(null,{status:302,headers:{Location:signed,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});}return new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Disposition':'inline; filename="'+String(name||'source.pdf').replace(/[^a-zA-Z0-9._-]/g,'_')+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}return k.summary;}
 if(parts[0]==='case'&&method==='GET'){const c=await prisma.case.findUnique({where:{id:parts[1]},select:{id:true,subject:true,blackNumber:true,petitionerName:true,ownerId:true,legalOfficerId:true,committeeOwnerName:true,legalOfficerName:true}});if(actor.role==='REGISTRY_OFFICER'){if(!c)fail('ไม่พบสำนวน',404);}else assertAssignment(c,actor);return {id:c.id,subject:c.subject,blackNumber:c.blackNumber,petitionerName:c.petitionerName};}
 if(parts[0]!=='jobs')fail('ไม่พบเส้นทาง',404);
 if(parts.length===1&&method==='GET'){const rows=await prisma.analysisWorkspace.findMany({where:actor.role==='ADMIN'?{}:{ownerKey:actor.id},select:{id:true,title:true,version:true,createdAt:true,updatedAt:true},orderBy:{updatedAt:'desc'},take:200});return {jobs:rows.map(r=>({id:r.id,title:r.title,version:r.version,created_at:r.createdAt,updated_at:r.updatedAt}))};}
 if(parts.length===1&&method==='POST'){
  let k;try{k=await knowledge();}catch{}const data=autoEnrichJobFromKnowledge(cleanInput(p,{references:[],facts:[],bundle_version:k?.summary.version||null,bundle_fingerprint:k?.summary.fingerprint||null}),k);
  let caseId=null;if(p.case_id){const c=await prisma.case.findUnique({where:{id:p.case_id}});if(actor.role==='REGISTRY_OFFICER'){if(!c)fail('ไม่พบสำนวน',404);}else assertAssignment(c,actor);if(data.external_case_ref!==c.blackNumber)fail('เลขอ้างอิงไม่ตรงสำนวน');caseId=c.id;}
  const row=await prisma.analysisWorkspace.create({data:{ownerKey:actor.id,caseId,title:data.title,contents:{data,documents:[],revisions:[],runs:[],proposals:[],exports:[],events:[{kind:'JOB_CREATED',actor:actor.id,at:now()}]}}});return dto(row);
 }
 const row=await load(parts[1],actor),j=dto(row),action=parts[2];
 if(!action&&method==='GET')return j;
 if(!action&&method==='PUT'){expected(p,j);let k;try{k=await knowledge();}catch{}j.data=autoEnrichJobFromKnowledge(cleanInput(p,j.data),k);return save(row,j,actor,true,'INPUT_SAVED');}
 if(action==='documents'){
  if(method==='GET'){const d=j.documents.find(d=>d.id===parts[3]);if(!d)fail('ไม่พบเอกสาร',404);return new Response(await storageRead(d.object_key),{headers:{'Content-Type':d.mime,'Content-Disposition':'attachment','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
  expected(p,j);
  if(method==='POST'){if(j.documents.length>=30)fail('รับเอกสารสูงสุด 30 ฉบับต่อหนึ่งงาน');const name=String(p.name||'').replace(/[\\/\x00-\x1f]/g,'_').slice(0,180),ext=name.split('.').pop().toLowerCase();if(!MIMES[ext]||typeof p.base64!=='string'||!/^[A-Za-z0-9+/=\r\n]+$/.test(p.base64))fail('ไฟล์ไม่ถูกต้อง');const bytes=Buffer.from(p.base64,'base64');if(!bytes.length||bytes.length>3*1024*1024)fail('รับไฟล์ขนาดไม่เกิน 3 MB');const docId=id(),key='jobs/'+row.id+'/documents/'+docId+'.'+ext;const text=['txt','md','csv'].includes(ext)?bytes.toString('utf8').slice(0,160000):'';const d={id:docId,name,mime:MIMES[ext],sha256:hash(bytes),object_key:key,data:{version:1,text,reviewed:false,status:text?'EXTRACTED_NEEDS_REVIEW':'UNRESOLVED_NEEDS_TRANSCRIPTION',truncated:['txt','md','csv'].includes(ext)&&bytes.toString('utf8').length>160000,error:text?null:'โปรดถอดและตรวจข้อความจากต้นฉบับก่อนใช้วิเคราะห์'}};await storageWrite(key,bytes,d.mime);try{j.documents.push(d);return await save(row,j,actor,true,'DOCUMENT_UPLOADED');}catch(e){await storageRemove(key).catch(()=>console.error('ANALYSIS_DOCUMENT_ORPHAN'));throw e;}}
  if(method==='PUT'){const d=j.documents.find(d=>d.id===parts[3]);if(!d)fail('ไม่พบเอกสาร',404);if(typeof p.text!=='string'||p.text.length>160000||(p.reviewed&&!p.text.trim()))fail('ข้อความไม่ถูกต้อง');invalidateDocument(j,d.id);d.data={...d.data,text:p.text,reviewed:p.reviewed===true,version:d.data.version+1,status:p.reviewed?'HUMAN_REVIEWED':'EXTRACTED_NEEDS_REVIEW',reviewed_at:p.reviewed?now():null};return save(row,j,actor,true,'DOCUMENT_REVIEWED');}
 }
 if(action==='references'){
  expected(p,j);
  if(method==='POST'){const k=await knowledge(),r=k.all.get(p.source_id);if(!r)fail('ไม่พบแหล่งในฐานปัจจุบัน');const pdf=k.summary.sources.find(s=>s.filename===r.source_pdf);const page=Number(p.page||r.page);if(!pdf||!Number.isInteger(page)||page<1||page>pdf.page_count||p.reviewed!==true||typeof p.text!=='string'||!p.text.trim()||p.text.length>50000)fail('ตรวจต้นฉบับ ระบุหน้า และยืนยันข้อความก่อน');if(r.kind==='seniority'&&normalizeName(r.label)!==normalizeName(j.data.subject_name)&&p.comparison!==true)fail('ชื่อไม่ตรงบุคคลของงาน');const ref={...r,text:p.text.trim(),page,reviewed:true,reviewed_at:now(),role:r.kind==='precedent'?'reference_only':r.kind==='law'?'law':'reference_data',source_sha256:pdf.sha256,bundle_fingerprint:k.summary.fingerprint};invalidateSource(j,r.id);j.data.references=[...j.data.references.filter(x=>x.id!==r.id),ref];j.data.bundle_version=k.summary.version;j.data.bundle_fingerprint=k.summary.fingerprint;return save(row,j,actor,true,'SOURCE_APPROVED');}
  if(method==='DELETE'){j.data.references=j.data.references.filter(r=>r.id!==p.source_id);j.data.facts=j.data.facts.map(f=>({...f,citations:f.citations.filter(x=>x!==p.source_id),status:f.citations.includes(p.source_id)?'unresolved':f.status}));if(j.data.manual_seniority?.id===p.source_id)j.data.manual_seniority=null;if(j.data.vacancies&&(j.data.vacancies.rule_reference===p.source_id||j.data.vacancies.vacancy_reference===p.source_id))j.data.vacancies=null;return save(row,j,actor,true,'SOURCE_REMOVED');}
 }
 if(action==='manual-seniority'&&method==='POST'){
  expected(p,j);
  const k=await knowledge();
  const a=k.accounts.find(a=>a.source_level===p.level&&a.source_account===p.account);
  const subGen=isSubGeneralLevel(p.level)||a?.tier==='sub_general_to_inspector';
  const totalPop=subGen?Number(p.total_suitable_population||a?.total_suitable_population||0):Number(a?.total_suitable_population||0);
  if(!a||p.verified!==true||!normalizeName(j.data.subject_name)||normalizeName(p.name)!==normalizeName(j.data.subject_name)||!Number.isInteger(p.order)||p.order<1||!Number.isInteger(totalPop)||totalPop<1||p.order>totalPop||!Number.isInteger(p.page)||p.page<1)fail('ชื่อ บัญชี ลำดับ จำนวนผู้เหมาะสม หรือหน้าต้นฉบับไม่ถูกต้อง');
  if(!subGen&&(p.page<a.source_page_start||p.page>a.source_page_end))fail('หน้า PDF ไม่ตรงช่วงหน้าของบัญชีอาวุโสระดับนายพล');
  const srcPdf=subGen?CIRCULAR_2456_SOURCE.filename:k.summary.exclusive_seniority_source;
  const srcMeta=k.summary.sources.find(s=>s.filename===srcPdf)||CIRCULAR_2456_SOURCE;
  const unitLabel=p.unit_name?` (${String(p.unit_name).trim()})`:'';
  const r={id:'manual-seniority-'+row.id,kind:'seniority',role:'reference_data',label:p.name,text:`${p.name} ${String(p.position||'')} ลำดับ ${p.order} จาก ${totalPop}${unitLabel}`.trim(),source_pdf:srcPdf,page:p.page,source_level:p.level,source_account:p.account,unit_name:p.unit_name||j.data.unit_name||'',seniority_order:p.order,total_suitable_population:totalPop,verified:true,reviewed:true,bundle_fingerprint:k.summary.fingerprint,source_sha256:srcMeta.sha256};
  invalidateSource(j,r.id);j.data.manual_seniority=r;j.data.references=[...j.data.references.filter(x=>x.id!==r.id),r];j.data.bundle_version=k.summary.version;j.data.bundle_fingerprint=k.summary.fingerprint;return save(row,j,actor,true,'MANUAL_SENIORITY_VERIFIED');
 }
 if(action==='facts'&&method==='POST'){expected(p,j);if(!Array.isArray(p.facts)||p.facts.length>200)fail('ข้อเท็จจริงไม่ถูกต้อง');j.data.facts=p.facts.map(f=>{if(typeof f.text!=='string'||!f.text.trim()||f.text.length>10000||!['assertion','established','unresolved'].includes(f.status))fail('ข้อเท็จจริงไม่ถูกต้อง');validateCitations(f.citations,j);if(f.status==='established'&&!f.citations.length)fail('ข้อเท็จจริงที่ยืนยันต้องมีแหล่ง');return {id:typeof f.id==='string'?f.id:id(),text:f.text.trim(),status:f.status,citations:f.citations};});return save(row,j,actor,true,'FACTS_SAVED');}
 if(action==='vacancy-source'&&method==='POST'){expected(p,j);const d=j.documents.find(d=>'doc-'+d.id===p.document_id&&d.data.reviewed);if(!d||typeof p.text!=='string'||!p.text.trim()||p.text.length>10000||typeof p.page!=='string'||!p.page||p.reviewed!==true)fail('ตรวจเอกสารตำแหน่งว่างและระบุหน้า/เซลล์ก่อน');const r={id:'vacancy-'+d.id,kind:'vacancy',role:'reference_data',label:d.name+' ตำแหน่งว่างจริง',text:p.text,page:p.page,source_pdf:d.name,document_id:d.id,source_sha256:d.sha256,reviewed:true,reviewed_at:now()};invalidateSource(j,r.id);j.data.references=[...j.data.references.filter(x=>x.id!==r.id),r];return save(row,j,actor,true,'VACANCY_SOURCE_SAVED');}
 if(action==='vacancies'&&method==='POST'){expected(p,j);if(!Number.isSafeInteger(p.value)||p.value<0||p.value>10000||p.applies!==true||!j.data.references.some(r=>r.id===p.vacancy_reference&&r.reviewed&&r.kind==='vacancy')||!j.data.references.some(r=>r.id===p.rule_reference&&r.reviewed&&r.kind==='law'))fail('ต้องยืนยันตำแหน่งว่างจริงและหลักเกณฑ์ที่ตรวจแล้ว');j.data.vacancies={value:p.value,vacancy_reference:p.vacancy_reference,rule_reference:p.rule_reference,applies:true};return save(row,j,actor,true,'VACANCIES_SAVED');}
 if(action==='analyze'&&method==='POST'){const k=await knowledge();j.data=autoEnrichJobFromKnowledge(j.data,k);boundedAppend(j.runs,item({...analyze(j,j.documents,k),input_snapshot:j.data,document_snapshot:j.documents.map(d=>({id:d.id,sha256:d.sha256,version:d.data.version,reviewed:d.data.reviewed,text:d.data.text}))}));return save(row,j,actor,false,'ANALYSIS_RUN');}
 if(action==='auto-draft'&&method==='POST'){expected(p,j);const k=await knowledge();j.data=autoEnrichJobFromKnowledge(j.data,k);const res=analyze(j,j.documents,k);const autoSections=res.auto_draft_sections||buildAutoDraftSections(j,j.documents,k,res);boundedAppend(j.revisions,item({sections:autoSections,job_version:j.version,bundle_version:j.data.bundle_version,bundle_fingerprint:j.data.bundle_fingerprint,title:j.data.title,external_case_ref:j.data.external_case_ref,references:[...j.data.references,...j.documents.map(d=>({id:'doc-'+d.id,label:d.name,source_pdf:d.name,reviewed:d.data.reviewed,sha256:d.sha256,document_version:d.data.version,text:d.data.text}))],gaps:res.gaps,created_by:actor.id,template_version:'analysis-auto-draft-v1'}));return save(row,j,actor,false,'AUTO_DRAFT_CREATED');}
 if(action==='drafts'&&method==='POST'){expected(p,j);const texts={};for(const s of sections){if(typeof p.sections?.[s]!=='string'||p.sections[s].length>60000)fail('ข้อความร่างไม่ถูกต้อง');texts[s]=p.sections[s];}let gaps=['ฐานอ้างอิงยังไม่พร้อม ต้องตรวจโดยผู้รับผิดชอบ'];try{const k=await knowledge();j.data=autoEnrichJobFromKnowledge(j.data,k);gaps=analyze(j,j.documents,k).gaps;}catch{}boundedAppend(j.revisions,item({sections:texts,job_version:j.version,bundle_version:j.data.bundle_version,bundle_fingerprint:j.data.bundle_fingerprint,title:j.data.title,external_case_ref:j.data.external_case_ref,references:[...j.data.references,...j.documents.map(d=>({id:'doc-'+d.id,label:d.name,source_pdf:d.name,reviewed:d.data.reviewed,sha256:d.sha256,document_version:d.data.version,text:d.data.text}))],gaps,created_by:actor.id,template_version:'analysis-web-draft-v1'}));return save(row,j,actor,false,'DRAFT_REVISION_SAVED');}
 if(action==='propose'&&method==='POST'){
  expected(p,j);const k=await knowledge();j.data=autoEnrichJobFromKnowledge(j.data,k);const proposal=await proposeAnalysisSection({job:j,documents:j.documents,knowledge:k,section:p.section,userId:actor.id});
  const latest=await prisma.analysisWorkspace.findUnique({where:{id:row.id},select:{lockRevision:true,version:true}});
  if(!latest||latest.lockRevision!==row.lockRevision||latest.version!==j.version)fail('ข้อมูลเปลี่ยนระหว่าง AI ร่าง ยกเลิกข้อเสนอและเริ่มใหม่',409);
  boundedAppend(j.proposals,item(proposal));return save(row,j,actor,false,'AI_PROPOSAL_CREATED');
 }
 if(action==='export'&&method==='POST'){const e=await exportRevision(row,j,p.revision_id,actor);return {export_id:e.id,url:'/api/analysis/jobs/'+row.id+'/export/'+e.id,sha256:e.sha256};}
 if(action==='export'&&method==='GET'){const e=j.exports.find(e=>e.id===parts[3]);if(!e)fail('ไม่พบไฟล์ส่งออก',404);const bytes=await storageRead(e.object_key);if(hash(bytes)!==e.sha256)fail('ไฟล์ส่งออกไม่ผ่านการตรวจความครบถ้วน',503);return new Response(bytes,{headers:{'Content-Type':DOCX,'Content-Disposition':'attachment; filename="analysis-draft.docx"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
 if(action==='attach'&&method==='POST'){
  if(!row.caseId||p.confirmed!==true)fail('ตรวจฉบับร่างและยืนยันการแนบเข้าสำนวนก่อน');const revision=j.revisions.find(r=>r.id===p.revision_id);if(!revision)fail('ไม่พบฉบับร่าง',404);assertAssignment(await prisma.case.findUnique({where:{id:row.caseId}}),actor);const e=await exportRevision(row,j,p.revision_id,actor);
  const docId=hash(row.id+'|'+revision.id).slice(0,32);return prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT "id" FROM "Case" WHERE "id"=${row.caseId} FOR UPDATE`;const linkedCase=await tx.case.findUnique({where:{id:row.caseId}});assertAssignment(linkedCase,actor);if(linkedCase.blackNumber!==revision.data.external_case_ref)fail('เลขสำนวนเปลี่ยน ต้องตรวจร่างใหม่ก่อนแนบ',409);const current=await tx.analysisWorkspace.findUnique({where:{id:row.id}});assertOwner(current,actor);const unchanged=current.contents.revisions.find(r=>r.id===revision.id);if(JSON.stringify(unchanged)!==JSON.stringify(revision))fail('ร่างเปลี่ยน กรุณาตรวจใหม่',409);const old=await tx.caseDocument.findUnique({where:{id:docId}});if(old)return {reused:true,document_id:old.id};const d=await tx.caseDocument.create({data:{id:docId,caseId:row.caseId,title:'ร่างจากส่วนวิเคราะห์ · '+revision.data.title,type:'analysis_draft',fileUrl:e.object_key,storageProvider:'supabase_analysis_storage',fileName:'analysis-'+revision.id+'.docx',mimeType:DOCX,sourceStatus:'analysis_draft_needs_review',uploadedByUserId:actor.id}});await tx.caseEvent.create({data:{caseId:row.caseId,actorName:actor.name||'ผู้รับผิดชอบ',action:'แนบร่างจากส่วนวิเคราะห์ (รอตรวจ) งาน '+row.id+' ฉบับ '+revision.id}});return {reused:false,document_id:d.id};});
 }
 fail('ไม่พบวิธีหรือเส้นทาง',404);
}
