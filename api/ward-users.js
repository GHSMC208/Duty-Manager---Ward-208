import {createClient} from '@supabase/supabase-js'

const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
   if(action==='set_password'){
    if(typeof targetId!=='string'||!UUID_RE.test(targetId)||typeof password!=='string'||password.length<6||password.length>72){
     return fail(400,'Check the account ID and password (6–72 characters).')
    }
    const {data:target,error:targetErr}=await db.from('w208_members').select('id').eq('id',targetId).maybeSingle()
    if(targetErr)return fail(502,'Unable to verify ward membership.')
    if(!target)return fail(404,'Ward member not found.')
    const {error:updateErr}=await admin.updateUserById(targetId,{password})
    if(updateErr)return fail(400,'Could not update password. Check the project password rules.')
    return res.status(200).json({id:targetId})
   }
   if(action!=='create'||typeof name!=='string'||!name.trim()||name.length>100||
    typeof email!=='string'||email.length>254||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email)||
    typeof password!=='string'||password.length<6||password.length>72||
    !['staff','admin'].includes(role))return fail(400,'Check the name, email, role and password (6–72 characters).')
   const result=await admin.createUser({email,password,email_confirm:true})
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
