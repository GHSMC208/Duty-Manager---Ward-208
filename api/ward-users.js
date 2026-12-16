import {createClient} from '@supabase/supabase-js'

const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE=/^\S+@[^@\s]+\.[^@\s]+$/

// Vercel Node function. Never import from the browser bundle.
export function makeHandler(factory,env){
 return async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store')
  const fail=(code,error)=>res.status(code).json({error})
  if(req.method!=='POST')return fail(405,'Use POST.')
  const jwt=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1]
  if(!jwt)return fail(401,'Sign in again.')
  const {VITE_SUPABASE_URL:url,SUPABASE_SECRET_KEY:secret}=env
  if(!secret||!url)return fail(503,'Set SUPABASE_SECRET_KEY in Vercel Production and redeploy.')
  try{
   const db=factory(url,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
   const {data:auth,error}=await db.auth.getUser(jwt)
   if(error||!auth?.user)return fail(401,'Session invalid. Sign in again.')
   const actor=auth.user.id
   const {data:me}=await db.from('w208_members').select('role,enabled').eq('id',actor).maybeSingle()
   if(!me?.enabled||me.role!=='admin')return fail(403,'Active ward administrator required.')
   const {action,id:targetId,name,email,password,role}=req.body||{}
   const admin=db.auth.admin
   if(action==='list'){
    const {data:members,error}=await db.from('w208_members').select('id')
    if(error)return fail(502,'Unable to check membership.')
    const ids=new Set(members.map(m=>m.id)), emails={}
    for(let page=1;ids.size;page++){
     const {data,error}=await admin.listUsers({page,perPage:100})
     if(error)return fail(502,'Unable to read login emails.')
     for(const u of data.users)if(ids.delete(u.id)) emails[u.id]=u.email
     if(!data.nextPage)break
    }
    return res.status(200).json({emails})
   }
   if(action==='update'){
    if(typeof targetId!=='string'||!UUID_RE.test(targetId))return fail(400,'Valid member ID required.')
    const hasName=name!==undefined
    const hasEmail=email!==undefined&&String(email).trim()!==''
    if(!hasName&&!hasEmail)return fail(400,'Provide a new name or email to update.')
    const cleanName=hasName&&typeof name==='string'?name.trim():''
    if(hasName&&(!cleanName||cleanName.length>100))return fail(400,'Name must be between 1 and 100 characters.')
    const cleanEmail=hasEmail&&typeof email==='string'?email.trim().toLowerCase():''
    if(hasEmail&&(cleanEmail.length>254||!EMAIL_RE.test(cleanEmail)))return fail(400,'Enter a valid email address.')
    const {data:existing,error:lookupErr}=await db.from('w208_members').select('id,name,role,enabled').eq('id',targetId).maybeSingle()
    if(lookupErr)return fail(502,'Unable to verify ward member.')
    if(!existing)return fail(404,'Ward member not found.')
    let updatedEmail=undefined
    if(hasEmail){
     const {data:authTarget,error:authReadErr}=await admin.getUserById(targetId)
     if(authReadErr||!authTarget?.user)return fail(404,'Login account not found.')
     const currentEmail=(authTarget.user.email||'').toLowerCase()
     if(cleanEmail!==currentEmail){
      const {data:updatedAuth,error:authUpdateErr}=await admin.updateUserById(targetId,{email:cleanEmail,email_confirm:true})
      if(authUpdateErr||!updatedAuth?.user){
       return fail(400,'Could not update login email. Check that the email is valid and not already used by another account.')
      }
      updatedEmail=updatedAuth.user.email
     }else{
      updatedEmail=authTarget.user.email
     }
    }
    let updatedName=existing.name
    if(hasName&&cleanName!==existing.name){
     const {data:updatedRow,error:nameErr}=await db.from('w208_members').update({name:cleanName}).eq('id',targetId).select('name').single()
     if(nameErr||!updatedRow)return fail(502,'Email updated, but display name could not be saved. Refresh and retry.')
     updatedName=updatedRow.name
    }
    return res.status(200).json({id:targetId,name:updatedName,email:updatedEmail})
   }
   if(action!=='create'||typeof name!=='string'||!name.trim()||name.length>100||
    typeof email!=='string'||email.length>254||!EMAIL_RE.test(email)||
    typeof password!=='string'||password.length<12||password.length>72||
    !['staff','admin'].includes(role))return fail(400,'Check the name, email, role and password (12–72 characters).')
   const result=await admin.createUser({email:email.trim().toLowerCase(),password,email_confirm:true})
   if(result.error||!result.data.user){
    return fail(400,'Could not create login. Check for an existing email and the project password rules. Existing accounts were left unchanged.')
   }
   const id=result.data.user.id
   // A failed write may have committed despite a network error. Never delete an identity automatically.
   try{
    const {error}=await db.from('w208_members').insert({id,name:name.trim(),role})
    if(!error)return res.status(201).json({id})
   }catch{}
   return fail(502,'Login created but ward access unconfirmed. Refresh first. If missing, use Link existing login with the verified UID '+id)
  }catch{return fail(502,'Supabase unavailable. Refresh and check the account before retrying.')}
 }
}
export default makeHandler(createClient,process.env)
