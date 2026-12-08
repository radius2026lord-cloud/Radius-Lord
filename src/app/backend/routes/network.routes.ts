import {ACCOUNTING_SETUP_STEP,NETWORK_SETUP_COMPLETE,NETWORK_SETUP_STEPS,isNetworkSetupStep} from '../shared/network-quick-setup';
import {readNasLiveApi} from '../services/nas-live-api.service';
import {repairNasRadiusAddress} from '../services/nas-radius-address.service';
import {SESSION_IDLE_SECONDS,renewVerifiedSession,writeSessionCookie} from '../services/session-policy.service';
import {requireAuthOrigin} from '../middleware/auth-origin.middleware';
import {recoverNetworkAccess,RecoveryError} from '../services/network-access-recovery.service';
import {subscriptionPresentation,readPlatformSubscription,requestPlatformRenewal,requestPlatformUpgrade} from '../services/network-platform-subscription.service';
import {confirmHotspotBatchOutput} from '../services/hotspot-print-tracking.service';
import {readHotspotCards,readHotspotCardBatchOverview} from '../services/network-hotspot-cards.service';
import {readHotspotCardTemplates,saveHotspotCardTemplates,readHotspotPrintableCards} from '../services/hotspot-card-template.service';
import {readNetworkNasSnapshot} from '../services/network-nas-snapshot.service';
import {profileReferences} from '../services/profile-definition.service';
import {networkCategories} from '../services/network-categories.service';
import {readNetworkSubscribers,readNetworkSubscriberDetail,recordNetworkSubscriberCardPrint,readNetworkPppoeApiTarget,readNetworkSubscriberIdentityImage,suggestNetworkSubscriberData,createNetworkSubscriber,setNetworkSubscriberStatus,verifyNetworkSubscriberIdentity} from '../services/network-subscribers.service';
import {readSubscriberCardTemplate,saveSubscriberCardTemplate} from '../services/subscriber-card-template.service';
import {readNetworkProfiles,mutateNetworkProfile,checkProfileName} from '../services/network-profiles.service';
import {readHotspotPackages,mutateHotspotPackage} from '../services/network-hotspot-packages.service';
import {readHotspotBatches,readHotspotBatchCards,createHotspotBatch} from '../services/network-hotspot-batches.service';
import {searchHotspotStandaloneCustomers,readHotspotStandalone,readHotspotStandaloneAccount,setHotspotStandaloneStatus,exportHotspotStandalone,createHotspotStandalone} from '../services/network-hotspot-standalone.service';
import {inspectPppoeLineSpeed,updatePppoeLineSessionLimit,readPppoeLinePackages,checkPppoeLineUsername,createPppoeLine} from '../services/network-pppoe-lines.service';
import {previewPppoeImport,commitPppoeImport,readPppoeImportReview,retryPppoeImport} from '../services/network-pppoe-import.service';
import {readNetworkEquipment,searchEquipmentCustomers,readCustomerEquipmentOptions,mutateNetworkEquipment} from '../services/network-equipment.service';
import {activatePppoeLine,setPppoeLineStatus,renewPppoeLine,readPppoeRenewalOptions,readPppoeProfileChangeOptions,changePppoeLineProfile,disconnectPppoeLine,readPppoeLineUsageHistory,updatePppoeLineExpiry,endPppoeSubscription,archivePppoeLine} from '../services/network-pppoe-lifecycle.service';
import {startPppoeLineSpeedBoost} from '../services/network-pppoe-speed-boost.service';
import {readNetworkActivity} from '../services/network-activity.service';
import {readNetworkDashboardOverview} from '../services/network-dashboard.service';
import {readRadiusSettings,saveRadiusSettings} from '../services/network-radius-settings.service';
import {auditNetworkEvent,auditRejectedLogin} from '../services/network-audit.service';
import {managerAccess,managementAccess} from '../services/network-manager-access.service';
import {readNetworkSettings,saveNetworkSettings,readNetworkLogo,saveNetworkLogo} from '../services/network-settings.service';
import {networkSessionVersion,networkSessionId,revokeNetworkSession} from '../services/network-session-version.service';
import {readManagers,mutateManagers} from '../services/network-managers.service';
import {credentialsRequired,changeInitialCredentials} from '../services/network-credentials.service';
import {readHostingPreflight} from '../services/hosting-preflight.service';
import {consumeActivation} from '../services/environment-activation.service';
import {createHash,randomUUID,timingSafeEqual} from 'crypto';
import {Router,raw,type Request} from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {env} from '../config/env';
import {db} from '../config/db';
import {networkScope,withNetwork,validateLocalLicense} from '../services/network-runtime.service';
import {provisioningKey,decryptProvisioningSecret} from '../services/provisioning-secrets.service';
import {ensureSharedOvpnRealm} from '../services/shared-ovpn-realm.service';
import {activateNasRadiusForwarding,readNetworkOvpn,createNetworkNas,provisionNetworkNas,networkNasScript,checkNetworkNasApi,nasRadiusClients,markNasRadiusConfigured,setNetworkNasEnabled,refreshNasLinks,updateNetworkNasDetails,updateDirectNasSettings} from '../services/network-ovpn.service';
import {syncRadiusOvpnRoutes} from '../services/radius-ovpn-routes.service';
import {readPrivateSetting,savePrivateSetting,applyRadiusDatabase,radiusDatabaseHost} from '../services/radius-provision.service';
import {readUiPreferences,writeUiPreferences,readNetworkFollowUpSettings,writeNetworkFollowUpSettings} from '../controllers/ui-preferences.controller';
const router=Router();
const failed=new Map<string,{count:number;until:number}>();
router.use(async(req,res,next)=>{res.setHeader('Cache-Control','no-store');if(req.method!=='GET'&&req.headers.origin&&req.headers.origin!==new URL(env.FRONTEND_URL).origin){try{const hosting=await readHostingPreflight((sql,params)=>db.query(sql,params));if(req.headers.origin!==new URL(hosting.baseUrl).origin)throw new Error();}catch{return res.status(403).json({message:'مصدر الطلب غير مصرح.'});}}next();});
function cookie(header:string|undefined){try{return decodeURIComponent(header?.split(';').map(x=>x.trim()).find(x=>x.startsWith('network_token='))?.slice(14)??'');}catch{return '';}}
async function principal(req:Request,subscriptionAccess=false){
 const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});if(token.kind!=='network-manager'||token.slug!==req.params.slug)throw new Error('NETWORK_AUTH');
 const scope=await networkScope(String(req.params.slug),false,subscriptionAccess);if(Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id))throw new Error('NETWORK_AUTH');
 if((token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token))throw new Error('NETWORK_AUTH');
 await withNetwork(scope,async connection=>{await validateLocalLicense(connection,scope,false,subscriptionAccess);const [rows]:any=await connection.query("SELECT password_hash FROM managers WHERE id=? AND manager_type='principal' AND is_enabled=1 AND archived_at IS NULL",[token.sub]);if(!rows[0]||token.authVersion!==createHash('sha256').update(rows[0].password_hash).digest('hex'))throw new Error('NETWORK_AUTH');});
 if(await credentialsRequired(scope))throw new Error('NETWORK_AUTH');
 return {...scope,managerId:Number(token.sub),authVersion:token.authVersion};
}
async function management(req:Request){
 const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});if(token.kind!=='network-manager'||token.slug!==req.params.slug)throw new Error('NETWORK_AUTH');
 const scope=await networkScope(String(req.params.slug));if(Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id)||(token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token)||await credentialsRequired(scope))throw new Error('NETWORK_AUTH');
 const result={...scope,managerId:Number(token.sub),authVersion:token.authVersion,groupsMode:req.query.groups==='1',archiveMode:req.query.archive==='1'};
 await withNetwork(scope,async app=>{await validateLocalLicense(app,scope);const actor=await managerAccess(app,result.managerId,result.authVersion);try{await managementAccess(app,result,req.method==='POST'?String(req.body?.action).startsWith('group-'):result.groupsMode);}catch(e){await auditNetworkEvent(app,{action:'managers.access',managerId:Number(actor.manager.id),result:'failed',reason:'PERMISSION_DENIED'});throw e;}});return result;
}
async function uiPreferencesScope(req:Request){
 const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});
 if(token.kind!=='network-manager'||token.slug!==req.params.slug)throw new Error('NETWORK_AUTH');
 const scope=await networkScope(String(req.params.slug),false,true);
 if(Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id)||(token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token)||await credentialsRequired(scope))throw new Error('NETWORK_AUTH');
 await withNetwork(scope,async app=>{await validateLocalLicense(app,scope,false,true);await managerAccess(app,Number(token.sub),token.authVersion);});
 return {environmentId:Number(scope.environment_id),managerId:Number(token.sub)};
}
router.get('/:slug/ui-preferences',async(req,res)=>{try{const owner=await uiPreferencesScope(req);return res.json({success:true,preferences:await readUiPreferences(`network:${owner.environmentId}:${owner.managerId}`)});}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({success:false,message:'تعذر تحميل تفضيلات الواجهة.'});}});
router.put('/:slug/ui-preferences',async(req,res)=>{try{const owner=await uiPreferencesScope(req);return res.json({success:true,preferences:await writeUiPreferences(`network:${owner.environmentId}:${owner.managerId}`,req.body?.preferences)});}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({success:false,message:'تعذر حفظ تفضيلات الواجهة.'});}});
router.get('/:slug/follow-up-alerts',async(req,res)=>{try{const owner=await uiPreferencesScope(req);return res.json({success:true,settings:await readNetworkFollowUpSettings(owner.environmentId)});}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({success:false,message:'تعذر تحميل حدود تنبيهات المتابعة.'});}});
router.put('/:slug/follow-up-alerts',async(req,res)=>{try{const scope=await principal(req);return res.json({success:true,settings:await writeNetworkFollowUpSettings(Number(scope.environment_id),req.body?.settings)});}catch(e){const error=e as Error;return res.status(error.message==='NETWORK_AUTH'?401:error.message==='FOLLOWUP_SETTINGS_INPUT'?422:503).json({success:false,message:error.message==='FOLLOWUP_SETTINGS_INPUT'?'أيام الانتهاء من 1 إلى 30، ونسبة الاستهلاك من 50 إلى 99.':'تعذر حفظ حدود تنبيهات المتابعة.'});}});
router.get('/:slug/activity',async(req,res)=>{try{
 const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});if(token.kind!=='network-manager'||token.slug!==req.params.slug)throw new Error('NETWORK_AUTH');const scope=await networkScope(String(req.params.slug));if(Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id)||(token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token)||await credentialsRequired(scope))throw new Error('NETWORK_AUTH');
 return res.json(await withNetwork(scope,async app=>{await validateLocalLicense(app,scope);const access=await managerAccess(app,Number(token.sub),token.authVersion);const result=await readNetworkActivity(app,access,req.query);await auditNetworkEvent(app,{action:'activity.view',managerId:Number(token.sub)});return result;}));
 }catch(e){const error=e as Error,code=error.message;if(code!=='NETWORK_AUTH'&&code!=='ACTIVITY_INPUT')console.error('[network-activity]',{name:error.name,code:(e as any).code||code,message:error.message});return res.status(code==='ACTIVITY_INPUT'?422:code==='NETWORK_AUTH'?403:503).json({message:code==='ACTIVITY_INPUT'?'تحقق من مرشحات السجل.':code==='NETWORK_AUTH'?'تعذر التحقق من صلاحية المستخدم أو الشبكة.':'تعذر تحميل السجل. تحقق من تحديث قاعدة بيانات الشبكة ثم أعد المحاولة.'});}});
router.get('/:slug/radius-settings',async(req,res)=>{try{return res.json(await readRadiusSettings(await principal(req)));}catch{return res.status(403).json({message:'تعذر تحميل إعدادات RADIUS.'});}});
router.post('/:slug/radius-settings',async(req,res)=>{try{return res.json(await saveRadiusSettings(await principal(req),req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:409).json({message:code==='RADIUS_SETTINGS_INPUT'?'فترة المحاسبة من 60 إلى 86400 ثانية، ومهلة السماح من 0 إلى 3650 يومًا.':code==='NETWORK_SETTINGS_MISSING'?'احفظ بيانات الشبكة أولًا.':code==='RADIUS_SETTINGS_CONFLICT'?'تغيرت الإعدادات. أعد فتح الصفحة قبل الحفظ.':'تعذر حفظ إعدادات RADIUS.'});}});
router.get('/:slug/profile-references',async(req,res)=>{try{const scope=await principal(req);return res.json(await withNetwork(scope,profileReferences));}catch{return res.status(503).json({message:'تعذر تحميل مراجع الشبكة. طبّق ترقية مراجع البروفايلات أولًا.'});}});
router.get('/:slug/profiles',async(req,res)=>{try{return res.json(await readNetworkProfiles({...await principal(req),archiveMode:req.query.archive==='1'}));}catch(e){return res.status(503).json({message:['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes((e as any).code)?'طبّق ترقيات البروفايلات من مجلد tenant-upgrades على قاعدة الزبون أولًا.':'تعذر تحميل البروفايلات.'});}});
router.get('/:slug/profiles/name-availability',async(req,res)=>{
 const name=String(req.query.name??'').trim(),id=Number(req.query.id??0);
 if(!name||name.length>150||!Number.isSafeInteger(id)||id<0)return res.status(400).json({message:'تحقق من الاسم.'});
 try{return res.json(await checkProfileName(await principal(req),name,id));}
 catch(error){return res.status((error as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذّر فحص الاسم.'});}
});
router.post('/:slug/profiles',async(req,res)=>{try{return res.json(await mutateNetworkProfile(await principal(req),req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:409).json({message:code==='PROFILE_CONFLICT'?'تغير البروفايل. حدّث القائمة قبل المضاعفة.':code==='PROFILE_BOOST_ACTIVE'?'هناك مضاعفة مؤقتة فعالة على هذا البروفايل. انتظر انتهاءها قبل التعديل أو بدء مضاعفة جديدة.':code==='PROFILE_BOOST_INPUT'?'تحقق من معامل السرعة والمدة؛ المدة من دقيقة واحدة حتى 30 يومًا.':code==='PROFILE_SPEED_BATCH_INPUT'?'تحقق من سرعات الملف والقيم الافتراضية للبروفايلات.':code==='PROFILE_INPUT'?'راجع حقول البروفايل.':'تعذر حفظ البروفايل.',fields:(e as any).fields||{}});}});
async function categoryScope(req:Request){const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});const scope=await networkScope(String(req.params.slug));if(token.kind!=='network-manager'||token.slug!==scope.slug||Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id)||(token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token)||await credentialsRequired(scope))throw new Error('NETWORK_AUTH');await withNetwork(scope,app=>validateLocalLicense(app,scope));return {...scope,managerId:Number(token.sub),authVersion:token.authVersion};}
function hotspotTemplateFailure(res:any,e:any){const code=e?.message;if(!['NETWORK_AUTH','HOTSPOT_TEMPLATE_INPUT','HOTSPOT_TEMPLATE_CONFLICT','HOTSPOT_TEMPLATE_NOT_FOUND'].includes(code))console.error('[hotspot-card-templates]',{code:/^[A-Z][A-Z0-9_]{1,63}$/.test(String(e?.code||''))?e.code:'UNEXPECTED'});if(e?.code==='ER_BAD_FIELD_ERROR')return res.status(503).json({message:'نفّذ ترقية طريقة دخول الباقة على قاعدة الشبكة أولًا (20261101_hotspot_package_login_mode.sql).'});if(code==='NETWORK_AUTH')return res.status(401).json({message:'لا تملك صلاحية إدارة قوالب الهوتسبوت.'});if(code==='HOTSPOT_TEMPLATE_CONFLICT')return res.status(409).json({message:'تغيرت القوالب من جلسة أخرى. أعد تحميلها ثم أعد التعديل.'});if(code==='HOTSPOT_TEMPLATE_INPUT')return res.status(422).json({message:'راجع اسم القالب ومقاسه وحقوله والشعار والاختيارات الافتراضية.'});if(code==='HOTSPOT_TEMPLATE_NOT_FOUND')return res.status(404).json({message:'الحساب أو الدفعة غير متاحين للطباعة.'});return res.status(503).json({message:e?.code==='ER_NO_SUCH_TABLE'?'نفّذ ترقية قوالب الهوتسبوت على قاعدة بيانات الشبكة أولًا (20261101_hotspot_card_templates.sql).':'تعذر تحميل أو حفظ قوالب الهوتسبوت. أعد المحاولة.'});}
router.get('/:slug/hotspot/card-templates',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await readHotspotCardTemplates(await principal(req)));}catch(e){return hotspotTemplateFailure(res,e);}});
router.put('/:slug/hotspot/card-templates',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await saveHotspotCardTemplates(await principal(req),req.body));}catch(e){return hotspotTemplateFailure(res,e);}});
router.get('/:slug/hotspot/card-print',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await readHotspotPrintableCards(await principal(req),req.query.kind,req.query.id));}catch(e){return hotspotTemplateFailure(res,e);}});
router.post('/:slug/hotspot/cards/output-confirm',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await confirmHotspotBatchOutput(await principal(req),req.body));}catch(e:any){const code=e?.message;return res.status(code==='NETWORK_AUTH'?401:code==='HOTSPOT_PRINT_INPUT'?422:code==='HOTSPOT_PRINT_UNAVAILABLE'?404:code==='HOTSPOT_PRINT_CONFLICT'?409:503).json({message:e?.code==='ER_NO_SUCH_TABLE'?'نفّذ ترقية 20261102_hotspot_print_tracking.sql على قاعدة الشبكة لتسجيل الطباعة.':code==='HOTSPOT_PRINT_INPUT'?'التأكيد يشمل الحزمة كاملة. أعد فتح المعاينة.':code==='HOTSPOT_PRINT_CONFLICT'?'طلب التأكيد مختلف عن الطلب المحفوظ. أعد فتح المعاينة.':'تعذر تسجيل تأكيد الطباعة أو التصدير. أعد المحاولة.'});}});
router.get('/:slug/hotspot/cards/batches',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await readHotspotCardBatchOverview(await principal(req),req.query));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر تحميل ملخص حزم البطاقات.'});}});
router.get('/:slug/hotspot/cards',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await readHotspotCards(await principal(req),req.query));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر تحميل بطاقات الهوتسبوت.'});}});
router.post('/:slug/hotspot/cards/check',async(req,res)=>{res.set('Cache-Control','no-store');try{return res.json(await readHotspotCards(await principal(req),req.body,true));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='HOTSPOT_CARD_INPUT'?422:503).json({message:code==='HOTSPOT_CARD_INPUT'?'أدخل رمز البطاقة أو اسم المستخدم.':'تعذر فحص البطاقة.'});}});
router.get('/:slug/hotspot/packages',async(req,res)=>{try{return res.json(await readHotspotPackages({...await principal(req),archiveMode:req.query.archive==='1'}));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر تحميل باقات الهوتسبوت.'});}});
router.post('/:slug/hotspot/packages',async(req,res)=>{try{return res.json(await mutateHotspotPackage(await principal(req),req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:409).json({message:code==='HOTSPOT_PACKAGE_INPUT'?'راجع بيانات الباقة المحددة.':code==='HOTSPOT_PACKAGE_CONFLICT'?'تغير إعداد الباقة من جلسة أخرى. حدّث القائمة ثم أعد المحاولة.':code==='HOTSPOT_PACKAGE_UNAVAILABLE'?'الباقة غير متاحة لهذه العملية.':'تعذر حفظ الباقة.',fields:(e as any).fields||{}});}});
router.get('/:slug/hotspot/batches',async(req,res)=>{try{return res.json(await readHotspotBatches(await principal(req)));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر تحميل حزم الكروت.'});}});
router.get('/:slug/hotspot/batches/:id/cards',async(req,res)=>{try{return res.json(await readHotspotBatchCards(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:404).json({message:'تعذر تحميل كروت الحزمة.'});}});
router.post('/:slug/hotspot/batches',async(req,res)=>{try{return res.json(await createHotspotBatch(await principal(req),req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='HOTSPOT_BATCH_UNAVAILABLE'||code==='HOTSPOT_BATCH_PACKAGE_UNAVAILABLE'?409:422).json({message:code==='HOTSPOT_BATCH_INPUT'?'راجع بيانات الحزمة.':code==='HOTSPOT_BATCH_PACKAGE_UNAVAILABLE'?'الباقة غير متاحة أو لا تملك إصدارًا صالحًا.':code==='HOTSPOT_BATCH_GENERATION'?'تعذر توليد أسماء مستخدمين فريدة. أعد المحاولة.':'تعذر إنشاء حزمة الكروت.',fields:(e as any).fields||{}});}});
router.get('/:slug/hotspot/standalone/customers',async(req,res)=>{try{return res.json(await searchHotspotStandaloneCustomers(await principal(req),req.query.search,req.query.customerId));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر البحث عن العملاء.'});}});
router.get('/:slug/hotspot/standalone',async(req,res)=>{try{return res.json(await readHotspotStandalone(await principal(req)));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر تحميل الحسابات الفردية.'});}});
router.get('/:slug/hotspot/standalone/:id',async(req,res)=>{try{return res.json(await readHotspotStandaloneAccount(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:404).json({message:'تعذر تحميل بيانات الحساب الفردي.'});}});
router.post('/:slug/hotspot/standalone/:id/status',async(req,res)=>{try{return res.json(await setHotspotStandaloneStatus(await principal(req),req.params.id,req.body?.status));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='HOTSPOT_STANDALONE_UNAVAILABLE'?404:422).json({message:code==='HOTSPOT_STANDALONE_INPUT'?'راجع حالة الحساب.':'تعذر تحديث حالة الحساب الفردي.'});}});
router.post('/:slug/hotspot/standalone/export',async(req,res)=>{try{return res.json(await exportHotspotStandalone(await principal(req),req.body?.ids));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:422).json({message:'تعذر تصدير الحسابات الفردية المحددة.'});}});
router.post('/:slug/hotspot/standalone',async(req,res)=>{try{return res.json(await createHotspotStandalone(await principal(req),req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='HOTSPOT_STANDALONE_CUSTOMER_UNAVAILABLE'||code==='HOTSPOT_STANDALONE_PACKAGE_UNAVAILABLE'||code==='HOTSPOT_STANDALONE_USERNAME_TAKEN'?409:422).json({message:code==='HOTSPOT_STANDALONE_INPUT'?'راجع بيانات الحساب المحددة.':code==='HOTSPOT_STANDALONE_CUSTOMER_UNAVAILABLE'?'العميل غير متاح.':code==='HOTSPOT_STANDALONE_PACKAGE_UNAVAILABLE'?'الباقة أو إصدارها غير متاح.':code==='HOTSPOT_STANDALONE_USERNAME_TAKEN'?'اسم المستخدم مستخدم مسبقًا، اختر اسمًا آخر.':code==='HOTSPOT_STANDALONE_GENERATION'?'تعذر إنشاء اسم مستخدم فريد. أعد المحاولة.':'تعذر إنشاء الحساب الفردي.',fields:(e as any).fields||{}});}});
router.get('/:slug/pppoe/lines/packages',async(req,res)=>{try{return res.json(await readPppoeLinePackages(await principal(req)));}catch(e){console.error('[pppoe-lines] failed to load service profiles and NAS servers:',e);return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر تحميل بروفايلات الخدمة والسيرفرات.'});}});
router.get('/:slug/pppoe/lines/username-availability',async(req,res)=>{try{return res.json(await checkPppoeLineUsername(await principal(req),req.query.username));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_INPUT'?422:503).json({message:code==='PPPOE_LINE_INPUT'?'اكتب اسم مستخدم PPPoE صالحًا للتحقق.':'تعذر التحقق من اسم المستخدم.'});}});
const pppoeCapacityError=(error:any)=>({code:'PPPOE_PLAN_LIMIT_REACHED',message:`تجاوز الطلب سعة حسابات PPPoE في الخطة. المتاح حاليًا: ${error.capacity?.available??0} حساب. حسابات الهوتسبوت لا تُحتسب ضمن هذا الحد.`,capacity:error.capacity});
const pppoeImportError=(error:any)=>{const code=error?.message;if(code==='PPPOE_PLAN_LIMIT_REACHED')return {status:409,...pppoeCapacityError(error)};return {status:code==='NETWORK_AUTH'?401:code==='PPPOE_IMPORT_SCHEMA_MISMATCH'?503:code==='PPPOE_LINE_NAS_REQUIRED'?409:422,message:code==='PPPOE_ACCOUNTING_INTERVAL_REQUIRED'?'احفظ فترة تحديث المحاسبة بقيمة لا تقل عن 60 ثانية أولًا.':code==='PPPOE_IMPORT_RETRY_BUSY'?'تجري معالجة دفعة أخرى؛ انتظر ثم حدّث القائمة.':code==='PPPOE_IMPORT_BATCH_INVALID'?'الدفعة غير موجودة أو غير متاحة لهذا المدير.':code==='PPPOE_IMPORT_SCHEMA_MISMATCH'?'قاعدة بيانات الشبكة لا تطابق بنية الاستيراد المعتمدة. طبّق ترقية PPPoE Import على قاعدة المستأجر ثم أعد المحاولة.':code==='PPPOE_IMPORT_CATEGORY_REQUIRED'?'اختر تصنيفًا قبل المعاينة.':code==='PPPOE_IMPORT_CATEGORY_INVALID'?'التصنيف غير متاح لهذا المدير.':code==='PPPOE_IMPORT_PROFILE_INVALID'?'أحد بروفايلات الخدمة المحددة غير متاح.':code==='PPPOE_IMPORT_ROW_LIMIT'?'الملف فارغ أو يتجاوز الحد المسموح وهو 5000 صف.':code==='PPPOE_LINE_NAS_REQUIRED'?'أضف NAS مفعّلًا بخدمة PPP قبل الاستيراد.':'تعذر معالجة استيراد PPPoE.'};};
router.post('/:slug/pppoe/import/preview',async(req,res)=>{try{return res.json(await previewPppoeImport(await principal(req),req.body));}catch(error){const result=pppoeImportError(error);return res.status(result.status).json({message:result.message});}});
router.post('/:slug/pppoe/import/commit',async(req,res)=>{try{return res.status(201).json(await commitPppoeImport(await principal(req),req.body));}catch(error){const result=pppoeImportError(error);return res.status(result.status).json({message:result.message});}});
router.post('/:slug/pppoe/import/review/retry',async(req,res)=>{try{return res.json(await retryPppoeImport(await principal(req),req.body));}catch(error){const result=pppoeImportError(error);return res.status(result.status).json({message:result.message});}});
router.get('/:slug/pppoe/import/review',async(req,res)=>{try{return res.json(await readPppoeImportReview(await principal(req)));}catch(error){const result=pppoeImportError(error);return res.status(result.status).json({message:result.message});}});
router.post('/:slug/pppoe/lines',async(req,res)=>{try{return res.status(201).json(await createPppoeLine(await principal(req),req.body));}catch(e){if((e as Error).message==='PPPOE_PLAN_LIMIT_REACHED')return res.status(409).json(pppoeCapacityError(e));const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_CUSTOMER_UNAVAILABLE'||code==='PPPOE_LINE_PACKAGE_UNAVAILABLE'||code==='PPPOE_LINE_USERNAME_TAKEN'||code==='PPPOE_LINE_NAS_UNAVAILABLE'||code==='PPPOE_LINE_NAS_REQUIRED'||code==='PPPOE_LINE_STATION_UNAVAILABLE'||code==='EQUIPMENT_CUSTOMER_UNAVAILABLE'||code==='EQUIPMENT_AP_UNAVAILABLE'||code==='EQUIPMENT_POOL_UNAVAILABLE'||code==='EQUIPMENT_POOL_EXHAUSTED'?409:422).json({message:code==='PPPOE_LINE_INPUT'?'راجع بيانات الخط واسم المستخدم وكلمة المرور والسيرفر ومعلومات التركيب والموقع.':code==='PPPOE_LINE_EXPIRY_INVALID'?'حدد تاريخًا ووقتًا مستقبليين صالحين بحسب توقيت الشبكة.':code==='PPPOE_LINE_CUSTOMER_UNAVAILABLE'?'ملف المشترك غير متاح.':code==='PPPOE_LINE_PACKAGE_UNAVAILABLE'?'الباقة أو إصدارها لم يعد متاحًا.':code==='PPPOE_LINE_NAS_REQUIRED'?'أضف سيرفرًا مفعّلًا بخدمة PPP قبل إنشاء الخط.':code==='PPPOE_LINE_NAS_UNAVAILABLE'?'السيرفر غير متاح أو تم إيقافه.':code==='PPPOE_LINE_USERNAME_TAKEN'?'اسم المستخدم محجوز مسبقًا، اختر اسمًا آخر.':code==='PPPOE_LINE_STATION_UNAVAILABLE'?'قطعة Station لم تعد متاحة لهذا المشترك أو رُبطت بخط آخر.':code==='EQUIPMENT_POOL_EXHAUSTED'?'انتهت عناوين IP المتاحة في نطاق الإدارة المحدد.':'تعذر إنشاء خط PPPoE وربطه بالمشترك.',fields:(e as any).fields||{}});}});
router.get('/:slug/equipment',async(req,res)=>{try{return res.json(await readNetworkEquipment(await principal(req)));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:503).json({message:['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes((e as any).code)?'طبّق ترقية سجل القطع على قاعدة هذه الشبكة أولًا.':'تعذر تحميل سجل القطع.'});}});
router.get('/:slug/equipment/customers',async(req,res)=>{try{return res.json(await searchEquipmentCustomers(await principal(req),req.query.q));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر البحث عن المشترك.'});}});
router.get('/:slug/equipment/customer-options',async(req,res)=>{try{return res.json(await readCustomerEquipmentOptions(await principal(req),req.query.customerId));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='EQUIPMENT_CUSTOMER_UNAVAILABLE'?404:422).json({message:'تعذر تحميل القطع ونطاقات IP المتاحة لهذا المشترك.'});}});
router.post('/:slug/equipment',async(req,res)=>{try{return res.status(req.body?.action==='device.create'?201:200).json(await mutateNetworkEquipment(await principal(req),req.body));}catch(e){const code=(e as Error).message;const messages:Record<string,string>={EQUIPMENT_INPUT:'تحقق من بيانات القطعة أو حالتها.',EQUIPMENT_POOL_INPUT:'تحقق من شبكة IPv4 والبوابة ونطاق العناوين والاستثناءات.',EQUIPMENT_POOL_NAME_TAKEN:'اسم نطاق IP مستخدم مسبقًا.',EQUIPMENT_POOL_OVERLAP:'يتداخل نطاق العناوين مع نطاق آخر مسجل.',EQUIPMENT_POOL_HAS_DEVICES:'لا يمكن تغيير المدى بهذه الصورة؛ سيخرج IP قطعة مسجلة من النطاق أو سيتعارض مع استثناء.',EQUIPMENT_POOL_UNAVAILABLE:'نطاق IP غير متاح أو متوقف.',EQUIPMENT_POOL_EXHAUSTED:'لا توجد عناوين متاحة في هذا النطاق.',EQUIPMENT_CUSTOMER_UNAVAILABLE:'المشترك المحدد غير متاح.',EQUIPMENT_AP_UNAVAILABLE:'نقطة الوصول المحددة غير متاحة.',EQUIPMENT_DEVICE_UNAVAILABLE:'القطعة غير موجودة.',EQUIPMENT_DEVICE_IN_USE:'لا يمكن إحالة القطعة؛ ما زالت مرتبطة بخط PPPoE.',EQUIPMENT_DEVICE_RETIRED:'القطعة مُحالة ولا يمكن إعادة تفعيلها؛ سجّل قطعة جديدة.'};return res.status(code==='NETWORK_AUTH'?401:code==='EQUIPMENT_CUSTOMER_UNAVAILABLE'||code==='EQUIPMENT_AP_UNAVAILABLE'||code==='EQUIPMENT_POOL_UNAVAILABLE'||code==='EQUIPMENT_DEVICE_UNAVAILABLE'||code==='EQUIPMENT_POOL_EXHAUSTED'||code==='EQUIPMENT_POOL_HAS_DEVICES'||code==='EQUIPMENT_DEVICE_RETIRED'||code==='EQUIPMENT_DEVICE_IN_USE'?409:422).json({message:messages[code]||'تعذر حفظ بيانات القطعة.'});}});
router.get('/:slug/pppoe/lines/:id/applied-speed',async(req,res)=>{
 try{res.setHeader('Cache-Control','private, no-store');return res.json(await inspectPppoeLineSpeed(await principal(req),req.params.id));}
 catch(error){return res.status((error as Error).message==='NETWORK_AUTH'?401:422).json({message:'تعذر فحص السرعة المطبقة.'});}
});
router.post('/:slug/pppoe/lines/:id/session-limit',async(req,res)=>{
 try{return res.json(await updatePppoeLineSessionLimit(await principal(req),req.params.id,req.body));}
 catch(error){
  const code=(error as Error).message;
  return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:422).json({message:code==='PPPOE_LINE_INPUT'?'أدخل عدد جلسات صحيحًا من 1 إلى 65535.':'تعذر حفظ حد الجلسات.'});
 }
});
router.post('/:slug/pppoe/lines/:id/activate',async(req,res)=>{try{return res.json(await activatePppoeLine(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_NOT_PENDING'||code==='PPPOE_LINE_DISABLED'?409:422).json({message:code==='PPPOE_LINE_NOT_PENDING'?'الخط لم يعد بانتظار التفعيل.':code==='PPPOE_LINE_DISABLED'?'فعّل الخط الإداري أولًا.':code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':'تعذر تفعيل خط PPPoE.'});}});
router.post('/:slug/pppoe/lines/:id/status',async(req,res)=>{try{return res.json(await setPppoeLineStatus(await principal(req),req.params.id,req.body?.status));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:code==='PPPOE_LINE_NOT_ACTIVE'||code==='PPPOE_LINE_EXPIRED'?409:422).json({message:code==='PPPOE_LINE_EXPIRED'?'انتهت صلاحية الاشتراك ولا يمكن إعادة فتحه.':code==='PPPOE_LINE_NOT_ACTIVE'?'لا يمكن إعادة فتح الخط قبل بدء دورة الخدمة.':code==='PPPOE_LINE_INPUT'?'راجع معرّف الخط وحالته.':'تعذر تحديث خط PPPoE.'});}});
const profileChangeMessage=(code:string)=>({
 NETWORK_AUTH:'لا تملك صلاحية تغيير البروفايل.',PPPOE_LINE_UNAVAILABLE:'الخط غير موجود.',
 PPPOE_LINE_PROFILE_INPUT:'اختر البروفايل وطريقة تطبيقه.',PPPOE_LINE_RENEW_CHANGED:'تغيّر الاشتراك. أغلق النافذة وافتحها مجددًا.',
 PPPOE_LINE_PROFILE_CHANGED:'تغيّر البروفايل أو لم يعد متاحًا. أعد فتح النافذة.',
 PPPOE_LINE_PROFILE_SAME:'هذا البروفايل مطبق بالفعل.',PPPOE_LINE_PROFILE_INACTIVE:'للاحتفاظ بالانتهاء والاستهلاك يجب أن تكون الباقة سارية؛ اختر بدء باقة جديدة.',
 PPPOE_LINE_PROFILE_BOOST_ACTIVE:'توجد سرعة مؤقتة نشطة. انتظر انتهاءها قبل تغيير البروفايل.',
 PPPOE_LINE_RENEW_PENDING:'ابدأ الخدمة الحالية أولًا قبل تغيير البروفايل.',
 PPPOE_LINE_RENEW_UNAVAILABLE:'حالة الاشتراك لا تسمح بتغيير البروفايل.',
 PPPOE_LINE_RENEW_PROFILE_UNAVAILABLE:'البروفايل المختار غير متاح.'
} as Record<string,string>)[code]||'تعذر تغيير بروفايل الخط.';
router.get('/:slug/pppoe/lines/:id/profile-options',async(req,res)=>{try{res.setHeader('Cache-Control','private, no-store');return res.json(await readPppoeProfileChangeOptions(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:422).json({message:profileChangeMessage(code)});}});
router.post('/:slug/pppoe/lines/:id/profile',async(req,res)=>{try{return res.json(await changePppoeLineProfile(await principal(req),req.params.id,req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:422).json({message:profileChangeMessage(code)});}});
router.get('/:slug/pppoe/lines/:id/renew-options',async(req,res)=>{try{res.setHeader('Cache-Control','private, no-store');return res.json(await readPppoeRenewalOptions(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:422).json({message:code==='PPPOE_LINE_RENEW_PROFILE_UNAVAILABLE'?'الباقة الحالية مؤرشفة أو معطلة.':'تعذر تحميل خيارات التجديد.'});}});
router.post('/:slug/pppoe/lines/:id/renew',async(req,res)=>{try{return res.json(await renewPppoeLine(await principal(req),req.params.id,req.body));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:['PPPOE_LINE_RENEW_PENDING','PPPOE_LINE_RENEW_CHANGED','PPPOE_LINE_RENEW_UNAVAILABLE','PPPOE_LINE_RENEW_PROFILE_UNAVAILABLE'].includes(code)?409:422).json({message:code==='PPPOE_LINE_RENEW_MODE'?'اختر طريقة التجديد.':code==='PPPOE_LINE_EXPIRY_INVALID'?'أدخل تاريخًا ووقتًا صالحين.':code==='PPPOE_LINE_EXPIRY_PAST'?'اختر موعد انتهاء مستقبليًا.':code==='PPPOE_LINE_RENEW_PENDING'?'ابدأ الخدمة الحالية قبل تجديدها.':code==='PPPOE_LINE_RENEW_CHANGED'?'تغيّر الاشتراك منذ فتح النافذة. أغلقها وافتح التجديد مجددًا.':code==='PPPOE_LINE_RENEW_PROFILE_UNAVAILABLE'?'الباقة الحالية مؤرشفة أو معطلة، لذلك لا يمكن تجديدها.':code==='PPPOE_LINE_RENEW_UNAVAILABLE'?'حالة الاشتراك الحالية لا تسمح بالتجديد.':code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':'تعذر تجديد باقة PPPoE.'});}});
router.post('/:slug/pppoe/lines/:id/disconnect',async(req,res)=>{try{return res.json(await disconnectPppoeLine(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:code==='NAS_API_DISCONNECT_FAILED'?503:422).json({code:/^[A-Z0-9_]+$/.test(code)?code:'PPPOE_DISCONNECT_FAILED',message:code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':code==='OVPN_GATEWAY_BUSY'?'بوابة OVPN مشغولة بفحص آخر. انتظر قليلًا ثم أعد طلب الطرد.':code==='NAS_OVPN_TUNNEL_NOT_CONNECTED'?'نفق OVPN الخاص بالسيرفر غير متصل؛ تعذر طرد الجلسة.':code==='NAS_API_LOGIN_FAILED'?'فشل تسجيل الدخول إلى API على NAS. راجع بيانات حساب الإدارة.':code==='NAS_API_PERMISSION_DENIED'?'حساب API على NAS لا يملك صلاحية طرد الجلسة. راجع صلاحيات الحساب ثم أعد المحاولة.':code==='NAS_API_NOT_CONFIGURED'?'لا يوجد NAS مهيأ لفحص الجلسة وطردها عبر API. راجع ربط السيرفر وإعدادات API.':code==='NAS_API_DISCONNECT_FAILED'?'تعذر الوصول إلى واجهة API لأي NAS مهيأ؛ لم يتأكد الفصل. تحقق من API ونفق OVPN ثم أعد المحاولة.':'تعذر إرسال طلب فصل جلسة PPPoE.'});}});
router.post('/:slug/pppoe/lines/:id/speed-boost',async(req,res)=>{try{return res.json(await startPppoeLineSpeedBoost(await principal(req),req.params.id,req.body));}catch(e){const code=(e as Error).message;const status=code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:code==='PPPOE_SPEED_BOOST_ACTIVE'?409:422;const messages:Record<string,string>={PPPOE_SPEED_BOOST_INPUT:'أدخل سرعتي تنزيل ورفع موجبتين (حتى 3 منازل عشرية بالـ Mbps) وحدد مدة لا تتجاوز 30 يومًا.',PPPOE_SPEED_BOOST_LINE_INACTIVE:'رفع السرعة المؤقت متاح للخط النشط فقط.',PPPOE_SPEED_BOOST_QUOTA_REDUCED:'الخط يعمل بسرعة مخفّضة بعد نفاد الحصة.',PPPOE_SPEED_BOOST_SESSION_REQUIRED:'لا توجد جلسة PPPoE نشطة لتعديل سرعتها دون فصل.',PPPOE_SPEED_BOOST_ACTIVE:'يوجد رفع سرعة مؤقت نشط لهذا الخط بالفعل.',PPPOE_SPEED_BOOST_RATE_UNAVAILABLE:'تعذر قراءة سرعة الخط الأصلية من بروفايل RADIUS.',PPPOE_SPEED_BOOST_RATE_UNSUPPORTED:'صيغة سرعة هذا الخط لا تدعم الرفع المؤقت الآمن.',PPPOE_SPEED_BOOST_COA_FAILED:'لم يؤكد الراوتر تعديل السرعة؛ بقي اتصال المشترك كما هو.',PPPOE_SPEED_BOOST_TRANSPORT_UNAVAILABLE:'تعذر الوصول إلى خدمة RADIUS لإرسال تحديث السرعة.'};return res.status(status).json({message:messages[code]||'تعذر رفع سرعة الخط مؤقتًا.'});}});
router.get('/:slug/pppoe/lines/:id/usage-history',async(req,res)=>{try{return res.json(await readPppoeLineUsageHistory(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:422).json({message:code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':'تعذر تحميل سجل استهلاك الخط.'});}});
router.post('/:slug/pppoe/lines/:id/expiry',async(req,res)=>{try{return res.json(await updatePppoeLineExpiry(await principal(req),req.params.id,req.body));}catch(e){const code=(e as Error).message,dbCode=String((e as any)?.code||'');let currentTime='',activationTime='';if(code==='PPPOE_LINE_EXPIRY_BEFORE_ACTIVATION')try{activationTime=new Intl.DateTimeFormat('en-GB',{timeZone:(e as any).timezone,dateStyle:'short',timeStyle:'short',hourCycle:'h23'}).format(new Date((e as any).activatedAt));}catch{}if(code==='PPPOE_LINE_EXPIRY_PAST')try{currentTime=new Intl.DateTimeFormat('en-GB',{timeZone:(e as any).timezone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date((e as any).serverNow));}catch{}return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:code==='PPPOE_LINE_EXPIRY_UNAVAILABLE'||code==='PPPOE_LINE_EXPIRY_BUSY'?409:422).json({code:/^[A-Z][A-Z0-9_]{1,63}$/.test(code)?code:'PPPOE_LINE_EXPIRY_FAILED',message:dbCode==='ER_CHECK_CONSTRAINT_VIOLATED'?'يتعارض الموعد مع قيود الاشتراك المسجلة. راجع وقت التفعيل وموعد الانتهاء.':['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(dbCode)?'تحتاج قاعدة هذه الشبكة إلى تحديث الحقول المطلوبة لحفظ موعد الانتهاء.':['ER_LOCK_DEADLOCK','ER_LOCK_WAIT_TIMEOUT'].includes(dbCode)?'تزامن الحفظ مع تحديث آخر؛ أعد المحاولة بعد قليل.':code==='PPPOE_LINE_EXPIRY_BEFORE_ACTIVATION'?`يجب أن يكون الموعد بعد وقت التفعيل المسجل${activationTime?' ('+activationTime+')':''}.`:code==='PPPOE_LINE_EXPIRY_BUSY'?'يجري تحديث مؤقّت جلسة الآن؛ أعد المحاولة بعد قليل.':code==='PPPOE_LINE_EXPIRY_UNAVAILABLE'?'تعديل الموعد متاح للاشتراك النشط فقط.':code==='PPPOE_LINE_EXPIRY_PAST'?`اختر موعدًا بعد الوقت الحالي للشبكة${currentTime?' ('+currentTime+' · '+(e as any).timezone+')':''}.`:code==='PPPOE_LINE_EXPIRY_INVALID'?'أدخل موعدًا صحيحًا بصيغة يوم/شهر/سنة ساعة:دقيقة.':code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':'تعذر تعديل موعد انتهاء الاشتراك.'});}});
router.post('/:slug/pppoe/lines/:id/end',async(req,res)=>{try{return res.json(await endPppoeSubscription(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:code==='PPPOE_LINE_END_UNAVAILABLE'?409:422).json({message:code==='PPPOE_LINE_END_UNAVAILABLE'?'الاشتراك ليس نشطًا أو بانتظار التفعيل.':code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':'تعذر إنهاء اشتراك PPPoE.'});}});
router.post('/:slug/pppoe/lines/:id/archive',async(req,res)=>{try{return res.json(await archivePppoeLine(await principal(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='PPPOE_LINE_UNAVAILABLE'?404:422).json({message:code==='PPPOE_LINE_INPUT'?'معرّف الخط غير صالح.':'تعذر أرشفة خط PPPoE.'});}});
const categoryMessage=(error:any)=>{
 const code=error?.code||error?.message;
 if(code==='CATEGORY_INPUT')return 'راجع اسم التصنيف والوصف.';
 if(code==='CATEGORY_MANAGERS_REQUIRED')return 'أسند التصنيف إلى مدير واحد على الأقل.';
 if(code==='CATEGORY_MANAGER_INVALID')return 'يوجد مدير غير متاح للإسناد.';
 if(code==='CATEGORY_PRINCIPAL_ASSIGNMENT_REQUIRED')return 'يجب إبقاء المدير الرئيسي ضمن إسنادات هذا التصنيف.';
 if(code==='CATEGORY_NAME_CONFLICT'||code==='ER_DUP_ENTRY')return 'اسم التصنيف مستخدم لدى أحد المدراء المحددين.';
 if(code==='CATEGORY_HAS_MEMBERS')return 'لا يمكن إزالة هذا المدير ما دام للتصنيف مشتركون تابعون له.';
 if(code==='CATEGORY_NOT_FOUND'||code==='CATEGORY_BULK_NOT_FOUND')return 'يوجد تصنيف غير متاح أو لا تملك صلاحية إدارته.';
 if(code==='CATEGORY_BULK_INPUT')return 'حدد تصنيفًا واحدًا على الأقل لتنفيذ العملية.';
 if(code==='NETWORK_AUTH')return 'لا تملك صلاحية تنفيذ هذه العملية.';
 return 'تعذر حفظ التصنيف.';
};
router.get('/:slug/categories',async(req,res)=>{try{return res.json(await networkCategories(await categoryScope(req)));}catch(e){return res.status(403).json({message:categoryMessage(e)});}});
const subscriberMessage=(e:any)=>{
 const code=e?.message||e?.code;
 if(['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(e?.code))return 'تحتاج قاعدة هذه الشبكة إلى تطبيق ترقية تخزين بيانات الهوية من tenant-upgrades قبل المتابعة.';
 if(code==='NETWORK_AUTH')return 'انتهت الجلسة أو لا تملك صلاحية إدارة المشتركين.';
 if(code==='SUBSCRIBER_INPUT')return 'راجع البيانات المدخلة.';
 if(code==='SUBSCRIBER_CATEGORY_UNAVAILABLE')return 'التصنيف غير مسند إلى مدير المشترك.';
 if(code==='SUBSCRIBER_NOT_FOUND')return 'المشترك غير موجود أو لا تملك صلاحية الوصول إليه.';
 if(code==='SUBSCRIBER_NATIONAL_NUMBER_EXISTS')return 'الرقم الوطني مسجل مسبقًا على ملف مشترك آخر.';
 if(code==='SUBSCRIBER_NATIONAL_NUMBER_INVALID')return 'الرقم الوطني السوري يجب أن يتكوّن من 11 رقمًا. أعد قراءة الهوية وتحقق من الرقم.';
 if(code==='SUBSCRIBER_PHONE_EXISTS')return 'رقم الهاتف مسجل مسبقًا على ملف مشترك آخر.';
 if(e?.code==='ER_DUP_ENTRY')return 'الرقم الوطني مسجل مسبقًا على ملف مشترك آخر.';
 return 'تعذر حفظ بيانات المشترك.';
};
const subscriberCardTemplateError=(error:unknown,operation:'read'|'save')=>{
 const value=error as {message?:string;code?:string};
 const code=value?.code||value?.message||'SUBSCRIBER_CARD_TEMPLATE_FAILED';
 console.error('[subscriber-card-template]',{operation,code});
 if(code==='ER_NO_SUCH_TABLE')return {status:503,message:'قاعدة بيانات هذه الشبكة تفتقد جدول قالب بطاقة المشترك. طبّق ترقية 20261026_subscriber_card_templates.sql على قاعدة rl_tenant الخاصة بها، ثم أعد المحاولة.'};
 if(code==='ER_NO_REFERENCED_ROW_2'||code==='ER_NO_REFERENCED_ROW')return {status:409,message:'تعذر اعتماد القالب بسبب عدم تطابق حساب المدير مع قاعدة بيانات الشبكة. أعد تسجيل الدخول ثم حاول الحفظ.'};
 return {status:503,message:operation==='read'?'تعذر تحميل قالب بطاقة المشترك. راجع سجل الباك إند لمعرفة سبب قاعدة البيانات.':'تعذر حفظ قالب بطاقة المشترك. راجع سجل الباك إند لمعرفة سبب قاعدة البيانات.'};
};
router.get('/:slug/subscriber-card-template',async(req,res)=>{try{return res.json(await readSubscriberCardTemplate(await categoryScope(req)));}catch(e){const code=(e as Error).message;if(code==='NETWORK_AUTH')return res.status(401).json({message:'لا تملك صلاحية عرض قالب بطاقة المشترك.'});const failure=subscriberCardTemplateError(e,'read');return res.status(failure.status).json({message:failure.message});}});
router.put('/:slug/subscriber-card-template',async(req,res)=>{try{return res.json(await saveSubscriberCardTemplate(await principal(req),req.body));}catch(e){const code=(e as Error).message;if(code==='NETWORK_AUTH')return res.status(401).json({message:'لا تملك صلاحية اعتماد قالب بطاقة المشترك.'});if(code==='SUBSCRIBER_CARD_INPUT')return res.status(422).json({message:'تحقق من خيارات تصميم البطاقة.'});const failure=subscriberCardTemplateError(e,'save');return res.status(failure.status).json({message:failure.message});}});
router.get('/:slug/subscribers/suggestions',async(req,res)=>{try{return res.json(await suggestNetworkSubscriberData(await categoryScope(req),req.query));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='SUBSCRIBER_SUGGESTION_INPUT'?422:503).json({message:code==='NETWORK_AUTH'?'لا تملك صلاحية عرض اقتراحات المشتركين.':'تعذر تحميل الاقتراحات. تحقق من تطبيق ترقية عناوين المشتركين.'});}});
router.get('/:slug/subscribers/:id',async(req,res)=>{try{return res.json(await readNetworkSubscriberDetail(await categoryScope(req),req.params.id,{includeActivity:req.query.activity!=='0',activityOffset:Number(req.query.activityOffset)||0,activityKind:['log','connect','disconnect','auth-ok','auth-fail'].find(kind=>kind===req.query.activityKind)}));}catch(e){const code=(e as Error).message;const schemaError=['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes((e as any).code);return res.status(code==='NETWORK_AUTH'?401:code==='SUBSCRIBER_NOT_FOUND'?404:code==='SUBSCRIBER_INPUT'?422:503).json({message:schemaError?subscriberMessage(e):code==='SUBSCRIBER_NOT_FOUND'?'ملف المشترك غير موجود أو لا تملك صلاحية عرضه.':code==='NETWORK_AUTH'?'لا تملك صلاحية عرض بيانات المشترك.':'تعذر تحميل ملف المشترك وخطوطه.'});}});
router.post('/:slug/subscribers/:id/card-print',async(req,res)=>{try{return res.json(await recordNetworkSubscriberCardPrint(await categoryScope(req),req.params.id));}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='SUBSCRIBER_NOT_FOUND'?404:code==='SUBSCRIBER_INPUT'?422:503).json({message:code==='NETWORK_AUTH'?'لا تملك صلاحية طباعة بطاقة هذا المشترك.':code==='SUBSCRIBER_NOT_FOUND'?'المشترك غير موجود أو لا تملك صلاحية الوصول إليه.':'تعذر تسجيل طلب طباعة بطاقة المشترك.'});}});
router.get('/:slug/subscribers/:id/pppoe-lines/:lineId/traffic',async(req,res)=>{let central:any;try{const scope=await categoryScope(req),target=await readNetworkPppoeApiTarget(scope,req.params.id,req.params.lineId);if(!target.nasId)return res.json({success:true,connected:false,traffic:null,customer:{name:target.customerName},server:{name:target.nasName,address:target.nasIp},session:{startedAt:target.sessionStartedAt,lastSeen:target.lastSeen,framedIp:target.framedIp},checkedAt:new Date().toISOString()});central=await db.pool.getConnection();const result=await withNetwork(scope,app=>checkNetworkNasApi(central,app,Number(target.nasId),scope,target.username,undefined,false,false,req.query.ping!=='0'));res.setHeader('Cache-Control','private, no-store');return res.json({success:true,connected:Boolean(result.traffic?.connected),traffic:result.traffic,customer:{name:target.customerName},server:{name:target.nasName,address:target.nasIp},session:{startedAt:target.sessionStartedAt,lastSeen:target.lastSeen,framedIp:target.framedIp},checkedAt:result.checkedAt,connection:result.connection});}catch(e){const code=(e as Error).message,diagnostics=(e as Error&{diagnostics?:any}).diagnostics,known:Record<string,string>={NETWORK_AUTH:'انتهت الجلسة أو لا تملك صلاحية عرض بيانات المشترك.',SUBSCRIBER_LINE_NOT_FOUND:'خط PPPoE غير موجود ضمن ملف المشترك.',NAS_API_NOT_CONFIGURED:'لا توجد إعدادات API مرتبطة بسيرفر هذه الجلسة.',NAS_API_DISABLED:'خدمة API في سيرفر هذه الجلسة غير مفعلة.',NAS_CENTRAL_TUNNEL_NOT_FOUND:'نفق OVPN الخاص بسيرفر المشترك غير متاح.',NAS_CENTRAL_TUNNEL_MISMATCH:'بيانات نفق OVPN لا تطابق السيرفر المرتبط بالجلسة.',NAS_OVPN_TUNNEL_NOT_CONNECTED:'نفق OVPN الخاص بسيرفر المشترك غير متصل.',NAS_API_LOGIN_FAILED:'رفض MikroTik بيانات دخول API أو صلاحياتها.',NAS_API_TCP_TIMEOUT:'انتهت مهلة قراءة جلسة PPPoE عبر API.',NAS_API_TCP_REFUSED:'رفض سيرفر المشترك اتصال API.',NAS_API_BUSY:'توجد قراءة أخرى جارية لهذا السيرفر.',OVPN_GATEWAY_BUSY:'بوابة OVPN مشغولة بعملية أخرى.',NAS_API_EMPTY_RESPONSE:'لم يُرجع API جلسة PPPoE نشطة.',NAS_PPP_ACTIVE_STATS_FAILED:'اتصل API بالسيرفر، لكن MikroTik رفض أمر قراءة إحصاءات جلسات PPPoE.',NAS_PPP_ACTIVE_COUNTERS_UNAVAILABLE:'اتصل API، لكن لم يُرجع MikroTik عدّادات واجهة PPPoE لهذه الجلسة. تأكد أن الجلسة نشطة وأن مستخدم API يملك صلاحية القراءة.'};return res.status(code==='NETWORK_AUTH'?401:code==='SUBSCRIBER_LINE_NOT_FOUND'?404:422).json({success:false,code:/^[A-Z0-9_]+$/.test(code)?code:'NAS_API_TRAFFIC_FAILED',message:known[code]||'تعذر قراءة حركة PPPoE مباشرة من API سيرفر المشترك.',...(diagnostics?{diagnostics:{stage:String(diagnostics.stage||'unknown'),errorName:String(diagnostics.errorName||'Error'),...(typeof diagnostics.errorSummary==='string'?{errorSummary:diagnostics.errorSummary}:{}),...(typeof diagnostics.osCode==='string'?{osCode:diagnostics.osCode}:{})}}:{})});}finally{central?.release();}});
router.get('/:slug/subscribers/:id/identity-images/:side',async(req,res)=>{try{const bytes=await readNetworkSubscriberIdentityImage(await categoryScope(req),req.params.id,req.params.side);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.type('image/webp').send(bytes);}catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='SUBSCRIBER_IMAGE_NOT_FOUND'?404:422).json({message:code==='SUBSCRIBER_IMAGE_NOT_FOUND'?'صورة الهوية غير متاحة.':'تعذر عرض صورة الهوية أو لا تملك صلاحية الوصول إليها.'});}});
router.get('/:slug/subscribers',async(req,res)=>{try{return res.json(await readNetworkSubscribers(await categoryScope(req)));}catch(e){
 const error=e as {message?:string;code?:string},auth=error.message==='NETWORK_AUTH';
 const concurrentLimit=error.code==='ER_USER_LIMIT_REACHED'&&/\bmax_user_connections\b/.test(error.message||'');
 const retryable=concurrentLimit||error.message==='NETWORK_CONNECTIONS_BUSY'||['ETIMEDOUT','ECONNREFUSED','ECONNRESET','EPIPE','PROTOCOL_CONNECTION_LOST','PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR','ER_CON_COUNT_ERROR','ER_TOO_MANY_USER_CONNECTIONS','ER_LOCK_WAIT_TIMEOUT','POOL_CLOSED'].includes(error.code||'');
 const userLimit=error.code==='ER_USER_LIMIT_REACHED';
 const resource=error.message?.match(/\b(max_questions|max_updates|max_connections|max_user_connections)\b/)?.[1];
 const schema=['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(error.code||'');
 if(!auth)console.error('[subscribers-list-load]',{code:error.code||(/^[A-Z][A-Z0-9_]{2,80}$/.test(error.message||'')?error.message:'UNKNOWN'),kind:userLimit?'user-limit':schema?'schema':retryable?'connection':'query',...(resource?{resource}:{})});
 return res.status(auth?401:503).json({message:auth?subscriberMessage(e):userLimit?'بلغ مستخدم قاعدة البيانات الحد المسموح به. يلزم مراجعة حدود المستخدم على خادم MySQL.':schema?'تعذر تحميل المشتركين: تحتاج قاعدة الشبكة إلى ترقية مخطط البيانات.':retryable?'تعذر الاتصال بقاعدة بيانات الشبكة مؤقتًا. أعد المحاولة.':'تعذر تحميل قائمة المشتركين حاليًا. أعد المحاولة.',retryable});
}});
router.post('/:slug/subscribers',async(req,res)=>{try{const scope=await categoryScope(req);const action=String(req.body?.action||'create');if(action==='status')return res.json(await setNetworkSubscriberStatus(scope,req.body));if(action==='identity-verify')return res.json(await verifyNetworkSubscriberIdentity(scope,req.body));return res.status(201).json(await createNetworkSubscriber(scope,req.body));}catch(e){const code=(e as Error).message;const schemaError=['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes((e as any).code);return res.status(schemaError?503:code==='NETWORK_AUTH'?401:code==='SUBSCRIBER_NOT_FOUND'?404:code==='SUBSCRIBER_INPUT'||code==='SUBSCRIBER_NATIONAL_NUMBER_INVALID'?422:409).json({message:subscriberMessage(e),fields:(e as any).fields||{}});}});

router.post('/:slug/categories',async(req,res)=>{try{return res.json(await networkCategories(await categoryScope(req),req.body));}catch(e){return res.status(409).json({message:categoryMessage(e)});}});
const settingsError=(e:any)=>{console.error('[network-settings]',{code:e.code||e.message||'SETTINGS_FAILED'});return {message:e.message==='NETWORK_AUTH'?'انتهت الجلسة أو لا تملك صلاحية تعديل بيانات الشبكة.':e.message==='SETTINGS_INPUT'?'راجع الحقول المحددة.':e.message==='SETTINGS_CONFLICT'?'تغيرت البيانات من جلسة أخرى. حدّث الصفحة قبل الحفظ.':e.message==='NETWORK_SETTINGS_MISSING'?'احفظ بيانات الشبكة الأساسية أولًا، ثم أضف اللوغو.':e.code==='ER_BAD_FIELD_ERROR'?'تحتاج قاعدة هذه الشبكة إلى تحديث حقول البيانات العامة.':'تعذر تحميل أو حفظ بيانات الشبكة.',fields:e.fields||{}};};
router.get('/:slug/logo',async(req,res)=>{try{const bytes=await readNetworkLogo(await categoryScope(req));res.type('image/webp');res.setHeader('X-Content-Type-Options','nosniff');return res.send(bytes);}catch{return res.status(404).json({message:'اللوغو غير متاح.'});}});
router.post('/:slug/logo',raw({type:'application/octet-stream',limit:'2mb'}),async(req,res)=>{try{return res.json(await saveNetworkLogo(await principal(req),req.body));}catch(e){return res.status(409).json({message:(e as Error).message==='NETWORK_SETTINGS_MISSING'?'احفظ بيانات الشبكة الأساسية أولًا، ثم أضف اللوغو.':(e as Error).message==='LOGO_INPUT'?'اختر صورة PNG أو JPEG أو WebP ثابتة حتى 2 ميغابايت و4 ملايين بكسل، وبُعد لا يتجاوز 4000 بكسل.':'تعذر حفظ اللوغو. أعد المحاولة.'});}});
router.get('/:slug/place-suggestions',async(req,res)=>{try{const scope=await principal(req),query=String(req.query.q||'').trim();if(query.length<2||query.length>150)return res.json({items:[]});const items=await withNetwork(scope,async app=>{const [rows]=await app.query("SELECT keyword FROM address_keywords WHERE is_enabled=1 AND archived_at IS NULL AND LEFT(keyword,CHAR_LENGTH(?))=? ORDER BY keyword LIMIT 12",[query,query]);return rows;});return res.json({items});}catch{return res.status(503).json({message:'تعذر تحميل اقتراحات الأماكن.'});}});
router.get('/:slug/settings',async(req,res)=>{try{return res.json(await readNetworkSettings(await principal(req)));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json(settingsError(e));}});
router.post('/:slug/settings',async(req,res)=>{try{return res.json(await saveNetworkSettings(await principal(req),req.body));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:(e as Error).message==='SETTINGS_INPUT'?422:409).json(settingsError(e));}});
router.get('/:slug/managers',async(req,res)=>{try{return res.json(await readManagers(await management(req)));}catch(e){if(['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes((e as any).code))return res.status(503).json({message:'تحتاج قاعدة هذه الشبكة إلى تطبيق ترقيتي أدوار المستخدمين والأرشيف.'});return res.status(401).json({message:'انتهت الجلسة أو لا تملك صلاحية إدارة المستخدمين.'});}});
router.post('/:slug/managers',async(req,res)=>{try{return res.json(await mutateManagers(await management(req),req.body));}catch(e){const message=(e as Error).message;return res.status(message==='NETWORK_AUTH'?401:409).json({message:message==='NETWORK_AUTH'?'انتهت الجلسة.':(e as any).code==='ER_DUP_ENTRY'?'الاسم مستخدم بالفعل.':(e as any).code||/^[A-Z_]+$/.test(message)?'تعذر حفظ العملية.':message});}});
const nasError=(e:unknown)=>({message:(e as Error)?.message==='NAS_RADIUS_CUTOVER_PENDING'?'استخدم تفعيل ربط الشبكة أولًا حتى لا تتغير إعدادات RADIUS لبقية الأجهزة أثناء إيقاف جهاز واحد.':(e as Error)?.message==='OVPN_POOL_FULL'?'لا يوجد عنوان OVPN متاح حاليًا في نطاق البوابة. يمكن استكمال تجهيز الجهاز عند توفر عنوان.':(e as Error)?.message==='NAS_RADIUS_ENV_MEMBER_CONFLICT'?'يوجد تعارض في قائمة عناوين أنفاق RADIUS على بوابة CHR. تحقق من أن عنوان النفق مسجل مرة واحدة في بيئته.':String((e as Error)?.message||'').startsWith('NAS_RADIUS_ENV_')?'تعذر تجهيز قواعد RADIUS المشتركة على بوابة CHR. راجع قواعد البيئة وقائمة عناوين أنفاقها.':(e as Error)?.message==='NAS_RADIUS_NAT_SCOPE_INVALID'?'تحقق من عنوان طرف OVPN على CHR وعنوان FreeRADIUS الداخلي ومنافذ البيئة.':(e as Error)?.message==='NAS_RADIUS_ADDRESS_REQUIRED'?'عنوان RADIUS المحلي لا يصلح لأجهزة NAS. اضبط عنوانًا يمكن الوصول إليه أو القفزة الداخلية المباشرة إلى CHR.':(e as Error)?.message==='OVPN_RESOURCE_NAME_CONFLICT'?'اسم النفق المرتبط بالرخصة مستخدم؛ لم تُعدّل موارد موجودة. راجع ملكية النفق والشهادة.':(e as Error)?.message==='NAS_LICENSE_IDENTITY_INVALID'?'رقم رخصة الشبكة غير صالح لتسمية موارد CHR.':(e as Error)?.message==='NAS_DIRECT_ENDPOINT_IN_USE'?'عنوان إدارة API والمنفذ محجوزان لجهاز في شبكة أخرى. اختر مسارًا أو عنوانًا مختلفًا.':String((e as Error)?.message||'').startsWith('NAS_DIRECT_')?'راجع عناوين IPv4 ومصدر API وبيانات دخوله. يلزم وصول مباشر من الباك إند إلى الجهاز.':(e as Error)?.message==='NAS_PLAN_LIMIT_REACHED'?'وصلت إلى عدد أجهزة NAS المسموح به في الخطة.':(e as Error)?.message==='NAS_INPUT_INVALID'?'تحقق من البيانات الأساسية وخدمات RADIUS.':(e as Error)?.message==='NAS_OVPN_SERVER_ADDRESS_INVALID'?'عنوان طرف خادم OVPN المحفوظ غير صالح؛ راجع إعداد النفق.':(e as Error)?.message==='NAS_API_ROUTE_UNAVAILABLE'?'لا يملك خادم التطبيق مسارًا صالحًا إلى عنوان نفق NAS. تحقق من مسار IP بين خادم التطبيق والبوابة ثم أعد عرض السكربت.':(e as Error)?.message==='RADIUS_OVPN_ROUTE_CONFLICT'?'نطاق نفق OVPN يتداخل مع مسار آخر أو مع بوابة مختلفة على خادم RADIUS. خصص نطاقًا فريدًا لكل بوابة.':(e as Error)?.message==='RADIUS_OVPN_ROUTE_SYNC_FAILED'?'تعذر تثبيت مسارات OVPN الدائمة على Ubuntu عبر SSH. تحقق من القفزة المباشرة واتصال SSH ثم أعد المحاولة.':(e as Error)?.message==='NAS_STATUS_INPUT'?'حالة NAS المحددة غير صالحة.':(e as Error)?.message==='NAS_DETAILS_INPUT'?'تحقق من اسم NAS وأطوال الحقول ثم أعد الحفظ.':(e as Error)?.message==='NAS_NOT_FOUND'?'جهاز NAS غير موجود أو مؤرشف.':(e as Error)?.message==='NETWORK_AUTH'?'انتهت الجلسة أو لا تملك صلاحية إدارة الخوادم.':'تعذر تجهيز اتصال NAS. يمكنك إعادة المحاولة لاستكماله؛ راجع البوابة والشهادات وSSH.',code:/^[A-Z0-9_]+$/.test((e as Error)?.message??'')?(e as Error).message:'NAS_OPERATION_FAILED'});
async function syncNasRadius(central:any,app:any,scope:any,snapshot:any,scriptRealm?:string){
 const state=await readPrivateSetting('environment_runtime','environment_'+scope.environment_id);if(!state||state.tenantId!==Number(scope.tenant_id)||state.subscriptionId!==Number(scope.subscription_id)||state.radiusServerId!==snapshot.radiusServerId)throw new Error('NAS_RADIUS_SCOPE');
 const [configs]:any=await central.query("SELECT setting_value FROM platform_settings WHERE id=? AND setting_group='free_radius'",[snapshot.radiusServerId]);if(!configs[0])throw new Error('RADIUS_NOT_FOUND');const radius=JSON.parse(configs[0].setting_value);
 const [servers]:any=await central.query('SELECT * FROM database_servers WHERE id=?',[scope.database_server_id]);if(!servers[0]||servers[0].tls_required||Number(radius.sshServerId)!==Number(state.radiusSshServerId))throw new Error('NAS_RADIUS_SCOPE');
 const realm=snapshot.connectionMode==='direct'?undefined:scriptRealm??await ensureSharedOvpnRealm(central,Number(scope.environment_id),Number(scope.tenant_id),String(scope.name??''));
 if(snapshot.connectionMode!=='direct')await syncRadiusOvpnRoutes(central,Number(radius.sshServerId),Number(scope.environment_id));
 await applyRadiusDatabase({sshServerId:radius.sshServerId,radiusHost:radius.host,databaseHost:await radiusDatabaseHost(servers[0],radius.host),databasePort:Number(servers[0].port),databaseName:scope.db_name,username:scope.radius_username,password:decryptProvisioningSecret(scope.radius_password_encrypted),authPort:realm?1812:state.authPort,accountingPort:realm?1813:state.accountingPort,name:'rl_env_'+scope.environment_id,realm,secret:decryptProvisioningSecret(state.radiusSecretEncrypted),clients:await nasRadiusClients(app)});
 if(realm){
  if(state.authPort!==1812||state.accountingPort!==1813){
   await savePrivateSetting('environment_runtime','environment_'+scope.environment_id,{...state,authPort:1812,accountingPort:1813});
  }
  await app.query("UPDATE network_ovpn_settings SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.authPort',1812,'$.accountingPort',1813),synced_at=NOW(6) WHERE id=1");
  await app.query("UPDATE lord_nas l JOIN nas_ovpn_connections c ON c.nas_id=l.id SET l.auth_port=1812,l.acct_port=1813,c.configuration_snapshot=JSON_SET(c.configuration_snapshot,'$.authPort',1812,'$.accountingPort',1813) WHERE l.archived_at IS NULL");
 }
 await markNasRadiusConfigured(app);
}
router.get('/:slug/dashboard',async(req,res)=>{
 try{const scope=await principal(req);const tab=String(req.query.tab||'overview');
 const queries:Record<string,string>={
  subscribers:"SELECT p.id,CONCAT(c.first_name,' ',c.last_name) name,r.current_username username,p.admin_status status,p.line_name lineName FROM pppoe_accounts p JOIN customers c ON c.id=p.customer_id JOIN radius_identities r ON r.id=p.radius_identity_id WHERE p.archived_at IS NULL ORDER BY p.id DESC LIMIT 200",
  profiles:"SELECT id,name,package_type type,is_enabled enabled,base_price price,currency_code currency FROM pppoe_packages WHERE archived_at IS NULL ORDER BY id DESC LIMIT 200",
  hotspot:"SELECT h.id,r.current_username username,h.account_kind type,h.status,h.login_mode loginMode FROM hotspot_accounts h JOIN radius_identities r ON r.id=h.radius_identity_id WHERE h.archived_at IS NULL ORDER BY h.id DESC LIMIT 200",
  settings:"SELECT network_name networkName,description,timezone,primary_contact_phone phone,radius_interim_update_seconds interimUpdate,grace_policy gracePolicy,global_grace_days graceDays FROM network_settings WHERE id=1"
 };
 if(tab!=='overview'&&!queries[tab])return res.status(400).json({message:'القسم غير صالح.'});
 const data=await withNetwork(scope,async app=>{if(tab==='overview')return readNetworkDashboardOverview(app);const [items]=await app.query(queries[tab]);return {items};});return res.json(data);
 }catch(e){if((e as Error).message==='NETWORK_AUTH'||(e as Error).name==='TokenExpiredError'||(e as Error).name==='JsonWebTokenError')return res.status(401).json({message:'انتهت الجلسة أو لا تملك صلاحية إدارة الشبكة.'});console.error(e);return res.status(503).json({message:'تعذر تحميل بيانات الشبكة.'});}
});
router.get('/:slug/nas',async(req,res)=>{try{const scope=await principal(req);return res.json(await withNetwork(scope,async app=>{return readNetworkNasSnapshot(app);}));}catch{return res.status(401).json({message:'انتهت الجلسة أو لا تملك صلاحية إدارة الخوادم.'});}});
router.post('/:slug/nas/:id/telemetry',async(req,res)=>{
 try{
  const id=Number(req.params.id),provided=String(req.get('authorization')||'').replace(/^Bearer\s+/i,'');if(!Number.isSafeInteger(id)||id<1||!/^[-_A-Za-z0-9]{40,50}$/.test(provided))return res.status(401).json({message:'بيانات المراقبة غير مصرح بها.'});
  const scope=await networkScope(String(req.params.slug));
  const accepted=await withNetwork(scope,async app=>{
   await app.beginTransaction();try{
    const [rows]:any=await app.query('SELECT c.configuration_snapshot FROM nas_ovpn_connections c JOIN lord_nas l ON l.id=c.nas_id WHERE c.nas_id=? AND l.archived_at IS NULL FOR UPDATE',[id]);if(!rows[0])throw new Error('NAS_NOT_FOUND');
    const config=typeof rows[0].configuration_snapshot==='string'?JSON.parse(rows[0].configuration_snapshot):rows[0].configuration_snapshot,encrypted=config?.telemetryTokenEncrypted;if(typeof encrypted!=='string')throw new Error('NAS_TELEMETRY_UNAVAILABLE');
    const expected=Buffer.from(decryptProvisioningSecret(encrypted)),actual=Buffer.from(provided);if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new Error('NAS_TELEMETRY_AUTH');
    const numeric=(key:string,min:number,max:number)=>{const value=Number(req.body?.[key]);if(!Number.isFinite(value)||value<min||value>max)throw new Error('NAS_TELEMETRY_INPUT');return value;};
    const now=Date.now(),samples=Array.isArray(config.telemetrySamples)?config.telemetrySamples:[],last=samples[samples.length-1];if(last?.receivedAt&&now-new Date(last.receivedAt).getTime()<30000)return false;
    const freeMemory=numeric('freeMemory',0,Number.MAX_SAFE_INTEGER),totalMemory=numeric('totalMemory',1,Number.MAX_SAFE_INTEGER);if(freeMemory>totalMemory)throw new Error('NAS_TELEMETRY_INPUT');
    const temperature=req.body?.temperature===null||req.body?.temperature===''?null:numeric('temperature',-30,150),sample={receivedAt:new Date(now).toISOString(),cpu:numeric('cpu',0,100),freeMemory,totalMemory,temperature,version:String(req.body?.version||'').slice(0,40),board:String(req.body?.board||'').slice(0,100),uptime:String(req.body?.uptime||'').slice(0,40)};
    config.telemetrySamples=[...samples,sample].slice(-36);config.telemetryLatest=sample;
    await app.query('UPDATE nas_ovpn_connections SET configuration_snapshot=? WHERE nas_id=?',[JSON.stringify(config),id]);if(sample.version)await app.query('UPDATE lord_nas SET routeros_version=? WHERE id=?',[sample.version,id]);
    await app.commit();return true;
   }catch(error){await app.rollback();throw error;}
  });
  if(!accepted)return res.status(429).json({message:'وصلت قراءة حديثة بالفعل.'});return res.status(204).end();
 }catch(e){const code=(e as Error).message;return res.status(code==='NAS_TELEMETRY_AUTH'||code==='NAS_TELEMETRY_UNAVAILABLE'?401:code==='NETWORK_NOT_AVAILABLE'?404:code==='NAS_TELEMETRY_INPUT'?422:code==='NAS_NOT_FOUND'?404:503).json({message:code==='NAS_TELEMETRY_INPUT'?'بيانات موارد الجهاز غير صالحة.':'تعذر حفظ قراءة NAS.'});}
});
router.get('/:slug/nas/:id/script',async(req,res)=>{
 let central:any,locked=false;
 try{
  const scope=await principal(req),id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)throw new Error('NAS_INPUT_INVALID');
  central=await db.pool.getConnection();
  const [lock]:any=await central.query("SELECT GET_LOCK('radius-lord:database-provisioner',0) acquired");
  if(!lock[0]?.acquired)throw new Error('NAS_PROVISIONING_BUSY');
  locked=true;
  const script=await withNetwork(scope,async app=>{
   let snapshot=await readNetworkOvpn(app);
   if(!snapshot)throw new Error('NAS_NEW_ENVIRONMENT_REQUIRED');
   const [devices]:any=await app.query('SELECT id FROM lord_nas WHERE id=? AND archived_at IS NULL',[id]);
   if(!devices[0])throw new Error('NAS_NOT_FOUND');
   snapshot=await repairNasRadiusAddress(central,app,scope,snapshot);
   if(snapshot.connectionMode==='direct'){
    await syncNasRadius(central,app,scope,snapshot);
    return networkNasScript(central,app,id,scope);
   }
   const realm=await ensureSharedOvpnRealm(central,Number(scope.environment_id),Number(scope.tenant_id),String(scope.name??''));
   const state=await readPrivateSetting('environment_runtime','environment_'+scope.environment_id);
   if(!state||state.tenantId!==Number(scope.tenant_id)||state.subscriptionId!==Number(scope.subscription_id)||state.radiusServerId!==snapshot.radiusServerId||!Number.isSafeInteger(Number(state.radiusSshServerId))||Number(state.radiusSshServerId)<1)throw new Error('NAS_RADIUS_SCOPE');
   await provisionNetworkNas(central,app,scope,id,snapshot);
   // API verification needs a return route before the RADIUS cutover.
   await syncRadiusOvpnRoutes(central,Number(state.radiusSshServerId),Number(scope.environment_id));
   return networkNasScript(central,app,id,scope,realm);
  });
  res.setHeader('Cache-Control','no-store, private');res.setHeader('Pragma','no-cache');
  res.setHeader('Content-Type','text/plain; charset=utf-8');
  res.setHeader('Content-Disposition',`attachment; filename="radius-lord-nas-${id}.rsc"`);
  return res.send(script);
 }catch(e){return res.status(409).json(nasError(e));}
 finally{if(locked)await central.query("SELECT RELEASE_LOCK('radius-lord:database-provisioner')");central?.release();}
});

router.post('/:slug/nas/radius/activate',async(req,res)=>{
 let central:any,locked=false;
 try{
  const scope=await principal(req);
  central=await db.pool.getConnection();
  const [lock]:any=await central.query("SELECT GET_LOCK('radius-lord:database-provisioner',0) acquired");
  if(!lock[0]?.acquired)throw new Error('NAS_PROVISIONING_BUSY');
  locked=true;
  const key='environment_'+scope.environment_id;
  return await withNetwork(scope,async app=>{
   await validateLocalLicense(app,scope);
   const snapshot=await readNetworkOvpn(app);
   if(!snapshot||snapshot.connectionMode==='direct')throw new Error('NAS_LINK_MODE_INVALID');
   const realm=await ensureSharedOvpnRealm(central,Number(scope.environment_id),Number(scope.tenant_id),String(scope.name??''));
   const [devices]:any=await app.query('SELECT id,name FROM lord_nas WHERE archived_at IS NULL AND is_enabled=1 ORDER BY id');
   if(!devices.length)return res.status(409).json({message:'أضف جهاز NAS مفعّلًا قبل تفعيل الربط.'});
   for(const device of devices){
    let ready=false;
    try{
     const check=await checkNetworkNasApi(central,app,Number(device.id),scope,undefined,undefined,true);
     const metrics='metrics' in check?check.metrics as {radiusClients?:{realmCheck?:{status?:string}}}|undefined:undefined;
     ready=metrics?.radiusClients?.realmCheck?.status==='match';
    }catch{/* Report the device whose script is still pending. */}
    if(!ready)return res.status(409).json({message:`تعذر التحقق من إعداد Realm على جهاز ${device.name}. طبّق سكربته وتحقق من اتصال OVPN وAPI ثم أعد التفعيل.`});
   }
   await savePrivateSetting('radius_realm_cutover',key,{status:'activating',realm,updatedAt:new Date().toISOString()});
   try{
    await syncNasRadius(central,app,scope,snapshot,realm);
    for(const device of devices)await activateNasRadiusForwarding(central,app,scope,Number(device.id));
   }catch(error){
    await savePrivateSetting('radius_realm_cutover',key,{status:'retry_required',realm,updatedAt:new Date().toISOString()});
    const details=nasError(error);
    return res.status(409).json({...details,message:'توقف التفعيل. صحح سبب الخطأ ثم اضغط تفعيل الربط مرة أخرى للاستكمال. '+details.message});
   }
   await savePrivateSetting('radius_realm_cutover',key,{status:'active',realm,updatedAt:new Date().toISOString()});
   return res.json({success:true,message:`فُعّل ربط Realm (${realm}) على ${devices.length} جهاز NAS.`});
  });
 }catch(error){return res.status(409).json(nasError(error));}
 finally{if(locked)await central.query("SELECT RELEASE_LOCK('radius-lord:database-provisioner')");central?.release();}
});
router.get('/:slug/nas/:id/live',async(req,res)=>{try{const scope=await principal(req),id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'معرّف NAS غير صالح.'});return res.json(await readNasLiveApi(scope,id));}catch{return res.status(401).json({message:'انتهت الجلسة أو لا تملك صلاحية متابعة الجهاز.'});}});
router.post('/:slug/nas/:id/api-check',async(req,res)=>{let central:any;try{const scope=await principal(req),id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw new Error('NAS_INPUT_INVALID');central=await db.pool.getConnection();const result=await withNetwork(scope,app=>checkNetworkNasApi(central,app,id,scope));if(!result.connection)throw new Error('NAS_API_INVALID_RESPONSE');const connection=result.connection;return res.json({success:true,...result,message:connection.transport==='ovpn_routed'?`نجح API عبر عنوان النفق · NAS ${connection.targetAddress}:${result.apiPort}`:connection.transport==='direct'?`نجح API عبر المسار المباشر · المصدر ${connection.sourceAddress} · NAS ${connection.targetAddress}:${result.apiPort} · ${connection.elapsedMs} ms`:`نجح API عبر بوابة OVPN · المصدر ${connection.sourceAddress} · البوابة ${connection.targetAddress}:${connection.relayPort} · ${connection.elapsedMs} ms`});}catch(e){const code=(e as Error).message,diagnostics=(e as Error&{diagnostics?:unknown}).diagnostics;const known:Record<string,string>={NAS_API_ROUTED_TCP_FAILED:'تعذر فتح جلسة API عبر عنوان النفق؛ تحقق من التوجيه ومنفذ API على الجهاز.',NAS_API_ROUTED_PRIVATE_ADDRESS_REQUIRED:'يتطلب هذا المسار عنوان نفق خاصًا لجهاز NAS.',NAS_API_ROUTED_PORT_MISMATCH:'منفذ التفعيل لا يطابق منفذ API المحفوظ للجهاز.',NAS_API_BUSY:'تجري قراءة API لهذا الجهاز؛ أعد المحاولة بعد لحظات.',OVPN_GATEWAY_BUSY:'بوابة CHR مشغولة بعملية أخرى؛ أعد المحاولة بعد لحظات.',NAS_API_SNAT_SCOPE_INVALID:'تعذر اعتماد هوية مسار تحويل API؛ حدّث إعداد الشبكة.',NAS_API_SNAT_AMBIGUOUS:'توجد قواعد تحويل مصدر مكررة لهذه البيئة وNAS؛ يلزم إزالة التعارض.',NAS_API_SNAT_CONFLICT:'قاعدة تحويل مصدر API تحمل إعدادات متعارضة؛ لم تُستبدل تلقائيًا.',NAS_API_SNAT_VERIFY_FAILED:'لم ينجح التحقق من قاعدة تحويل المصدر أو أولويتها على CHR.',NAS_API_NOT_CONFIGURED:'إعداد API أو بيانات الدخول غير موجودة لهذا الجهاز.',NAS_API_DISABLED:'خدمة API أو جهاز NAS متوقف.',NAS_API_PORT_INVALID:'منفذ API المحفوظ غير صالح.',NAS_API_EMPTY_RESPONSE:'اتصل API لكن لم يُرجع بيانات موارد.',NAS_API_INVALID_RESPONSE:'استجابة API لا تحتوي قيماً صالحة لموارد الجهاز.',NAS_API_ROUTE_UNAVAILABLE:'تعذر الوصول إلى عنوان إدارة الجهاز أو البوابة من الباك إند.',NAS_API_TCP_TIMEOUT:'انتهت مهلة اتصال API؛ تحقق من المسار وعنوان الإدارة والجدار الناري.',NAS_API_TCP_REFUSED:'رُفض الاتصال بمنفذ API؛ تحقق من المنفذ المحفوظ وتفعيل الخدمة.',NAS_API_TCP_FAILED:'فشل اتصال TCP إلى خدمة API على المسار المحدد.',NAS_API_LOGIN_FAILED:'وصل الفحص إلى NAS، لكن MikroTik رفض بيانات API أو صلاحياتها.',NAS_OVPN_TUNNEL_NOT_CONNECTED:'بوابة OVPN لا ترى نفق هذا الجهاز متصلاً حاليًا.',NAS_API_RELAY_PORT_UNAVAILABLE:'تعذر اختيار منفذ مؤقت لفحص API على بوابة OVPN.'};const message=known[code]??(code==='NETWORK_AUTH'?'انتهت الجلسة أو لا تملك صلاحية إدارة الخوادم.':code==='NAS_NOT_FOUND'?'جهاز NAS غير موجود.':code==='فشل تسجيل الدخول إلى API. تحقق من بيانات الدخول والصلاحيات.'?'وصل الاتصال لكن رفض MikroTik بيانات الدخول أو صلاحيات المستخدم.':'فشل فحص API؛ تحقق من عنوان الجهاز ومساره وبيانات الدخول ثم أعد المحاولة.');return res.status(code==='NETWORK_AUTH'?401:code==='NAS_NOT_FOUND'?404:['NAS_API_BUSY','OVPN_GATEWAY_BUSY'].includes(code)?409:502).json({success:false,apiCode:/^[A-Z0-9_]+$/.test(code)?code:'API_CONNECTION_FAILED',message,diagnostics});}finally{central?.release();}});
async function provisionNasRequest(req:Request,res:any,refresh=false){
 const central=await db.pool.getConnection();let locked=false,provisionedNasId:number|undefined;
 try{const [lock]:any=await central.query("SELECT GET_LOCK('radius-lord:database-provisioner',0) acquired");if(!lock[0]?.acquired)throw new Error('NAS_PROVISIONING_BUSY');locked=true;
 const scope=await principal(req);
 await withNetwork(scope,async app=>{
 const snapshot=await readNetworkOvpn(app);if(!snapshot)throw new Error('NAS_NEW_ENVIRONMENT_REQUIRED');const license=await validateLocalLicense(app,scope);if(snapshot.maxNas!==Number(license.base_max_nas)||snapshot.additionalNas!==Number(license.additional_nas_capacity))throw new Error('NAS_LICENSE_SNAPSHOT_CHANGED');
 if(refresh){await refreshNasLinks(central,app,scope,snapshot);return;}
 const id=req.params.id?Number(req.params.id):await createNetworkNas(app,scope,scope.managerId,snapshot,{name:String(req.body?.name??''),requestId:String(req.body?.requestId??''),vendor:String(req.body?.vendor??'mikrotik'),model:String(req.body?.model??''),radiusServices:Array.isArray(req.body?.radiusServices)?req.body.radiusServices:undefined,location:String(req.body?.location??''),description:String(req.body?.description??''),enabled:req.body?.enabled,apiPort:Number(req.body?.apiPort??8728),managementAddress:req.body?.managementAddress,radiusAddress:req.body?.radiusAddress,apiSourceAddress:req.body?.apiSourceAddress,apiUsername:req.body?.apiUsername,apiPassword:req.body?.apiPassword});if(!Number.isSafeInteger(id)||id<1)throw new Error('NAS_INPUT_INVALID');provisionedNasId=id;
 if(snapshot.connectionMode==='direct'){
  await provisionNetworkNas(central,app,scope,id,snapshot);
  await syncNasRadius(central,app,scope,snapshot);
 }
 });return res.json({success:true,...(provisionedNasId?{nasId:provisionedNasId}:{}),message:refresh?'تم تحديث حالة مسار ربط NAS.':'تم تجهيز جهاز NAS. راجع سكربت الربط لإكمال التفعيل.'});
 }catch(e){return res.status(409).json({...nasError(e),...(provisionedNasId?{nasId:provisionedNasId}:{})});}finally{if(locked)await central.query("SELECT RELEASE_LOCK('radius-lord:database-provisioner')");central.release();}
}
router.post('/:slug/nas',async(req,res)=>provisionNasRequest(req,res));
router.post('/:slug/nas/:id/retry',async(req,res)=>provisionNasRequest(req,res));
router.put('/:slug/nas/:id/direct-settings',async(req,res)=>{
 const central=await db.pool.getConnection();let locked=false;
 try{
  const scope=await principal(req),id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw new Error('NAS_INPUT_INVALID');
  const [lock]:any=await central.query("SELECT GET_LOCK('radius-lord:database-provisioner',0) acquired");if(!lock[0]?.acquired)throw new Error('NAS_PROVISIONING_BUSY');locked=true;
  await withNetwork(scope,async app=>{await validateLocalLicense(app,scope);const snapshot=await readNetworkOvpn(app);if(snapshot?.connectionMode!=='direct')throw new Error('NAS_LINK_MODE_INVALID');await updateDirectNasSettings(app,id,req.body||{},scope.managerId,central,scope);await syncNasRadius(central,app,scope,snapshot);});
  return res.json({success:true,message:'تم تحديث الربط المباشر. أعد تطبيق السكربت ثم افحص API.'});
 }catch(error){return res.status(409).json(nasError(error));}
 finally{try{if(locked)await central.query("SELECT RELEASE_LOCK('radius-lord:database-provisioner')");}finally{central.release();}}
});
router.put('/:slug/nas/:id',async(req,res)=>{
 try{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw new Error('NAS_INPUT_INVALID');const scope=await principal(req);const result=await withNetwork(scope,app=>updateNetworkNasDetails(app,id,req.body||{}));return res.json({success:true,message:'تم تحديث بيانات NAS.',nas:result});}
 catch(e){const code=(e as Error).message;return res.status(code==='NETWORK_AUTH'?401:code==='NAS_NOT_FOUND'?404:code==='NAS_DETAILS_INPUT'||code==='NAS_INPUT_INVALID'?422:409).json(nasError(e));}
});
router.post('/:slug/nas/:id/status',async(req,res)=>{
 const central=await db.pool.getConnection();let locked=false;
 try{
  const id=Number(req.params.id),enabled=req.body?.enabled;if(!Number.isSafeInteger(id)||id<1||typeof enabled!=='boolean')throw new Error('NAS_STATUS_INPUT');
  const [lock]:any=await central.query("SELECT GET_LOCK('radius-lord:database-provisioner',0) acquired");if(!lock[0]?.acquired)throw new Error('NAS_PROVISIONING_BUSY');locked=true;
  const scope=await principal(req);
  await withNetwork(scope,async app=>{
   const snapshot=await readNetworkOvpn(app);if(!snapshot)throw new Error('NAS_NEW_ENVIRONMENT_REQUIRED');
   const license=await validateLocalLicense(app,scope);if(snapshot.maxNas!==Number(license.base_max_nas)||snapshot.additionalNas!==Number(license.additional_nas_capacity))throw new Error('NAS_LICENSE_SNAPSHOT_CHANGED');
   const [rows]:any=await app.query('SELECT is_enabled FROM lord_nas WHERE id=? AND archived_at IS NULL',[id]);if(!rows[0])throw new Error('NAS_NOT_FOUND');
   const previous=Boolean(rows[0].is_enabled);if(previous===enabled)return;
   const direct=snapshot.connectionMode==='direct';
   if(!direct&&!enabled&&(Number(snapshot.authPort)!==1812||Number(snapshot.accountingPort)!==1813)){
    throw new Error('NAS_RADIUS_CUTOVER_PENDING');
   }
   await setNetworkNasEnabled(app,id,enabled);
   if(direct||!enabled){
    try{await syncNasRadius(central,app,scope,snapshot);}catch(error){await setNetworkNasEnabled(app,id,previous);throw error;}
   }
  });
  return res.json({success:true,enabled,message:enabled?'تم تمكين NAS. لأجهزة OVPN الجديدة، طبّق السكربت ثم فعّل ربط الشبكة.':'تم إيقاف NAS وإزالته من عملاء RADIUS.'});
 }catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:409).json(nasError(e));}
 finally{if(locked)await central.query("SELECT RELEASE_LOCK('radius-lord:database-provisioner')");central.release();}
});
router.post('/:slug/nas-check',async(req,res)=>provisionNasRequest(req,res,true));
router.post('/:slug/access-recovery',async(req,res)=>{
 const key='recovery:'+(req.ip??''),now=Date.now(),attempts=failed.get(key);
 if(attempts&&attempts.until>now&&attempts.count>=10)return res.status(429).json({message:'انتظر دقائق قبل إعادة المحاولة.'});
 res.set('Cache-Control','no-store');
 try{
  const preview=await recoverNetworkAccess(req,String(req.params.slug));
  if(preview)return res.json(preview);
  failed.delete(key);res.clearCookie('network_token',{path:'/api/network'});
  return res.json({success:true,message:'تم تعيين اسم المستخدم وكلمة المرور وإنهاء جلسات المدير السابقة. سجّل الدخول بالبيانات الجديدة.'});
 }catch(e){
  if(!(e instanceof RecoveryError)||e.status===400){
   for(const [id,value] of failed)if(value.until<=now)failed.delete(id);
   if(failed.size>1000)failed.clear();
   failed.set(key,{count:attempts&&attempts.until>now?attempts.count+1:1,until:now+300000});
  }
  return res.status(e instanceof RecoveryError?e.status:409).json({message:e instanceof RecoveryError?e.message:'تعذر إتمام الاستعادة. اطلب رابطًا جديدًا من مدير المنصة.'});
 }
});
router.post('/:slug/activate',async(req,res)=>{
 const key='activate:'+(req.ip??'');const now=Date.now(),attempts=failed.get(key);if(attempts&&attempts.until>now&&attempts.count>=10)return res.status(429).json({message:'انتظر دقائق قبل إعادة المحاولة.'});
 try{const username=await consumeActivation(String(req.params.slug),String(req.body?.token??''),String(req.body?.password??''));failed.delete(key);return res.json({success:true,username,message:'تم تعيين كلمة المرور. يمكنك تسجيل الدخول الآن.'});}
 catch{for(const [k,v]of Array.from(failed))if(v.until<=now)failed.delete(k);if(failed.size>1000)failed.clear();failed.set(key,{count:attempts&&attempts.until>now?attempts.count+1:1,until:now+300000});return res.status(400).json({message:'الرابط غير صالح أو انتهت صلاحيته أو استُخدم. كلمة المرور يجب أن تكون من 8 إلى 128 محرفًا.'});}
});
router.post('/:slug/login',async(req,res)=>{
 let loginScope:any=null;
 const key=req.ip??'';const now=Date.now();const attempts=failed.get(key);if(attempts&&attempts.until>now&&attempts.count>=10)return res.status(429).json({message:'انتظر دقائق قبل إعادة المحاولة.'});
 try{
  const username=String(req.body?.username??''),password=String(req.body?.password??'');if(username.length>100||password.length>128||!username||!password)throw new Error('INVALID_LOGIN');
  const scope=await networkScope(String(req.params.slug),false,true);loginScope=scope;const manager=await withNetwork(scope,async connection=>{await validateLocalLicense(connection,scope,false,true);const [rows]:any=await connection.query("SELECT id,full_name,password_hash FROM managers WHERE username=? AND is_enabled=1 AND archived_at IS NULL AND (manager_type='principal' OR EXISTS(SELECT 1 FROM permission_groups g WHERE g.id=managers.permission_group_id AND g.is_enabled=1 AND g.archived_at IS NULL))",[username]);if(rows[0])await managerAccess(connection,Number(rows[0].id));if(!rows[0]||!await bcrypt.compare(password,rows[0].password_hash))throw new Error('INVALID_LOGIN');return rows[0];});
  const runtime=await readPrivateSetting('environment_runtime','environment_'+scope.environment_id);
  if(runtime?.mustChangeCredentials===true&&username!==runtime.pendingUsername&&(!runtime.credentialsExpiresAt||new Date(runtime.credentialsExpiresAt).getTime()<=Date.now()))throw new Error('CREDENTIALS_EXPIRED');
  failed.delete(key);const sessionVersion=await networkSessionVersion(scope,Number(manager.id));const token=jwt.sign({jti:randomUUID(),sessionVersion,kind:'network-manager',tenantId:scope.tenant_id,environmentId:scope.environment_id,authVersion:createHash('sha256').update(manager.password_hash).digest('hex'),sub:String(manager.id),slug:scope.slug},env.JWT_SECRET,{algorithm:'HS256',expiresIn:SESSION_IDLE_SECONDS});
  await withNetwork(scope,app=>auditNetworkEvent(app,{action:'auth.login',managerId:Number(manager.id)}));
  writeSessionCookie(res,'network',token);return res.json({success:true,name:manager.full_name});
 }catch{if(loginScope)await auditRejectedLogin(loginScope);for(const [k,v]of Array.from(failed))if(v.until<=now)failed.delete(k);if(failed.size>1000)failed.clear();failed.set(key,{count:attempts&&attempts.until>now?attempts.count+1:1,until:now+300000});return res.status(401).json({message:'بيانات الدخول غير صحيحة أو البيئة غير متاحة.'});}
});
router.post('/:slug/credentials',async(req,res)=>{try{
 const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});
 if(token.kind!=='network-manager'||token.slug!==req.params.slug)throw new Error('NETWORK_AUTH');
 const scope=await networkScope(String(req.params.slug));if(Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id))throw new Error('NETWORK_AUTH');
 if((token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token))throw new Error('NETWORK_AUTH');
 const fresh=await changeInitialCredentials(scope,token,req.body);
 writeSessionCookie(res,'network',fresh);return res.json({success:true});
 }catch(e){const code=(e as Error).message;const messages:Record<string,string>={USERNAME_TAKEN:'اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر.',CREDENTIALS_INPUT:'استخدم اسمًا إنكليزيًا من 3 إلى 64 محرفًا يبدأ بحرف، وكلمة مرور من 8 إلى 128 محرفًا.',CREDENTIALS_REUSE:'اختر اسم مستخدم وكلمة مرور مختلفين عن البيانات المؤقتة.',CREDENTIALS_EXPIRED:'انتهت صلاحية البيانات المؤقتة؛ راجع الإدارة.',CREDENTIALS_BUSY:'جارٍ حفظ بيانات حساب آخر؛ أعد المحاولة.'};return res.status(409).json({message:messages[code]||'تعذر حفظ البيانات. أعد الدخول ثم حاول مجددًا.'});}
});
router.post('/:slug/logout',async(req,res)=>{
 let token:any;
 try{token=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});}catch{}
 if(token?.kind==='network-manager'&&token.slug===req.params.slug){
  try{await revokeNetworkSession(token);}
  catch{return res.status(503).json({message:'تعذر إنهاء الجلسة. أعد المحاولة.'});}
  try{
   const scope=await networkScope(String(req.params.slug));
   if(Number(token.tenantId)===Number(scope.tenant_id)&&Number(token.environmentId)===Number(scope.environment_id)&&(token.sessionVersion||'0')===await networkSessionVersion(scope,Number(token.sub))){
    await withNetwork(scope,async app=>{await managerAccess(app,Number(token.sub),token.authVersion);await auditNetworkEvent(app,{action:'auth.logout',managerId:Number(token.sub)});});
   }
  }catch{console.error('[network-audit]',{action:'auth.logout',result:'unverified_or_audit_unavailable'});}
 }
 res.clearCookie('network_token',{path:'/api/network',httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production'});
 return res.json({success:true});
});
router.get('/:slug/platform-subscription',async(req,res)=>{try{return res.json(await readPlatformSubscription(await principal(req,true)));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?403:503).json({message:'تعذر تحميل معلومات الاشتراك. تحقق من الاتصال وتوقيت الشبكة ثم أعد المحاولة.'});}});
router.post('/:slug/platform-subscription/upgrade-request',async(req,res)=>{try{return res.json(await requestPlatformUpgrade(await principal(req,true),req.body));}catch(e){const code=(e as Error).message;const messages:Record<string,string>={UPGRADE_REQUEST_INPUT:'حدد نوع الزيادة وأدخل حدودًا صحيحة.',UPGRADE_REQUEST_LIMIT:'الحد المطلوب يجب أن يكون أكبر من الحد الحالي؛ السعة غير المحدودة لا تحتاج إلى زيادة.',UPGRADE_REQUEST_PENDING:'لديك طلب ترقية قيد المراجعة؛ تواصل مع الإدارة لمتابعته.',UPGRADE_REQUEST_BUSY:'يجري تسجيل طلب آخر؛ أعد المحاولة بعد قليل.',UPGRADE_RENEWAL_NOT_DUE:'يتاح إرفاق التجديد عند اقتراب انتهاء الاشتراك.'};return res.status(code==='NETWORK_AUTH'?403:code==='UPGRADE_REQUEST_INPUT'||code==='UPGRADE_REQUEST_LIMIT'?422:409).json({message:messages[code]||'تعذر تسجيل طلب الترقية.'});}});
router.post('/:slug/platform-subscription/renewal-request',async(req,res)=>{try{return res.json(await requestPlatformRenewal(await principal(req,true)));}catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?403:409).json({message:(e as Error).message==='RENEWAL_NOT_DUE'?'يتاح طلب التجديد عند اقتراب انتهاء الاشتراك.':(e as Error).message==='RENEWAL_REQUEST_BUSY'?'يجري تسجيل طلب التجديد؛ أعد المحاولة بعد قليل.':'تعذر تسجيل طلب التجديد. أعد المحاولة.'});}});
router.post('/:slug/quick-setup',async(req,res)=>{
 try{
  const scope=await principal(req);
  const step=req.body?.step;
  if(!isNetworkSetupStep(step))return res.status(422).json({message:'خطوة الإعداد غير صالحة.'});
  const key='environment_'+scope.environment_id;
  const current=await readPrivateSetting('network_quick_setup',key);
  const index=NETWORK_SETUP_STEPS.indexOf(step);
  if(current===NETWORK_SETUP_COMPLETE||(isNetworkSetupStep(current)&&NETWORK_SETUP_STEPS.indexOf(current)>index))return res.json({quickSetupStep:current});
  if(current!==step)return res.status(409).json({message:'تغيّرت مرحلة الإعداد. حدّث الصفحة.'});
  if(step===1||step===2||step===ACCOUNTING_SETUP_STEP){
   const ready=await withNetwork(scope,async connection=>{
    const [rows]:any=await connection.query(step===1
     ? "SELECT 1 FROM network_settings WHERE id=1 AND TRIM(network_name)<>'' AND timezone IS NOT NULL AND TRIM(timezone)<>'' AND TRIM(primary_contact_phone)<>''"
     : step===ACCOUNTING_SETUP_STEP
      ? 'SELECT 1 FROM network_settings WHERE id=1 AND radius_interim_update_seconds BETWEEN 60 AND 86400'
      : 'SELECT 1 FROM customer_categories WHERE archived_at IS NULL LIMIT 1');
    return Boolean(rows[0]);
   });
   if(!ready)return res.status(422).json({message:step===1?'احفظ اسم الشبكة ورقم التواصل والمنطقة الزمنية في إعدادات الشبكة أولًا.':step===ACCOUNTING_SETUP_STEP?'احفظ فترة تحديث محاسبة RADIUS للمتابعة.':'أضف تصنيفًا واحدًا على الأقل للمتابعة.'});
  }
  await db.query("UPDATE platform_settings SET setting_value=? WHERE setting_group='network_quick_setup' AND setting_key=? AND setting_value=?",[JSON.stringify(NETWORK_SETUP_STEPS[index+1]??NETWORK_SETUP_COMPLETE),key,JSON.stringify(step)]);
  return res.json({quickSetupStep:await readPrivateSetting('network_quick_setup',key)});
 }catch(e){return res.status((e as Error).message==='NETWORK_AUTH'?401:503).json({message:'تعذر حفظ تقدم الإعداد. أعد المحاولة.'});}
});
async function readNetworkSession(req:Request,res:import('express').Response){
 try{const token:any=jwt.verify(cookie(req.headers.cookie),env.JWT_SECRET,{algorithms:['HS256']});if(token.kind!=='network-manager'||token.slug!==req.params.slug)throw new Error('SCOPE');const scope=await networkScope(String(req.params.slug),false,true);if(Number(token.tenantId)!==Number(scope.tenant_id)||Number(token.environmentId)!==Number(scope.environment_id))throw new Error('SCOPE');
 if((token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token))throw new Error('NETWORK_AUTH');
 const mustChangeCredentials=await credentialsRequired(scope);
 const result=await withNetwork(scope,async connection=>{const license=await validateLocalLicense(connection,scope,false,true);const [rows]:any=await connection.query("SELECT id,full_name,manager_type,password_hash FROM managers WHERE id=? AND is_enabled=1 AND archived_at IS NULL AND (manager_type='principal' OR EXISTS(SELECT 1 FROM permission_groups g WHERE g.id=managers.permission_group_id AND g.is_enabled=1 AND g.archived_at IS NULL))",[token.sub]);if(!rows[0]||token.authVersion!==createHash('sha256').update(rows[0].password_hash).digest('hex'))throw new Error('MANAGER');const access=await managerAccess(connection,Number(rows[0].id),token.authVersion);const [networkSettingsRows]:any=await connection.query('SELECT network_name,timezone FROM network_settings WHERE id=1');const networkSettings=networkSettingsRows[0];return {mustChangeCredentials,manager:{id:rows[0].id,full_name:rows[0].full_name,manager_type:rows[0].manager_type,account_role:access.role,permissions:access.permissions},networkName:networkSettings?.network_name||scope.name,subscription:await subscriptionPresentation(scope,license,networkSettings?.timezone),license:license.license_number,expiresAt:license.canonicalExpiresAt,planName:license.plan_name_snapshot,durationMonths:Number(license.duration_months_snapshot),startsAt:license.canonicalStartsAt,maxSubscribers:Number(license.max_pppoe_accounts),maxNas:Number(license.base_max_nas)===0?0:Number(license.base_max_nas)+Number(license.additional_nas_capacity)};});
 const quickSetupStep=result.manager.manager_type==='principal'&&scope.subscription_status==='active'
  ? await readPrivateSetting('network_quick_setup','environment_'+scope.environment_id)
  : null;
 let sessionExpiresAt=Number(token.exp);
 if(req.method==='POST'){
  if(!Number.isInteger(token.exp)||token.exp*1000<=Date.now())throw new Error('NETWORK_AUTH');
  if((token.sessionVersion||'0')!==await networkSessionVersion(scope,Number(token.sub),token))throw new Error('NETWORK_AUTH');
  token.sessionVersion=token.sessionVersion??'0';
  token.jti=networkSessionId(token);
  let renewed;
  try{renewed=renewVerifiedSession(token,req.body?.activityAgeMs);}
  catch{return res.status(422).json({message:'يلزم تفاعل حديث لتجديد الجلسة.'});}
  writeSessionCookie(res,'network',renewed.token,renewed.maxAge);
  sessionExpiresAt=renewed.expiresAt;
 }
 return res.json({...result,serverNow:new Date().toISOString(),sessionExpiresAt:new Date(sessionExpiresAt*1000).toISOString(),quickSetupStep:isNetworkSetupStep(quickSetupStep)?quickSetupStep:null});
 }catch(error){
  const failure=error as Error;
  const invalid=['TokenExpiredError','JsonWebTokenError','NotBeforeError'].includes(failure.name)||['SCOPE','NETWORK_AUTH','MANAGER'].includes(failure.message);
  return res.status(invalid?401:503).json({message:invalid?'انتهت الجلسة أو أن الحساب لم يعد متاحًا.':'تعذر التحقق من البيئة مؤقتًا. أعد المحاولة.'});
 }
}
router.get('/:slug/me',readNetworkSession);
router.post('/:slug/session/renew',requireAuthOrigin,readNetworkSession);
// Worker-only HTTP proof: this exercises the same network scope, DB and password verification as login.
router.post('/:slug/verify',async(req,res)=>{
 try{const proof:any=jwt.verify(String(req.headers['x-provisioning-proof']??''),provisioningKey(),{algorithms:['HS256']});if(proof.kind!=='network-bootstrap'||proof.slug!==req.params.slug)throw new Error('PROOF');
 const scope=await networkScope(String(req.params.slug),true);if(Number(proof.environmentId)!==Number(scope.environment_id))throw new Error('PROOF');
 const [jobs]:any=await db.query("SELECT id FROM environment_provisioning_jobs WHERE id=? AND environment_id=? AND tenant_id=? AND status='running'",[proof.jobId,scope.environment_id,scope.tenant_id]);if(!jobs[0])throw new Error('JOB');
 await withNetwork(scope,async connection=>{await validateLocalLicense(connection,scope,true);const [rows]:any=await connection.query("SELECT password_hash FROM managers WHERE username=? AND manager_type='principal' AND is_enabled=1 AND archived_at IS NULL",[String(req.body?.username??'')]);if(!rows[0]||!await bcrypt.compare(String(req.body?.password??''),rows[0].password_hash))throw new Error('LOGIN');});
 return res.json({application:'radius-lord-network',environmentId:scope.environment_id,tenantId:scope.tenant_id,nonce:proof.nonce});
 }catch{return res.status(403).json({message:'فشل التحقق من بيئة الشبكة.'});}
});
export default router;








