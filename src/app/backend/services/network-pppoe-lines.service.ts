import {db} from '../config/db';
import {checkNetworkNasApi} from './network-ovpn.service';
import {ensureRadiusGroup,syncPppoeSessionLimit} from './pppoe-radius-group.service';
import {requirePppoePlanCapacity} from './network-plan-capacity.service';
import {syncPppoeExpiration} from './pppoe-expiration-policy';
import {createEquipmentStationForPppoe} from './network-equipment.service';
import {withNetwork} from './network-runtime.service';
import {managerAccess} from './network-manager-access.service';
import {parsePppoeLocalDateTime,pppoeExpiry} from './network-pppoe-lifecycle.service';

function invalid(field:string):never{const error:any=new Error('PPPOE_LINE_INPUT');error.fields={[field]:'تحقق من القيمة المدخلة.'};throw error;}
function integer(value:any,field:string){const number=Number(value);if(!Number.isSafeInteger(number)||number<1)invalid(field);return number;}
function sqlTimestamp(value:Date){return value.toISOString().slice(0,23).replace('T',' ');}
async function principal(app:any,scope:any){const access=await managerAccess(app,scope.managerId,scope.authVersion);if(access.role!=='principal')throw new Error('NETWORK_AUTH');return access;}



const packagesSql=`SELECT p.id package_id,p.name,p.package_type,p.base_price,p.offer_price,p.offer_ends_at,p.currency_code,p.is_gift,
 v.id package_version_id,v.version_no,v.radius_group_name,v.service_snapshot,v.radius_snapshot,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.download_bps')) download_bps,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.upload_bps')) upload_bps,
 NULLIF(JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.quota_bytes')),'null') quota_bytes,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.simultaneous_sessions')) simultaneous_sessions,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.validity_mode')) validity_mode,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.duration_value')) duration_value,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.units.time.name_ar')) duration_unit_name,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.duration_unit_id')) duration_unit_id,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.starts_at')) starts_at,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.expiry_day')) expiry_day,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.expiry_time')) expiry_time,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.units.time.seconds_per_unit')) seconds_per_unit,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.units.time.calculation_kind')) calculation_kind,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.timezone')) service_timezone,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.grace_days')) grace_days,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.graceSource')) grace_source,
 JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.globalGraceDays')) global_grace_days
 FROM pppoe_packages p JOIN pppoe_package_versions v ON v.id=(SELECT x.id FROM pppoe_package_versions x WHERE x.package_id=p.id ORDER BY x.version_no DESC LIMIT 1)
 WHERE p.is_enabled=1 AND p.archived_at IS NULL AND p.package_type NOT IN('daily','addon') ORDER BY p.id DESC`;

function sessionLimit(value:unknown){
 if(value===null||value===undefined||value==='')return null;
 if((typeof value!=='number'&&typeof value!=='string')||!/^\d+$/.test(String(value)))invalid('simultaneousSessions');
 const count=Number(value);
 if(!Number.isInteger(count)||count<1||count>65535)invalid('simultaneousSessions');
 return count;
}

export async function updatePppoeLineSessionLimit(scope:any,value:any,input:any){
 const id=integer(value,'id');
 if(!Object.prototype.hasOwnProperty.call(input??{},'simultaneousSessions'))invalid('simultaneousSessions');
 const limit=sessionLimit(input.simultaneousSessions);
 return withNetwork(scope,async app=>{
  await principal(app,scope);
  await app.beginTransaction();
  try{
   const [rows]:any=await app.query(`SELECT r.current_username username
    FROM pppoe_accounts a JOIN radius_identities r ON r.id=a.radius_identity_id
    WHERE a.id=? AND a.archived_at IS NULL FOR UPDATE`,[id]);
   if(!rows[0]?.username)throw new Error('PPPOE_LINE_UNAVAILABLE');
   const [profiles]:any=await app.query(`SELECT COALESCE(
    NULLIF(JSON_UNQUOTE(JSON_EXTRACT(s.effective_service_snapshot,'$.simultaneous_sessions')),'null'),
    NULLIF(JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.simultaneous_sessions')),'null')
   ) profile_limit FROM pppoe_subscriptions s JOIN pppoe_package_versions v ON v.id=s.package_version_id
   WHERE s.account_id=? AND s.service_role='base' ORDER BY s.id DESC LIMIT 1 FOR UPDATE`,[id]);
   if(!profiles.length)throw new Error('PPPOE_LINE_UNAVAILABLE');
   await app.query('UPDATE pppoe_accounts SET simultaneous_sessions_override=? WHERE id=?',[limit,id]);
   await syncPppoeSessionLimit(app,rows[0].username,limit,profiles[0].profile_limit);
   await app.commit();
   return {simultaneousSessions:limit};
  }catch(error){await app.rollback();throw error;}
 });
}

export async function inspectPppoeLineSpeed(scope:any,value:unknown){
 const id=integer(value,'id');
 return withNetwork(scope,async app=>{
  await principal(app,scope);
  const [items]:any=await app.query(`SELECT r.current_username username,s.id subscription_id,
   JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.download_bps')) download,
   JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot,'$.upload_bps')) upload,
   (SELECT DATE_FORMAT(b.expires_at,'%Y-%m-%dT%H:%i:%sZ') FROM pppoe_line_speed_boosts b
    WHERE b.account_id=a.id AND b.status='active' LIMIT 1) boost_until
   FROM pppoe_accounts a JOIN radius_identities r ON r.id=a.radius_identity_id
   LEFT JOIN pppoe_subscriptions s ON s.id=(SELECT MAX(id) FROM pppoe_subscriptions WHERE account_id=a.id AND service_role='base')
   LEFT JOIN pppoe_package_versions v ON v.id=s.package_version_id WHERE a.id=? AND a.archived_at IS NULL`,[id]);
  const line=items[0];if(!line?.username)throw new Error('PPPOE_LINE_UNAVAILABLE');
  const [groups]:any=await app.query(`SELECT g.groupname,rr.value FROM radusergroup g
   JOIN radgroupreply rr ON rr.groupname=g.groupname AND rr.attribute='Mikrotik-Rate-Limit'
   WHERE g.username=? ORDER BY g.priority,g.id,rr.id LIMIT 1`,[line.username]);
  const [user]:any=await app.query("SELECT value FROM radreply WHERE username=? AND attribute='Mikrotik-Rate-Limit' ORDER BY id LIMIT 1",[line.username]);
  const [devices]:any=await app.query(`SELECT DISTINCT l.id,l.name FROM radacct ra
   LEFT JOIN nas n ON n.nasname=ra.nasipaddress LEFT JOIN lord_nas l ON l.radius_nas_id=n.id AND l.archived_at IS NULL
   WHERE ra.username=? AND ra.acctstoptime IS NULL
   AND COALESCE(ra.acctupdatetime,ra.acctstarttime)>=UTC_TIMESTAMP(6)-INTERVAL 6 MINUTE ORDER BY l.id LIMIT 9`,[line.username]);
  const results=[];
  if(devices.length){
   const central=await db.pool.getConnection();
   try{
    for(const device of devices.slice(0,8)){
     if(!device.id){results.push({name:'NAS غير محدد',error:'NAS_NOT_MAPPED'});continue;}
     try{
      const result=await checkNetworkNasApi(central,app,Number(device.id),scope,line.username,undefined,true,true);
      const traffic=result.traffic;
      if(!traffic||!('queues' in traffic))throw new Error('NAS_API_INVALID_RESPONSE');
      results.push({name:device.name,queues:traffic.queues});
     }catch(error){
      const code=(error as Error).message;
      results.push({name:device.name,error:/^[A-Z0-9_]+$/.test(code)?code:'NAS_API_UNAVAILABLE'});
     }
    }
   }finally{central.release();}
  }
  return {download:line.download,upload:line.upload,expected:user[0]?.value??groups[0]?.value??null,
   reason:line.boost_until&&user[0]?'boost':user[0]?'override':groups[0]?.groupname==='rlr_'+line.subscription_id?'quota':'profile',
   boostUntil:line.boost_until,results,truncated:devices.length>8};
 });
}

export async function readPppoeLinePackages(scope:any){return withNetwork(scope,async app=>{await principal(app,scope);const [[packages],[servers],[settings],[serviceTypes],[connectionMethods]]:any=await Promise.all([app.query(packagesSql),app.query("SELECT n.id nas_id,COALESCE(NULLIF(l.name,''),NULLIF(n.shortname,''),n.nasname) name,n.nasname address,l.vendor FROM lord_nas l JOIN nas n ON n.id=l.radius_nas_id WHERE l.archived_at IS NULL AND l.is_enabled=1 AND FIND_IN_SET('ppp',l.radius_services)>0 ORDER BY l.name,l.id"),app.query('SELECT timezone FROM network_settings WHERE id=1'),app.query('SELECT id,code,name FROM service_types ORDER BY id'),app.query('SELECT id,service_type_id,code,name FROM connection_methods ORDER BY service_type_id,id')]);const timezone=String(settings[0]?.timezone||'Asia/Damascus');for(const item of packages)item.service_timezone=timezone;if(!packages.length||!servers.length){const [database]:any=await app.query('SELECT DATABASE() database_name');console.warn('[pppoe-lines] empty selector data',{database:database[0]?.database_name,profiles:packages.length,servers:servers.length});}return {packages,servers,serviceTypes,connectionMethods};});}

export async function checkPppoeLineUsername(scope:any,value:any){
 const username=String(value??'').trim().toLowerCase();
 if(!/^[a-z0-9_.@-]{1,64}$/.test(username))invalid('username');
 return withNetwork(scope,async app=>{await principal(app,scope);const [rows]:any=await app.query('SELECT username FROM radius_username_reservations WHERE username=? LIMIT 1',[username]);return {username,available:rows.length===0};});
}

export async function createPppoeLine(scope:any,input:any,sharedConnection?:any,options:{importedExpiry?:boolean;includeIdentityId?:boolean;onStage?:(stage:string)=>void}={}){
 const create=async(app:any)=>{if(!sharedConnection)await app.beginTransaction();let stage='access.validate';const mark=(next:string)=>{stage=next;options.onStage?.(next);};try{
  const access=await principal(app,scope),customerId=integer(input.customerId,'customerId'),versionId=integer(input.packageVersionId,'packageVersionId');
  const lineName=String(input.lineName??'').trim();if(lineName.length>150)invalid('lineName');
  const address=String(input.address??'').trim();if(address.length>4000)invalid('address');
  const serviceTypeId=input.serviceTypeId==null||input.serviceTypeId===''?null:integer(input.serviceTypeId,'serviceTypeId');
  const connectionMethodId=input.connectionMethodId==null||input.connectionMethodId===''?null:integer(input.connectionMethodId,'connectionMethodId');
  const distributionBoxSerial=String(input.distributionBoxSerial??'').trim(),distributionBoxDescription=String(input.distributionBoxDescription??'').trim();
  const stationDeviceId=input.stationDeviceId==null||input.stationDeviceId===''?null:integer(input.stationDeviceId,'stationDeviceId'),newStation=input.newStation&&typeof input.newStation==='object'?input.newStation:null;
  if(distributionBoxSerial.length>100||distributionBoxDescription.length>500||stationDeviceId&&newStation)invalid('installationDetails');
  const latitude=input.latitude==null||input.latitude===''?null:Number(input.latitude),longitude=input.longitude==null||input.longitude===''?null:Number(input.longitude);
  if((latitude===null)!==(longitude===null)||latitude!==null&&(!Number.isFinite(latitude)||latitude < -90||latitude > 90)||longitude!==null&&(!Number.isFinite(longitude)||longitude < -180||longitude > 180))invalid('location');
  const simultaneousSessions=sessionLimit(input.simultaneousSessions);
  const allowedNasId=input.allowedNasId==null||input.allowedNasId===''?null:integer(input.allowedNasId,'allowedNasId');
  const username=String(input.username??'').trim().toLowerCase();if(!/^[a-z0-9_.@-]{1,64}$/.test(username))invalid('username');
  const password=String(input.password??'');if(!password||password.length>64||/[\u0000-\u001f\u007f\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g.test(password))invalid('password');
  mark('plan.capacity');await requirePppoePlanCapacity(app,scope);
  mark('customer.lock');const [customers]:any=await app.query("SELECT id,first_name,last_name FROM customers WHERE id=? AND archived_at IS NULL FOR UPDATE",[customerId]);if(!customers[0])throw new Error('PPPOE_LINE_CUSTOMER_UNAVAILABLE');
  const [[serviceTypes],[connectionMethods]]:any=await Promise.all([app.query('SELECT id,code FROM service_types'),app.query('SELECT id,service_type_id,code FROM connection_methods')]);
  const serviceType=serviceTypes.find((row:any)=>Number(row.id)===serviceTypeId);
  const connectionMethod=connectionMethods.find((row:any)=>Number(row.id)===connectionMethodId&&Number(row.service_type_id)===serviceTypeId);
  if(serviceTypeId&&!serviceType)invalid('serviceTypeId');
  if(serviceType?.code==='wifi_outdoor'){
   if(!connectionMethod)invalid('connectionMethodId');
   if(connectionMethod.code==='distribution_box'){
    if(!distributionBoxSerial||stationDeviceId||newStation)invalid('installationDetails');
   }else if(connectionMethod.code==='station'){
    if(distributionBoxSerial||distributionBoxDescription||Boolean(stationDeviceId)===Boolean(newStation))invalid('installationDetails');
    if(newStation&&(!newStation.name||!newStation.poolId||!['ubnt','mimosa','mikrotik'].includes(String(newStation.vendor))))invalid('installationDetails');
   }else invalid('connectionMethodId');
  }else if(connectionMethodId||distributionBoxSerial||distributionBoxDescription||stationDeviceId||newStation)invalid('installationDetails');
  mark('nas.validate');const [nasRows]:any=await app.query("SELECT n.id,n.nasname FROM lord_nas l JOIN nas n ON n.id=l.radius_nas_id WHERE l.archived_at IS NULL AND l.is_enabled=1 AND FIND_IN_SET('ppp',l.radius_services)>0 ORDER BY l.id FOR UPDATE");
  if(!nasRows.length)throw new Error('PPPOE_LINE_NAS_REQUIRED');
  let allowedNas:any=null;
  if(allowedNasId){allowedNas=nasRows.find((nas:any)=>Number(nas.id)===allowedNasId);if(!allowedNas)throw new Error('PPPOE_LINE_NAS_UNAVAILABLE');}
  mark('package_version.lock');const [versions]:any=await app.query(`${packagesSql.replace('ORDER BY p.id DESC','AND v.id=? ORDER BY p.id DESC')} FOR UPDATE`,[versionId]);const version=versions[0];if(!version)throw new Error('PPPOE_LINE_PACKAGE_UNAVAILABLE');
  let stationDevice:any=null;
  if(serviceType?.code==='wifi_outdoor'&&connectionMethod?.code==='station'){
   if(newStation){stationDevice=await createEquipmentStationForPppoe(app,scope,customerId,{...newStation,address:newStation.address||address,latitude:newStation.latitude||latitude,longitude:newStation.longitude||longitude});}
   else{
    const [devices]:any=await app.query("SELECT d.id,d.vendor,INET_NTOA(d.management_ipv4) management_ip FROM network_equipment_devices d WHERE d.id=? AND d.device_role='station' AND d.customer_id=? AND d.status='active' AND d.management_ipv4 IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pppoe_accounts p WHERE p.station_device_id=d.id AND p.archived_at IS NULL) FOR UPDATE",[stationDeviceId,customerId]);
    stationDevice=devices[0];if(!stationDevice)throw new Error('PPPOE_LINE_STATION_UNAVAILABLE');
   }
  }
  const service=typeof version.service_snapshot==='string'?JSON.parse(version.service_snapshot):version.service_snapshot;
  const [settings]:any=await app.query('SELECT timezone FROM network_settings WHERE id=1');const serviceTimezone=String(settings[0]?.timezone||'Asia/Damascus');
  let explicitExpiry:Date|null=null;
  if(input.expiresAtOverride){explicitExpiry=parsePppoeLocalDateTime(input.expiresAtOverride,serviceTimezone);const [clock]:any=await app.query('SELECT UTC_TIMESTAMP(6) AS now_utc'),now=clock[0].now_utc instanceof Date?clock[0].now_utc:new Date(String(clock[0].now_utc).replace(' ','T')+'Z');if(explicitExpiry<=now&&!options.importedExpiry)throw new Error('PPPOE_LINE_EXPIRY_INVALID');service.expires_at_override=explicitExpiry.toISOString();}
  let graceDays=Number(version.grace_days||0);const graceSource=version.grace_source==='global'?'global':'package';if(graceSource==='global')graceDays=Number(version.global_grace_days||0);
  mark('radius_identity.create');const [identity]:any=await app.query("INSERT INTO radius_identities(service_kind) VALUES('pppoe')");const identityId=Number(identity.insertId);
  mark('radius_username_reservation.create');try{await app.query('INSERT INTO radius_username_reservations(username,radius_identity_id) VALUES(?,?)',[username,identityId]);}catch(error:any){if(error?.code==='ER_DUP_ENTRY')throw new Error('PPPOE_LINE_USERNAME_TAKEN');throw error;}
  mark('radius_identity.set_current_username');await app.query('UPDATE radius_identities SET current_username=? WHERE id=?',[username,identityId]);
  const legacyVendor=stationDevice&&['ubnt','mimosa','mikrotik'].includes(String(stationDevice.vendor))?stationDevice.vendor:null,stationIp=stationDevice?.management_ip||stationDevice?.managementIp||null;
  mark('pppoe_account.create');const [account]:any=await app.query("INSERT INTO pppoe_accounts(customer_id,radius_identity_id,line_name,admin_status,address,latitude,longitude,service_type_id,connection_method_id,distribution_box_serial,distribution_box_description,station_vendor,station_ip_address,station_device_id,allowed_nas_id,created_by) VALUES(?,?,?,'enabled',?,?,?,?,?,?,?,?,?,?,?,?)",[customerId,identityId,lineName||null,address||null,latitude,longitude,serviceTypeId,connectionMethodId,distributionBoxSerial||null,distributionBoxDescription||null,legacyVendor,stationIp,stationDevice?.id||null,allowedNasId,scope.managerId]);const accountId=Number(account.insertId);
  await ensureRadiusGroup(app,version);
  if(simultaneousSessions!==null)await app.query('UPDATE pppoe_accounts SET simultaneous_sessions_override=? WHERE id=?',[simultaneousSessions,accountId]);
  await syncPppoeSessionLimit(app,username,simultaneousSessions,version.simultaneous_sessions);
  await app.query("INSERT INTO radcheck(username,attribute,op,value) VALUES(?,'Cleartext-Password',':=',?)",[username,password]);
  if(allowedNas)await app.query("INSERT INTO radcheck(username,attribute,op,value) VALUES(?,'NAS-IP-Address','==',?)",[username,String(allowedNas.nasname)]);
  await app.query('INSERT INTO radusergroup(username,groupname,priority) VALUES(?,?,1)',[username,version.radius_group_name]);
  const offerActive=version.offer_price!==null&&version.offer_price!==undefined&&version.offer_ends_at&&new Date(version.offer_ends_at).getTime()>Date.now();
  const gifted=Number(version.is_gift)===1,basePrice=String(version.base_price),effectivePrice=gifted?'0.00':offerActive?String(version.offer_price):basePrice;
  mark('subscription.create');const [subscription]:any=await app.query("INSERT INTO pppoe_subscriptions(account_id,package_version_id,service_role,parent_subscription_id,created_by,event_type,renewal_mode,base_price_snapshot,offer_price_snapshot,offer_ends_at_snapshot,effective_price_snapshot,currency_code,is_gift_snapshot,grace_source_snapshot,grace_days_snapshot,effective_service_snapshot,quota_allowance_bytes,lifecycle) VALUES(?,?,'base',NULL,?,'activation','normal',?,?,?,?,?,?,?,?,?,?,'pending')",[accountId,versionId,scope.managerId,basePrice,offerActive?String(version.offer_price):null,offerActive?version.offer_ends_at:null,effectivePrice,version.currency_code,gifted?1:0,graceSource,graceDays,JSON.stringify(service),version.quota_bytes]);
  mark('subscription_usage.create');await app.query('INSERT INTO pppoe_subscription_usage(subscription_id,upload_bytes,download_bytes) VALUES(?,0,0)',[subscription.insertId]);
  const [clock]:any=await app.query('SELECT UTC_TIMESTAMP(6) AS now_utc');
  const createdAt=clock[0].now_utc instanceof Date?clock[0].now_utc:new Date(String(clock[0].now_utc).replace(' ','T')+'Z');
  let lifecycle='pending';
  if(options.importedExpiry&&explicitExpiry){
   const expiresAt=explicitExpiry,graceEnds=graceDays?new Date(expiresAt.getTime()+graceDays*86400000):expiresAt;
   lifecycle=graceEnds.getTime()<=createdAt.getTime()?'ended':'active';
   // For imported expiries already in the past, the original activation date is unknown.
   // Keep that unknown as NULL and retain the imported expiry; the tenant check constraint
   // explicitly permits this for ended rows and active rows still within a grace period.
   const activationAt=expiresAt<=createdAt?null:sqlTimestamp(createdAt);
   await app.query('UPDATE pppoe_subscriptions SET lifecycle=?,activated_at=?,expires_at=?,grace_expires_at=? WHERE id=?',[lifecycle,activationAt,sqlTimestamp(expiresAt),graceDays?sqlTimestamp(graceEnds):null,subscription.insertId]);
   if(lifecycle==='active'){
    await syncPppoeExpiration(app,username);
   }else{
    await app.query("UPDATE pppoe_subscriptions SET ended_at=UTC_TIMESTAMP(6) WHERE id=?",[subscription.insertId]);
    await app.query("INSERT INTO radcheck(username,attribute,op,value) VALUES(?,'Auth-Type',':=','Reject')",[username]);
   }
  }else if(service.starts_at==='creation'||service.validity_mode==='calendar_monthly'){
   const expiresAt=pppoeExpiry(createdAt,service,serviceTimezone),graceEnds=graceDays?new Date(expiresAt.getTime()+graceDays*86400000):expiresAt;
   await app.query("UPDATE pppoe_subscriptions SET lifecycle='active',activated_at=?,expires_at=?,grace_expires_at=? WHERE id=?",[sqlTimestamp(createdAt),sqlTimestamp(expiresAt),graceDays?sqlTimestamp(graceEnds):null,subscription.insertId]);
   await syncPppoeExpiration(app,username);
   lifecycle=graceEnds.getTime()<=Date.now()?'ended':'active';
   if(lifecycle==='ended'){
    await app.query("UPDATE pppoe_subscriptions SET lifecycle='ended',ended_at=UTC_TIMESTAMP(6) WHERE id=?",[subscription.insertId]);
    await app.query("INSERT INTO radcheck(username,attribute,op,value) VALUES(?,'Auth-Type',':=','Reject')",[username]);
    await app.query("DELETE FROM radreply WHERE username=? AND attribute='Session-Timeout'",[username]);
   }
  }else if(service.starts_at==='activation'){
   await app.query("INSERT INTO radcheck(username,attribute,op,value) VALUES(?,'Auth-Type',':=','Reject')",[username]);
  }
  mark('line.activity_log.create');await app.query("INSERT INTO activity_log(actor_manager_id,actor_snapshot,actor_kind,action_code,target_type,target_id,customer_id,account_id,after_data,result) VALUES(?,?,'manager','pppoe.line.create','pppoe_account',?,?,?,?, 'success')",[scope.managerId,JSON.stringify({id:access.manager.id,full_name:access.manager.full_name}),accountId,customerId,identityId,JSON.stringify({customerId,packageVersionId:versionId,lineName:lineName||null,username,allowedNasId,serviceTypeId,connectionMethodId,distributionBoxSerial:distributionBoxSerial||null,distributionBoxDescription:distributionBoxDescription||null,stationDeviceId:stationDevice?.id||null,stationManagementIp:stationIp,address:address||null,latitude,longitude,expiresAtOverride:service.expires_at_override||null,subscriptionId:Number(subscription.insertId)})]);
  if(!sharedConnection)await app.commit();return {success:true,item:{id:accountId,...(options.includeIdentityId?{radius_identity_id:identityId}:{}),username,line_name:lineName||null,package_name:version.name,version_no:Number(version.version_no),lifecycle}};
 }catch(error:any){if(error&&typeof error==='object')error.pppoeStage=stage;if(!sharedConnection)await app.rollback();throw error;}};
 return sharedConnection?create(sharedConnection):withNetwork(scope,create);
}

