import { redirect } from 'next/navigation';
import {requirePermission} from '@/lib/auth/requirePermission';
import {hasPermission} from '@/lib/auth/permissions';
import Workbench from '@/components/analysis/Workbench';
import {analysisAiStatus} from '@/lib/analysis/ai.mjs';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{job?:string;case?:string;tier?:string;tab?:string}>}){
 const user=await requirePermission('USE_ANALYSIS');
 const p=await searchParams;
 if (p.tab === 'search') redirect('/person-search');
 const status=analysisAiStatus();
 const permitted=hasPermission(user.role,'USE_AI_DRAFT');
 const canAI=permitted&&status.enabled&&status.configured;
 const aiUnavailableReason=!permitted?'บัญชีนี้ไม่มีสิทธิ์ใช้ระบบเสนอร่างอัตโนมัติ':status.reason==='disabled'?'ผู้ดูแลยังไม่เปิดบริการเสนอร่างอัตโนมัติ':'ระบบยังไม่ได้ตั้งค่าคีย์ AI';
 return <Workbench initialJobId={p.job||null} caseId={p.case||null} initialTier={p.tier||null} canAI={canAI} aiUnavailableReason={canAI?null:aiUnavailableReason} aiModeLabel={status.modeLabel||null} canAttach={hasPermission(user.role,'EDIT_DRAFT')}/>;
}
