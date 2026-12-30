import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/shared/primitive/Modal';
import { Button } from '@/shared/primitive/Button';
import { MarkdownView } from '@/shared/primitive/MarkdownView';
import { describeGenerationError } from '../api/generationError';
import { isGenerationActive, useGenerationAction, useGenerationCandidate, useGenerationJobs, type GenerationKind } from '../api/generation';
import { readConversationModel } from '../teacher/modelSelection';
import s from './GenerationControl.module.css';
import { t } from '@/shared/lib/i18n';

const names = {review: '复习稿', practice: '练习题'};
const phases = {waiting:'排队中',preparing:'准备中',generating:'生成中',validating:'校验中',publishing:'保存中',done:'完成'};
const finished = {succeeded:'已完成',failed:'生成失败',cancelled:'已取消',interrupted:'已中断'};
export function GenerationControl({slug, kind, disabled = false}: {slug:string;kind:Exclude<GenerationKind,'discipline-map'>;disabled?:boolean}) {
 const [open,setOpen]=useState(false), [count,setCount]=useState(10);
 const jobs=useGenerationJobs(slug), action=useGenerationAction(slug);
 const operation=useRef<{intent:string;id:string}>();
 const candidates=[...(jobs.data?.jobs??[])].filter(item=>item.kind===kind).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
 const job=candidates.find(isGenerationActive)??candidates[0];
 const active=Boolean(job&&isGenerationActive(job));
 const [candidateOpen,setCandidateOpen]=useState(false);
 const candidate=useGenerationCandidate(slug,job?.id,candidateOpen);
 useEffect(()=>{setCandidateOpen(false);},[slug,kind,job?.id]);
 const exportCandidate=()=>{
  if(!candidate.data)return;
  const url=URL.createObjectURL(new Blob([candidate.data.content],{type:'text/plain;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=`generation-draft-${job?.id}.txt`;anchor.click();URL.revokeObjectURL(url);
 };
 useEffect(()=>{if(open){operation.current=undefined;action.reset();}},[open]);
 const submit=()=>{
  const providerId = readConversationModel(slug);
  const request={kind,...(providerId?{providerId}:{}),...(kind==='practice'?{questionCount:count}:{})};
  const intent=JSON.stringify(request);
  if(operation.current?.intent!==intent)operation.current={intent,id:crypto.randomUUID()};
  action.mutate({request:{...request,operationId:operation.current.id}},{onSuccess:()=>setOpen(false)});
 };
 const measured=job&&!job.progress?.indeterminate&&Number(job.progress?.totalUnits)>0;
 return <div className={s.control}>
  {!active&&<Button size="sm" disabled={disabled} onClick={()=>setOpen(true)}>{t('生成')}{t(names[kind])}</Button>}
  {job&&(job.status==='queued'||job.status==='running'?<div className={s.loading}>
   <div className={s.progress} role="status">
    <strong>{t(names[kind])} · {t(phases[job.phase])}</strong>
    <progress aria-label={t('{p0}处理进度', { p0: t(names[kind]) })} max={measured?job.progress.totalUnits:undefined} value={measured?job.progress.completedUnits:undefined}/>
    {measured&&<small>{job.progress.completedUnits}/{job.progress.totalUnits} {job.progress.unitLabel}</small>}
   </div>
   <Button size="sm" variant="ghost" disabled={action.isPending} onClick={()=>action.mutate({id:job.id,action:'cancel'})}>{t('取消生成')}</Button>
  </div>:<div className={s.result} data-status={job.status}>
   <div className={s.progress} role="status">
    <strong>{t(finished[job.status])}</strong>
    {job.errorCode&&<small>{job.validation?.message?t(job.validation.message):describeGenerationError(job.errorCode)}</small>}
    {job.status==='succeeded'&&job.checkpoint?.hasMoreConversation&&<small>{t('本批已保存，还有对话可继续')}{kind==='practice'?t('生成下一轮'):t('总结')}。</small>}
   </div>
   {(job.status==='failed'||job.status==='interrupted')&&<Button size="sm" variant="ghost" disabled={disabled||action.isPending} onClick={()=>action.mutate({id:job.id,action:'retry',operationId:crypto.randomUUID()})}>{t('重试')}</Button>}
   {job.candidateAvailable&&<Button size="sm" variant="ghost" onClick={()=>setCandidateOpen(true)}>{t('查看失败草稿')}</Button>}
  </div>)}
  {!open&&action.isError&&<span role="alert">{describeGenerationError(action.error)}</span>}
  <Modal open={open} onOpenChange={setOpen} title={t('生成{p0}', { p0: t(names[kind]) })}
   description={kind==='review'?t('从上次保存的位置继续总结，新内容融入原稿。'):t('生成独立的新一轮练习，旧轮次保留，可分页阅读。')}
   footer={<Button variant="primary" onClick={submit} loading={action.isPending} disabled={active}>{action.isPending?t('提交中…'):t('开始生成')}</Button>}>
   <div className={s.fields}>
    {kind==='practice'&&<label>{t('题数')}<input type="number" min={1} max={50} value={count} onChange={event=>setCount(Math.max(1,Math.min(50,Number(event.target.value)||1)))}/></label>}
    <small>{t('系统模型使用你的账号模型额度。自配 API 或已登录的模型服务使用对应服务的额度。')}</small>
    {action.isError&&<p role="alert">{describeGenerationError(action.error)}</p>}
   </div>
  </Modal>
  <Modal open={candidateOpen} onOpenChange={setCandidateOpen} title={t('失败草稿')} description={t('已保留这次模型返回的正文，查看和导出不会调用模型。')} size="lg" footer={<Button disabled={!candidate.data} onClick={exportCandidate}>导出原始返回</Button>}>
   {job?.validation&&<p role="status">{t(job.validation.message)}</p>}
   {candidate.isLoading?<p>{t('正在读取本地草稿…')}</p>:candidate.isError?<p role="alert">{t('草稿读取失败，请重试。')}<button type="button" onClick={()=>void candidate.refetch()}>{t('重试读取')}</button></p>:candidate.data&&<div className={s.draft}>{candidate.data.overviewMarkdown?<MarkdownView source={candidate.data.overviewMarkdown}/>:<pre>{candidate.data.content}</pre>}</div>}
  </Modal>
 </div>;
}
