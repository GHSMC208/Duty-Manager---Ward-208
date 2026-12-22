import {createClient} from '@supabase/supabase-js'

const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SWAP_RESP_RE=/^\[SWAP_(ACCEPT|DECLINE):([0-9a-f-]{8,64})\]/i
const DUTY_SWAP_INBOX_KEY='DUTY_SWAP_INBOX'

function normalizeName(name){
 return String(name||'')
  .replace(/^\((?:HA|MSA|WS|NS|HN|CP)\)\s*/i,'')
  .replace(/^(?:HA|MSA)\s+/i,'')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g,' ')
  .trim()
}

function namesMatch(a,b){
 const na=normalizeName(a),nb=normalizeName(b)
 if(!na||!nb)return false
 if(na===nb)return true
 if(na.length>=4&&nb.length>=4&&(na.includes(nb)||nb.includes(na)))return true
 const ta=na.split(' ').filter(t=>t.length>=2)
 const tb=nb.split(' ').filter(t=>t.length>=2)
 if(ta.length>=2&&tb.length>=2){
  const sa=new Set(ta),sb=new Set(tb)
  if(ta.every(t=>sb.has(t))||tb.every(t=>sa.has(t)))return true
 }
 return false
}

function parseRespMarker(text){
 const m=SWAP_RESP_RE.exec(String(text||'').trim())
 if(!m)return null
 return {action:m[1].toLowerCase()==='accept'?'accept':'decline',swapId:m[2]}
}

function isSwapRequestText(text){
 const s=String(text||'').trim()
 if(!s||parseRespMarker(s))return false
 return /duty\s+exchange|shift\s+swap/i.test(s)
}

function parseSwap(text,fallbackDate){
 const raw=String(text||'').trim()
 if(!isSwapRequestText(raw))return null
 const cross=/With:\s*([^|—\n]+?)\s*\|\s*My Date:\s*(\d{4}-\d{2}-\d{2})(?:\s*\(Shift:\s*([^)]+)\))?\s*⇄\s*Swap Date:\s*(\d{4}-\d{2}-\d{2})(?:\s*\(Shift:\s*([^)]+)\))?(?:\s*[—–-]\s*(.+))?$/i.exec(raw)
 if(cross){
  return {
   targetStaffName:cross[1].trim(),
   myDate:cross[2].trim(),
   myShift:cross[3]?.trim()||undefined,
   targetDate:cross[4].trim(),
   targetShift:cross[5]?.trim()||undefined,
   note:cross[6]?.trim()||undefined
  }
 }
 const same=/With:\s*(.+?)\s+on\s+(\d{4}-\d{2}-\d{2})(?:\s*\(Shift:\s*([^)]+)\))?(?:\s*⇄\s*Colleague\s*\(Shift:\s*([^)]+)\))?(?:\s*[—–-]\s*(.+))?$/i.exec(raw)
 if(same){
  return {
   targetStaffName:same[1].trim(),
   myDate:same[2].trim(),
   targetDate:same[2].trim(),
   myShift:same[3]?.trim()||undefined,
   targetShift:same[4]?.trim()||undefined,
   note:same[5]?.trim()||undefined
  }
 }
 const loose=/With:\s*([^|—–\n]+)/i.exec(raw)
 return {targetStaffName:loose?loose[1].trim():'',myDate:fallbackDate||'',targetDate:fallbackDate||''}
}

function resolvePeerStatus(swapRow,allRows,memberNameById){
 const parsed=parseSwap(swapRow.request,swapRow.duty_date)
 const targetName=parsed?.targetStaffName||''
 const matches=[]
 for(const row of allRows){
  if(!row?.id||row.id===swapRow.id)continue
  const marker=parseRespMarker(row.request)
  if(!marker||marker.swapId!==swapRow.id)continue
  if(row.owner&&swapRow.owner&&row.owner===swapRow.owner)continue
  const respName=memberNameById.get(row.owner)||''
  if(targetName&&respName&&!namesMatch(respName,targetName))continue
  matches.push({row,action:marker.action,respName:respName||targetName||'Colleague'})
 }
 if(!matches.length)return {peerStatus:'pending',respondedBy:undefined,respondedAt:undefined}
 matches.sort((a,b)=>String(a.row.created_at||'').localeCompare(String(b.row.created_at||'')))
 const latest=matches[matches.length-1]
 return {
  peerStatus:latest.action==='accept'?'accepted':'declined',
  respondedBy:latest.respName,
  respondedAt:latest.row.created_at
 }
}

function buildInboxItems(allRows,memberNameById){
 const cutoffMs=Date.now()-60*24*60*60*1000
 const items=[]
 for(const row of allRows){
  if(!row?.id||!isSwapRequestText(row.request))continue
  const createdMs=row.created_at?Date.parse(row.created_at):Date.now()
  if(row.status!=='Pending'&&Number.isFinite(createdMs)&&createdMs<cutoffMs)continue
  const parsed=parseSwap(row.request,row.duty_date)
  if(!parsed||!parsed.targetStaffName)continue
  const peer=resolvePeerStatus(row,allRows,memberNameById)
  items.push({
   id:row.id,
   ownerId:row.owner,
   ownerName:memberNameById.get(row.owner)||'Staff Member',
   dutyDate:parsed.myDate||row.duty_date,
   targetStaffName:parsed.targetStaffName,
   targetDate:parsed.targetDate||row.duty_date,
   myShift:parsed.myShift,
   targetShift:parsed.targetShift,
   note:parsed.note,
   requestText:row.request,
   peerStatus:peer.peerStatus,
   peerRespondedBy:peer.respondedBy,
   peerRespondedAt:peer.respondedAt,
   adminStatus:row.status,
   createdAt:row.created_at
  })
 }
 items.sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')))
 return items
}

// Vercel Node function for two-party Duty Exchange / Shift Swap acceptance. Never import from the browser bundle.
export function makeHandler(factory,env){
 return async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store')
  const fail=(code,error)=>res.status(code).json({error})
  if(req.method!=='POST')return fail(405,'Use POST.')
  const jwt=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1]
  if(!jwt)return fail(401,'Sign in again.')
  const {VITE_SUPABASE_URL:url,SUPABASE_SECRET_KEY:secret}=env
  if(!secret||!url)return fail(503,'Duty swap service is not configured.')

  try{
   const db=factory(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
   const {data:auth,error:authErr}=await db.auth.getUser(jwt)
   if(authErr||!auth?.user)return fail(401,'Session invalid. Sign in again.')
   const actor=auth.user.id
   const actorEmail=String(auth.user.email||'').trim().toLowerCase()

   const {data:me}=await db.from('w208_members').select('id,name,role,enabled').eq('id',actor).maybeSingle()
   if(!me?.enabled||!['staff','admin'].includes(me.role))return fail(403,'Active ward member account required.')

   // Derive verified name aliases strictly server-side from membership + published roster email match
   const callerAliases=new Set()
   if(me.name)callerAliases.add(me.name)
   const {data:rosters}=await db.from('w208_rosters').select('month,rows')
   if(Array.isArray(rosters)){
    for(const r of rosters){
     if(!/^\d{4}-\d{2}$/.test(String(r?.month||''))||!Array.isArray(r.rows))continue
     for(const row of r.rows){
      const rowEmail=String(row?.email||'').trim().toLowerCase()
      if((actorEmail&&rowEmail&&rowEmail===actorEmail)||(row?.name&&namesMatch(row.name,me.name))){
       if(row?.name)callerAliases.add(row.name)
      }
     }
    }
   }
   const isCallerName=candidate=>Array.from(callerAliases).some(alias=>namesMatch(alias,candidate))

   const {action,swapId,decision}=req.body||{}
   const [{data:allRequests,error:reqErr},{data:members,error:memErr}]=await Promise.all([
    db.from('w208_requests').select('id,owner,duty_date,request,status,created_at').order('created_at',{ascending:false}),
    db.from('w208_members').select('id,name')
   ])
   if(reqErr||memErr)return fail(502,'Unable to load duty swap requests.')

   const rows=Array.isArray(allRequests)?allRequests:[]
   const memberNameById=new Map()
   if(Array.isArray(members)){
    for(const m of members)if(m?.id&&m?.name)memberNameById.set(m.id,m.name)
   }

   if(action==='list'){
    const inbox=buildInboxItems(rows,memberNameById)
    const visible=me.role==='admin'
     ? inbox
     : inbox.filter(item=>item.ownerId===actor||isCallerName(item.targetStaffName))
    return res.status(200).json({swaps:visible})
   }

   if(action==='respond'){
    if(typeof swapId!=='string'||!UUID_RE.test(swapId)||!['accept','decline'].includes(decision)){
     return fail(400,'Valid swapId and decision (accept or decline) are required.')
    }
    const targetRow=rows.find(r=>r.id===swapId)
    if(!targetRow||!isSwapRequestText(targetRow.request))return fail(404,'Duty swap request not found.')
    if(targetRow.status!=='Pending')return fail(409,'This duty swap request has already been finalized.')
    if(targetRow.owner===actor)return fail(403,'You cannot accept your own swap request as the second party.')

    const parsed=parseSwap(targetRow.request,targetRow.duty_date)
    if(!parsed?.targetStaffName||!isCallerName(parsed.targetStaffName)){
     return fail(403,'Only the selected second party can accept or decline this swap request.')
    }

    const currentPeer=resolvePeerStatus(targetRow,rows,memberNameById)
    if(currentPeer.peerStatus!=='pending'){
     return fail(409,'You have already responded to this duty swap request.')
    }

    const ownerName=memberNameById.get(targetRow.owner)||'Staff Member'
    const tag=decision==='accept'?'SWAP_ACCEPT':'SWAP_DECLINE'
    const verb=decision==='accept'?'Accepted':'Declined'
    const dateRange=parsed.targetDate&&parsed.targetDate!==parsed.myDate
     ? `${parsed.myDate} ⇄ ${parsed.targetDate}`
     : parsed.myDate||targetRow.duty_date
    const responseText=`[${tag}:${swapId}] ${verb} Duty Exchange / Shift Swap with ${ownerName} (${dateRange})`.slice(0,400)

    const {error:insErr}=await db.from('w208_requests').insert({
     owner:actor,
     duty_date:targetRow.duty_date,
     request:responseText,
     status:decision==='decline'?'Declined':'Pending'
    })
    if(insErr)return fail(502,'Unable to record your swap response.')

    if(decision==='decline'){
     await db.from('w208_requests').update({status:'Declined'}).eq('id',swapId).eq('status','Pending')
    }

    // Refresh shared swap inbox mirror so both parties see updated status immediately
    const {data:freshRows}=await db
     .from('w208_requests')
     .select('id,owner,duty_date,request,status,created_at')
     .order('created_at',{ascending:false})
    if(Array.isArray(freshRows)){
     const nextInbox=buildInboxItems(freshRows,memberNameById)
     await db
      .from('w208_rosters')
      .upsert({month:DUTY_SWAP_INBOX_KEY,rows:nextInbox,published_at:new Date().toISOString()},{onConflict:'month'})
    }

    return res.status(200).json({ok:true,swapId,decision})
   }

   return fail(400,'Unknown action.')
  }catch{
   return fail(502,'Duty swap service unavailable. Please try again.')
  }
 }
}

export default makeHandler(createClient,process.env)
