import {readAdminWaitlist} from './waitlistStore.mjs';
import {createSupabaseAccountStore,hasSqlInjectionPattern,isSafeEmailFormat,isSafeIdentifier} from './supabaseStore.mjs';
import {sendWelcomeEmail,sendPasswordResetEmail,sendFirstTradeFeedbackEmail,sendContactInquiryEmail,sendFeedbackNotificationEmail,sendAdBookingConfirmationEmail,DEFAULT_NEWSLETTER_TEMPLATES,buildPersonalizedNewsletterEmail,sendPersonalizedNewsletterEmail,stripLegacyDayPrefix,fetchResendEmailStatus,fetchResendSuppressions,removeResendSuppression,normalizeResendDeliveryStatus,formatResendBounceMessage,CONTACT_INQUIRY_RECIPIENT,formatContactCategoryLabel,resolvePublicAppUrl,isResendConfigured} from './resendMail.mjs';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {randomBytes,randomUUID,scrypt as nodeScrypt,timingSafeEqual,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {promisify} from 'node:util';
export {hasSqlInjectionPattern,isSafeEmailFormat,isSafeIdentifier};
export const LOGIN_MAX_FAILURES=3;
export const LOGIN_LOCKOUT_MS=30*1000;
const scrypt=promisify(nodeScrypt);
export const platformDataDirectory=()=>process.env.PLATFORM_DATA_DIR||path.join(homedir(),'.chart-replay');
export async function hashPassword(password){const salt=randomBytes(16).toString('hex');const key=await scrypt(password,salt,32);return `scrypt:${salt}:${key.toString('hex')}`;}
export async function verifyPassword(password,encoded){try{const [kind,salt,hex]=String(encoded).split(':');if(kind!=='scrypt'||!salt||!/^[a-f0-9]{64}$/.test(hex))return false;const key=await scrypt(password,salt,32);return timingSafeEqual(key,Buffer.from(hex,'hex'));}catch{return false;}}
export const publicAccount=user=>({id:user.id,name:user.name,email:user.email,joinedAt:user.joinedAt,loginCount:user.loginCount||0,lastLoginAt:user.lastLoginAt||null,lastSeenAt:user.lastSeenAt||null,sessionCount:typeof user.sessionCount==='number'?user.sessionCount:Array.isArray(user.sessionIds)?user.sessionIds.filter(id=>!String(id||'').startsWith('__meta_')).length:0,source:'server',plan:'FREE_FOREVER',emailUnsubscribed:Boolean(user.emailUnsubscribed),...(user.unsubscribedAt?{unsubscribedAt:user.unsubscribedAt}:{}),...(user.hasTradingPlan!==undefined?{hasTradingPlan:Boolean(user.hasTradingPlan),tradingPlanName:user.tradingPlanName||null,tradingPlanCount:Number(user.tradingPlanCount||0),tradeCount:Number(user.tradeCount||0)}:{})});
export function adminAccountProjection(user,nowMs=Date.now(),onlineUserIds=new Set()){
 const pub=publicAccount(user);
 const joinedMs=user.joinedAt?Date.parse(String(user.joinedAt)):NaN;
 const loginMs=user.lastLoginAt?Date.parse(String(user.lastLoginAt)):NaN;
 const seenMs=user.lastSeenAt?Date.parse(String(user.lastSeenAt)):NaN;
 const isOnlineNow=Boolean(onlineUserIds.has(user.id)||(Number.isFinite(seenMs)&&nowMs-seenMs>=0&&nowMs-seenMs<=120000));
 let currentSessionSeconds=0;
 if(Number.isFinite(loginMs)){
  if(isOnlineNow){
   currentSessionSeconds=Math.max(60,Math.min(86400,Math.round(Math.max(0,nowMs-loginMs)/1000)));
  }else if(Number.isFinite(seenMs)&&seenMs>=loginMs){
   currentSessionSeconds=Math.max(60,Math.min(86400,Math.round((seenMs-loginMs)/1000)));
  }else{
   currentSessionSeconds=Math.max(60,(Number(pub.sessionCount||0)>0?420:120));
  }
 }
 const rawTrackedActive=Number(user.totalActiveSeconds||0);
 const estimatedMinActive=(Number(pub.sessionCount||0)*600)+(Number(pub.tradeCount||0)*180)+(Number(pub.loginCount||0)*120);
 const totalTimeOnPlatformSeconds=Math.max(rawTrackedActive,currentSessionSeconds,estimatedMinActive);
 const platformMemberDurationSeconds=Number.isFinite(joinedMs)?Math.max(60,Math.round(Math.max(0,nowMs-joinedMs)/1000)):0;
 return {
  ...pub,
  isOnlineNow,
  currentSessionSeconds,
  totalTimeOnPlatformSeconds,
  platformMemberDurationSeconds,
 };
}
export const DEFAULT_SPONSORSHIP={
 enabled:false,
 sponsorName:'Chart Replay',
 badgeText:'Ad',
 headlinePrefix:"Today's session is supported by",
 subtext:'Preparing your chart workspace for',
 footerLeftText:'Loading candles & analysis tools…',
 footerRightText:'Click anywhere to skip',
 accentColor:'#10b981',
 logoLightUrl:'',
 logoDarkUrl:'',
};
const SAFE_DATA_IMAGE_RE=/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
function isSafeLogoUrl(url){
 if(typeof url!=='string')return false;
 const trimmed=url.trim();
 if(!trimmed||trimmed.length>750000)return false;
 if(trimmed.startsWith('/'))return !trimmed.startsWith('//')&&!/[\x00-\x1f"<>\s]/.test(trimmed);
 if(SAFE_DATA_IMAGE_RE.test(trimmed))return true;
 try{const parsed=new URL(trimmed);return parsed.protocol==='https:'||parsed.protocol==='http:';}catch{return false;}
}
function cleanText(value,fallback,max=120){
 if(typeof value!=='string')return fallback;
 const cleaned=value.replace(/[\x00-\x1f\x7f]/g,'').trim();
 return cleaned?cleaned.slice(0,max):fallback;
}
function cleanMultilineText(value,fallback,max=4000){
 if(typeof value!=='string')return fallback;
 const cleaned=value
  .replace(/\r\n/g,'\n')
  .replace(/\r/g,'\n')
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'')
  .replace(/([.!?"]\s*)((?:Step\s*)?1[.):]\s+[A-Z])/g,'$1\n\n$2')
  .replace(/([.!?"]\s*)((?:Step\s*)?[2-9][.):]\s+[A-Z])/g,'$1\n$2')
  .trim();
 return cleaned?cleaned.slice(0,max):fallback;
}
export function sanitizeSponsorship(raw,updatedBy='admin',nowMs=Date.now()){
 const obj=raw&&typeof raw==='object'?raw:{};
 const light=isSafeLogoUrl(obj.logoLightUrl)?obj.logoLightUrl.trim():DEFAULT_SPONSORSHIP.logoLightUrl;
 const dark=isSafeLogoUrl(obj.logoDarkUrl)?obj.logoDarkUrl.trim():isSafeLogoUrl(obj.logoLightUrl)?obj.logoLightUrl.trim():DEFAULT_SPONSORSHIP.logoDarkUrl;
 const color=typeof obj.accentColor==='string'&&/^#[0-9a-fA-F]{6}$/.test(obj.accentColor.trim())?obj.accentColor.trim().toLowerCase():DEFAULT_SPONSORSHIP.accentColor;
 return {
  enabled:typeof obj.enabled==='boolean'?obj.enabled:false,
  sponsorName:cleanText(obj.sponsorName,DEFAULT_SPONSORSHIP.sponsorName,80),
  badgeText:cleanText(obj.badgeText,DEFAULT_SPONSORSHIP.badgeText,80),
  headlinePrefix:cleanText(obj.headlinePrefix,DEFAULT_SPONSORSHIP.headlinePrefix,140),
  subtext:cleanText(obj.subtext,DEFAULT_SPONSORSHIP.subtext,160),
  footerLeftText:cleanText(obj.footerLeftText,DEFAULT_SPONSORSHIP.footerLeftText,100),
  footerRightText:cleanText(obj.footerRightText,DEFAULT_SPONSORSHIP.footerRightText,100),
  accentColor:color,
  logoLightUrl:light,
  logoDarkUrl:dark,
  updatedBy:cleanText(updatedBy,'admin',120),
  updatedAt:new Date(nowMs).toISOString(),
 };
}
function sealToken(obj,secret){
 const key=createHash('sha256').update(String(secret)).digest();
 const iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',key,iv);
 const enc=Buffer.concat([cipher.update(JSON.stringify(obj),'utf8'),cipher.final()]);
 const tag=cipher.getAuthTag();
 return `${iv.toString('base64url')}.${enc.toString('base64url')}.${tag.toString('base64url')}`;
}
function openToken(token,secret){
 try{
  const [ivB64,encB64,tagB64,...extra]=String(token).split('.');
  if(!ivB64||!encB64||!tagB64||extra.length)return null;
  const key=createHash('sha256').update(String(secret)).digest();
  const iv=Buffer.from(ivB64,'base64url');
  const tag=Buffer.from(tagB64,'base64url');
  if(iv.length!==12||tag.length!==16)return null;
  const decipher=createDecipheriv('aes-256-gcm',key,iv);
  decipher.setAuthTag(tag);
  const dec=Buffer.concat([decipher.update(Buffer.from(encB64,'base64url')),decipher.final()]);
  return JSON.parse(dec.toString('utf8'));
 }catch{return null;}
}
export function createFileAccountStore(directory){
 let pending=Promise.resolve();
 const read=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'users.json'),'utf8'));if(!Array.isArray(data))throw Error('Invalid account data');return data;}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const change=operation=>{const work=pending.then(async()=>{const users=await read();const result=await operation(users);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`users-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(users,null,2),{mode:0o600});await rename(temporary,path.join(directory,'users.json'));return result;});pending=work.catch(()=>{});return work;};
 const readSponsorship=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'sponsorship.json'),'utf8'));return sanitizeSponsorship(data,data?.updatedBy||'admin');}catch(error){if(error.code==='ENOENT')return {...DEFAULT_SPONSORSHIP};throw error;}};
 const saveSponsorship=async(sponsorship)=>{const sanitized=sanitizeSponsorship(sponsorship,sponsorship?.updatedBy||'admin');await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`sponsorship-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(sanitized,null,2),{mode:0o600});await rename(temporary,path.join(directory,'sponsorship.json'));return sanitized;};
 const readFeedback=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'feedback.json'),'utf8'));return Array.isArray(data)?data:[];}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const saveFeedback=async(entry)=>{const list=await readFeedback();const next=[entry,...list.filter(item=>item&&item.id!==entry.id)].slice(0,500);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`feedback-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(next,null,2),{mode:0o600});await rename(temporary,path.join(directory,'feedback.json'));return entry;};
 const readFeedbackEmails=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'feedback-emails.json'),'utf8'));return Array.isArray(data)?data:[];}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const recordFeedbackEmail=async(entry)=>{const list=await readFeedbackEmails();const next=[entry,...list.filter(item=>item&&item.id!==entry.id)].slice(0,500);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`feedback-emails-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(next,null,2),{mode:0o600});await rename(temporary,path.join(directory,'feedback-emails.json'));return entry;};
 const readContactInquiries=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'contact-inquiries.json'),'utf8'));return Array.isArray(data)?data:[];}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const saveContactInquiry=async(entry)=>{const list=await readContactInquiries();const next=[entry,...list.filter(item=>item&&item.id!==entry.id)].slice(0,500);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`contact-inquiries-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(next,null,2),{mode:0o600});await rename(temporary,path.join(directory,'contact-inquiries.json'));return entry;};
 const readNewsletters=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'newsletters.json'),'utf8'));return Array.isArray(data)?data:[];}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const saveNewsletters=async(items)=>{const list=Array.isArray(items)?items:[];await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`newsletters-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(list,null,2),{mode:0o600});await rename(temporary,path.join(directory,'newsletters.json'));return list;};
 const readNewsletterLogs=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'newsletter-logs.json'),'utf8'));return Array.isArray(data)?data:[];}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const recordNewsletterLog=async(entry)=>{const list=await readNewsletterLogs();const next=[entry,...list.filter(item=>item&&item.id!==entry.id)].slice(0,500);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`newsletter-logs-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(next,null,2),{mode:0o600});await rename(temporary,path.join(directory,'newsletter-logs.json'));return entry;};
 const readAdBookings=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'ad-bookings.json'),'utf8'));return Array.isArray(data)?data:[];}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const saveAdBooking=async(entry)=>{const list=await readAdBookings();const next=[entry,...list.filter(item=>item&&item.id!==entry.id)].slice(0,250);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`ad-bookings-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(next,null,2),{mode:0o600});await rename(temporary,path.join(directory,'ad-bookings.json'));return entry;};
 const deleteAdBooking=async(id)=>{const list=await readAdBookings();const next=list.filter(item=>item&&item.id!==id);await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`ad-bookings-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(next,null,2),{mode:0o600});await rename(temporary,path.join(directory,'ad-bookings.json'));return true;};
 const readAdSettings=async()=>{try{const data=JSON.parse(await readFile(path.join(directory,'ad-settings.json'),'utf8'));return {adsEnabled:data?.adsEnabled!==false,updatedAt:data?.updatedAt};}catch(error){if(error.code==='ENOENT')return {adsEnabled:true};throw error;}};
 const saveAdSettings=async(settings)=>{const clean={adsEnabled:settings?.adsEnabled!==false,updatedAt:settings?.updatedAt||new Date().toISOString()};await mkdir(directory,{recursive:true,mode:0o700});const temporary=path.join(directory,`ad-settings-${randomUUID()}.tmp`);await writeFile(temporary,JSON.stringify(clean,null,2),{mode:0o600});await rename(temporary,path.join(directory,'ad-settings.json'));return clean;};
 return {read,change,readSponsorship,saveSponsorship,readFeedback,saveFeedback,readFeedbackEmails,recordFeedbackEmail,readContactInquiries,saveContactInquiry,readNewsletters,saveNewsletters,readNewsletterLogs,recordNewsletterLog,readAdBookings,saveAdBooking,deleteAdBooking,readAdSettings,saveAdSettings,config:async()=>JSON.parse(await readFile(path.join(directory,'admin.json'),'utf8'))};
}
export function createAdminSession(config,now=Date.now()){
 return sealToken({role:'admin',email:config.email,expires:now+8*3600*1000,nonce:randomBytes(12).toString('hex')},config.sessionSecret);
}
export function validAdminSession(token,config,now=Date.now()){
 const value=openToken(token,config?.sessionSecret);
 return Boolean(value&&value.role==='admin'&&value.email===config.email&&value.expires>now);
}
export function createPlatformHandler({store=createSupabaseAccountStore({fallbackStore:createFileAccountStore(platformDataDirectory())}),now=()=>Date.now(),waitlistReader=readAdminWaitlist,env=process.env,request=fetch}={}){
 const attempts=new Map();
 const loginLockouts=new Map();
 const visitors=new Map();
 const online=()=>{const cutoff=now()-120000;for(const[id,visit]of visitors)if(visit.seen<cutoff)visitors.delete(id);return {onlineVisitors:visitors.size,onlineAccounts:new Set([...visitors.values()].map(v=>v.userId).filter(Boolean)).size};};
 const limited=(key,max)=>{const time=now();for(const [entry,value]of attempts)if(value.until<=time)attempts.delete(entry);if(attempts.size>20000)return true;const value=attempts.get(key)||{count:0,until:time+15*60*1000};value.count++;attempts.set(key,value);return value.count>max;};
 const clientIp=req=>{const xff=req?.headers?.['x-forwarded-for'];if(typeof xff==='string'&&xff.trim()){return xff.split(',')[0].trim().slice(0,80);}return String(req?.socket?.remoteAddress||'local').slice(0,80);};
 const lockoutKeys=(scopeKey,ip,email)=>{const keys=[`${scopeKey}:ip:${ip}`];if(email)keys.push(`${scopeKey}:email:${email.slice(0,160)}`);return keys;};
 const pruneLockouts=time=>{for(const[k,v]of loginLockouts){if((v.lockedUntil&&v.lockedUntil<=time)||(time-(v.lastFailAt||0)>15*60*1000&&!v.lockedUntil))loginLockouts.delete(k);}};
 const getLoginLockout=(scopeKey,ip,email)=>{
  const time=now();
  pruneLockouts(time);
  let maxLockedUntil=0;
  let maxFails=0;
  for(const key of lockoutKeys(scopeKey,ip,email)){
   const entry=loginLockouts.get(key);
   if(!entry)continue;
   if(entry.lockedUntil>time&&entry.lockedUntil>maxLockedUntil)maxLockedUntil=entry.lockedUntil;
   if(entry.fails>maxFails)maxFails=entry.fails;
  }
  if(maxLockedUntil>time){
   const retryAfterSeconds=Math.max(1,Math.ceil((maxLockedUntil-time)/1000));
   return {locked:true,lockedUntil:maxLockedUntil,retryAfterSeconds,failedAttempts:LOGIN_MAX_FAILURES,remainingAttempts:0};
  }
  return {locked:false,lockedUntil:0,retryAfterSeconds:0,failedAttempts:maxFails,remainingAttempts:Math.max(0,LOGIN_MAX_FAILURES-maxFails)};
 };
 const recordLoginFailure=(scopeKey,ip,email)=>{
  const time=now();
  pruneLockouts(time);
  if(loginLockouts.size>20000)loginLockouts.clear();
  let maxFails=0;
  let maxLockedUntil=0;
  for(const key of lockoutKeys(scopeKey,ip,email)){
   const prev=loginLockouts.get(key);
   const fails=(prev&&(!prev.lockedUntil||prev.lockedUntil>time)?prev.fails:0)+1;
   const lockedUntil=fails>=LOGIN_MAX_FAILURES?time+LOGIN_LOCKOUT_MS:0;
   loginLockouts.set(key,{fails,lockedUntil,lastFailAt:time});
   if(fails>maxFails)maxFails=fails;
   if(lockedUntil>maxLockedUntil)maxLockedUntil=lockedUntil;
  }
  if(maxLockedUntil>time){
   const retryAfterSeconds=Math.max(1,Math.ceil((maxLockedUntil-time)/1000));
   return {locked:true,lockedUntil:maxLockedUntil,retryAfterSeconds,failedAttempts:maxFails,remainingAttempts:0};
  }
  return {locked:false,lockedUntil:0,retryAfterSeconds:0,failedAttempts:maxFails,remainingAttempts:Math.max(0,LOGIN_MAX_FAILURES-maxFails)};
 };
 const clearLoginLockout=(scopeKey,ip,email)=>{
  for(const key of lockoutKeys(scopeKey,ip,email))loginLockouts.delete(key);
 };
 const findUserById=async id=>typeof store.findById==='function'?store.findById(id):(await store.read()).find(u=>u.id===id)||null;
 const findUserByEmail=async email=>typeof store.findByEmail==='function'?store.findByEmail(email):(await store.read()).find(u=>u.email===email)||null;
 const updateUserPassword=async(userId,passwordHash,nowIso)=>typeof store.updatePassword==='function'?store.updatePassword(userId,passwordHash,nowIso):store.change(users=>{const u=users.find(item=>item.id===userId);if(!u)return null;u.passwordHash=passwordHash;u.lastSeenAt=nowIso;return u;});
 const TRANSPARENT_GIF_BUFFER=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
 const isLegacyDayCopy=val=>typeof val==='string'&&(/^Day\s+\d+\s*[·•:\-–—]/i.test(val.trim())||/\bDaily\s+Trader\s+Motivation\b/i.test(val)||/\bEvery\s+2nd\s+Day\s+Coaching\b/i.test(val)||/^Beginning\s*·\s*Daily\s+Habit/i.test(val.trim())||/^Every\s+2nd\s+Day\s*·\s*Pro\s+Progression/i.test(val.trim()));
 const sanitizeNewsletterItem=(raw,fallback={})=>{
  const obj=raw&&typeof raw==='object'?raw:{};
  const base=fallback&&typeof fallback==='object'?fallback:{};
  const cadenceVal=['daily','every_second_day','daily_then_every_second_day'].includes(obj.cadence)?obj.cadence:base.cadence||'daily';
  const dayNumber=Math.max(1,Math.min(365,Number(obj.dayNumber??base.dayNumber??1)||1));
  const approved=Boolean(obj.approved??base.approved??false);
  let status=typeof obj.status==='string'?obj.status:(base.status||'pending_approval');
  if(!['pending_approval','approved','scheduled','sent'].includes(status)){
   status=approved?'approved':'pending_approval';
  }
  if(!approved&&status==='scheduled')status='pending_approval';
  const allowedAudiences=['all','active','new_starters','inactive_2_3_days','selected'];
  const targetAudience=allowedAudiences.includes(obj.targetAudience)?obj.targetAudience:(allowedAudiences.includes(base.targetAudience)?base.targetAudience:'all');
  const selectedRecipients=Array.isArray(obj.selectedRecipients)?obj.selectedRecipients.map(e=>String(e||'').trim().toLowerCase()).filter(Boolean).slice(0,500):Array.isArray(base.selectedRecipients)?base.selectedRecipients:[];
  const hasLegacyStoredBadge=isLegacyDayCopy(obj.badgeText)||isLegacyDayCopy(obj.phaseLabel);
  const rawPhase=hasLegacyStoredBadge&&base.phaseLabel?base.phaseLabel:(obj.phaseLabel||base.phaseLabel||'Trader Playbook & Coaching');
  const rawBadge=hasLegacyStoredBadge&&base.badgeText?base.badgeText:(obj.badgeText||base.badgeText||'Trader Playbook · Chart Replay');
  const rawSubject=hasLegacyStoredBadge&&base.subject?base.subject:(obj.subject||base.subject||'Hi {{firstName}} — Trader Playbook & Execution Focus');
  const rawHeadline=hasLegacyStoredBadge&&base.headline?base.headline:(obj.headline||base.headline||'Hi {{firstName}}, stay disciplined and trade your plan.');
  const rawBody=hasLegacyStoredBadge&&base.bodyText?base.bodyText:(obj.bodyText||base.bodyText||'Every session on Chart Replay builds your edge.');
  const rawActionTip=hasLegacyStoredBadge&&base.actionTip?base.actionTip:(obj.actionTip||base.actionTip||'Review your sticky trading plan before placing your first trade today.');
  const rawCta=hasLegacyStoredBadge&&base.ctaText?base.ctaText:(obj.ctaText||base.ctaText||'Open Your Trading Workspace →');
  const rawSteps=Array.isArray(obj.steps)&&!hasLegacyStoredBadge?obj.steps:(Array.isArray(base.steps)?base.steps:[]);
  const steps=rawSteps
   .map((s,idx)=>{
    if(typeof s==='string'){
     const sep=s.match(/^([^—–\-:]+?)\s*(?:—|–|\s-\s|:)\s*(.+)$/);
     return sep
      ?{title:cleanText(sep[1],`Step ${idx+1}`,140),description:cleanText(sep[2],'',600)}
      :{title:`Step ${idx+1}`,description:cleanText(s,'',600)};
    }
    return {
     title:cleanText(s?.title,`Step ${idx+1}`,140),
     description:cleanText(s?.description,'',600),
    };
   })
   .filter(s=>s.title||s.description)
   .slice(0,8);
  return {
   id:cleanText(obj.id,base.id||`newsletter-${randomUUID()}`,100),
   dayNumber,
   cadence:cadenceVal,
   category:cleanText(obj.category,base.category||'playbook',40),
   phaseLabel:stripLegacyDayPrefix(cleanText(rawPhase,'Trader Playbook & Coaching',120))||'Trader Playbook & Coaching',
   badgeText:stripLegacyDayPrefix(cleanText(rawBadge,'Trader Playbook · Chart Replay',100))||'Trader Playbook · Chart Replay',
   subject:stripLegacyDayPrefix(cleanText(rawSubject,'Hi {{firstName}} — Trader Playbook & Execution Focus',200)),
   headline:cleanText(rawHeadline,'Hi {{firstName}}, stay disciplined and trade your plan.',240),
   bodyText:cleanMultilineText(rawBody,'Every session on Chart Replay builds your edge.',4000),
   steps,
   actionTip:cleanMultilineText(rawActionTip,'Review your sticky trading plan before placing your first trade today.',1000),
   ctaText:cleanText(rawCta,'Open Your Trading Workspace →',100),
   status,
   approved,
   approvedBy:approved?cleanText(obj.approvedBy,base.approvedBy||'admin',120):null,
   approvedAt:approved?(obj.approvedAt||base.approvedAt||new Date(now()).toISOString()):null,
   scheduledFor:obj.scheduledFor!==undefined?obj.scheduledFor:(base.scheduledFor||null),
   targetAudience,
   selectedRecipients,
   sentAt:obj.sentAt||base.sentAt||null,
   sentCount:Number(obj.sentCount??base.sentCount??0)||0,
   updatedAt:obj.updatedAt||base.updatedAt||new Date(now()).toISOString(),
  };
 };
 const unsubscribedEmailsRegistry=new Set();
 const loadMergedNewsletters=async()=>{
  const stored=typeof store.readNewsletters==='function'?await store.readNewsletters().catch(()=>[]):[];
  const byId=new Map();
  for(const tpl of DEFAULT_NEWSLETTER_TEMPLATES){
   byId.set(tpl.id,sanitizeNewsletterItem(tpl,tpl));
  }
  if(Array.isArray(stored)){
   for(const item of stored){
    if(item&&item.id){
     if(item.id==='__meta_unsubscribed_registry__'&&Array.isArray(item.selectedRecipients)){
      for(const em of item.selectedRecipients){
       if(em)unsubscribedEmailsRegistry.add(String(em).trim().toLowerCase());
      }
      continue;
     }
     if(item.deleted)continue;
     const base=byId.get(item.id)||{};
     byId.set(item.id,sanitizeNewsletterItem(item,base));
    }
   }
  }
  return Array.from(byId.values()).sort((a,b)=>(a.dayNumber||0)-(b.dayNumber||0));
 };
 const persistNewslettersWithMeta=async(items)=>{
  if(typeof store.saveNewsletters!=='function')return items;
  const cleanItems=(Array.isArray(items)?items:[]).filter(it=>it&&it.id&&it.id!=='__meta_unsubscribed_registry__');
  const metaEntry=unsubscribedEmailsRegistry.size>0?[{
   id:'__meta_unsubscribed_registry__',
   selectedRecipients:Array.from(unsubscribedEmailsRegistry),
   updatedAt:new Date(now()).toISOString(),
  }]:[];
  await store.saveNewsletters([...cleanItems,...metaEntry]);
  return cleanItems;
 };
 const isUserInactive2To3PlusDays=(u,curMs=now())=>{
  const lastSeenMs=u?.lastSeenAt?Date.parse(String(u.lastSeenAt)):NaN;
  const lastLoginMs=u?.lastLoginAt?Date.parse(String(u.lastLoginAt)):NaN;
  const joinedMs=u?.joinedAt?Date.parse(String(u.joinedAt)):NaN;
  const latestActivityMs=Math.max(
   Number.isFinite(lastSeenMs)?lastSeenMs:0,
   Number.isFinite(lastLoginMs)?lastLoginMs:0,
   Number.isFinite(joinedMs)?joinedMs:0
  );
  if(latestActivityMs<=0)return true;
  return curMs-latestActivityMs>=2*86400000;
 };
 const resolveNewsletterRecipients=(newsletter,allUsers,explicitRecipients)=>{
  const unsubscribedEmails=new Set([
   ...unsubscribedEmailsRegistry,
   ...allUsers.filter(u=>u&&u.emailUnsubscribed).map(u=>String(u.email||'').toLowerCase()),
  ]);
  const byEmail=new Map(allUsers.map(u=>[String(u.email||'').toLowerCase(),u]));
  const mapExplicitList=list=>
   list
    .map(r=>{
     const email=typeof r==='string'?r.trim().toLowerCase():String(r?.email||'').trim().toLowerCase();
     if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return null;
     if(unsubscribedEmails.has(email))return null;
     const existing=byEmail.get(email);
     if(existing){
      if(existing.emailUnsubscribed)return null;
      return publicAccount(existing);
     }
     return {
      id:`recipient-${email}`,
      name:cleanText(typeof r==='object'?r?.name:email.split('@')[0],'Trader',80),
      email,
      joinedAt:(typeof r==='object'&&r?.joinedAt)||new Date(now()).toISOString(),
      sessionCount:Number((typeof r==='object'&&r?.sessionCount)||0),
      tradeCount:Number((typeof r==='object'&&r?.tradeCount)||0),
      hasTradingPlan:Boolean(typeof r==='object'&&r?.hasTradingPlan),
      tradingPlanName:(typeof r==='object'&&r?.tradingPlanName)||null,
     };
    })
    .filter(Boolean)
    .slice(0,500);
  if(Array.isArray(explicitRecipients)&&explicitRecipients.length>0){
   return mapExplicitList(explicitRecipients);
  }
  if(newsletter.targetAudience==='selected'&&Array.isArray(newsletter.selectedRecipients)&&newsletter.selectedRecipients.length>0){
   return mapExplicitList(newsletter.selectedRecipients);
  }
  const pubUsers=allUsers.filter(u=>!u?.emailUnsubscribed&&!unsubscribedEmails.has(String(u?.email||'').toLowerCase())).map(publicAccount).filter(u=>u.email&&!u.emailUnsubscribed&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email));
  if(newsletter.targetAudience==='inactive_2_3_days'){
   const curMs=now();
   return pubUsers.filter(u=>isUserInactive2To3PlusDays(u,curMs));
  }
  if(newsletter.targetAudience==='new_starters'){
   const sevenDaysAgo=now()-7*86400000;
   return pubUsers.filter(u=>(Date.parse(u.joinedAt||'')||0)>=sevenDaysAgo);
  }
  if(newsletter.targetAudience==='active'){
   return pubUsers.filter(u=>(u.sessionCount||0)>0||(u.tradeCount||0)>0||(u.loginCount||0)>1);
  }
  return pubUsers;
 };
 const dispatchNewsletterItem=async(newsletter,allUsers,{explicitRecipients,sentBy='admin',origin,isBulk=false}={})=>{
  const recipients=resolveNewsletterRecipients(newsletter,allUsers,explicitRecipients);
  const results=[];
  const nowIso=new Date(now()).toISOString();
  for(const recipient of recipients){
   const logId=randomUUID();
   let sentResult={sent:false,reason:'RESEND_NOT_CONFIGURED'};
   const previewMail=buildPersonalizedNewsletterEmail({newsletter,recipient,trackingId:logId,nowMs:now()});
   if(isResendConfigured(env)){
    sentResult=await sendPersonalizedNewsletterEmail({newsletter,recipient,trackingId:logId,origin,nowMs:now()},{env,request}).catch(err=>({sent:false,error:err?.message||String(err)}));
   }
   const logEntry={
    id:logId,
    newsletterId:newsletter.id,
    dayNumber:newsletter.dayNumber,
    badgeText:previewMail.badgeText,
    category:newsletter.category||'playbook',
    isBulk:Boolean(isBulk),
    subject:previewMail.subject,
    userEmail:recipient.email,
    userName:recipient.name,
    sentBy,
    deliveryStatus:sentResult.sent?'sent':isResendConfigured(env)?'failed':'queued_ready',
    deliveryError:sentResult.error||null,
    sentAt:nowIso,
    resendEmailId:sentResult.id||null,
    opened:false,
    openedAt:null,
    firstOpenedAt:null,
    openCount:0,
    clicked:false,
    clickedAt:null,
    clickCount:0,
   };
   if(typeof store.recordNewsletterLog==='function'){
    await store.recordNewsletterLog(logEntry).catch(()=>{});
   }
   results.push({
    logId,
    email:recipient.email,
    name:recipient.name,
    subject:previewMail.subject,
    sent:Boolean(sentResult.sent),
    error:sentResult.error||null,
    logEntry,
   });
  }
  return {results,sentAt:nowIso,sentCount:results.length};
 };
 const applyResendStatusToLog=(log,status,nowIso)=>{
  if(!log||!status)return null;
  const nextStatus=status.deliveryStatus||log.deliveryStatus||'sent';
  const nextError=status.bounceMessage!==undefined?(status.bounceMessage||null):(log.deliveryError||null);
  const nextOpened=Boolean(log.opened||status.opened);
  const nextClicked=Boolean(log.clicked||status.clicked);
  const statusChanged=nextStatus!==(log.deliveryStatus||'sent')||nextError!==(log.deliveryError||null);
  const engageChanged=(nextOpened&&!log.opened)||(nextClicked&&!log.clicked);
  if(!statusChanged&&!engageChanged)return null;
  return {
   ...log,
   deliveryStatus:nextStatus,
   deliveryError:nextError,
   ...(nextOpened
    ?{
       opened:true,
       firstOpenedAt:log.firstOpenedAt||log.openedAt||nowIso,
       openedAt:log.openedAt||nowIso,
       openCount:Math.max(1,Number(log.openCount||0)),
      }
    :{}),
   ...(nextClicked
    ?{
       clicked:true,
       clickedAt:log.clickedAt||nowIso,
       clickCount:Math.max(1,Number(log.clickCount||0)),
      }
    :{}),
  };
 };
 const markNewsletterEngagement=async({logId,email,resendEmailId,clicked=false}={})=>{
  if(typeof store.readNewsletterLogs!=='function'||typeof store.recordNewsletterLog!=='function')return null;
  const logs=await store.readNewsletterLogs().catch(()=>[]);
  if(!Array.isArray(logs)||logs.length===0)return null;
  const cleanLogId=String(logId||'').trim();
  const cleanEmail=String(email||'').trim().toLowerCase();
  const cleanResendId=String(resendEmailId||'').trim();
  const target=logs.find(item=>{
   if(!item)return false;
   if(cleanLogId&&item.id===cleanLogId)return true;
   if(cleanResendId&&item.resendEmailId===cleanResendId)return true;
   return false;
  })||(cleanEmail?logs.find(item=>item&&String(item.userEmail||'').toLowerCase()===cleanEmail):null);
  if(!target)return null;
  const nowIso=new Date(now()).toISOString();
  const updated={
   ...target,
   deliveryStatus:target.deliveryStatus==='sent'||!target.deliveryStatus?'delivered':target.deliveryStatus,
   opened:true,
   firstOpenedAt:target.firstOpenedAt||target.openedAt||nowIso,
   openedAt:nowIso,
   openCount:Math.max(1,Number(target.openCount||0)+1),
   ...(clicked
    ?{
       clicked:true,
       clickedAt:nowIso,
       clickCount:Math.max(1,Number(target.clickCount||0)+1),
      }
    :{}),
  };
  await store.recordNewsletterLog(updated).catch(()=>{});
  return updated;
 };
 const syncResendOpenStatuses=async(logs)=>{
  if(!isResendConfigured(env)||!Array.isArray(logs)||logs.length===0)return logs;
  const candidates=logs
   .filter(l=>l&&l.resendEmailId&&(!l.opened||!l.deliveryStatus||l.deliveryStatus==='sent'||l.deliveryStatus==='delivery_delayed'))
   .slice(0,24);
  if(candidates.length===0)return logs;
  const updatesById=new Map();
  await Promise.allSettled(
   candidates.map(async log=>{
    const status=await fetchResendEmailStatus(log.resendEmailId,{env,request});
    const updated=applyResendStatusToLog(log,status,new Date(now()).toISOString());
    if(updated){
     updatesById.set(log.id,updated);
     if(typeof store.recordNewsletterLog==='function'){
      await store.recordNewsletterLog(updated).catch(()=>{});
     }
    }
   })
  );
  if(updatesById.size===0)return logs;
  return logs.map(l=>updatesById.get(l.id)||l);
 };
 const syncResendFeedbackEmailStatuses=async(emailLogs)=>{
  if(!isResendConfigured(env)||!Array.isArray(emailLogs)||emailLogs.length===0)return emailLogs;
  const candidates=emailLogs
   .filter(l=>l&&l.resendEmailId&&(l.deliveryStatus==='sent'||l.deliveryStatus==='delivery_delayed'))
   .slice(0,15);
  if(candidates.length===0)return emailLogs;
  const updatesById=new Map();
  await Promise.allSettled(
   candidates.map(async log=>{
    const status=await fetchResendEmailStatus(log.resendEmailId,{env,request});
    const updated=applyResendStatusToLog(log,status,new Date(now()).toISOString());
    if(updated){
     updatesById.set(log.id,updated);
     if(typeof store.recordFeedbackEmail==='function'){
      await store.recordFeedbackEmail(updated).catch(()=>{});
     }
    }
   })
  );
  if(updatesById.size===0)return emailLogs;
  return emailLogs.map(l=>updatesById.get(l.id)||l);
 };
 const processDueNewsletters=async(newsletters,origin,adminEmail='scheduler')=>{
  const curMs=now();
  const due=newsletters.filter(n=>n.approved&&n.status==='scheduled'&&n.scheduledFor&&(Date.parse(n.scheduledFor)||Infinity)<=curMs);
  if(due.length===0)return newsletters;
  const allUsers=await store.read().catch(()=>[]);
  let changed=false;
  const updated=await Promise.all(newsletters.map(async item=>{
   if(!due.some(d=>d.id===item.id))return item;
   const dispatchRes=await dispatchNewsletterItem(item,allUsers,{sentBy:adminEmail,origin});
   changed=true;
   return {
    ...item,
    status:'sent',
    sentAt:dispatchRes.sentAt,
    sentCount:(Number(item.sentCount||0))+dispatchRes.sentCount,
    updatedAt:dispatchRes.sentAt,
   };
  }));
  if(changed){
   await persistNewslettersWithMeta(updated).catch(()=>{});
  }
  return updated;
 };
 return async(req,res)=>{
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
  const sendLockout=lockState=>{
   res.setHeader('Retry-After',String(lockState.retryAfterSeconds));
   return send(429,{
    error:`Too many failed login attempts (${LOGIN_MAX_FAILURES}/${LOGIN_MAX_FAILURES}). Account login is locked for ${lockState.retryAfterSeconds} seconds — please wait before trying again.`,
    lockedOut:true,
    lockedUntil:lockState.lockedUntil,
    retryAfterSeconds:lockState.retryAfterSeconds,
    remainingAttempts:0,
   });
  };
  const url=new URL(req.url,'http://localhost');const action=url.searchParams.get('action')||'status';
  // File store is local-only; Supabase store supports both local and hosted environments.
  const local=/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host||'')&&!process.env.VERCEL;
  const scope=store.remote?'supabase':'localhost';
  if(req.method==='GET'&&action==='sponsorship'){
   try{
    const sponsorship=typeof store.readSponsorship==='function'?await store.readSponsorship():null;
    return send(200,{ok:true,sponsorship:sponsorship||DEFAULT_SPONSORSHIP,scope});
   }catch{
    return send(200,{ok:true,sponsorship:DEFAULT_SPONSORSHIP,scope});
   }
  }
  if(req.method==='GET'&&action==='ad-live'){
   try{
    const settings=typeof store.readAdSettings==='function'?await store.readAdSettings():{adsEnabled:true};
    const adsEnabled=settings?.adsEnabled!==false;
    if(!adsEnabled){
     return send(200,{ok:true,adsEnabled:false,ads:[],scope});
    }
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const liveAds=list.filter(b=>{
     if(!b)return false;
     const allSpots=Array.isArray(b.spotIds)&&b.spotIds.length?b.spotIds:[b.spotId];
     const ss=b.spotStatuses&&typeof b.spotStatuses==='object'?b.spotStatuses:null;
     if(ss)return allSpots.some(id=>(ss[id]||b.status)==='live');
     return b.status==='live';
    }).map(b=>{
     const allSpots=Array.isArray(b.spotIds)&&b.spotIds.length?b.spotIds:[b.spotId];
     const ss=b.spotStatuses&&typeof b.spotStatuses==='object'?b.spotStatuses:null;
     const liveSpots=ss?allSpots.filter(id=>(ss[id]||b.status)==='live'):allSpots;
     return {id:b.id,spotId:liveSpots[0]||b.spotId,spotIds:liveSpots,brandName:b.brandName,tagline:b.tagline,headlinePrefix:typeof b.headlinePrefix==='string'?b.headlinePrefix:undefined,destinationUrl:b.destinationUrl||'',accentColor:b.accentColor||'#10b981',logoDataUrl:b.logoDataUrl||'',logoBySpot:b.logoBySpot&&typeof b.logoBySpot==='object'?b.logoBySpot:undefined,spotStatuses:ss||undefined,goLiveDate:b.goLiveDate,endDate:b.endDate,views:Number(b.views)||0,clicks:Number(b.clicks)||0};
    });
    return send(200,{ok:true,adsEnabled:true,ads:liveAds,scope});
   }catch{
    return send(200,{ok:true,adsEnabled:true,ads:[],scope});
   }
  }
  if(req.method==='GET'&&action==='ad-settings'){
   try{
    const settings=typeof store.readAdSettings==='function'?await store.readAdSettings():{adsEnabled:true};
    return send(200,{ok:true,adsEnabled:settings?.adsEnabled!==false,updatedAt:settings?.updatedAt,scope});
   }catch{
    return send(200,{ok:true,adsEnabled:true,scope});
   }
  }
  let config;try{config=await store.config();}catch{}
  if(req.method==='GET'&&action==='ad-bookings'){
   try{
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const reqAdmin=config?validAdminSession(String(req.headers.cookie||'').split(';').map(p=>p.trim()).find(p=>p.startsWith('chart_replay_admin='))?.slice(19),config,now()):false;
    if(reqAdmin){
     return send(200,{ok:true,bookings:list,scope});
    }
    const qEmail=String(url.searchParams.get('email')||'').trim().toLowerCase();
    const qRef=String(url.searchParams.get('ref')||'').trim().toUpperCase();
    if(qEmail&&qRef){
     const hasMatch=list.some(b=>String(b.contactEmail||'').toLowerCase()===qEmail&&String(b.referenceCode||'').toUpperCase()===qRef);
     const matched=hasMatch?list.filter(b=>String(b.contactEmail||'').toLowerCase()===qEmail):[];
     return send(200,{ok:true,bookings:matched,scope});
    }
    const publicSlots=list.map(b=>({id:b.id,spotId:b.spotId,spotIds:Array.isArray(b.spotIds)&&b.spotIds.length?b.spotIds:[b.spotId],goLiveDate:b.goLiveDate,endDate:b.endDate,durationDays:b.durationDays,status:b.status,createdAt:b.createdAt}));
    return send(200,{ok:true,bookings:publicSlots,scope});
   }catch{
    return send(200,{ok:true,bookings:[],scope});
   }
  }
  const hasAdmin=Boolean(config?.email&&config?.passwordHash&&config?.sessionSecret);
  const enabled=(local||Boolean(store.remote))&&Boolean(config?.sessionSecret&&(hasAdmin||config?.userAuthEnabled));
  if(req.method==='GET'&&action==='status'){
   const userToken=enabled?String(req.headers.cookie||'').split(';').map(p=>p.trim()).find(p=>p.startsWith('chart_replay_user='))?.slice(18):null;
   const userId=userToken?readUserSession(userToken,config,now()):null;
   let activeUser=null;
   if(userId){try{const found=await findUserById(userId);if(found)activeUser=publicAccount(found);}catch{}}
   return send(200,activeUser?{enabled,scope,user:activeUser}:{enabled,scope});
  }
  const applySubscriptionChange=async(targetEmail,unsubscribed)=>{
   const clean=String(targetEmail||'').trim().toLowerCase();
   if(!isSafeEmailFormat(clean))return {ok:false,error:'Please provide a valid email address.'};
   const nowIso=new Date(now()).toISOString();
   if(unsubscribed){
    unsubscribedEmailsRegistry.add(clean);
   }else{
    unsubscribedEmailsRegistry.delete(clean);
   }
   try{
    await store.change(users=>{
     const u=users.find(item=>String(item.email||'').toLowerCase()===clean);
     if(u){
      if(unsubscribed){
       u.emailUnsubscribed=true;
       u.unsubscribedAt=nowIso;
      }else{
       delete u.emailUnsubscribed;
       delete u.unsubscribedAt;
      }
      u.lastSeenAt=nowIso;
     }
    });
   }catch{
    // ignore store error if local store is unconfigured
   }
   try{
    if(typeof store.readNewsletters==='function'&&typeof store.saveNewsletters==='function'){
     const stored=await store.readNewsletters().catch(()=>[]);
     const list=Array.isArray(stored)?stored.filter(it=>it&&it.id!=='__meta_unsubscribed_registry__'):[];
     for(const item of stored||[]){
      if(item&&item.id==='__meta_unsubscribed_registry__'&&Array.isArray(item.selectedRecipients)){
       for(const em of item.selectedRecipients){
        const lower=String(em||'').trim().toLowerCase();
        if(lower&&lower!==clean)unsubscribedEmailsRegistry.add(lower);
       }
      }
     }
     if(unsubscribed)unsubscribedEmailsRegistry.add(clean);
     else unsubscribedEmailsRegistry.delete(clean);
     await store.saveNewsletters([
      ...list,
      {
       id:'__meta_unsubscribed_registry__',
       selectedRecipients:Array.from(unsubscribedEmailsRegistry),
       updatedAt:nowIso,
      },
     ]).catch(()=>{});
    }
   }catch{
    // ignore registry persistence error
   }
   return {ok:true,email:clean,unsubscribed:Boolean(unsubscribed),unsubscribedEmails:Array.from(unsubscribedEmailsRegistry),updatedAt:nowIso};
  };
  if(req.method==='GET'&&(action==='unsubscribe'||action==='resubscribe')){
   const queryEmail=url.searchParams.get('email')||'';
   const subRes=await applySubscriptionChange(queryEmail,action==='unsubscribe');
   if(!subRes.ok)return send(400,{error:subRes.error});
   return send(200,{...subRes,scope});
  }
  if(req.method==='GET'&&action==='newsletter-open'){
   const logId=url.searchParams.get('logId')||'';
   const emailParam=url.searchParams.get('email')||'';
   await markNewsletterEngagement({logId,email:emailParam,clicked:false}).catch(()=>{});
   res.statusCode=200;
   res.setHeader('Content-Type','image/gif');
   res.setHeader('Cache-Control','no-store, no-cache, must-revalidate, proxy-revalidate');
   res.end(TRANSPARENT_GIF_BUFFER);
   return;
  }
  if(req.method==='GET'&&action==='newsletter-click'){
   const logId=url.searchParams.get('logId')||'';
   const emailParam=url.searchParams.get('email')||'';
   await markNewsletterEngagement({logId,email:emailParam,clicked:true}).catch(()=>{});
   const targetAppUrl=resolvePublicAppUrl(req.headers.origin,env);
   res.statusCode=302;
   res.setHeader('Location',targetAppUrl);
   res.end('');
   return;
  }
  if(!enabled&&action!=='submit-feedback'&&action!=='submit-contact'&&action!=='unsubscribe'&&action!=='resubscribe'&&action!=='resend-webhook')return send(503,{error:'The local administrator service is not configured.'});
  const cookie=String(req.headers.cookie||'').split(';').map(part=>part.trim()).find(part=>part.startsWith('chart_replay_admin='))?.slice('chart_replay_admin='.length);
  const admin=hasAdmin&&validAdminSession(cookie,config,now());
  if(req.method==='GET'&&action==='session')return admin?send(200,{admin:{email:config.email}}):send(401,{error:'Administrator sign-in required.'});
  if(req.method==='GET'&&action==='waitlist'){if(!admin)return send(401,{error:'Administrator sign-in required.'});try{return send(200,await waitlistReader());}catch{return send(503,{error:'The waiting list is temporarily unavailable.'});}}
  if(req.method==='GET'&&action==='users'){if(!admin)return send(401,{error:'Administrator sign-in required.'});try{const act=online();const onlineIds=new Set([...visitors.values()].map(v=>v.userId).filter(Boolean));const curNow=now();return send(200,{users:(await store.read()).map(u=>adminAccountProjection(u,curNow,onlineIds)),activity:act,scope});}catch{return send(503,{error:'User records are temporarily unavailable.'});}}
  if(req.method==='GET'&&(action==='feedback'||action==='contact-inquiries')){if(!admin)return send(401,{error:'Administrator sign-in required.'});try{const [feedback,rawEmailLogs,contactInquiries,suppressedRecipients]=await Promise.all([typeof store.readFeedback==='function'?store.readFeedback():[],typeof store.readFeedbackEmails==='function'?store.readFeedbackEmails():[],typeof store.readContactInquiries==='function'?store.readContactInquiries():[],isResendConfigured(env)?fetchResendSuppressions({env,request}).catch(()=>[]):[]]);const emailLogs=await syncResendFeedbackEmailStatuses(rawEmailLogs||[]);return send(200,{ok:true,feedback:feedback||[],emailLogs:emailLogs||[],contactInquiries:contactInquiries||[],suppressedRecipients:suppressedRecipients||[],resendConfigured:isResendConfigured(env),scope});}catch{return send(503,{error:'Feedback records are temporarily unavailable.'});}}
  if(req.method==='GET'&&action==='newsletters'){
   if(!admin)return send(401,{error:'Administrator sign-in required.'});
   try{
    const initialNewsletters=await loadMergedNewsletters();
    const newsletters=await processDueNewsletters(initialNewsletters,req.headers.origin,config?.email||'admin');
    const [rawLogs,suppressedRecipients]=await Promise.all([
     typeof store.readNewsletterLogs==='function'?store.readNewsletterLogs().catch(()=>[]):[],
     isResendConfigured(env)?fetchResendSuppressions({env,request}).catch(()=>[]):[],
    ]);
    const logs=await syncResendOpenStatuses(rawLogs||[]);
    return send(200,{ok:true,newsletters,logs:logs||[],unsubscribedEmails:Array.from(unsubscribedEmailsRegistry),suppressedRecipients:suppressedRecipients||[],resendConfigured:isResendConfigured(env),scope});
   }catch{
    return send(503,{error:'Newsletter records are temporarily unavailable.'});
   }
  }
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,{error:'Method not allowed.'});}
  try{
   if(action!=='resend-webhook'&&(!req.headers.origin||new URL(req.headers.origin).host!==req.headers.host))return send(403,{error:'Please use this website to continue.'});
   if(!String(req.headers['content-type']||'').startsWith('application/json'))return send(415,{error:'Use the sign-in form.'});
   const bodyLimit=action==='ad-booking'||action==='ad-booking-advertiser-update'?4194304:action==='sponsorship'?1572864:action==='activity'||action.includes('newsletter')?131072:16384;
   let body=req.body;
   if(body===undefined){let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>bodyLimit)return send(413,{error:'Request too large.'});}body=raw;}
   if(typeof body==='string'){if(Buffer.byteLength(body)>bodyLimit)return send(413,{error:'Request too large.'});try{body=JSON.parse(body);}catch{return send(400,{error:'Invalid form data.'});}}
   if(!body||typeof body!=='object'||Array.isArray(body)||Buffer.byteLength(JSON.stringify(body))>bodyLimit)return send(400,{error:'Invalid form data.'});
   if(action==='resend-webhook'){
    const evtType=String(body.type||'').toLowerCase();
    const evtData=body.data&&typeof body.data==='object'?body.data:{};
    const resendEmailId=String(evtData.email_id||evtData.id||body.email_id||'').trim();
    const toField=Array.isArray(evtData.to)?evtData.to[0]:evtData.to||'';
    const cleanTo=String(toField||'').trim().toLowerCase();
    const deliveryStatus=normalizeResendDeliveryStatus(evtType);
    const bounceMessage=formatResendBounceMessage(evtData,deliveryStatus);
    const nowIso=new Date(now()).toISOString();
    if(evtType==='email.opened'||evtType==='email.clicked'){
     await markNewsletterEngagement({
      resendEmailId,
      email:cleanTo,
      clicked:evtType==='email.clicked',
     }).catch(()=>{});
    }else if(evtType.startsWith('email.')){
     if(typeof store.readNewsletterLogs==='function'&&typeof store.recordNewsletterLog==='function'){
      const nlLogs=await store.readNewsletterLogs().catch(()=>[]);
      const target=Array.isArray(nlLogs)
       ?nlLogs.find(item=>item&&((resendEmailId&&item.resendEmailId===resendEmailId)||(!resendEmailId&&cleanTo&&String(item.userEmail||'').toLowerCase()===cleanTo)))
       :null;
      const updated=applyResendStatusToLog(target,{deliveryStatus,bounceMessage},nowIso);
      if(updated)await store.recordNewsletterLog(updated).catch(()=>{});
     }
     if(typeof store.readFeedbackEmails==='function'&&typeof store.recordFeedbackEmail==='function'){
      const fbLogs=await store.readFeedbackEmails().catch(()=>[]);
      const fbTarget=Array.isArray(fbLogs)
       ?fbLogs.find(item=>item&&resendEmailId&&item.resendEmailId===resendEmailId)
       :null;
      const fbUpdated=applyResendStatusToLog(fbTarget,{deliveryStatus,bounceMessage},nowIso);
      if(fbUpdated)await store.recordFeedbackEmail(fbUpdated).catch(()=>{});
     }
    }
    return send(200,{ok:true});
   }
   if(action==='remove-email-suppression'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can manage email suppressions.'});
    const targetEmail=typeof body.email==='string'?body.email.trim().toLowerCase():'';
    if(!isSafeEmailFormat(targetEmail))return send(400,{error:'Please provide a valid email address.'});
    const rmRes=await removeResendSuppression(targetEmail,{env,request});
    if(!rmRes.ok)return send(rmRes.status&&rmRes.status>=400?rmRes.status:502,{error:rmRes.error||'Could not remove Resend suppression.'});
    const suppressedRecipients=await fetchResendSuppressions({env,request}).catch(()=>[]);
    return send(200,{ok:true,email:targetEmail,suppressedRecipients});
   }
   const secure=req.socket?.encrypted||req.headers['x-forwarded-proto']==='https';
   const cookieOptions=`Path=/api/platform; HttpOnly; SameSite=Strict${secure?'; Secure':''}`;
   const userCookieOptions=`Path=/api/platform; HttpOnly; SameSite=Strict${secure?'; Secure':''}`;
   const setUserCookie=user=>res.setHeader('Set-Cookie',`chart_replay_user=${createUserSession(user.id,config,now())}; ${userCookieOptions}; Max-Age=2592000`);
   if(action==='admin-impersonate'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can log into a user account.'});
    const targetId=typeof body.userId==='string'?body.userId.trim():'';
    const targetEmail=typeof body.email==='string'?body.email.trim().toLowerCase():'';
    const targetName=typeof body.name==='string'?body.name.trim():'Trader';
    if(!targetId&&!targetEmail)return send(400,{error:'Target user ID or email is required.'});
    let targetUser=targetId?await findUserById(targetId):null;
    if(!targetUser&&targetEmail)targetUser=await findUserByEmail(targetEmail);
    if(!targetUser){
     targetUser={
      id:targetId||randomUUID(),
      name:targetName||(targetEmail.split('@')[0]||'Trader'),
      email:targetEmail||'trader@chartreplay.co.za',
      joinedAt:new Date(now()).toISOString(),
      loginCount:1,
      lastLoginAt:new Date(now()).toISOString(),
     };
    }
    const pub=publicAccount(targetUser);
    setUserCookie(pub);
    return send(200,{ok:true,user:pub,impersonatedBy:config.email,scope});
   }
   if(action==='save-newsletter'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can edit newsletters.'});
    const list=await loadMergedNewsletters();
    const rawItem=body.newsletter&&typeof body.newsletter==='object'?body.newsletter:body;
    const itemId=typeof rawItem.id==='string'&&rawItem.id.trim()?rawItem.id.trim():`newsletter-${randomUUID()}`;
    const existing=list.find(n=>n.id===itemId)||{};
    const updatedItem=sanitizeNewsletterItem({...existing,...rawItem,id:itemId,updatedAt:new Date(now()).toISOString()},existing);
    const nextList=[...list.filter(n=>n.id!==itemId),updatedItem].sort((a,b)=>(a.dayNumber||0)-(b.dayNumber||0));
    await persistNewslettersWithMeta(nextList);
    return send(200,{ok:true,newsletter:updatedItem,newsletters:nextList,scope});
   }
   if(action==='approve-newsletter'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can approve newsletters.'});
    const list=await loadMergedNewsletters();
    const targetId=typeof body.id==='string'?body.id.trim():'';
    if(!targetId)return send(400,{error:'Newsletter ID is required.'});
    const approveFlag=body.approved!==false;
    const nowIso=new Date(now()).toISOString();
    let updatedItem=null;
    const nextList=list.map(item=>{
     if(item.id!==targetId)return item;
     const nextStatus=approveFlag?(item.status==='sent'?'sent':item.scheduledFor?'scheduled':'approved'):'pending_approval';
     updatedItem={
      ...item,
      approved:approveFlag,
      approvedBy:approveFlag?(config?.email||'admin'):null,
      approvedAt:approveFlag?nowIso:null,
      status:nextStatus,
      scheduledFor:approveFlag?item.scheduledFor:null,
      updatedAt:nowIso,
     };
     return updatedItem;
    });
    if(!updatedItem)return send(404,{error:'Newsletter not found.'});
    await persistNewslettersWithMeta(nextList);
    return send(200,{ok:true,newsletter:updatedItem,newsletters:nextList,scope});
   }
   if(action==='unschedule-newsletter'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can unschedule newsletters.'});
    const list=await loadMergedNewsletters();
    const targetId=typeof body.id==='string'?body.id.trim():'';
    if(!targetId)return send(400,{error:'Newsletter ID is required.'});
    const existing=list.find(n=>n.id===targetId);
    if(!existing)return send(404,{error:'Newsletter not found.'});
    const nowIso=new Date(now()).toISOString();
    const updatedItem=sanitizeNewsletterItem({
     ...existing,
     status:existing.approved?'approved':'pending_approval',
     scheduledFor:null,
     updatedAt:nowIso,
    },existing);
    const nextList=list.map(n=>n.id===targetId?updatedItem:n);
    await persistNewslettersWithMeta(nextList);
    return send(200,{ok:true,newsletter:updatedItem,newsletters:nextList,scope});
   }
   if(action==='delete-newsletter'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can delete newsletters.'});
    const list=await loadMergedNewsletters();
    const targetId=typeof body.id==='string'?body.id.trim():'';
    if(!targetId)return send(400,{error:'Newsletter ID is required.'});
    const nextList=list.filter(n=>n.id!==targetId);
    const isDefault=DEFAULT_NEWSLETTER_TEMPLATES.some(t=>t.id===targetId);
    if(isDefault&&typeof store.saveNewsletters==='function'){
     const cleanItems=nextList.filter(it=>it&&it.id);
     const metaEntry=unsubscribedEmailsRegistry.size>0?[{
      id:'__meta_unsubscribed_registry__',
      selectedRecipients:Array.from(unsubscribedEmailsRegistry),
      updatedAt:new Date(now()).toISOString(),
     }]:[];
     await store.saveNewsletters([...cleanItems,{id:targetId,deleted:true,updatedAt:new Date(now()).toISOString()},...metaEntry]);
    }else{
     await persistNewslettersWithMeta(nextList);
    }
    return send(200,{ok:true,newsletters:nextList,scope});
   }
   if(action==='schedule-newsletter'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can schedule newsletters.'});
    const list=await loadMergedNewsletters();
    const targetId=typeof body.id==='string'?body.id.trim():'';
    if(!targetId)return send(400,{error:'Newsletter ID is required.'});
    const existing=list.find(n=>n.id===targetId);
    if(!existing)return send(404,{error:'Newsletter not found.'});
    const isApproved=Boolean(existing.approved||body.approveAndSchedule);
    if(!isApproved){
     return send(400,{error:'Administrator approval is required before scheduling a newsletter.'});
    }
    const scheduledFor=typeof body.scheduledFor==='string'&&Number.isFinite(Date.parse(body.scheduledFor))?new Date(Date.parse(body.scheduledFor)).toISOString():new Date(now()+86400000).toISOString();
    const cadence=['daily','every_second_day','daily_then_every_second_day'].includes(body.cadence)?body.cadence:existing.cadence||'daily';
    const targetAudience=['all','active','new_starters','inactive_2_3_days','selected'].includes(body.targetAudience)?body.targetAudience:existing.targetAudience||'all';
    const selectedRecipients=Array.isArray(body.selectedRecipients)?body.selectedRecipients.map(e=>String(e||'').trim().toLowerCase()).filter(Boolean):existing.selectedRecipients||[];
    const nowIso=new Date(now()).toISOString();
    const updatedItem=sanitizeNewsletterItem({
     ...existing,
     approved:true,
     approvedBy:existing.approvedBy||config?.email||'admin',
     approvedAt:existing.approvedAt||nowIso,
     status:'scheduled',
     scheduledFor,
     cadence,
     targetAudience,
     selectedRecipients,
     updatedAt:nowIso,
    },existing);
    const nextList=list.map(n=>n.id===targetId?updatedItem:n);
    await persistNewslettersWithMeta(nextList);
    return send(200,{ok:true,newsletter:updatedItem,newsletters:nextList,scope});
   }
   if(action==='schedule-newsletter-series'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can schedule the newsletter series.'});
    const list=await loadMergedNewsletters();
    const cadenceMode=['daily','every_second_day','daily_then_every_second_day'].includes(body.cadence)?body.cadence:'daily_then_every_second_day';
    const dailyDaysCount=Math.max(1,Math.min(14,Number(body.dailyDaysCount)||5));
    const startMs=typeof body.startAt==='string'&&Number.isFinite(Date.parse(body.startAt))?Date.parse(body.startAt):now()+3600000;
    const targetAudience=['all','active','new_starters','inactive_2_3_days','selected'].includes(body.targetAudience)?body.targetAudience:'all';
    const selectedRecipients=Array.isArray(body.selectedRecipients)?body.selectedRecipients.map(e=>String(e||'').trim().toLowerCase()).filter(Boolean):[];
    const approveAll=body.approveAll!==false;
    const nowIso=new Date(now()).toISOString();
    let offsetDays=0;
    const nextList=list.map((item,idx)=>{
     if(item.status==='sent')return item;
     const isApproved=Boolean(item.approved||approveAll);
     if(!isApproved)return item;
     if(idx>0){
      if(cadenceMode==='daily'){
       offsetDays+=1;
      }else if(cadenceMode==='every_second_day'){
       offsetDays+=2;
      }else{
       offsetDays+=idx<dailyDaysCount?1:2;
      }
     }
     const itemCadence=cadenceMode==='daily'?'daily':cadenceMode==='every_second_day'?'every_second_day':idx<dailyDaysCount?'daily':'every_second_day';
     return sanitizeNewsletterItem({
      ...item,
      approved:true,
      approvedBy:item.approvedBy||config?.email||'admin',
      approvedAt:item.approvedAt||nowIso,
      status:'scheduled',
      cadence:itemCadence,
      scheduledFor:new Date(startMs+offsetDays*86400000).toISOString(),
      targetAudience,
      selectedRecipients,
      updatedAt:nowIso,
     },item);
    });
    await persistNewslettersWithMeta(nextList);
    return send(200,{ok:true,newsletters:nextList,cadence:cadenceMode,scope});
   }
   if(action==='send-newsletter'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can send newsletters.'});
    const list=await loadMergedNewsletters();
    const targetId=typeof body.id==='string'?body.id.trim():'';
    if(!targetId)return send(400,{error:'Newsletter ID is required.'});
    const existing=list.find(n=>n.id===targetId);
    if(!existing)return send(404,{error:'Newsletter not found.'});
    if(!existing.approved&&!body.approveAndSend){
     return send(400,{error:'Please approve this newsletter before sending it to traders.'});
    }
    const effectiveAudience=['all','active','new_starters','inactive_2_3_days','selected'].includes(body.targetAudience)?body.targetAudience:existing.targetAudience||'all';
    const newsletterForDispatch={...existing,targetAudience:effectiveAudience};
    const allUsers=await store.read().catch(()=>[]);
    const explicitRecipients=Array.isArray(body.recipients)&&body.recipients.length>0?body.recipients:null;
    const dispatchRes=await dispatchNewsletterItem(newsletterForDispatch,allUsers,{
     explicitRecipients,
     sentBy:config?.email||'admin',
     origin:req.headers.origin,
     isBulk:Boolean(body.isBulk||(!explicitRecipients&&effectiveAudience==='all')),
    });
    const nowIso=dispatchRes.sentAt;
    const updatedItem=sanitizeNewsletterItem({
     ...existing,
     approved:true,
     approvedBy:existing.approvedBy||config?.email||'admin',
     approvedAt:existing.approvedAt||nowIso,
     status:'sent',
     sentAt:nowIso,
     sentCount:(Number(existing.sentCount||0))+dispatchRes.sentCount,
     updatedAt:nowIso,
    },existing);
    const nextList=list.map(n=>n.id===targetId?updatedItem:n);
    await persistNewslettersWithMeta(nextList);
    const logs=typeof store.readNewsletterLogs==='function'?await store.readNewsletterLogs().catch(()=>[]):[];
    return send(200,{
     ok:true,
     newsletter:updatedItem,
     newsletters:nextList,
     results:dispatchRes.results,
     logs,
     resendConfigured:isResendConfigured(env),
     scope,
    });
   }
   if(action==='send-feedback-email'){
    if(!admin)return send(401,{error:'Only the signed-in administrator can send feedback emails.'});
    const allUsers=await store.read().catch(()=>[]);
    const unsubscribedEmails=new Set([
     ...unsubscribedEmailsRegistry,
     ...allUsers.filter(u=>u&&u.emailUnsubscribed).map(u=>String(u.email||'').toLowerCase()),
    ]);
    const rawRecipients=Array.isArray(body.recipients)?body.recipients:body.email?[{email:body.email,name:body.name}]:[];
    const recipients=rawRecipients
     .map(r=>({
      email:typeof r?.email==='string'?r.email.trim().toLowerCase():'',
      name:cleanText(r?.name,'Trader',80),
     }))
     .filter(r=>r.email&&!unsubscribedEmails.has(r.email)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))
     .slice(0,50);
    if(recipients.length===0)return send(400,{error:'Please select at least one valid subscribed user email address.'});
    const appUrl=resolvePublicAppUrl(req.headers.origin,env);
    const results=[];
    for(const recipient of recipients){
     const feedbackUrl=`${appUrl}/?feedback=1&email=${encodeURIComponent(recipient.email)}&name=${encodeURIComponent(recipient.name)}`;
     let sentResult={sent:false,reason:'RESEND_NOT_CONFIGURED',feedbackUrl};
     if(isResendConfigured(env)){
      sentResult=await sendFirstTradeFeedbackEmail({name:recipient.name,email:recipient.email,origin:req.headers.origin},{env,request});
     }
     const logEntry={
      id:randomUUID(),
      userEmail:recipient.email,
      userName:recipient.name,
      sentBy:config?.email||'admin',
      deliveryStatus:sentResult.sent?'sent':isResendConfigured(env)?'failed':'link_ready',
      resendEmailId:sentResult.id||null,
      deliveryError:sentResult.error||null,
      sentAt:new Date(now()).toISOString(),
     };
     if(typeof store.recordFeedbackEmail==='function'){
      await store.recordFeedbackEmail(logEntry).catch(()=>{});
     }
     results.push({
      email:recipient.email,
      name:recipient.name,
      sent:Boolean(sentResult.sent),
      error:sentResult.error||null,
      feedbackUrl:sentResult.feedbackUrl||feedbackUrl,
      logEntry,
     });
    }
    return send(200,{ok:true,results,resendConfigured:isResendConfigured(env),scope});
   }
   if(action==='unsubscribe'||action==='resubscribe'){
    const targetEmail=typeof body.email==='string'?body.email.trim().toLowerCase():url.searchParams.get('email')||'';
    const subRes=await applySubscriptionChange(targetEmail,action==='unsubscribe');
    if(!subRes.ok)return send(400,{error:subRes.error});
    return send(200,{...subRes,scope});
   }
   if(action==='submit-feedback'){
    const fbEmail=typeof body.email==='string'?body.email.trim().toLowerCase():'';
    const fbName=cleanText(body.name,'Trader',80);
    const rUserFriendliness=Number(body.ratingUserFriendliness);
    const rCharts=Number(body.ratingCharts);
    const rSmoothness=Number(body.ratingSmoothness);
    if(
     !Number.isInteger(rUserFriendliness)||rUserFriendliness<1||rUserFriendliness>5||
     !Number.isInteger(rCharts)||rCharts<1||rCharts>5||
     !Number.isInteger(rSmoothness)||rSmoothness<1||rSmoothness>5
    ){
     return send(400,{error:'Please select a star rating from 1 to 5 for User Friendliness, Charts, and Smoothness.'});
    }
    const improvementsText=cleanText(body.improvementsText,'',2000);
    const favoriteText=cleanText(body.favoriteText,'',1000);
    const matchedUser=fbEmail?await findUserByEmail(fbEmail).catch(()=>null):null;
    const overallRating=Number(((rUserFriendliness+rCharts+rSmoothness)/3).toFixed(2));
    const entry={
     id:typeof body.id==='string'&&/^[0-9a-f-]{36}$/i.test(body.id)?body.id:randomUUID(),
     userId:matchedUser?.id||null,
     userEmail:fbEmail||'anonymous@chartreplay.co.za',
     userName:matchedUser?.name||fbName,
     ratingUserFriendliness:rUserFriendliness,
     ratingCharts:rCharts,
     ratingSmoothness:rSmoothness,
     overallRating,
     improvementsText,
     favoriteText,
     source:cleanText(body.source,'email_link',40),
     createdAt:new Date(now()).toISOString(),
    };
    const saved=typeof store.saveFeedback==='function'?await store.saveFeedback(entry):entry;
    let emailSent=false;
    if(isResendConfigured(env)){
     const notifyRes=await sendFeedbackNotificationEmail({
      name:entry.userName,
      email:entry.userEmail,
      ratingUserFriendliness:entry.ratingUserFriendliness,
      ratingCharts:entry.ratingCharts,
      ratingSmoothness:entry.ratingSmoothness,
      overallRating:entry.overallRating,
      improvementsText:entry.improvementsText,
      favoriteText:entry.favoriteText,
      source:entry.source,
      origin:req.headers.origin,
     },{env,request}).catch(()=>({sent:false}));
     emailSent=Boolean(notifyRes?.sent);
    }
    return send(201,{ok:true,feedback:saved,emailSent,recipientEmail:CONTACT_INQUIRY_RECIPIENT,scope});
   }
   if(action==='submit-contact'){
    const contactEmail=typeof body.email==='string'?body.email.trim().toLowerCase():'';
    const contactName=cleanText(body.name,'Trader',80);
    const rawCategory=typeof body.category==='string'?body.category.trim().toLowerCase():'general_inquiry';
    const allowedCategories=new Set(['general_inquiry','partnership','improvement','bug']);
    const normalizedCategory=rawCategory==='inquiry'||rawCategory==='general'?'general_inquiry':rawCategory==='partner'?'partnership':allowedCategories.has(rawCategory)?rawCategory:'general_inquiry';
    const messageText=cleanText(body.message,'',4000);
    if(!isSafeEmailFormat(contactEmail)){
     return send(400,{error:'Please enter a valid email address so we can reply to you.'});
    }
    if(!messageText||messageText.length<2){
     return send(400,{error:'Please enter your message or inquiry details.'});
    }
    if(hasSqlInjectionPattern(contactName)||hasSqlInjectionPattern(messageText)||(typeof body.subject==='string'&&hasSqlInjectionPattern(body.subject))){
     return send(400,{error:'Invalid input detected. SQL or script expressions are not allowed.'});
    }
    const categoryLabel=formatContactCategoryLabel(normalizedCategory);
    const subjectText=cleanText(body.subject,`${categoryLabel} from ${contactName}`,160);
    const matchedUser=await findUserByEmail(contactEmail).catch(()=>null);
    const createdAtIso=new Date(now()).toISOString();
    const recipientEmail=String(env.CONTACT_RECIPIENT_EMAIL||CONTACT_INQUIRY_RECIPIENT).trim().toLowerCase()||CONTACT_INQUIRY_RECIPIENT;
    let sentResult={sent:false,recipientEmail};
    if(isResendConfigured(env)){
     sentResult=await sendContactInquiryEmail({
      name:matchedUser?.name||contactName,
      email:contactEmail,
      category:normalizedCategory,
      subject:subjectText,
      message:messageText,
      createdAt:createdAtIso,
      origin:req.headers.origin,
     },{env,request}).catch(()=>({sent:false,recipientEmail}));
    }
    const inquiryEntry={
     id:typeof body.id==='string'&&/^[0-9a-f-]{36}$/i.test(body.id)?body.id:randomUUID(),
     userId:matchedUser?.id||body.userId||null,
     userEmail:contactEmail,
     userName:matchedUser?.name||contactName,
     category:normalizedCategory,
     subject:subjectText,
     message:messageText,
     recipientEmail:sentResult.recipientEmail||recipientEmail,
     emailSent:Boolean(sentResult.sent),
     source:cleanText(body.source,'contact_page',40),
     createdAt:createdAtIso,
    };
    const saved=typeof store.saveContactInquiry==='function'?await store.saveContactInquiry(inquiryEntry):inquiryEntry;
    return send(201,{ok:true,inquiry:saved,emailSent:Boolean(sentResult.sent),recipientEmail:inquiryEntry.recipientEmail,scope});
   }
   if(action==='sponsorship'){
    if(!admin)return send(401,{error:'Administrator sign-in required.'});
    const candidate=body.sponsorship&&typeof body.sponsorship==='object'?body.sponsorship:body;
    if(candidate.logoLightUrl!==undefined&&!isSafeLogoUrl(candidate.logoLightUrl))return send(400,{error:'Invalid sponsor logo image or URL.'});
    if(candidate.logoDarkUrl!==undefined&&!isSafeLogoUrl(candidate.logoDarkUrl))return send(400,{error:'Invalid dark-theme sponsor logo image or URL.'});
    const sanitized=sanitizeSponsorship(candidate,config.email,now());
    const saved=typeof store.saveSponsorship==='function'?await store.saveSponsorship(sanitized):sanitized;
    return send(200,{ok:true,sponsorship:saved,scope});
   }
   if(action==='ad-booking'){
    const raw=body.booking&&typeof body.booking==='object'?body.booking:body;
    const validSpots=['chart_loader','in_chart','dashboard_strip','insight_banner','landing_ribbon'];
    const rawSpotIds=Array.isArray(raw.spotIds)?raw.spotIds.filter(s=>validSpots.includes(s)):[];
    const spotId=validSpots.includes(raw.spotId)?raw.spotId:(rawSpotIds[0]||'chart_loader');
    const spotIds=rawSpotIds.length?Array.from(new Set(rawSpotIds)):[spotId];
    const durationDays=Math.max(1,Math.min(90,Math.round(Number(raw.durationDays)||4)));
    const goLiveDate=/^\d{4}-\d{2}-\d{2}$/.test(String(raw.goLiveDate||''))?String(raw.goLiveDate):new Date(now()).toISOString().slice(0,10);
    const endDate=cleanText(raw.endDate,goLiveDate,20);
    const contactEmail=String(raw.contactEmail||'').trim().toLowerCase();
    if(!isSafeEmailFormat(contactEmail))return send(400,{error:'Please enter a valid contact email address.'});
    const existingList=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    for(const targetSpot of spotIds){
     const conflict=existingList.find(b=>{
      if(!b||(b.status!=='approved'&&b.status!=='live'))return false;
      const bSpots=Array.isArray(b.spotIds)&&b.spotIds.length?b.spotIds:[b.spotId];
      if(!bSpots.includes(targetSpot))return false;
      return b.goLiveDate&&b.endDate&&goLiveDate<=b.endDate&&endDate>=b.goLiveDate;
     });
     if(conflict){
      return send(409,{error:`Placement "${targetSpot}" is already booked and locked from ${conflict.goLiveDate} to ${conflict.endDate}. Please pick another date or an open placement.`});
     }
    }
    const entry={
     id:cleanText(raw.id,`ad_${now()}`,64),
     spotId,
     spotIds,
     durationDays,
     goLiveDate,
     endDate,
     brandName:cleanText(raw.brandName,'Your Brand',60),
     tagline:cleanText(raw.tagline,'Supporting South African traders',110),
     headlinePrefix:typeof raw.headlinePrefix==='string'?cleanText(raw.headlinePrefix,'',140):"Today's session is sponsored by",
     badgeText:'Ad',
     destinationUrl:cleanText(raw.destinationUrl,'',240),
     accentColor:typeof raw.accentColor==='string'&&/^#[0-9a-fA-F]{6}$/.test(raw.accentColor.trim())?raw.accentColor.trim().toLowerCase():'#10b981',
     logoDataUrl:isSafeLogoUrl(raw.logoDataUrl)?raw.logoDataUrl:'',
     logoBySpot:raw.logoBySpot&&typeof raw.logoBySpot==='object'&&!Array.isArray(raw.logoBySpot)?Object.fromEntries(Object.entries(raw.logoBySpot).filter(([k,v])=>validSpots.includes(k)&&isSafeLogoUrl(v))):undefined,
     contactName:cleanText(raw.contactName,'Advertiser',80),
     contactEmail,
     proofOfPaymentName:cleanText(raw.proofOfPaymentName,'',120),
     proofOfPaymentDataUrl:typeof raw.proofOfPaymentDataUrl==='string'&&raw.proofOfPaymentDataUrl.startsWith('data:')?raw.proofOfPaymentDataUrl.slice(0,2800000):'',
     proofOfPaymentSize:Number(raw.proofOfPaymentSize)||0,
     referenceCode:cleanText(raw.referenceCode,`CR-AD-${String(now()).slice(-6)}`,32),
     amountZar:Number(raw.amountZar)||0,
     views:0,
     clicks:0,
     status:'pending_verification',
     createdAt:new Date(now()).toISOString(),
    };
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(entry):entry;
    void sendAdBookingConfirmationEmail({
     brandName:saved.brandName,
     contactName:saved.contactName,
     contactEmail:saved.contactEmail,
     referenceCode:saved.referenceCode,
     placementsLabel:spotIds.join(', '),
     goLiveDate:saved.goLiveDate,
     endDate:saved.endDate,
     durationDays:saved.durationDays,
     amountZar:saved.amountZar,
     origin:req.headers.origin||req.headers.host,
    }).catch(()=>{});
    return send(201,{ok:true,booking:saved,scope});
   }
   if(action==='ad-booking-admin-update'){
    if(!admin)return send(401,{error:'Administrator sign-in required.'});
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const existing=list.find(b=>b&&b.id===String(body.id||''));
    if(!existing)return send(404,{error:'Ad booking not found.'});
    const validStatuses=['pending_verification','approved','live','paused','rejected'];
    const validSpots=['chart_loader','in_chart','dashboard_strip','insight_banner','landing_ribbon'];
    const nextStatus=validStatuses.includes(body.status)?body.status:existing.status;
    const allSpots=Array.isArray(existing.spotIds)&&existing.spotIds.length?existing.spotIds:[existing.spotId];
    const targetSpot=validSpots.includes(body.spotId)?body.spotId:null;
    const prevSpotStatuses=existing.spotStatuses&&typeof existing.spotStatuses==='object'?existing.spotStatuses:{};
    let nextSpotStatuses={...prevSpotStatuses};
    let overallStatus=nextStatus;
    if(targetSpot){
     for(const s of allSpots){if(!nextSpotStatuses[s])nextSpotStatuses[s]=existing.status;}
     nextSpotStatuses[targetSpot]=nextStatus;
     const vals=allSpots.map(s=>nextSpotStatuses[s]||existing.status);
     if(vals.includes('live'))overallStatus='live';
     else if(vals.every(v=>v==='approved'))overallStatus='approved';
     else if(vals.every(v=>v==='rejected'))overallStatus='rejected';
     else if(vals.every(v=>v==='paused'))overallStatus='paused';
     else if(vals.includes('approved'))overallStatus='approved';
     else overallStatus=nextStatus;
    }else{
     for(const s of allSpots){nextSpotStatuses[s]=nextStatus;}
    }
    const updated={...existing,status:overallStatus,spotStatuses:nextSpotStatuses,updatedAt:new Date(now()).toISOString()};
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(updated):updated;
    return send(200,{ok:true,booking:saved,scope});
   }
   if(action==='ad-booking-message'){
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const bookingId=String(body.id||'');
    const text=cleanText(body.text,'',800);
    if(!text)return send(400,{error:'Please enter a message.'});
    let existing=null;
    let sender='advertiser';
    if(admin){
     existing=list.find(b=>b&&b.id===bookingId);
     sender='admin';
    }else{
     const email=String(body.contactEmail||'').trim().toLowerCase();
     const ref=String(body.referenceCode||'').trim().toUpperCase();
     existing=list.find(b=>b&&b.id===bookingId&&String(b.contactEmail||'').toLowerCase()===email&&String(b.referenceCode||'').toUpperCase()===ref);
    }
    if(!existing)return send(404,{error:'Ad booking not found.'});
    const prevMsgs=Array.isArray(existing.messages)?existing.messages:[];
    const msg={id:`msg_${now()}_${Math.random().toString(36).slice(2,6)}`,sender,text,createdAt:new Date(now()).toISOString()};
    const updated={...existing,messages:[...prevMsgs,msg].slice(-100),updatedAt:new Date(now()).toISOString()};
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(updated):updated;
    return send(200,{ok:true,booking:saved,message:msg,scope});
   }
   if(action==='ad-booking-track'){
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const existing=list.find(b=>b&&b.id===String(body.id||''));
    if(!existing)return send(404,{error:'Ad booking not found.'});
    const ev=body.event==='click'?'click':'view';
    const validSpots=['chart_loader','in_chart','dashboard_strip','insight_banner','landing_ribbon'];
    const targetSpot=validSpots.includes(body.spotId)?body.spotId:null;
    const prevBySpot=existing.analyticsBySpot&&typeof existing.analyticsBySpot==='object'?existing.analyticsBySpot:{};
    const nextBySpot={...prevBySpot};
    if(targetSpot){
     const cur=nextBySpot[targetSpot]||{views:0,clicks:0};
     nextBySpot[targetSpot]={
      views:(Number(cur.views)||0)+(ev==='view'?1:0),
      clicks:(Number(cur.clicks)||0)+(ev==='click'?1:0),
     };
    }
    const updated={
     ...existing,
     views:(Number(existing.views)||0)+(ev==='view'?1:0),
     clicks:(Number(existing.clicks)||0)+(ev==='click'?1:0),
     analyticsBySpot:nextBySpot,
    };
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(updated):updated;
    return send(200,{ok:true,id:saved.id,views:saved.views,clicks:saved.clicks,scope});
   }
   if(action==='ad-settings'){
    if(!admin)return send(401,{error:'Administrator sign-in required.'});
    const payload={adsEnabled:body.adsEnabled!==false,updatedAt:new Date(now()).toISOString()};
    const saved=typeof store.saveAdSettings==='function'?await store.saveAdSettings(payload):payload;
    return send(200,{ok:true,adsEnabled:saved.adsEnabled,updatedAt:saved.updatedAt,scope});
   }
   if(action==='ad-booking-advertiser-update'){
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const email=String(body.contactEmail||'').trim().toLowerCase();
    const ref=String(body.referenceCode||'').trim().toUpperCase();
    const existing=list.find(b=>b&&b.id===String(body.id||'')&&String(b.contactEmail||'').toLowerCase()===email&&String(b.referenceCode||'').toUpperCase()===ref);
    if(!existing)return send(404,{error:'Booking not found for this email and reference code.'});
    const nextStatus=body.status==='paused'||body.status==='live'||body.status==='pending_verification'||body.status==='rejected'?body.status:existing.status;
    const allSpots=Array.isArray(existing.spotIds)&&existing.spotIds.length?existing.spotIds:[existing.spotId];
    const nextSpotStatuses=body.status?Object.fromEntries(allSpots.map(s=>[s,nextStatus])):existing.spotStatuses;
    const nextLogo=body.logoDataUrl!==undefined?(isSafeLogoUrl(body.logoDataUrl)?body.logoDataUrl:existing.logoDataUrl):existing.logoDataUrl;
    const updated={
     ...existing,
     status:nextStatus,
     ...(nextSpotStatuses?{spotStatuses:nextSpotStatuses}:{}),
     brandName:body.brandName!==undefined?cleanText(body.brandName,existing.brandName,60):existing.brandName,
     tagline:body.tagline!==undefined?cleanText(body.tagline,existing.tagline,110):existing.tagline,
     destinationUrl:body.destinationUrl!==undefined?cleanText(body.destinationUrl,'',240):existing.destinationUrl,
     accentColor:typeof body.accentColor==='string'&&/^#[0-9a-fA-F]{6}$/.test(body.accentColor.trim())?body.accentColor.trim().toLowerCase():existing.accentColor,
     logoDataUrl:nextLogo,
     durationDays:Number(body.durationDays)>0?Number(body.durationDays):existing.durationDays,
     endDate:body.endDate&&/^\d{4}-\d{2}-\d{2}$/.test(String(body.endDate))?String(body.endDate):existing.endDate,
     amountZar:Number(body.amountZar)>=0&&body.amountZar!==undefined?Number(body.amountZar):existing.amountZar,
     updatedAt:new Date(now()).toISOString(),
    };
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(updated):updated;
    return send(200,{ok:true,booking:saved,scope});
   }
   if(action==='ad-booking-message'){
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const bookingId=String(body.id||'');
    const text=cleanText(body.text,'',800);
    if(!text)return send(400,{error:'Please enter a message.'});
    let existing=null;
    let sender='advertiser';
    if(admin){
     existing=list.find(b=>b&&b.id===bookingId);
     sender='admin';
    }else{
     const email=String(body.contactEmail||'').trim().toLowerCase();
     const ref=String(body.referenceCode||'').trim().toUpperCase();
     existing=list.find(b=>b&&b.id===bookingId&&String(b.contactEmail||'').toLowerCase()===email&&String(b.referenceCode||'').toUpperCase()===ref);
    }
    if(!existing)return send(404,{error:'Ad booking not found.'});
    const prevMsgs=Array.isArray(existing.messages)?existing.messages:[];
    const msg={id:`msg_${now()}_${Math.random().toString(36).slice(2,6)}`,sender,text,createdAt:new Date(now()).toISOString()};
    const updated={...existing,messages:[...prevMsgs,msg].slice(-100),updatedAt:new Date(now()).toISOString()};
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(updated):updated;
    return send(200,{ok:true,booking:saved,message:msg,scope});
   }
   if(action==='ad-booking-track'){
    const list=typeof store.readAdBookings==='function'?await store.readAdBookings():[];
    const existing=list.find(b=>b&&b.id===String(body.id||''));
    if(!existing)return send(404,{error:'Ad booking not found.'});
    const ev=body.event==='click'?'click':'view';
    const validSpots=['chart_loader','in_chart','dashboard_strip','insight_banner','landing_ribbon'];
    const targetSpot=validSpots.includes(body.spotId)?body.spotId:null;
    const prevBySpot=existing.analyticsBySpot&&typeof existing.analyticsBySpot==='object'?existing.analyticsBySpot:{};
    const nextBySpot={...prevBySpot};
    if(targetSpot){
     const cur=nextBySpot[targetSpot]||{views:0,clicks:0};
     nextBySpot[targetSpot]={
      views:(Number(cur.views)||0)+(ev==='view'?1:0),
      clicks:(Number(cur.clicks)||0)+(ev==='click'?1:0),
     };
    }
    const updated={
     ...existing,
     views:(Number(existing.views)||0)+(ev==='view'?1:0),
     clicks:(Number(existing.clicks)||0)+(ev==='click'?1:0),
     analyticsBySpot:nextBySpot,
    };
    const saved=typeof store.saveAdBooking==='function'?await store.saveAdBooking(updated):updated;
    return send(200,{ok:true,id:saved.id,views:saved.views,clicks:saved.clicks,scope});
   }
   if(action==='ad-settings'){
    if(!admin)return send(401,{error:'Administrator sign-in required.'});
    const payload={adsEnabled:body.adsEnabled!==false,updatedAt:new Date(now()).toISOString()};
    const saved=typeof store.saveAdSettings==='function'?await store.saveAdSettings(payload):payload;
    return send(200,{ok:true,adsEnabled:saved.adsEnabled,updatedAt:saved.updatedAt,scope});
   }
   if(action==='user-logout'){res.setHeader('Set-Cookie',`chart_replay_user=; ${userCookieOptions}; Max-Age=0`);return send(200,{ok:true});}
   if(action==='activity'){
    if(!/^[a-f0-9-]{36}$/i.test(body.visitorId||''))return send(400,{error:'Invalid visitor identifier.'});
    const userToken=String(req.headers.cookie||'').split(';').map(p=>p.trim()).find(p=>p.startsWith('chart_replay_user='))?.slice(18);
    const userId=readUserSession(userToken,config,now());
    const accountId=body.accountId===userId?userId:null;
    if(body.sessionIds!==undefined&&(!Array.isArray(body.sessionIds)||body.sessionIds.length>1000||body.sessionIds.some(id=>typeof id!=='string'||id.length>150)))return send(400,{error:'Invalid session list.'});
    online();if(visitors.size>=10000&&!visitors.has(body.visitorId))return send(429,{error:'Visitor capacity reached.'});
    visitors.set(body.visitorId,{seen:now(),userId:accountId});
    if(typeof store.recordPresence==='function')void store.recordPresence(body.visitorId,accountId,now());
    if(accountId){
     if(typeof store.touchUserActivity==='function'){
      await store.touchUserActivity(accountId,body.sessionIds||[],now());
     }else{
      await store.change(users=>{const user=users.find(u=>u.id===accountId);if(user){user.lastSeenAt=new Date(now()).toISOString();user.sessionIds=[...new Set([...(user.sessionIds||[]),...(body.sessionIds||[]).filter(id=>!/^session-(normal|prop)-/.test(id))])].slice(0,10000);}});
     }
    }
    return send(200,{ok:true});
   }
   if(action==='admin-logout'){res.setHeader('Set-Cookie',`chart_replay_admin=; ${cookieOptions}; Max-Age=0`);return send(200,{ok:true});}
   const rawEmail=typeof body.email==='string'?body.email.trim():'';
   const email=rawEmail.toLowerCase();
   const password=typeof body.password==='string'?body.password:'';
   const rawName=typeof body.name==='string'?body.name.trim():'';
   const ip=clientIp(req);
   if(action==='login'||action==='admin-login'){
    const lockScope=action==='admin-login'?'admin':'user';
    const currentLock=getLoginLockout(lockScope,ip,email);
    if(currentLock.locked)return sendLockout(currentLock);
   }
   if(hasSqlInjectionPattern(rawEmail)||hasSqlInjectionPattern(password)||hasSqlInjectionPattern(rawName)||(typeof body.token==='string'&&hasSqlInjectionPattern(body.token))){
    if(action==='login'||action==='admin-login'){
     const lockScope=action==='admin-login'?'admin':'user';
     const failState=recordLoginFailure(lockScope,ip,email);
     if(failState.locked)return sendLockout(failState);
     return send(400,{
      error:`Invalid input detected. SQL or script expressions are not allowed. (${failState.remainingAttempts} ${failState.remainingAttempts===1?'attempt':'attempts'} remaining before 30s lockout)`,
      lockedOut:false,
      remainingAttempts:failState.remainingAttempts,
     });
    }
    return send(400,{error:'Invalid input detected. SQL or script expressions are not allowed.'});
   }
   if(limited(`${action}:${ip}`,action==='admin-login'||action==='request-password-reset'||action==='reset-password'?25:120)){res.setHeader('Retry-After','900');return send(429,{error:'Too many attempts. Please try again in fifteen minutes.'});}
   if(action==='admin-login'){
    if(!hasAdmin||!isSafeEmailFormat(email)||password.length>256||email!==config.email||!await verifyPassword(password,config.passwordHash)){
     const failState=recordLoginFailure('admin',ip,email);
     if(failState.locked)return sendLockout(failState);
     return send(401,{
      error:`Incorrect administrator email or password. (${failState.remainingAttempts} ${failState.remainingAttempts===1?'attempt':'attempts'} remaining before 30s lockout)`,
      lockedOut:false,
      remainingAttempts:failState.remainingAttempts,
     });
    }
    clearLoginLockout('admin',ip,email);
    res.setHeader('Set-Cookie',`chart_replay_admin=${createAdminSession(config,now())}; ${cookieOptions}; Max-Age=28800`);return send(200,{admin:{email:config.email}});
   }
   if(action==='request-password-reset'){
    if(!isSafeEmailFormat(email))return send(400,{error:'Please enter a valid email address.'});
    if(!isResendConfigured(env))return send(503,{error:'Email delivery is not configured on this server yet.'});
    const found=await findUserByEmail(email);
    if(found){
     const resetToken=createPasswordResetToken(found,config,now());
     await sendPasswordResetEmail({name:found.name,email:found.email,resetToken,origin:req.headers.origin},{env,request});
    }
    // Always return the same success response to prevent account enumeration
    return send(200,{ok:true,emailSent:true,message:'If an account exists for that email address, we have sent a password reset link.'});
   }
   if(action==='reset-password'){
    const token=typeof body.token==='string'?body.token.trim():'';
    if(!token)return send(400,{error:'Invalid or missing password reset link. Please request a new reset email.'});
    if(password.length<4||password.length>256)return send(400,{error:'New password must be between 4 and 256 characters.'});
    const parsed=readPasswordResetToken(token,config,now());
    if(!parsed)return send(400,{error:'This password reset link is invalid or has expired. Please request a new reset email.'});
    const found=await findUserById(parsed.userId);
    if(!found||digestPasswordVerifier(found.passwordHash)!==parsed.pwdDigest){
     return send(400,{error:'This password reset link has already been used or is no longer valid. Please request a new link.'});
    }
    const newHash=await hashPassword(password);
    const time=new Date(now()).toISOString();
    const updated=await updateUserPassword(found.id,newHash,time);
    if(!updated)return send(404,{error:'Account not found.'});
    clearLoginLockout('user',ip,found.email);
    const result=publicAccount(updated);
    setUserCookie(result);
    return send(200,{ok:true,user:result});
   }
   if(action!=='register'&&action!=='login')return send(404,{error:'Unknown action.'});
   if(action==='login'&&(!isSafeEmailFormat(email)||password.length<1||password.length>256)){
    const failState=recordLoginFailure('user',ip,email);
    if(failState.locked)return sendLockout(failState);
    return send(401,{
     error:`Incorrect email or password. (${failState.remainingAttempts} ${failState.remainingAttempts===1?'attempt':'attempts'} remaining before 30s lockout)`,
     lockedOut:false,
     remainingAttempts:failState.remainingAttempts,
    });
   }
   if(!isSafeEmailFormat(email)||password.length<4||password.length>256)return send(400,{error:'Enter a valid email address and password.'});
   if(action==='register'){
    const name=rawName;
    if(!name||name.length>80||/[\x00-\x1f]/.test(name)||password.length<4)return send(400,{error:'Use a name of up to 80 characters and a password of at least four characters.'});
    const passwordHash=await hashPassword(password);
    const time=new Date(now()).toISOString();
    const newUser={id:randomUUID(),name,email,passwordHash,joinedAt:time,loginCount:1,lastLoginAt:time};
    const created=typeof store.createUser==='function'
     ?await store.createUser(newUser)
     :await store.change(users=>{if(users.some(user=>user.email===email))return null;users.push(newUser);return newUser;});
    if(!created)return send(409,{error:'An account with this email already exists. Please sign in.'});
    if(isResendConfigured(env)){
     await sendWelcomeEmail({name:created.name,email:created.email,origin:req.headers.origin},{env,request}).catch(()=>{});
    }
    const result=publicAccount(created);
    setUserCookie(result);return send(201,{user:result,welcomeEmailSent:isResendConfigured(env)});
   }
   const found=await findUserByEmail(email);
   if(!found||!await verifyPassword(password,found.passwordHash)){
    const failState=recordLoginFailure('user',ip,email);
    if(failState.locked)return sendLockout(failState);
    return send(401,{
     error:`Incorrect email or password. (${failState.remainingAttempts} ${failState.remainingAttempts===1?'attempt':'attempts'} remaining before 30s lockout)`,
     lockedOut:false,
     remainingAttempts:failState.remainingAttempts,
    });
   }
   clearLoginLockout('user',ip,email);
   const time=new Date(now()).toISOString();
   const updated=typeof store.recordLogin==='function'
    ?await store.recordLogin(found,time)
    :await store.change(users=>{const current=users.find(item=>item.id===found.id);if(!current)return null;current.loginCount=(current.loginCount||0)+1;current.lastLoginAt=time;return current;});
   const user=updated?publicAccount(updated):null;
   if(user)setUserCookie(user);
   return user?send(200,{user}):send(401,{error:'Incorrect email or password.'});
  }catch{return send(503,{error:'The account service is temporarily unavailable. Please try again.'});}
 };
}

function digestPasswordVerifier(passwordHash){
 return createHash('sha256').update(String(passwordHash||'')).digest('hex').slice(0,24);
}
export function createPasswordResetToken(user,config,now=Date.now()){
 return sealToken({role:'password-reset',userId:user.id,email:String(user.email||'').toLowerCase(),pwdDigest:digestPasswordVerifier(user.passwordHash),expires:now+30*60*1000,nonce:randomBytes(8).toString('hex')},config.sessionSecret);
}
export function readPasswordResetToken(token,config,now=Date.now()){
 const value=openToken(token,config?.sessionSecret);
 return value&&value.role==='password-reset'&&typeof value.userId==='string'&&typeof value.email==='string'&&typeof value.pwdDigest==='string'&&value.expires>now?value:null;
}

// Separate encrypted user sessions prevent activity from being attributed by a supplied email or ID and hide identifiers in cookies.
export function createUserSession(userId,config,now=Date.now()){
 return sealToken({role:'user',userId,expires:now+30*86400000},config.sessionSecret);
}
export function readUserSession(token,config,now=Date.now()){
 const value=openToken(token,config?.sessionSecret);
 return value&&value.role==='user'&&typeof value.userId==='string'&&value.expires>now?value.userId:null;
}
