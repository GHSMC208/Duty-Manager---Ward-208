/// <reference types="vite/client" />
import React,{useState,useEffect} from 'react'
import {createClient} from '@supabase/supabase-js'
import App from './App'
import {MONTHS} from './constants'
import type {StaffMember,Assignment,RosterConfig} from './types'
const {VITE_SUPABASE_URL:url,VITE_SUPABASE_PUBLISHABLE_KEY:key}=import.meta.env
const db=url&&key?createClient(url,key,{auth:{persistSession:false,detectSessionInUrl:false}}):null
const button="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
const field="border rounded-lg p-2 text-slate-900 bg-white min-w-0"
const card="bg-white text-slate-800 border rounded-2xl p-5 space-y-4 shadow-sm"
async function run(q:any){
 const {data,error}=await q
 if(error) throw Error(error.message)
 return data
}
function report(e:any){alert(e.message || 'Connection failed. Please try again.')}
export function logout(){db.auth.signOut({scope:'local'}).finally(()=>location.reload())}
export default function Cloud(){
 const [session,set]=useState<any>(),[message,msg]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>{if(!db)return
 const {data}=db.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')set(null)})
 return ()=>data.subscription.unsubscribe()
 },[])
 async function login(e:React.FormEvent<HTMLFormElement>){
 e.preventDefault()
 const f=new FormData(e.currentTarget)
 wait(true);msg('')
 try{
 const {user}=await run(db.auth.signInWithPassword({email:String(f.get('email')).trim(),password:String(f.get('password'))}))
 const member=await run(db.from('w208_members').select('*').eq('id',user.id).maybeSingle())
 if(!member)throw Error('Ward access is not enabled. Contact the supervisor.')
 const draft=member.role==='admin'?await run(db.from('w208_draft').select('*').single()):null
 set({member:{...member,email:user.email},draft})
 }catch(err:any){msg(err.message);await db.auth.signOut({scope:'local'})}finally{wait(false)}
 }
 if(db&&new URLSearchParams(location.hash.slice(1)).get("type")==="recovery")return <Password recovery/>
 if(session)return session.draft?<App initial={session.draft} account={session.member}/>:<Staff/>
 return <main className="min-h-screen bg-slate-900 grid place-items-center p-5">
 <form onSubmit={login} className={card+" w-full max-w-sm sm:p-8"}>
 <p className="font-bold text-teal-700 tracking-widest text-xs">CARDIAC CARE  /  WARD 208</p>
 <h1 className="text-3xl font-bold">Duty Manager</h1>
 <label className="block">Email<input className={field+' w-full'} name="email" type="email" autoComplete="username" required/></label>
 <label className="block">Password<input className={field+' w-full'} name="password" type="password" autoComplete="current-password" required/></label>
 <button className={button+' w-full'} disabled={!db||busy}>{busy?'Signing in…':'Sign in'}</button>
 <p role="alert" className="text-red-700 text-sm">{db?message:'Configure both Supabase variables in Vercel and redeploy.'}</p>
 <p className="text-sm text-slate-500">Sign in again after a refresh. Contact your supervisor for access.</p>
 </form></main>
}
export function Controls({data,revision,shifts,restore}:{
 data:{staff:StaffMember[],config:RosterConfig,assignments:Assignment[],ward:any,users:any[]},revision:number,shifts:Assignment[],restore:(s:StaffMember[])=>void}){
 const [rev,change]=useState(revision),[busy,wait]=useState(false),[saved,mark]=useState(revision?JSON.stringify(data):''),[status,msg]=useState('')
 const serialized=JSON.stringify(data),dirty=serialized!==saved
 const month=data.config.year+'-'+String(MONTHS.indexOf(data.config.month)+1).padStart(2,'0')
 useEffect(()=>{if(!dirty)return
 const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
 window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn)},[dirty])
 async function save(publish:boolean){
 if(publish&&!confirm('Publish '+month+' to all Ward 208 members? This replaces any previous publication for this month.'))return
 wait(true);msg('')
 try{
 const rows=data.staff.filter(s=>!s.isInactive).map(s=>({name:s.name,days:Object.fromEntries(shifts.filter(a=>a.staffId===s.id&&a.date.startsWith(month+'-')).map(a=>[a.date.slice(-2),a.shift]))}))
 if(publish&&!rows.some(r=>Object.keys(r.days).length))throw Error('No duties to publish for this month.')
 const next=await run(db.rpc('w208_save',{expected:rev,payload:data,period:publish?month:null,snapshot:publish?rows:null}))
 change(next);mark(serialized)
 if(publish){
 msg('Published '+month)
 }else msg('Draft saved')
 }catch(e:any){msg(e.message)}finally{wait(false)}
 }
 function migrate(){
 try{
 const list=JSON.parse(localStorage.getItem('hospital_ward_208_staff_v1')||'null')
 if(!Array.isArray(list)||!list.length||!list.every(x=>x.id&&x.name))throw Error('No previous directory on this browser and domain. Use Staff Directory to import CSV.')
 if(confirm('Load '+list.length+' staff from this browser? Review before saving.'))restore(list)
 }catch(e){report(e)}
 }
 return <div className="no-print bg-slate-900 text-white px-5 py-3 flex items-center flex-wrap gap-3 text-sm">
 <Password/><strong>Ward 208 · {dirty?'Unsaved changes':'Saved'} · v{rev}</strong>
 <button className={button} disabled={busy} onClick={()=>save(false)}>Save draft</button>
 <button className={button} disabled={busy} onClick={()=>save(true)}>Save & publish {month}</button>
 {!rev&&!data.staff.length&&<button onClick={migrate}>Load previous staff from this browser</button>}
 <span role="status">{busy?'Saving…':status}</span></div>
}
async function adminCall(body:any){
 const {session}=await run(db.auth.getSession())
 if(!session)throw Error('Sign in again.')
 const r=await fetch('/api/ward-users',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify(body)})
 if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Deploy the api folder to Vercel to enable new logins.')
 const data=await r.json()
 if(!r.ok)throw Error(data.error||'Account service unavailable.')
 return data
}
export function Access({account}:{account:any}){
 const [members,list]=useState<any[]>([]),[emails,setEmails]=useState<Record<string,string>>({})
 const [notice,msg]=useState(''),[warning,warn]=useState(''),[busy,wait]=useState(false)
 const [mode,show]=useState(''),[query,search]=useState('')
 async function load(){
  list(await run(db.from('w208_members').select('*').order('name')))
  try{setEmails((await adminCall({action:'list'})).emails);warn('')}
  catch(e:any){warn(e.message)}
 }
 useEffect(()=>{load().catch(report)},[])
 async function perform(work:()=>Promise<string>){
  if(busy)return
  wait(true);msg('')
  try{const text=await work();msg(text);await load()}catch(e:any){msg(e.message)}finally{wait(false)}
 }
 function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault()
  const form=e.currentTarget
  const fields=Object.fromEntries(new FormData(form)) as Record<string,string>
  fields.name=fields.name.trim()
  if(!fields.name)return msg('Enter a name.')
  const dest=fields.email||fields.id
  if(!confirm('Grant '+fields.role+' access to '+fields.name+' ('+dest+')? '+(fields.role==='admin'?'Admins can manage every ward account and roster.':'')))return
  perform(async()=>{
   if(mode==='new')await adminCall({action:'create',...fields})
   else await run(db.from('w208_members').insert(fields))
   form.reset();show('');search('')
   return 'Access granted to '+fields.name+'. '+(mode==='new'?'Share the initial password privately. No email was sent.':'')
  })
 }
 function update(m:any,patch:any){
  if(m.id===account.id)return
  const change=patch.name?'Rename to '+patch.name:patch.role?'Change role to '+patch.role:patch.enabled?'Restore access':'Suspend access'
  if(!confirm(change+' for '+m.name+' ('+(emails[m.id]||m.id)+')?'))return
  perform(async()=>{
   await run(db.from('w208_members').update(patch).eq('id',m.id).select().single())
   return 'Ward access updated.'
  })
 }
 const minor='text-sm font-semibold rounded-lg border px-3 py-2 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50'
 const filtered=members.filter(m=>(m.name+' '+(emails[m.id]||'')).toLowerCase().includes(query.trim().toLowerCase()))
 return <div className="space-y-5"><section className={card}>
 <div className="flex flex-wrap items-center gap-3"><div className="flex-1"><h2 className="font-bold text-xl">Ward access</h2>
 <p className="text-sm text-slate-500">{members.filter(m=>m.enabled).length} active · {members.filter(m=>!m.enabled).length} suspended</p></div>
 <button disabled={busy} className={minor} onClick={()=>load().catch(report)}>Refresh</button>
 <button disabled={busy} className={minor} onClick={()=>show('link')}>Link existing login</button>
 <button disabled={busy} className={button} onClick={()=>{show('new');msg('')}}>+ Add new user</button></div>
 {warning&&<p role="alert" className="text-amber-800">{warning}</p>}
 {mode&&<form key={mode} onSubmit={submit} className="bg-slate-50 border rounded-xl p-4 space-y-4">
 <h3 className="font-bold">{mode==='new'?'Create a login':'Link a verified Supabase account'}</h3>
 <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm">
 <label>Full name<input required maxLength={100} className={field+' block w-full mt-1'} name="name"/></label>
 {mode==='new'?<>
 <label>Email<input required type="email" autoComplete="off" name="email" className={field+' block w-full mt-1'}/></label>
 <label>Initial password<input required minLength={12} maxLength={72} name="password" type="password" placeholder="At least 12 characters" autoComplete="new-password" className={field+' block w-full mt-1'}/></label>
 </>:<label>Verified Auth UID<input required name="id" className={field+' block w-full mt-1'}/></label>}
 <label>Access level<select name="role" className={field+' block w-full mt-1'}><option value="staff">Staff</option><option value="admin">Administrator</option></select></label></div>
 {mode==='new'&&<label className="flex gap-2 items-center text-sm"><input type="checkbox" required/>I verified the email belongs to this person. Login will be enabled immediately without a verification email.</label>}
 <div className="flex gap-3"><button disabled={busy} className={button}>{mode==='new'?'Create user':'Grant access'}</button>
 <button type="button" disabled={busy} className={minor} onClick={()=>show('')}>Cancel</button></div></form>}
 <p role="status" className="font-semibold text-teal-800 break-words">{busy?'Working…':notice}</p>
 <input className={field+' w-full sm:max-w-md'} type="search" placeholder="Search name or email" value={query} onChange={e=>search(e.target.value)}/>
 {filtered.map(m=><div className="flex flex-wrap items-center gap-3 border-t pt-4" key={m.id}>
 <div className="flex-1 min-w-48 break-words"><strong>{m.name} {m.id===account.id?'(you)':''}</strong><div className="text-sm text-slate-500">{emails[m.id]||m.id}</div></div>
 <span className="text-sm font-semibold capitalize">{m.role}</span><span className={m.enabled?'text-teal-700':'text-red-700'}>{m.enabled?'Active':'Suspended'}</span>
 {m.id!==account.id&&<>
 <button disabled={busy} className={minor} onClick={()=>{const name=prompt('New display name',m.name)?.trim();if(name&&name!==m.name&&name.length<=100)update(m,{name})}}>Rename</button>
 <button disabled={busy} className={minor} onClick={()=>update(m,{role:m.role==='admin'?'staff':'admin'})}>Make {m.role==='admin'?'staff':'admin'}</button>
 <button disabled={busy} className={minor} onClick={()=>update(m,{enabled:!m.enabled})}>{m.enabled?'Suspend':'Restore'}</button></>}
 {emails[m.id]&&m.enabled&&<button disabled={busy} className={minor} onClick={()=>{
 const email=emails[m.id]
 if(confirm('Send password reset email to '+email+'?'))perform(async()=>{await run(db.auth.resetPasswordForEmail(email,{redirectTo:location.origin}));return 'Reset requested. Check the email inbox and spam folder.'})
 }}>Send reset link</button>}
 </div>)}
 {!filtered.length&&<p>No matching members.</p>}
 <p className="text-xs text-slate-500">Suspension blocks ward data access and preserves prior requests. Roster entries are managed separately in Staff Directory.</p>
 </section><Requests members={members}/></div>
}
function Password({recovery=false}:{recovery?:boolean}){
 const [open,toggle]=useState(recovery),[busy,wait]=useState(false)
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  if(f.get('password')!==f.get('again'))return alert('Passwords must match.')
  wait(true)
  try{
   if(recovery){
    const params=new URLSearchParams(location.hash.slice(1))
    await run(db.auth.setSession({access_token:params.get('access_token')||'',refresh_token:params.get('refresh_token')||''}))
    history.replaceState(null,'',location.pathname)
   }
   await run(db.auth.updateUser({password:String(f.get('password'))}))
   alert('Password updated.')
   if(recovery)logout();else toggle(false)
  }catch(e){report(e);if(recovery){history.replaceState(null,'',location.pathname);logout()}}finally{wait(false)}
 }
 if(!open)return <button className={button} onClick={()=>toggle(true)}>Change password</button>
 return <div className="fixed inset-0 bg-slate-900/80 grid place-items-center p-4" style={{zIndex:99999}}>
 <form className={card+' w-full max-w-sm'} onSubmit={save}>
 <h2 className="font-bold text-lg">Set your Ward 208 password</h2>
 {['password','again'].map((n,i)=><input key={n} className={field+' w-full'} required name={n} type="password" minLength={12} maxLength={72} autoComplete="new-password" placeholder={i?'Repeat password':'New password · 12+ characters'}/>)}
 <button className={button} disabled={busy}>Save password</button>
 <button className="ml-4" type="button" onClick={()=>recovery?location.replace(location.origin):toggle(false)}>Cancel</button>
 </form></div>
}
function Requests({members}:{members?:any[]}){
 const [items,set]=useState<any[]>([])
 async function load(){set(await run(db.from('w208_requests').select('*').order('created_at',{ascending:false})))}
 useEffect(()=>{load().catch(report)},[])
 async function submit(e:React.FormEvent<HTMLFormElement>){
 e.preventDefault();const form=e.currentTarget
 await run(db.from('w208_requests').insert(Object.fromEntries(new FormData(form))));form.reset();await load()
 }
 async function decide(id:string,status:string){
 await run(db.from('w208_requests').update({status}).eq('id',id).select().single());await load()
 }
 return <section className={card}><div className="flex justify-between"><h2 className="font-bold text-xl">Duty requests</h2><button onClick={()=>load().catch(report)}>Refresh</button></div>
 {members?<p>After approval, edit the roster and publish the revised month.</p>:<form className="flex flex-wrap gap-2" onSubmit={e=>submit(e).catch(report)}>
 <input name="duty_date" className={field} type="date" required/><input name="request" className={field+' flex-1'} required maxLength={400} placeholder="Requested shift or swap · no patient details"/><button className={button}>Submit request</button></form>}
 {!items.length&&<p>No requests to display.</p>}
 {items.map(r=><div className="border-t pt-2 flex flex-wrap gap-3" key={r.id}>
 <strong>{members?.find(m=>m.id===r.owner)?.name} {r.duty_date}</strong><span className="flex-1 break-all">{r.request}</span>{r.status}
 {members&&r.status==='Pending'&&['Approved','Declined'].map(s=><button className={button} key={s} onClick={()=>decide(r.id,s).catch(report)}>{s==='Approved'?'Approve':'Decline'}</button>)}</div>)}</section>
}
function Staff(){
 const [months,set]=useState<any[]>([]),[idx,pick]=useState(0)
 async function load(){set(await run(db.from('w208_rosters').select('*').order('month',{ascending:false})));pick(0)}
 useEffect(()=>{load().catch(report)},[])
 const roster=months[idx],days=roster?new Date(+roster.month.slice(0,4),+roster.month.slice(-2),0).getDate():0
 return <main className="p-5 space-y-5 max-w-screen-2xl mx-auto">
 <header className="flex flex-wrap items-center gap-4"><h1 className="flex-1 text-2xl font-bold">Ward 208 · Published duty</h1><button onClick={()=>load().catch(report)}>Refresh</button><button className={button} onClick={logout}>Sign out</button></header>
 {roster?<section className={card}><select className={field} value={idx} onChange={e=>pick(+e.target.value)}>{months.map((r,i)=><option key={r.month} value={i}>{r.month}</option>)}</select>
 <div className="overflow-auto"><table className="text-sm"><thead><tr><th>Staff</th>{Array.from({length:days},(_,i)=><th className="bg-slate-100 p-2" key={i}>{i+1}</th>)}</tr></thead><tbody>
 {roster.rows.map((row:any,i:number)=><tr className="border-t" key={i}><th className="sticky left-0 bg-white text-left whitespace-nowrap p-2">{row.name}</th>{Array.from({length:days},(_,j)=><td className="text-center border p-2" key={j}>{row.days[String(j+1).padStart(2,'0')]||'–'}</td>)}</tr>)}</tbody></table></div>
 <p>1 Morning · 2 Evening · 3 Night · W Off · L Leave · O Other leave · H Holiday · P Compensation leave · O1–O3 On call · R Requested</p></section>:<p>No published schedule available.</p>}
 <Requests/></main>
}
