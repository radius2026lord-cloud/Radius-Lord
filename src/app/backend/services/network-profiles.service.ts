import {readProfileQueue} from './profile-rate-limit';
import {profileReferences,normalizeProfile} from './profile-definition.service';
import {createHash} from 'crypto';
import {withNetwork} from './network-runtime.service';
import {managerAccess} from './network-manager-access.service';
const fields='p.*,s.*,d.mikrotik_group,d.framed_pool,b.id AS boost_id,b.multiplier AS boost_multiplier,b.started_at AS boost_started_at,b.expires_at AS boost_expires_at';
const hash=(row:any)=>createHash('sha256').update(JSON.stringify(row)).digest('hex');
async function saveProfileVersion(app:any,id:number,refs:any,boost:any=null){
 const [policies]:any=await app.query('SELECT * FROM package_service_policies WHERE package_id=?',[id]);
 const [defaults]:any=await app.query('SELECT mikrotik_group,framed_pool FROM package_radius_defaults WHERE package_id=?',[id]);
 const [versions]:any=await app.query('SELECT COALESCE(MAX(version_no),0)+1 next_version FROM pppoe_package_versions WHERE package_id=?',[id]);
 const number=Number(versions[0].next_version),group='rl_ppp_'+id+'_v'+number;
 const [packages]:any=await app.query('SELECT * FROM pppoe_packages WHERE id=?',[id]);
 const packageRow=packages[0],policy=policies[0];
 const find=(rows:any[],key:any)=>rows.find((row:any)=>Number(row.id)===Number(key))||null;
 const snapshot={...policy,package:packageRow,units:{download:find(refs.speedUnits,policy.download_unit_id),upload:find(refs.speedUnits,policy.upload_unit_id),quota:find(refs.dataUnits,policy.quota_unit_id),time:find(refs.timeUnits,policy.duration_unit_id),reducedDownload:find(refs.speedUnits,policy.reduced_download_unit_id),reducedUpload:find(refs.speedUnits,policy.reduced_upload_unit_id)},currency:find(refs.currencies,packageRow.currency_id),exclude_from_financials:packageRow.package_type==='free',timezone:refs.settings.timezone,graceSource:refs.settings.grace_policy,globalGraceDays:Number(refs.settings.global_grace_days||0),expiryAlignment:policy.starts_at==='creation'&&policy.validity_mode==='fixed_day'?'next_occurrence':null,temporarySpeedBoost:boost?{multiplier:Number(boost.multiplier),startedAt:boost.started_at,expiresAt:boost.expires_at}:null};
 const radius={...(defaults[0]||{}),download_bps:policy.download_bps,upload_bps:policy.upload_bps,queue_settings:readProfileQueue(policy.queue_settings),queue_factor:Number(boost?.multiplier??1)};
 await app.query('INSERT INTO pppoe_package_versions(package_id,version_no,radius_group_name,service_snapshot,radius_snapshot) VALUES(?,?,?,?,?)',[id,number,group,JSON.stringify(snapshot),JSON.stringify(radius)]);
 return number;
}

export async function readNetworkProfiles(scope:any){return withNetwork(scope,async app=>{const refs=await profileReferences(app);const [items]:any=await app.query(`SELECT ${fields} FROM pppoe_packages p LEFT JOIN package_service_policies s ON s.package_id=p.id LEFT JOIN package_radius_defaults d ON d.package_id=p.id LEFT JOIN pppoe_package_speed_boosts b ON b.package_id=p.id AND b.status='active' WHERE ${scope.archiveMode?'p.archived_at IS NOT NULL':'p.archived_at IS NULL'} ORDER BY p.id DESC LIMIT 200`);return {items:items.map((row:any)=>({...row,version:hash(row)})),units:refs.timeUnits,references:refs};});}
async function profileNameTaken(app:any,name:string,id:number,locking=false){
 const [rows]:any=await app.query('SELECT id FROM pppoe_packages WHERE name=? AND id<>? LIMIT 1'+(locking?' FOR UPDATE':''),[name,id]);
 return rows.length>0;
}
export async function checkProfileName(scope:any,name:string,id:number){
 return withNetwork(scope, async app=>{
  const access=await managerAccess(app,scope.managerId,scope.authVersion);
  if(access.role!=='principal')throw new Error('NETWORK_AUTH');
  return {available:!await profileNameTaken(app,name.trim(),id)};
 });
}
function duplicateProfileName(){
 const error=Object.assign(new Error('PROFILE_INPUT'),{fields:{name:'اسم البروفايل مستخدم في هذه الشبكة.'}});
 throw error;
}
export async function mutateNetworkProfile(scope:any,input:any){return withNetwork(scope,async app=>{await app.beginTransaction();try{const access=await managerAccess(app,scope.managerId,scope.authVersion);if(access.role!=='principal')throw new Error('NETWORK_AUTH');let id=Number(input.id),before:any=null;
 if(input.action==='currency-default'){const currencyId=Number(input.currencyId);const [currencies]:any=await app.query('SELECT id FROM currencies WHERE id=? AND is_enabled=1',[currencyId]);if(!currencies.length)throw new Error('PROFILE_INPUT');const [settings]:any=await app.query('SELECT default_currency_id FROM network_settings WHERE id=1 FOR UPDATE');if(!settings[0])throw new Error('NETWORK_SETTINGS_MISSING');await app.query('UPDATE network_settings SET default_currency_id=? WHERE id=1',[currencyId]);await app.query("INSERT INTO activity_log(actor_manager_id,actor_snapshot,actor_kind,action_code,target_type,target_id,before_data,after_data,result) VALUES(?,?,'manager','network.currency.update','network_settings',1,?,?,'success')",[scope.managerId,JSON.stringify({id:access.manager.id,full_name:access.manager.full_name}),JSON.stringify(settings[0]),JSON.stringify({default_currency_id:currencyId})]);await app.commit();return {success:true};}
 if(['create','update','create-speed-batch'].includes(input.action)){
  const [settings]:any=await app.query('SELECT id FROM network_settings WHERE id=1 FOR UPDATE');
  if(!settings.length)throw new Error('NETWORK_SETTINGS_MISSING');
 }
 if(input.action==='create-speed-batch'){
  const refs=await profileReferences(app),requested=Array.isArray(input.speeds)?input.speeds:[];
  if(!requested.length||requested.length>100)throw new Error('PROFILE_SPEED_BATCH_INPUT');
  const unique=new Map<string,{downloadBps:number;uploadBps:number}>();
  for(const item of requested){const downloadBps=Number(item?.downloadBps),uploadBps=Number(item?.uploadBps);if(!Number.isSafeInteger(downloadBps)||!Number.isSafeInteger(uploadBps)||downloadBps<1||uploadBps<1||downloadBps>100000000000||uploadBps>100000000000)throw new Error('PROFILE_SPEED_BATCH_INPUT');unique.set(`${downloadBps}/${uploadBps}`,{downloadBps,uploadBps});}
  const defaults=input.defaults&&typeof input.defaults==='object'?input.defaults:{};
  const toUnitValue=(bps:number,unitId:any)=>{const unit=refs.speedUnits.find((row:any)=>Number(row.id)===Number(unitId)&&row.is_enabled);if(!unit)throw new Error('PROFILE_SPEED_BATCH_INPUT');const factor=Number(unit.bps_factor);if(!Number.isSafeInteger(factor)||factor<1)throw new Error('PROFILE_SPEED_BATCH_INPUT');const whole=Math.floor(bps/factor),remainder=bps%factor;if(!remainder)return String(whole);const fraction=String(remainder).padStart(String(factor).length-1,'0').replace(/0+$/,'');return `${whole}.${fraction}`;};
  const speedName=(bps:number)=>{const unit=bps>=1000000000?1000000000:bps>=1000000?1000000:bps>=1000?1000:1;const suffix=unit===1000000000?'G':unit===1000000?'M':unit===1000?'K':'bps';return `${bps/unit}${suffix}`;};
  const [existingRows]:any=await app.query(`SELECT p.id,p.name,v.id package_version_id,v.version_no,s.download_bps,s.upload_bps
   FROM pppoe_packages p JOIN package_service_policies s ON s.package_id=p.id
   JOIN pppoe_package_versions v ON v.package_id=p.id AND v.version_no=(SELECT MAX(v2.version_no) FROM pppoe_package_versions v2 WHERE v2.package_id=p.id)
   WHERE p.is_enabled=1 AND p.archived_at IS NULL AND p.package_type NOT IN('daily','addon') ORDER BY p.id DESC`);
  const bySpeed=new Map<string,any>();for(const row of existingRows){const speed=`${Number(row.download_bps)}/${Number(row.upload_bps)}`;if(!bySpeed.has(speed))bySpeed.set(speed,row);}
  const results:any[]=[];
  for(const [key,speed] of unique){const found=bySpeed.get(key);if(found){results.push({id:Number(found.package_version_id),name:found.name,version:Number(found.version_no),speed:key,existing:true});continue;}
   const preferredName=`${speedName(speed.downloadBps)}/${speedName(speed.uploadBps)}`;
   let name=preferredName;
   for(let suffix=2;await profileNameTaken(app,name,0,true);suffix++)name=preferredName+' ('+suffix+')';
   const definition=normalizeProfile({...defaults,action:'create',name,packageType:'prepaid',enabled:true,downloadValue:toUnitValue(speed.downloadBps,defaults.downloadUnitId),uploadValue:toUnitValue(speed.uploadBps,defaults.uploadUnitId)},refs);
   const packageValues=[definition.name,definition.description||null,definition.type,definition.price,definition.currency.code,definition.currency.id,definition.offerPrice,definition.offerEndsAt,definition.gift?1:0,definition.dailyPackageId,definition.enabled?1:0];
   const [created]:any=await app.query('INSERT INTO pppoe_packages(name,description,package_type,base_price,currency_code,currency_id,offer_price,offer_ends_at,is_gift,daily_package_id,is_enabled,owner_manager_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[...packageValues,scope.managerId]);
   const packageId=Number(created.insertId),columns=Object.keys(definition.policy);
   await app.query('INSERT INTO package_service_policies(package_id,'+columns.join(',')+') VALUES(?,'+columns.map(()=>'?').join(',')+')',[packageId,...Object.values(definition.policy)]);
   await app.query('INSERT INTO package_radius_defaults(package_id,mikrotik_group,framed_pool) VALUES(?,?,?) ON DUPLICATE KEY UPDATE mikrotik_group=VALUES(mikrotik_group),framed_pool=VALUES(framed_pool)',[packageId,definition.group||null,definition.pool||null]);
   const versionNo=await saveProfileVersion(app,packageId,refs),[versions]:any=await app.query('SELECT id FROM pppoe_package_versions WHERE package_id=? AND version_no=?',[packageId,versionNo]);
   const result={id:Number(versions[0].id),name,version:versionNo,speed:key,existing:false};results.push(result);bySpeed.set(key,{...result,package_version_id:result.id,version_no:versionNo});
   await app.query("INSERT INTO activity_log(actor_manager_id,actor_snapshot,actor_kind,action_code,target_type,target_id,after_data,result) VALUES(?,?,'manager','profiles.create','pppoe_package',?,?, 'success')",[scope.managerId,JSON.stringify({id:access.manager.id,full_name:access.manager.full_name}),packageId,JSON.stringify({name,packageType:definition.type,download_bps:speed.downloadBps,upload_bps:speed.uploadBps,importBatch:true})]);
  }
  await app.commit();return {success:true,profiles:results};
 }
 if(['archive','restore'].includes(input.action)){if(!Number.isSafeInteger(id)||id<1)throw new Error('PROFILE_INPUT');const [rows]:any=await app.query('SELECT * FROM pppoe_packages WHERE id=? FOR UPDATE',[id]);const old=rows[0];if(!old||input.action==='archive'&&old.archived_at||input.action==='restore'&&!old.archived_at)throw new Error('PROFILE_UNAVAILABLE');await app.query(input.action==='archive'?'UPDATE pppoe_packages SET archived_at=CURRENT_TIMESTAMP,archived_by=?,is_enabled=0 WHERE id=?':'UPDATE pppoe_packages SET archived_at=NULL,archived_by=NULL,is_enabled=0 WHERE id=?',input.action==='archive'?[scope.managerId,id]:[id]);const [after]:any=await app.query('SELECT * FROM pppoe_packages WHERE id=?',[id]);await app.query("INSERT INTO activity_log(actor_manager_id,actor_snapshot,actor_kind,action_code,target_type,target_id,before_data,after_data,result) VALUES(?,?,'manager',?,'pppoe_package',?,?,?,'success')",[scope.managerId,JSON.stringify({id:access.manager.id,full_name:access.manager.full_name}),'profiles.'+input.action,id,JSON.stringify(old),JSON.stringify(after[0])]);await app.commit();return {success:true,id};}
 if(['create','update'].includes(input.action)){
 if(input.action==='update'){if(!Number.isSafeInteger(id)||id<1)throw new Error('PROFILE_INPUT');const [rows]:any=await app.query(`SELECT ${fields} FROM pppoe_packages p JOIN package_service_policies s ON s.package_id=p.id LEFT JOIN package_radius_defaults d ON d.package_id=p.id LEFT JOIN pppoe_package_speed_boosts b ON b.package_id=p.id AND b.status='active' WHERE p.id=? AND p.archived_at IS NULL FOR UPDATE`,[id]);before=rows[0];if(!before||input.version!==hash(before))throw new Error('PROFILE_CONFLICT');if(before.boost_id)throw new Error('PROFILE_BOOST_ACTIVE');}
 const refs=await profileReferences(app),definition=normalizeProfile(input,refs);
 if(definition.name!==before?.name&&await profileNameTaken(app,definition.name,before?.id??0,true))duplicateProfileName();
 if(definition.dailyPackageId){const [daily]:any=await app.query("SELECT id FROM pppoe_packages WHERE id=? AND package_type='daily' AND is_enabled=1 AND archived_at IS NULL AND owner_manager_id=? FOR UPDATE",[definition.dailyPackageId,before?.owner_manager_id||scope.managerId]);if(!daily.length)throw new Error('PROFILE_INPUT');}
 if(input.action==='update'&&definition.type!=='daily'){const [links]:any=await app.query('SELECT id FROM pppoe_packages WHERE daily_package_id=? FOR UPDATE',[id]);if(links.length){const error:any=new Error('PROFILE_INPUT');error.fields={packageType:'هذا البروفايل مرتبط كباقة يومية. أزل روابطه أولًا قبل تغيير نوعه.'};throw error;}}
 const packageValues=[definition.name,definition.description||null,definition.type,definition.price,definition.currency.code,definition.currency.id,definition.offerPrice,definition.offerEndsAt,definition.gift?1:0,definition.dailyPackageId,definition.enabled?1:0];
 if(input.action==='create'){const [created]:any=await app.query('INSERT INTO pppoe_packages(name,description,package_type,base_price,currency_code,currency_id,offer_price,offer_ends_at,is_gift,daily_package_id,is_enabled,owner_manager_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[...packageValues,scope.managerId]);id=Number(created.insertId);}else await app.query('UPDATE pppoe_packages SET name=?,description=?,package_type=?,base_price=?,currency_code=?,currency_id=?,offer_price=?,offer_ends_at=?,is_gift=?,daily_package_id=?,is_enabled=? WHERE id=?',[...packageValues,id]);
 const columns=Object.keys(definition.policy);if(input.action==='create')await app.query('INSERT INTO package_service_policies(package_id,'+columns.join(',')+') VALUES(?,'+columns.map(()=>'?').join(',')+')',[id,...Object.values(definition.policy)]);else await app.query('UPDATE package_service_policies SET '+columns.map(key=>key+'=?').join(',')+' WHERE package_id=?',[...Object.values(definition.policy),id]);await app.query('INSERT INTO package_radius_defaults(package_id,mikrotik_group,framed_pool) VALUES(?,?,?) ON DUPLICATE KEY UPDATE mikrotik_group=VALUES(mikrotik_group),framed_pool=VALUES(framed_pool)',[id,definition.group||null,definition.pool||null]);
 }else if(input.action==='double'){
 if(!Number.isSafeInteger(id)||id<1)throw new Error('PROFILE_INPUT');const [rows]:any=await app.query(`SELECT ${fields} FROM pppoe_packages p JOIN package_service_policies s ON s.package_id=p.id LEFT JOIN package_radius_defaults d ON d.package_id=p.id LEFT JOIN pppoe_package_speed_boosts b ON b.package_id=p.id AND b.status='active' WHERE p.id=? AND p.archived_at IS NULL FOR UPDATE`,[id]);before=rows[0];if(!before)throw new Error('PROFILE_UNAVAILABLE');if(input.version!==hash(before))throw new Error('PROFILE_CONFLICT');if(before.boost_id)throw new Error('PROFILE_BOOST_ACTIVE');const multiplier=Number(input.multiplier),durationValue=Number(input.durationValue),durationUnit=String(input.durationUnit),unitSeconds:Record<string,number>={minute:60,hour:3600,day:86400};if(!Number.isInteger(multiplier)||multiplier<1||multiplier>5||!Number.isInteger(durationValue)||durationValue<1||!unitSeconds[durationUnit]||durationValue*unitSeconds[durationUnit]>2592000)throw new Error('PROFILE_BOOST_INPUT');const originalDownload=Number(before.download_bps),originalUpload=Number(before.upload_bps),download=originalDownload*multiplier,upload=originalUpload*multiplier;if(![download,upload].every(n=>Number.isSafeInteger(n)&&n<=100000000000))throw new Error('PROFILE_BOOST_INPUT');const durationSeconds=durationValue*unitSeconds[durationUnit];const [clock]:any=await app.query('SELECT UTC_TIMESTAMP(6) AS started_at,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL '+durationSeconds+' SECOND) AS expires_at');await app.query('UPDATE package_service_policies SET download_bps=?,upload_bps=? WHERE package_id=?',[download,upload,id]);await app.query("INSERT INTO pppoe_package_speed_boosts(package_id,multiplier,original_download_bps,original_upload_bps,boosted_download_bps,boosted_upload_bps,started_at,expires_at,created_by) VALUES(?,?,?,?,?,?,?,?,?)",[id,multiplier,originalDownload,originalUpload,download,upload,clock[0].started_at,clock[0].expires_at,scope.managerId]);
 }else throw new Error('PROFILE_INPUT');
 const refs=await profileReferences(app);const [boostRows]:any=await app.query("SELECT * FROM pppoe_package_speed_boosts WHERE package_id=? AND status='active'",[id]);const boost=boostRows[0]||null;const number=await saveProfileVersion(app,id,refs,boost);
 const [after]:any=await app.query(`SELECT ${fields} FROM pppoe_packages p JOIN package_service_policies s ON s.package_id=p.id LEFT JOIN package_radius_defaults d ON d.package_id=p.id LEFT JOIN pppoe_package_speed_boosts b ON b.package_id=p.id AND b.status='active' WHERE p.id=?`,[id]);await app.query("INSERT INTO activity_log(actor_manager_id,actor_snapshot,actor_kind,action_code,target_type,target_id,before_data,after_data,result) VALUES(?,?,'manager',?,'pppoe_package',?,?,?,'success')",[scope.managerId,JSON.stringify({id:access.manager.id,full_name:access.manager.full_name}),input.action==='create'?'profiles.create':input.action==='double'?'profiles.boost.start':'profiles.update',id,before?JSON.stringify(before):null,JSON.stringify({...after[0],versionNo:number,operation:input.action})]);await app.commit();return {success:true,id};
 }catch(e){await app.rollback();try{await app.query("INSERT INTO activity_log(actor_manager_id,actor_kind,action_code,target_type,result,failure_code) VALUES(?,'manager',?,?,'failed','PROFILE_REJECTED')",[scope.managerId,({create:'profiles.create',update:'profiles.update',double:'profiles.update',archive:'profiles.archive',restore:'profiles.restore','currency-default':'network.currency.update'} as Record<string,string>)[String(input.action)]||'profiles.invalid',input.action==='currency-default'?'network_settings':'pppoe_package']);}catch{console.error('[network-profiles] audit unavailable');}throw e;}});}

export async function revertExpiredProfileBoosts(scope:any){
 return withNetwork(scope,async app=>{
  const [locks]:any=await app.query("SELECT GET_LOCK('radius-lord:profile-speed-boosts',0) acquired");
  if(!locks[0]?.acquired)return 0;
  let reverted=0;
  try{
   const [due]:any=await app.query("SELECT id FROM pppoe_package_speed_boosts WHERE status='active' AND expires_at<=UTC_TIMESTAMP(6) ORDER BY expires_at,id LIMIT 25");
   for(const item of due){
    await app.beginTransaction();
    try{
     const [duePackage]:any=await app.query("SELECT package_id FROM pppoe_package_speed_boosts WHERE id=?",[item.id]);
     if(!duePackage[0]){await app.rollback();continue;}
     await app.query("SELECT id FROM pppoe_packages WHERE id=? FOR UPDATE",[duePackage[0].package_id]);
     const [rows]:any=await app.query("SELECT * FROM pppoe_package_speed_boosts WHERE id=? AND status='active' AND expires_at<=UTC_TIMESTAMP(6) FOR UPDATE",[item.id]);
     if(!rows[0]){await app.rollback();continue;}
     const boost=rows[0],[policyRows]:any=await app.query("SELECT download_bps,upload_bps FROM package_service_policies WHERE package_id=? FOR UPDATE",[boost.package_id]);
     if(!policyRows[0])throw new Error('PROFILE_BOOST_POLICY_MISSING');
     await app.query("UPDATE package_service_policies SET download_bps=?,upload_bps=? WHERE package_id=?",[boost.original_download_bps,boost.original_upload_bps,boost.package_id]);
     await app.query("UPDATE pppoe_package_speed_boosts SET status='reverted',reverted_at=UTC_TIMESTAMP(6) WHERE id=?",[boost.id]);
     const refs=await profileReferences(app),versionNo=await saveProfileVersion(app,Number(boost.package_id),refs,null);
     const after={download_bps:Number(boost.original_download_bps),upload_bps:Number(boost.original_upload_bps),multiplier:Number(boost.multiplier),revertedAt:new Date().toISOString(),versionNo};
     await app.query("INSERT INTO activity_log(actor_kind,action_code,target_type,target_id,before_data,after_data,result) VALUES('system','profiles.boost.revert','pppoe_package',?,?,?,'success')",[boost.package_id,JSON.stringify(boost),JSON.stringify(after)]);
     await app.commit();reverted++;
    }catch(error){await app.rollback();console.error('[profile-speed-boost]',(error as any)?.code||'REVERT_FAILED');}
   }
   return reverted;
  }finally{await app.query("SELECT RELEASE_LOCK('radius-lord:profile-speed-boosts')");}
 });
}
