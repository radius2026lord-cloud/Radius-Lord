import type {PoolConnection,RowDataPacket} from 'mysql2/promise';

const fail=(code:string):never=>{throw new Error(code);};

function legacyRealms():Map<number,string>{
 const setting=process.env.RADIUS_SHARED_OVPN_REALMS?.trim();
 const realms=new Map<number,string>();
 if(!setting)return realms;
 for(const entry of setting.split(',')){
  const match=/^([1-9][0-9]*):([a-z][a-z0-9-]{0,62})$/.exec(entry.trim());
  if(!match)return fail('RADIUS_REALM_INVALID');
  const environmentId=Number(match[1]),realm=match[2];
  if(!Number.isSafeInteger(environmentId)||realms.has(environmentId)||[...realms.values()].includes(realm))fail('RADIUS_REALM_INVALID');
  realms.set(environmentId,realm);
 }
 return realms;
}

// Existing deployments may still have the original rollout variable. Import
// it only for environments without a central record and use that record thereafter.
export async function readSharedOvpnRealms(central:PoolConnection){
 async function read(){
  const [rows]=await central.query<RowDataPacket[]>(
   "SELECT setting_key,setting_value FROM platform_settings WHERE setting_group='radius_realm'",
  );
  const realms=new Map<number,string>();
  for(const row of rows){
   const value=typeof row.setting_value==='string'?JSON.parse(row.setting_value):row.setting_value;
   const environmentId=Number(value?.environmentId);
   if(!Number.isSafeInteger(environmentId)||environmentId<1||!/^[a-z][a-z0-9-]{0,62}$/.test(row.setting_key)||realms.has(environmentId))fail('RADIUS_REALM_INVALID');
   realms.set(environmentId,row.setting_key);
  }
  return realms;
 }
 const current=await read();
 const pending=[...legacyRealms()].filter(([id])=>!current.has(id));
 if(!pending.length)return current;
 const [environments]=await central.query<RowDataPacket[]>(
  'SELECT id FROM tenant_environments WHERE id IN (?) AND archived_at IS NULL',[pending.map(([id])=>id)],
 );
 const activeIds=new Set(environments.map(row=>Number(row.id)));
 const missing=pending.filter(([id])=>activeIds.has(id));
 if(!missing.length)return current;
 for(const [id,realm] of missing){
  await central.query(
   `INSERT INTO platform_settings (setting_group,setting_key,setting_value,value_type,is_public)
    SELECT 'radius_realm',?,JSON_OBJECT('environmentId',id,'tenantId',tenant_id),'json',0
    FROM tenant_environments WHERE id=? AND archived_at IS NULL
    ON DUPLICATE KEY UPDATE setting_key=setting_key`,[realm,id],
  );
 }
 const imported=await read();
 if(missing.some(([id])=>!imported.has(id)))fail('RADIUS_REALM_SCOPE');
 return imported;
}

export async function readSharedOvpnRealm(central:PoolConnection,environmentId:number){
 return (await readSharedOvpnRealms(central)).get(environmentId);
}

// Called under the provisioning lock when an existing OVPN NAS requests its
// managed script for the first time.
export async function ensureSharedOvpnRealm(central:PoolConnection,environmentId:number,tenantId:number,name:string){
 const current=await readSharedOvpnRealms(central);
 const existing=current.get(environmentId);
 if(existing)return existing;
 const normalized=name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
 const base=(/^[0-9]/.test(normalized)?'net-'+normalized:normalized).slice(0,63).replace(/-+$/,'');
 const fallback='network-'+environmentId;
 const used=new Set(current.values());
 const realm=base&&!used.has(base)?base:fallback;
 if(used.has(realm))fail('RADIUS_REALM_NAME_CONFLICT');
 const [result]=await central.query<import('mysql2/promise').ResultSetHeader>(
  `INSERT INTO platform_settings (setting_group,setting_key,setting_value,value_type,is_public)
   SELECT 'radius_realm',?,JSON_OBJECT('environmentId',id,'tenantId',tenant_id),'json',0
   FROM tenant_environments WHERE id=? AND tenant_id=? AND archived_at IS NULL`,
  [realm,environmentId,tenantId],
 );
 if(result.affectedRows!==1)fail('RADIUS_REALM_SCOPE');
 return realm;
}
