import {profileRateLimit,readProfileQueue} from './profile-rate-limit';

export async function ensureRadiusGroup(app:any,version:any){
 const radius=typeof version.radius_snapshot==='string'?JSON.parse(version.radius_snapshot):version.radius_snapshot||{};
 await app.query('SELECT id FROM pppoe_package_versions WHERE radius_group_name=? FOR UPDATE',[version.radius_group_name]);
 const [rates]:any=await app.query("SELECT id FROM radgroupreply WHERE groupname=? AND attribute='Mikrotik-Rate-Limit' LIMIT 1 FOR UPDATE",[version.radius_group_name]);
 if(!rates.length)await app.query("INSERT INTO radgroupreply(groupname,attribute,op,value) VALUES(?,'Mikrotik-Rate-Limit','=',?)",[version.radius_group_name,profileRateLimit(version.download_bps,version.upload_bps,readProfileQueue(radius.queue_settings),Number(radius.queue_factor||1))]);
 const [settings]:any=await app.query('SELECT radius_interim_update_seconds FROM network_settings WHERE id=1');
 const interimSeconds=Number(settings[0]?.radius_interim_update_seconds);
 if(!Number.isSafeInteger(interimSeconds)||interimSeconds<60)throw new Error('PPPOE_ACCOUNTING_INTERVAL_REQUIRED');
 const [interim]:any=await app.query("SELECT id FROM radgroupreply WHERE groupname=? AND attribute='Acct-Interim-Interval' LIMIT 1 FOR UPDATE",[version.radius_group_name]);
 if(!interim.length)await app.query("INSERT INTO radgroupreply(groupname,attribute,op,value) VALUES(?,'Acct-Interim-Interval',':=',?)",[version.radius_group_name,String(interimSeconds)]);
 else await app.query("UPDATE radgroupreply SET op=':=',value=? WHERE groupname=? AND attribute='Acct-Interim-Interval'",[String(interimSeconds),version.radius_group_name]);
 if(radius.framed_pool){const [pool]:any=await app.query("SELECT id FROM radgroupreply WHERE groupname=? AND attribute='Framed-Pool' LIMIT 1 FOR UPDATE",[version.radius_group_name]);if(!pool.length)await app.query("INSERT INTO radgroupreply(groupname,attribute,op,value) VALUES(?,'Framed-Pool','=',?)",[version.radius_group_name,String(radius.framed_pool)]);}
 if(radius.mikrotik_group){const [group]:any=await app.query("SELECT id FROM radgroupreply WHERE groupname=? AND attribute='Mikrotik-Group' LIMIT 1 FOR UPDATE",[version.radius_group_name]);if(!group.length)await app.query("INSERT INTO radgroupreply(groupname,attribute,op,value) VALUES(?,'Mikrotik-Group','=',?)",[version.radius_group_name,String(radius.mikrotik_group)]);}
}


// The user check is installed independently of the profile reply so neither an
// inherited limit nor an override can prevent FreeRADIUS from loading the group.
export async function syncPppoeSessionLimit(app:any,username:string,override:unknown,profileLimit:unknown){
 const limit=Number(override??profileLimit??1);
 if(!Number.isInteger(limit)||limit<1||limit>65535)throw new Error('PPPOE_LINE_SESSION_LIMIT_INVALID');
 await app.query("DELETE FROM radcheck WHERE username=? AND attribute='Simultaneous-Use'",[username]);
 await app.query("INSERT INTO radcheck(username,attribute,op,value) VALUES(?,'Simultaneous-Use',':=',?)",[username,String(limit)]);
}
