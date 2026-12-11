import {isIP} from 'net';
import {matchesNasRadiusClient} from './nas-diagnostics.service';
import {ensureNasRadiusNoNat} from './nas-radius-no-nat.service';
import {readSharedOvpnRealm} from './shared-ovpn-realm.service';
import {nasLicensePrefix,nasLicenseName,isLicenseNasName,namedNasOvpnName,ownsNamedNasOvpnName} from './nas-resource-identity.service';
import {reserveDirectNasEndpoint} from './nas-direct-endpoint.service';
import {assertNasResourceScope,nasResourceTag,nasRelayTags} from './nas-resource-scope.service';
import {ensureNasApiSourceNat,cleanupNasApiSourceNatTests,removeNasApiGatewayRules} from './nas-api-source-nat.service';
import {readExportedOvpnPem,verifyExportedOvpnCertificate} from './ovpn-certificate-export.service';
import {validateNasLink} from './environment-nas-link.service';
import {createHash,randomBytes,randomInt,X509Certificate} from 'crypto';
import {lookup} from 'dns/promises';
import {createConnection} from 'net';
import {createSocket} from 'dgram';
import type mysql from 'mysql2/promise';
import type {PoolConnection} from 'mysql2/promise';
import {db} from '../config/db';
import {env} from '../config/env';
import {RouterApi} from './routeros-api.service';
import {inspectRouter,preflightInventory,validateProvision,poolRanges} from './ovpn-provision.service';
import {encryptProvisioningSecret,decryptProvisioningSecret} from './provisioning-secrets.service';
const fail=(code:string):never=>{throw new Error(code);};
// Shared management API identity requested for every MikroTik NAS.
const managedNasApiUsername='lord';
const newNasSecret=()=>randomBytes(24).toString('base64url');
async function nextOvpnUsername(central:PoolConnection,api:RouterApi,nasId:number,scope:any){
 const name=namedNasOvpnName(scope.name,Number(scope.environment_id),nasId);
 const [rows]:any=await central.query('SELECT id FROM nas_tunnels WHERE tunnel_username=?',[name]);
 const secrets=await api.command('/ppp/secret/print',{'.proplist':'name'},['?name='+name]);
 const certificates=await api.command('/certificate/print',{'.proplist':'name'},['?name='+name]);
 if(rows.length||secrets.length||certificates.length)fail('OVPN_RESOURCE_NAME_CONFLICT');
 return name;
}
const legacyOvpnTunnelComment=(username:string,environmentId:number,nasId:number,slot:number|null)=>{
 // Assigned legacy tunnels keep their NAS identity even when a capacity slot remains.
 if(nasId>0&&username==='rl_env_'+environmentId+'_nas_'+nasId)return 'Radius Lord env '+environmentId+' nas '+nasId;
 if(nasId>0&&/^lord_N[0-9]+_[0-9]{1,6}$/.test(username))return 'network_N'+nasId;
 if(/^lord_[0-9]{1,6}$/.test(username))return 'Radius Lord OVPN '+username;
 return slot?'Radius Lord env '+environmentId+' nas slot '+slot:'Radius Lord env '+environmentId+' nas '+nasId;
};
const ovpnTunnelComment=(username:string,environmentId:number,nasId:number,slot:number|null)=>isLicenseNasName(username)?username:nasId>0?nasResourceTag(environmentId,nasId):'Lord_Rdius-Cloud | ENV-'+environmentId+' | SLOT-'+slot;
const namedOvpnComment=(network:unknown,environmentId:number,nasId:number)=>{
 const label=String(network??'').replace(/[\x00-\x1f|]/g,' ').trim().slice(0,120);
 if(!label)fail('RADIUS_REALM_SCOPE');
 return label+' | OVPN | ENV-'+environmentId+' | NAS-'+nasId;
};
const ownsOvpnComment=(actual:string,username:string,environmentId:number,nasId:number,slot:number|null)=>{
 const ownership=ovpnTunnelComment(username,environmentId,nasId,slot);
 const suffix=' | OVPN | ENV-'+environmentId+' | NAS-'+nasId;
 return nasId>0&&String(actual??'').endsWith(suffix)||actual===ownership||actual===legacyOvpnTunnelComment(username,environmentId,nasId,slot)||
  (nasId>0&&(actual==='Lord_Rdius-Cloud | network_N'+nasId||String(actual??'').endsWith(' | OVPN | '+ownership)));
};
const ipNumber=(s:string)=>s.split('.').reduce((n,v)=>n*256+Number(v),0);
const isIpv4=(s:string)=>{const parts=s.split('.');return parts.length===4&&parts.every(part=>/^\d{1,3}$/.test(part)&&Number(part)>=0&&Number(part)<=255);};
const isPrivateIpv4=(s:string)=>{if(!isIpv4(s))return false;const p=s.split('.').map(Number);return p[0]===10||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168);};
// Probe the exact TCP path before attempting RouterOS API credentials.
// The kernel-selected source address is used only when the direct path is verified.
function probeNasApiTcp(host:string,port:number):Promise<{sourceAddress:string;targetAddress:string;elapsedMs:number}>{return new Promise((resolve,reject)=>{const started=Date.now(),socket=createConnection({host,port});let settled=false;const finish=(failure?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);const diagnostics={sourceAddress:String(socket.localAddress??''),targetAddress:String(socket.remoteAddress??host),elapsedMs:Date.now()-started};socket.removeAllListeners();socket.destroy();if(failure){(failure as Error&{diagnostics?:typeof diagnostics}).diagnostics=diagnostics;reject(failure);}else resolve(diagnostics);};const timer=setTimeout(()=>finish(new Error('NAS_API_TCP_TIMEOUT')),4000);socket.once('connect',()=>finish());socket.once('error',error=>{const code=(error as NodeJS.ErrnoException).code;finish(new Error(code==='ECONNREFUSED'?'NAS_API_TCP_REFUSED':code==='EHOSTUNREACH'||code==='ENETUNREACH'?'NAS_API_ROUTE_UNAVAILABLE':'NAS_API_TCP_FAILED'));});});}
const ipString=(n:number)=>[Math.floor(n/16777216),Math.floor(n/65536)%256,Math.floor(n/256)%256,n%256].join('.');
const yes=(v:string)=>v==='true'||v==='yes';
const revoked=(v:string)=>Boolean(v&&!['false','no'].includes(v));
export async function purchasedNasCapacity(central:PoolConnection,scope:any){
 const [rows]:any=await central.query("SELECT COALESCE(SUM(quantity*nas_capacity_increment),0) capacity FROM subscription_addons WHERE tenant_id=? AND subscription_id=? AND status IN ('pending','active') AND (expires_at IS NULL OR expires_at>NOW())",[scope.tenant_id,scope.subscription_id]);
 const capacity=Number(rows[0].capacity);if(!Number.isSafeInteger(capacity)||capacity<0)fail('NAS_CAPACITY_INVALID');return capacity;
}
// Store transport configuration with the provisioning connection; snapshots are immutable on retry.
export async function saveNetworkOvpn(admin:mysql.Connection,app:mysql.Connection,snapshot:any){
 await admin.query("CREATE TABLE IF NOT EXISTS network_ovpn_settings (id TINYINT UNSIGNED NOT NULL PRIMARY KEY,configuration_snapshot JSON NOT NULL,synced_at DATETIME(6) NOT NULL,CONSTRAINT chk_network_ovpn_id CHECK(id=1 AND JSON_TYPE(configuration_snapshot)='OBJECT')) ENGINE=InnoDB");
 const [rows]:any=await app.query('SELECT configuration_snapshot FROM network_ovpn_settings WHERE id=1');
 if(rows[0]){
  const old=typeof rows[0].configuration_snapshot==='string'?JSON.parse(rows[0].configuration_snapshot):rows[0].configuration_snapshot;
  const shared=snapshot.connectionMode!=='direct'&&snapshot.authPort===1812&&snapshot.accountingPort===1813;
  const comparable=shared?{...old,authPort:1812,accountingPort:1813}:old;
  if(Object.keys(comparable).length!==Object.keys(snapshot).length||Object.keys(snapshot).some(k=>comparable[k]!==snapshot[k]))fail('NETWORK_OVPN_SNAPSHOT_CHANGED');
  if(shared&&(old.authPort!==1812||old.accountingPort!==1813)){
   await admin.query("UPDATE network_ovpn_settings SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.authPort',1812,'$.accountingPort',1813),synced_at=NOW(6) WHERE id=1");
  }
 }
 else await app.query('INSERT INTO network_ovpn_settings VALUES (1,?,NOW(6))',[JSON.stringify(snapshot)]);
 await app.query('UPDATE network_settings SET radius_server_address=? WHERE id=1',[snapshot.radiusAddress]);
}
export async function readNetworkOvpn(app:mysql.Connection){
 const [tables]:any=await app.query("SHOW TABLES LIKE 'network\\_ovpn\\_settings'");if(!tables.length)return null;
 const [rows]:any=await app.query('SELECT configuration_snapshot FROM network_ovpn_settings WHERE id=1');return rows[0]?typeof rows[0].configuration_snapshot==='string'?JSON.parse(rows[0].configuration_snapshot):rows[0].configuration_snapshot:null;
}
async function gateway(central:PoolConnection,id:number,requireReady=true){
 const [rows]:any=await central.query('SELECT settings_json,api_password_encrypted FROM ovpn_gateways WHERE id=?',[id]);if(!rows[0])fail('OVPN_GATEWAY_REQUIRED');
 const g=typeof rows[0].settings_json==='string'?JSON.parse(rows[0].settings_json):rows[0].settings_json;
 if(requireReady&&(!g.enabled||g.provision_state!=='ready'))fail('OVPN_GATEWAY_NOT_READY');return {g,password:decryptProvisioningSecret(rows[0].api_password_encrypted)};
}
async function withGateway<T>(central:PoolConnection,id:number,operation:(api:RouterApi,g:any)=>Promise<T>,requireReady=true,lockWaitSeconds=0){
 const {g,password}=await gateway(central,id,requireReady),lockName='ovpn:'+createHash('sha256').update(g.api_host).digest('hex').slice(0,50);
 const [lock]:any=await central.query('SELECT GET_LOCK(?,?) acquired',[lockName,lockWaitSeconds]);if(!lock[0]?.acquired)fail('OVPN_GATEWAY_BUSY');let api:RouterApi|undefined;
 try{api=await RouterApi.connect({host:g.api_host,port:Number(g.api_port),username:g.api_username,password,secure:Boolean(g.api_tls)});return await operation(api,g);}
 finally{api?.close();await central.query('SELECT RELEASE_LOCK(?)',[lockName]);}
}
export async function createNetworkNas(app:mysql.Connection,scope:any,managerId:number,snapshot:any,input:{name:string;requestId:string;vendor?:string;model?:string;radiusServices?:string[];location?:string;description?:string;enabled?:boolean;apiPort?:number;managementAddress?:string;radiusAddress?:string;apiSourceAddress?:string;apiUsername?:string;apiPassword?:string}){
 assertNasResourceScope(snapshot,scope);
 const direct=snapshot.connectionMode==='direct'?validateNasLink({...input,mode:'direct'}):null;
 const name=String(input.name??'').trim(),vendor=String(input.vendor??'mikrotik'),apiUsername=direct?.mode==='direct'?direct.apiUsername:managedNasApiUsername,apiPassword=direct?.mode==='direct'?direct.apiPassword:newNasSecret(),apiPort=Number(input.apiPort??8728);
 const services=Array.isArray(input.radiusServices)?Array.from(new Set(input.radiusServices.filter(value=>value==='ppp'||value==='hotspot'))):['ppp'];
 if(!name||name.length>150||vendor!=='mikrotik'||!services.length||! /^[a-zA-Z0-9_-]{8,64}$/.test(input.requestId)||input.enabled!==undefined&&typeof input.enabled!=='boolean'||!Number.isInteger(apiPort)||apiPort<1||apiPort>65535)fail('NAS_INPUT_INVALID');
 
 const model=String(input.model??'').trim(),location=String(input.location??'').trim(),description=String(input.description??'').trim();if(model.length>100||location.length>150||description.length>200)fail('NAS_INPUT_INVALID');
 const shortname='rl_'+scope.environment_id+'_'+createHash('sha256').update(input.requestId).digest('hex').slice(0,12);
 await app.beginTransaction();try{
 await app.query('SELECT id FROM platform_subscription WHERE id=1 FOR UPDATE');
 const [existing]:any=await app.query('SELECT id,name FROM lord_nas WHERE radius_nas_id IN (SELECT id FROM nas WHERE shortname=?)',[shortname]);if(existing.length>1||existing[0]&&existing[0].name!==name)fail('NAS_REQUEST_CONFLICT');
 if(existing[0]&&direct?.mode==='direct'){const [saved]:any=await app.query('SELECT management_address,radius_address,api_source_address FROM nas_direct_connections WHERE nas_id=?',[existing[0].id]);if(!saved[0]||saved[0].management_address!==direct.managementAddress||saved[0].radius_address!==direct.radiusAddress||saved[0].api_source_address!==direct.apiSourceAddress)fail('NAS_REQUEST_CONFLICT');await app.commit();return Number(existing[0].id);}
 if(existing[0]){
  const existingId=Number(existing[0].id);
  const [credentials]:any=await app.query('SELECT username,password_encrypted FROM nas_management_credentials WHERE lord_nas_id=?',[existingId]);
  if(!credentials[0]?.username||!credentials[0]?.password_encrypted)fail('NAS_API_NOT_CONFIGURED');
  // A provisioning retry must not reset a running NAS account or its API port.
  await app.commit();return existingId;
 }

 const [count]:any=await app.query('SELECT COUNT(*) count FROM lord_nas WHERE archived_at IS NULL');if(snapshot.maxNas!==0&&Number(count[0].count)>=snapshot.maxNas+snapshot.additionalNas)fail('NAS_PLAN_LIMIT_REACHED');
 const [nas]:any=await app.query("INSERT INTO nas (nasname,shortname,type,secret,description) VALUES ('127.0.0.2',?,?,?,'Radius Lord managed OpenVPN')",[shortname,vendor,newNasSecret()]);
 const [local]:any=await app.query("INSERT INTO lord_nas (radius_nas_id,name,vendor,model,radius_services,coa_host,management_host,auth_port,acct_port,coa_port,is_enabled,location,description,created_by) VALUES (?,?,?,?,?,'127.0.0.2','127.0.0.2',?,?,?, ?,?,?,?)",[nas.insertId,name,vendor,model||null,services.join(','),direct?snapshot.authPort:1812,direct?snapshot.accountingPort:1813,3799,input.enabled===false?0:1,location||null,description||null,managerId]);
 await app.query('INSERT INTO nas_management_credentials (lord_nas_id,username,password_encrypted,encryption_key_id,updated_by) VALUES (?,?,?,?,?)',[local.insertId,apiUsername,encryptProvisioningSecret(apiPassword),'gateway-key-v1',managerId]);
 await app.query("INSERT INTO nas_management_services (lord_nas_id,service_type,name,host,port,protocol,is_enabled,description) VALUES (?,'api','MikroTik API',NULL,?,'tcp',1,'Lord_Radius managed RouterOS API service')",[local.insertId,apiPort]);
 if(direct?.mode==='direct'){
  const [duplicate]:any=await app.query('SELECT id FROM nas WHERE nasname=? AND id<>?',[direct.radiusAddress,nas.insertId]);if(duplicate.length)fail('NAS_DIRECT_ADDRESS_CONFLICT');
  await app.query('UPDATE nas SET nasname=?,server=?,description=? WHERE id=?',[direct.radiusAddress,'rl_env_'+scope.environment_id,'Radius Lord direct NAS',nas.insertId]);
  await app.query('UPDATE lord_nas SET management_host=?,coa_host=? WHERE id=?',[direct.managementAddress,direct.managementAddress,local.insertId]);
  await app.query("UPDATE nas_management_services SET host=? WHERE lord_nas_id=? AND service_type='api'",[direct.managementAddress,local.insertId]);
  await app.query('INSERT INTO nas_direct_connections (nas_id,management_address,radius_address,api_source_address,configuration_snapshot,synced_at) VALUES (?,?,?,?,?,NOW(6))',[local.insertId,direct.managementAddress,direct.radiusAddress,direct.apiSourceAddress,JSON.stringify({...snapshot,radiusConfigured:false})]);
 }
 await app.commit();return Number(local.insertId);
 }catch(e){await app.rollback();throw e;}
}
export async function provisionNetworkNas(central:PoolConnection,app:mysql.Connection,scope:any,nasId:number,snapshot:any){
 assertNasResourceScope(snapshot,scope,nasId);
 const [locals]:any=await app.query('SELECT * FROM lord_nas WHERE id=? AND archived_at IS NULL',[nasId]);const local=locals[0];if(!local)fail('NAS_NOT_FOUND');
 if(snapshot.connectionMode==='direct'){const direct=await directNasRow(app,nasId);const config=typeof direct.configuration_snapshot==='string'?JSON.parse(direct.configuration_snapshot):direct.configuration_snapshot;assertNasResourceScope(config,scope,nasId);await reserveDirectNasEndpoint(central,scope,nasId,direct.management_address,Number(direct.port));return;}
 const networkLabel=(await readSharedOvpnRealm(central,Number(scope.environment_id)))||scope.name;
 const [done]:any=await app.query('SELECT * FROM nas_ovpn_connections WHERE nas_id=?',[nasId]);
 if(done[0]){
  const healthy=await withGateway(central,snapshot.gatewayId,async(api,g)=>{
   if(g.server_tunnel_address!==snapshot.serverAddress)fail('OVPN_GATEWAY_SNAPSHOT_CHANGED');
   const [bound]:any=await central.query('SELECT * FROM nas_tunnels WHERE id=? AND environment_id=? AND tenant_nas_id=? AND ovpn_gateway_id=?',[done[0].central_tunnel_id,scope.environment_id,nasId,snapshot.gatewayId]);const t=bound[0];if(!t||t.tunnel_address!==done[0].tunnel_address||t.tunnel_username!==done[0].tunnel_username)fail('NAS_CENTRAL_TUNNEL_MISMATCH');
   const secrets=await api.command('/ppp/secret/print',{'.proplist':'.id,name,comment,remote-address,profile,service,disabled'},['?name='+t.tunnel_username]);
   const marker=namedOvpnComment(networkLabel,Number(scope.environment_id),nasId);
   if(secrets.length>1||secrets.some(secret=>!ownsOvpnComment(secret.comment,t.tunnel_username,Number(scope.environment_id),nasId,t.reservation_slot)||secret['remote-address']!==t.tunnel_address||secret.profile!==snapshot.profile||secret.service!=='ovpn'||yes(secret.disabled)))fail('OVPN_SECRET_CONFLICT');
   const certs=await api.command('/certificate/print',{'.proplist':'name,common-name,fingerprint,expired,revoked'},['?name='+t.certificate_reference]);
   if(certs.length>1||certs.some(cert=>cert['common-name']!==t.certificate_reference||yes(cert.expired)||revoked(cert.revoked)))fail('OVPN_CLIENT_CERT_CONFLICT');
   if(certs[0]){const saved=typeof done[0].configuration_snapshot==='string'?JSON.parse(done[0].configuration_snapshot):done[0].configuration_snapshot;const expected=new X509Certificate(saved.clientCertificate).fingerprint256.replace(/:/g,'').toLowerCase();if(String(certs[0].fingerprint||'').replace(/:/g,'').toLowerCase()!==expected)fail('OVPN_CLIENT_CERT_CONFLICT');}
   if(secrets[0]&&secrets[0].comment!==marker)await api.command('/ppp/secret/set',{'.id':secrets[0]['.id'],comment:marker});
   return secrets.length===1&&certs.length===1;
  });
  if(healthy)return;
 }
 await withGateway(central,snapshot.gatewayId,async(api,g)=>{
 const o=validateProvision({...g,certificate_mode:'existing',profile_mode:'existing',pool_mode:'existing'}),inventory=await inspectRouter(api),current=preflightInventory(inventory,o);
 if(!current.server||!(yes(current.server.enabled)||['false','no'].includes(current.server.disabled))||Number(current.server.port)!==o.ovpn_port||current.server.certificate!==o.certificate_name||current.server['default-profile']!==o.ppp_profile||(current.server.protocol??'tcp')!=='tcp'||!yes(current.server['require-client-certificate']))fail('OVPN_SERVER_CHANGED');
 if(g.ovpn_host!==snapshot.host||Number(g.ovpn_port)!==snapshot.port||g.ppp_profile!==snapshot.profile||g.tunnel_cidr!==snapshot.cidr||g.server_tunnel_address!==snapshot.serverAddress||g.certificate_name!==snapshot.serverCertificate)fail('OVPN_GATEWAY_SNAPSHOT_CHANGED');
 const certs=await api.command('/certificate/print',{'.proplist':'.id,name,common-name,issuer,ca,key-usage,private-key,fingerprint,expired,revoked'});
 const serverCert=certs.find(r=>r.name===o.certificate_name),cas=certs.filter(r=>r['key-usage']?.includes('key-cert-sign')&&yes(r['private-key'])&&!yes(r.expired)&&!revoked(r.revoked));
 const ca=(cas.find(r=>r.name===serverCert?.ca)||cas.find(r=>r['common-name']===serverCert?.issuer))??fail('OVPN_SIGNING_CA_REQUIRED');
 if(!ca?.fingerprint)fail('OVPN_SIGNING_CA_REQUIRED');
 let [reservations]:any=await central.query('SELECT * FROM nas_tunnels WHERE environment_id=? AND tenant_nas_id=?',[scope.environment_id,nasId]);let tunnel=reservations[0];
 if(!tunnel){
 const [available]:any=await central.query("SELECT * FROM nas_tunnels WHERE environment_id=? AND tenant_nas_id IS NULL AND status='reserved' ORDER BY reservation_slot LIMIT 1",[scope.environment_id]);
 if(available[0]){
 tunnel=available[0];const previousUsername=String(tunnel.tunnel_username),slot=Number(tunnel.reservation_slot||0),nextUsername=await nextOvpnUsername(central,api,nasId,scope);
 if(!ownsNamedNasOvpnName(previousUsername,Number(scope.environment_id),slot,'slot')&&previousUsername!==nasLicenseName(await nasLicensePrefix(central,Number(scope.environment_id)),slot,'slot')&&!/^rl_env_[0-9]+_slot_[0-9]+$/.test(previousUsername)&&!/^lord_[0-9]{1,6}$/.test(previousUsername))fail('OVPN_RESERVED_TUNNEL_OWNERSHIP');
 const previousMarker=ovpnTunnelComment(previousUsername,Number(scope.environment_id),0,slot),previousSecrets=await api.command('/ppp/secret/print',{'.proplist':'.id,name,comment,service,profile,remote-address'},['?name='+previousUsername]);
 if(previousSecrets.some((item:any)=>!ownsOvpnComment(item.comment,previousUsername,Number(scope.environment_id),0,slot)||item.service!=='ovpn'||item.profile!==o.ppp_profile||item['remote-address']!==tunnel.tunnel_address))fail('OVPN_RESERVED_TUNNEL_CONFLICT');
 const activePrevious=await api.command('/ppp/active/print',{'.proplist':'.id,name'},['?name='+previousUsername]);if(activePrevious.length)fail('OVPN_RESERVED_TUNNEL_ACTIVE');
 const oldCertificates=certs.filter((item:any)=>item.name===previousUsername);if(oldCertificates.some((item:any)=>item['common-name']!==previousUsername||!item['key-usage']?.includes('tls-client')))fail('OVPN_RESERVED_CERT_CONFLICT');
 for(const item of previousSecrets)await api.command('/ppp/secret/remove',{'.id':item['.id']});for(const item of oldCertificates)await api.command('/certificate/remove',{'.id':item['.id']});
 const encryptedPassword=encryptProvisioningSecret(newNasSecret()),[claimed]:any=await central.query("UPDATE nas_tunnels SET tenant_nas_id=?,status='provisioning',tunnel_username=?,tunnel_password_encrypted=?,certificate_reference=? WHERE id=? AND tenant_nas_id IS NULL AND status='reserved'",[nasId,nextUsername,encryptedPassword,nextUsername,tunnel.id]);if(!claimed.affectedRows)fail('NAS_RESERVATION_RACE');tunnel.tenant_nas_id=nasId;tunnel.status='provisioning';tunnel.tunnel_username=nextUsername;tunnel.tunnel_password_encrypted=encryptedPassword;tunnel.certificate_reference=nextUsername;
 }
 }
 if(!tunnel){
 const [reserved]:any=await central.query('SELECT tunnel_address FROM nas_tunnels WHERE ovpn_gateway_id=?',[snapshot.gatewayId]);
 const used=await api.command('/ip/pool/used/print',{'.proplist':'pool,address'}),secrets=await api.command('/ppp/secret/print',{'.proplist':'remote-address'});
 const occupied=new Set([...reserved.map((r:any)=>r.tunnel_address),...used.map(r=>r.address),...secrets.map(r=>r['remote-address'])]);
 let address='';for(const range of poolRanges(o).split(',')){const [a,b]=range.split('-').map(ipNumber);for(let n=a;n<=b;n++){const candidate=ipString(n);if(!occupied.has(candidate)){address=candidate;break;}}if(address)break;}if(!address)fail('OVPN_POOL_FULL');
 const [slots]:any=await central.query('SELECT reservation_slot FROM nas_tunnels WHERE environment_id=? AND reservation_slot IS NOT NULL',[scope.environment_id]);const usedSlots=new Set(slots.map((r:any)=>Number(r.reservation_slot)));let slot=1;while(usedSlots.has(slot))slot++;
 const username=await nextOvpnUsername(central,api,nasId,scope),password=encryptProvisioningSecret(newNasSecret());
 const [insert]:any=await central.query("INSERT INTO nas_tunnels (environment_id,ovpn_gateway_id,tenant_nas_id,reservation_slot,tunnel_username,tunnel_password_encrypted,tunnel_address,certificate_reference,status) VALUES (?,?,?,?,?,?,?,?,'provisioning')",[scope.environment_id,snapshot.gatewayId,nasId,slot,username,password,address,username]);
 [reservations]=await central.query('SELECT * FROM nas_tunnels WHERE id=?',[insert.insertId]);tunnel=reservations[0];
 }
 const username=String(tunnel.tunnel_username),marker=namedOvpnComment(networkLabel,Number(scope.environment_id),nasId);
 if(Number(tunnel.ovpn_gateway_id)!==snapshot.gatewayId||tunnel.certificate_reference!==username)fail('OVPN_TUNNEL_OWNERSHIP');
 const owned=await api.command('/ppp/secret/print',{'.proplist':'.id,name,comment,service,profile,remote-address,local-address'},['?name='+username]);
 if(owned.some(r=>!ownsOvpnComment(r.comment,username,Number(scope.environment_id),nasId,tunnel.reservation_slot?Number(tunnel.reservation_slot):null)||r.profile!==o.ppp_profile||r['remote-address']!==tunnel.tunnel_address||r.service!=='ovpn'))fail('OVPN_SECRET_CONFLICT');
 for(const secret of owned)if(secret.comment!==marker)await api.command('/ppp/secret/set',{'.id':secret['.id'],comment:marker});
 if(!owned.length)await api.command('/ppp/secret/add',{name:username,password:decryptProvisioningSecret(tunnel.tunnel_password_encrypted),service:'ovpn',profile:o.ppp_profile,'remote-address':tunnel.tunnel_address,'local-address':o.server_tunnel_address,comment:marker});
 let cert=certs.find(r=>r.name===username);
 if(cert&&(cert['common-name']!==username||!cert['key-usage']?.includes('tls-client')))fail('OVPN_CLIENT_CERT_CONFLICT');
 if(!cert){await api.command('/certificate/add',{name:username,'common-name':username,'key-size':'2048','days-valid':'825','key-usage':'digital-signature,key-encipherment,tls-client'});cert=(await api.command('/certificate/print',{'.proplist':'.id,name'},['?name='+username]))[0];}
 if(!cert?.['.id'])fail('OVPN_CLIENT_CERT_REQUIRED');
 if(!cert.fingerprint)await api.command('/certificate/sign',{'.id':cert['.id'],name:username,ca:ca.name},[],45000);
 cert=(await api.command('/certificate/print',{'.proplist':'.id,name,fingerprint,private-key,key-usage,expired,revoked,common-name'},['?name='+username]))[0];
 if(!cert?.fingerprint||!yes(cert['private-key'])||yes(cert.expired)||revoked(cert.revoked))fail('OVPN_CLIENT_CERT_NOT_READY');
 const exportPrefix='rl_ovpn_export_'+Number(scope.environment_id)+'_'+nasId+'_';
 const passphrase=randomBytes(24).toString('hex'),base=exportPrefix+randomBytes(6).toString('hex'),caBase=base+'_ca';
 const names=[base+'.crt',base+'.key',caBase+'.crt'];
 const legacyNames=new Set([username+'_export.crt',username+'_export.key',username+'_ca_export.crt']);
 const exportPattern=new RegExp('^'+exportPrefix+'[a-f0-9]{12}(?:_ca)?\\.(?:crt|key)$');
 const removeExports=async()=>{
  // The gateway lock and checked central ownership fence this NAS namespace.
  // Include orphaned exports from a process interrupted before its finally block.
  const files=await api.command('/file/print',{'.proplist':'.id,name'});
  for(const file of files)if(legacyNames.has(file.name)||exportPattern.test(file.name))await api.command('/file/remove',{'.id':file['.id']});
 };
 // Export files are uniquely reserved to this managed tunnel; remove them after reading.
 await removeExports();let caPem='',certPem='',keyPem='',exportVerified=false;
 try{
 await api.command('/certificate/export-certificate',{'.id':ca['.id'],type:'pem','file-name':caBase});
 await api.command('/certificate/export-certificate',{'.id':cert['.id'],type:'pem','file-name':base,'export-passphrase':passphrase});
 certPem=await readExportedOvpnPem(api,names[0],'certificate');
 keyPem=await readExportedOvpnPem(api,names[1],'private-key');
 caPem=await readExportedOvpnPem(api,names[2],'certificate');
 verifyExportedOvpnCertificate({caPem,certPem,keyPem,passphrase,caFingerprint:String(ca.fingerprint||''),clientFingerprint:String(cert.fingerprint||'')});
 exportVerified=true;
 }finally{
  try{await removeExports();}catch{
   console.error('[ovpn-certificate-export]',{code:'OVPN_EXPORT_CLEANUP_FAILED'});
   if(exportVerified)throw new Error('OVPN_EXPORT_CLEANUP_FAILED');
  }
 }
 const previousConfiguration=done[0]?(typeof done[0].configuration_snapshot==='string'?JSON.parse(done[0].configuration_snapshot):done[0].configuration_snapshot):{};
 const configuration={...previousConfiguration,radiusConfigured:previousConfiguration.radiusConfigured===true,...snapshot,authPort:1812,accountingPort:1813,certificateName:username,caFingerprint:ca.fingerprint,caCertificate:caPem,clientCertificate:certPem,keyPassphraseEncrypted:encryptProvisioningSecret(passphrase)};
 await app.beginTransaction();try{
 await app.query('UPDATE nas SET nasname=?,server=? WHERE id=?',[tunnel.tunnel_address,'rl_env_'+scope.environment_id,local.radius_nas_id]);
 await app.query('UPDATE lord_nas SET coa_host=?,management_host=? WHERE id=?',[tunnel.tunnel_address,tunnel.tunnel_address,nasId]);
 if(done[0])await app.query('UPDATE nas_ovpn_connections SET ca_certificate_reference=?,client_certificate_reference=?,client_private_key_encrypted=?,configuration_snapshot=?,synced_at=NOW(6),sync_version=sync_version+1 WHERE nas_id=? AND central_tunnel_id=?',[ca.name,username,encryptProvisioningSecret(keyPem),JSON.stringify(configuration),nasId,tunnel.id]);
 else await app.query(`INSERT INTO nas_ovpn_connections (nas_id,central_tunnel_id,central_gateway_id,server_host,server_port,transport_protocol,tunnel_username,tunnel_password_encrypted,encryption_key_id,tunnel_address,ca_certificate_reference,client_certificate_reference,client_private_key_encrypted,radius_server_address,configuration_snapshot,sync_version,synced_at) VALUES (?,?,?,?,?,'tcp',?,?,'gateway-key-v1',?,?,?,?,?,?,1,NOW(6))`,[nasId,tunnel.id,snapshot.gatewayId,snapshot.host,snapshot.port,username,tunnel.tunnel_password_encrypted,tunnel.tunnel_address,ca.name,username,encryptProvisioningSecret(keyPem),snapshot.radiusAddress,JSON.stringify(configuration)]);
 await app.commit();}catch(e){await app.rollback();throw e;}
 await central.query("UPDATE nas_tunnels SET status='awaiting_link' WHERE id=? AND status='provisioning'",[tunnel.id]);
 });
}

export async function markNasRadiusConfigured(app:mysql.Connection){
 const table=(await readNetworkOvpn(app))?.connectionMode==='direct'?'nas_direct_connections':'nas_ovpn_connections';
 await app.query("UPDATE "+table+" SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.radiusConfigured',JSON_EXTRACT('true','$')),synced_at=NOW(6)");
}
export async function updateNetworkNasDetails(app:mysql.Connection,nasId:number,input:{name?:unknown;model?:unknown;location?:unknown;description?:unknown}){
 if(!Number.isSafeInteger(nasId)||nasId<1)fail('NAS_INPUT_INVALID');
 const name=typeof input.name==='string'?input.name.trim():'',model=typeof input.model==='string'?input.model.trim():'',location=typeof input.location==='string'?input.location.trim():'',description=typeof input.description==='string'?input.description.trim():'';
 if(!name||name.length>150||model.length>100||location.length>150||description.length>200)fail('NAS_DETAILS_INPUT');
 const [found]:any=await app.query('SELECT id FROM lord_nas WHERE id=? AND archived_at IS NULL',[nasId]);if(!found[0])fail('NAS_NOT_FOUND');
 await app.query('UPDATE lord_nas SET name=?,model=?,location=?,description=? WHERE id=? AND archived_at IS NULL',[name,model||null,location||null,description||null,nasId]);
 return {id:nasId,name,model:model||null,location:location||null,description:description||null};
}
export async function setNetworkNasEnabled(app:mysql.Connection,nasId:number,enabled:boolean){
 if(!Number.isSafeInteger(nasId)||nasId<1||typeof enabled!=='boolean')fail('NAS_STATUS_INPUT');
 const [result]:any=await app.query('UPDATE lord_nas SET is_enabled=? WHERE id=? AND archived_at IS NULL',[enabled?1:0,nasId]);
 if(!result.affectedRows)fail('NAS_NOT_FOUND');
 return enabled;
}
export async function nasRadiusClients(app:mysql.Connection){
 const snapshot=await readNetworkOvpn(app),table=snapshot?.connectionMode==='direct'?'nas_direct_connections':'nas_ovpn_connections';
 const [rows]:any=await app.query('SELECT l.id,n.nasname address,n.secret,c.configuration_snapshot FROM lord_nas l JOIN nas n ON n.id=l.radius_nas_id JOIN '+table+' c ON c.nas_id=l.id WHERE l.archived_at IS NULL AND l.is_enabled=1');
 return rows.map((row:any)=>{const config=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;assertNasResourceScope(config,{tenant_id:snapshot?.tenantId,environment_id:snapshot?.environmentId,subscription_id:snapshot?.subscriptionId},Number(row.id));return {name:'network_N'+row.id,address:row.address,secret:row.secret};});
}
const ros=(s:string)=>'"'+s.replace(/\\/g,'\\\\').replace(/\$/g,'\\$').replace(/"/g,'\\"').replace(/\r/g,'\\r').replace(/\n/g,'\\n')+'"';
export async function networkNasScript(central:PoolConnection,app:mysql.Connection,nasId:number,scope:any,radiusRealm?:string){
 const savedSnapshot=await readNetworkOvpn(app);assertNasResourceScope(savedSnapshot,scope,nasId);
 if(savedSnapshot.connectionMode==='direct')return directNasScript(app,nasId,scope);
 if(!radiusRealm)return fail('RADIUS_REALM_SCOPE');
 await app.beginTransaction();let row:any,c:any,networkTimezone='Asia/Damascus';try{
 const [rows]:any=await app.query("SELECT c.*,n.secret,l.name,l.coa_port,l.radius_services,mc.username api_username,mc.password_encrypted api_password_encrypted,ms.port api_port,ms.is_enabled api_service_enabled FROM nas_ovpn_connections c JOIN lord_nas l ON l.id=c.nas_id JOIN nas n ON n.id=l.radius_nas_id LEFT JOIN nas_management_credentials mc ON mc.lord_nas_id=l.id LEFT JOIN nas_management_services ms ON ms.lord_nas_id=l.id AND ms.service_type='api' WHERE c.nas_id=? AND l.archived_at IS NULL FOR UPDATE",[nasId]);row=rows[0];if(!row)fail('NAS_CONNECTION_NOT_READY');const [timezoneRows]:any=await app.query('SELECT timezone FROM network_settings WHERE id=1');networkTimezone=String(timezoneRows[0]?.timezone||'Asia/Damascus');if(!row.api_username||!row.api_password_encrypted)fail('NAS_API_NOT_CONFIGURED');if(!row.api_port){const apiPort=8728,[service]:any=await app.query("SELECT id FROM nas_management_services WHERE lord_nas_id=? AND service_type='api' ORDER BY id LIMIT 1",[nasId]);if(service[0])await app.query('UPDATE nas_management_services SET port=?,is_enabled=1 WHERE id=?',[apiPort,service[0].id]);else await app.query("INSERT INTO nas_management_services (lord_nas_id,service_type,name,host,port,protocol,is_enabled,description) VALUES (?,'api','MikroTik API',NULL,?,'tcp',1,'Lord_Radius managed RouterOS API service')",[nasId,apiPort]);row.api_port=apiPort;}else if(Number(row.api_service_enabled)!==1)await app.query("UPDATE nas_management_services SET is_enabled=1 WHERE lord_nas_id=? AND service_type='api'",[nasId]);c=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;
 const [centralTunnels]:any=await central.query('SELECT t.*,g.settings_json FROM nas_tunnels t JOIN ovpn_gateways g ON g.id=t.ovpn_gateway_id WHERE t.id=? AND t.environment_id=? AND t.tenant_nas_id=?',[row.central_tunnel_id,scope.environment_id,nasId]);const centralTunnel=centralTunnels[0];if(!centralTunnel)fail('NAS_CENTRAL_TUNNEL_NOT_FOUND');const centralGateway=typeof centralTunnel.settings_json==='string'?JSON.parse(centralTunnel.settings_json):centralTunnel.settings_json;if(Number(centralTunnel.ovpn_gateway_id)!==Number(c.gatewayId)||centralGateway.ovpn_host!==row.server_host||Number(centralGateway.ovpn_port)!==Number(row.server_port)||centralGateway.server_tunnel_address!==c.serverAddress||centralTunnel.tunnel_address!==row.tunnel_address||centralTunnel.tunnel_username!==row.tunnel_username)fail('NAS_CENTRAL_TUNNEL_MISMATCH');row.tunnel_address=centralTunnel.tunnel_address;row.tunnel_username=centralTunnel.tunnel_username;row.tunnel_password_encrypted=centralTunnel.tunnel_password_encrypted;row.server_host=centralGateway.ovpn_host;row.server_port=Number(centralGateway.ovpn_port);row.api_tunnel_source_address=String(c.serverAddress||'');row.api_direct_source_address='';
 await app.commit();
 }catch(error){await app.rollback();throw error;}
 assertNasResourceScope(c,scope,nasId);

 // A new tunnel cannot answer TCP before the script is applied. Ask the
 // kernel which source it would use without sending a datagram.
 const routeSocket=createSocket('udp4');
 try{
  row.api_direct_source_address=await new Promise<string>((resolve,reject)=>{
   routeSocket.once('error',reject);
   routeSocket.connect(Number(row.api_port),String(row.tunnel_address),()=>{
    const source=routeSocket.address().address;
    if(!isPrivateIpv4(source))return reject(new Error('NAS_API_ROUTE_UNAVAILABLE'));
    resolve(source);
   });
  });
 }finally{routeSocket.close();}
 const coaPort=Number(row.coa_port),apiPort=Number(row.api_port),apiGatewaySource=String(row.api_tunnel_source_address??''),apiDirectSource=String(row.api_direct_source_address??'');if(!Number.isInteger(coaPort)||coaPort<1||coaPort>65535||!Number.isInteger(apiPort)||apiPort<1||apiPort>65535)fail('NAS_COA_PORT_INVALID');if(!isIpv4(apiGatewaySource)||apiDirectSource&&!isPrivateIpv4(apiDirectSource))fail('NAS_OVPN_SERVER_ADDRESS_INVALID');const apiSources=Array.from(new Set([apiGatewaySource,...(apiDirectSource?[apiDirectSource]:[])])),apiAllowedAddresses=apiSources.map((address:string)=>address+'/32').join(',');const radiusServices=String(row.radius_services||'ppp').split(',').filter((service:string)=>service==='ppp'||service==='hotspot');if(!radiusServices.length)fail('NAS_SERVICES_INVALID');
 assertNasResourceScope(c,scope,nasId);
 const name=c.certificateName,nasComment='LORD_RADIUS',legacyScopeTag=nasResourceTag(Number(scope.environment_id),nasId),telemetryUrl=new URL(`/api/network/${encodeURIComponent(scope.slug)}/nas/${nasId}/telemetry`,env.FRONTEND_URL).toString(),telemetryName='rl_env_'+Number(scope.environment_id)+'_nas_'+nasId+'_metrics',apiGroup='full',apiUsername=String(row.api_username),apiPassword=decryptProvisioningSecret(row.api_password_encrypted);
 const tagClientCertificate=(id:string)=>[
  ':local rlCertTag '+ros(name+'-client'),
  ':local rlCertNameIds [/certificate find where name=$rlCertTag]',
  ':if ([:len $rlCertNameIds] > 1) do={ :error "Managed certificate name is ambiguous" }',
  ':if ([:len $rlCertNameIds] = 1) do={ :if ([:pick $rlCertNameIds 0] != '+id+') do={ :error "Managed certificate name belongs to another certificate" } }',
  '/certificate set '+id+' name=$rlCertTag',
 ];
 const telemetrySetup=['# Lord_Radius: adopt a legacy metrics job only when its exact telemetry endpoint matches',
 ':local legacyMetricIds [/system script find where name='+ros('rl_nas_'+nasId+'_metrics')+' and (comment="Lord_Rdius-Cloud" or comment="Lord_Radius")]',
 ':foreach oldId in=$legacyMetricIds do={ :local oldSource [:tostr [/system script get $oldId source]]; :if ([:typeof [:find $oldSource '+ros(telemetryUrl)+']] != "nil") do={ /system scheduler remove [find where name='+ros('rl_nas_'+nasId+'_metrics')+' and (comment="Lord_Rdius-Cloud" or comment="Lord_Radius")]; /system script remove $oldId } }',
 '# Lord_Radius: remove this environment metrics job; monitoring now uses API', '/system scheduler remove [find where name='+ros(telemetryName)+' and (comment=$rlLegacyScopeTag or comment=$rlScopeTag or comment="Lord_Radius" or comment="Lord_Rdius-Cloud")]', '/system script remove [find where name='+ros(telemetryName)+' and (comment=$rlLegacyScopeTag or comment=$rlScopeTag or comment="Lord_Radius" or comment="Lord_Rdius-Cloud")]'];
 if(!isIpv4(String(row.radius_server_address))||String(row.radius_server_address).startsWith('127.')||row.radius_server_address==='0.0.0.0')fail('NAS_RADIUS_ADDRESS_REQUIRED');
 const coaComment=ros(nasComment),coaFirewall='/ip firewall filter add chain=input action=accept protocol=udp src-address='+ros(row.radius_server_address+'/32')+' dst-port='+coaPort+' in-interface=$ovpnName comment='+coaComment+' place-before=0',apiFirewalls=apiSources.map((address:string)=>'/ip firewall filter add chain=input action=accept protocol=tcp src-address='+ros(address+'/32')+' dst-port='+apiPort+' in-interface=$ovpnName comment='+coaComment+' place-before=0');
 const coaUpdate=['/ip firewall filter remove [find where (comment=$rlScopeTag or comment="Lord_Radius" or comment="Lord_Rdius-Cloud") and in-interface=$ovpnName]','/ip firewall filter remove [find where comment=$rlLegacyScopeTag and in-interface=$ovpnName]',coaFirewall,...apiFirewalls];
 const apiSetup=['# Lord_Radius: bind the managed API account to RouterOS built-in full group','# Lord_Radius: create or update only the application-owned API user',':local apiUserIds [/user find where name='+ros(apiUsername)+']',':if ([:len $apiUserIds] > 1) do={ :error "Lord_Radius API user is ambiguous" }',':if ([:len $apiUserIds] = 0) do={ /user add name='+ros(apiUsername)+' group='+ros(apiGroup)+' password='+ros(apiPassword)+' comment=$rlScopeTag } else={ :local apiUserId [:pick $apiUserIds 0]; :local owner [/user get $apiUserId comment]; :if ($owner != $rlScopeTag && $owner != "Lord_Radius" && $owner != $rlLegacyScopeTag && $owner != "Lord_Rdius-Cloud" && $owner != "Lord_Radius") do={ :error "API username belongs to another account" }; /user set $apiUserId group='+ros(apiGroup)+' password='+ros(apiPassword)+' comment=$rlScopeTag }','# Lord_Radius: enable API service on the selected port',':local apiServiceIds [/ip service find where name="api"]',':if ([:len $apiServiceIds] != 1) do={ :error "RouterOS API service is missing or ambiguous" }',':local apiServiceId [:pick $apiServiceIds 0]','/ip service set $apiServiceId disabled=no port='+apiPort+' address='+ros(apiAllowedAddresses)];
 const radiusGatewayAddress=String(c.serverAddress);
 const managedRadiusAddresses=[...new Set([String(row.radius_server_address),radiusGatewayAddress])];
 const radiusAddressMatch=managedRadiusAddresses.map(address=>'address='+ros(address)).join(' or ');
 const radiusSetup=['# Lord_Radius: replace only the application managed RADIUS client','/radius remove [find where (comment=$rlLegacyScopeTag or ((comment="Lord_Rdius-Cloud" or comment="Lord_Radius" or comment=$rlScopeTag) and ('+radiusAddressMatch+') and src-address='+ros(row.tunnel_address)+'))]','/radius add service='+radiusServices.join(',')+' protocol=udp address='+ros(radiusGatewayAddress)+' src-address='+ros(row.tunnel_address)+' authentication-port=1812 accounting-port=1813'+' realm='+ros(radiusRealm)+' secret='+ros(row.secret)+' timeout=3s disabled=no comment=$rlScopeTag','# Lord_Radius: enable RADIUS incoming CoA','/radius incoming set accept=yes port='+coaPort,...(radiusServices.includes('ppp')?['# Lord_Radius: enable PPP RADIUS authentication and accounting','/ppp aaa set use-radius=yes accounting=yes interim-update=3m']:[]),...(radiusServices.includes('hotspot')?['# Lord_Radius: enable Hotspot RADIUS without changing login methods','/ip hotspot profile set [find] use-radius=yes radius-accounting=yes radius-interim-update=3m']:[])];
 const routeSetup=[
  '/ip route remove [find where (comment=$rlLegacyScopeTag or comment=$rlScopeTag or comment="Lord_Radius" or comment="Lord_Rdius-Cloud") and gateway=$ovpnName and dst-address="127.0.0.1/32"]',
  '# Lord_Radius: route the CHR RADIUS endpoint and the FreeRADIUS CoA peer through OVPN',
  ...managedRadiusAddresses.flatMap((address,index)=>{
   const routeIds='rlRadiusRouteIds'+index,routeId='rlRadiusRouteId'+index,destination=ros(address+'/32');
   return [
    ':local '+routeIds+' [/ip route find where (comment=$rlLegacyScopeTag or ((comment="Lord_Rdius-Cloud" or comment="Lord_Radius" or comment=$rlScopeTag) and gateway=$ovpnName)) and dst-address='+destination+']',
    ':if ([:len $'+routeIds+'] > 1) do={ :error "Lord_Radius route is ambiguous" }',
    ':if ([:len $'+routeIds+'] = 1) do={ :local '+routeId+' [:pick $'+routeIds+' 0]; /ip route set $'+routeId+' gateway=$ovpnName disabled=no comment=$rlScopeTag } else={ /ip route add dst-address='+destination+' gateway=$ovpnName comment=$rlScopeTag }',
   ];
  }),
 ];
 const apiRouteSetup=[...(apiDirectSource&&apiDirectSource!==apiGatewaySource&&!managedRadiusAddresses.includes(apiDirectSource)?['/ip route remove [find where comment=$rlScopeTag and gateway=$ovpnName and dst-address='+ros(apiDirectSource+'/32')+']']:[]),'/ip route remove [find where (comment=$rlApiRouteTag or ((comment="Lord_Rdius-Cloud | API Route" or comment="Lord_Radius_API") and gateway=$ovpnName))]',...(apiDirectSource&&apiDirectSource!==apiGatewaySource&&!managedRadiusAddresses.includes(apiDirectSource)?['# Lord_Radius: direct-path replies use the detected private application source through OVPN','/ip route add dst-address='+ros(apiDirectSource+'/32')+' gateway=$ovpnName comment=$rlScopeTag']:[])];
 const ownershipPreflight=[
 ':local rlExistingApi [/user find where name='+ros(apiUsername)+']',
 ':if ([:len $rlExistingApi] > 1) do={ :error "API username is ambiguous" }',
 ':if ([:len $rlExistingApi] = 1) do={ :local owner [/user get [:pick $rlExistingApi 0] comment]; :if ($owner != $rlScopeTag && $owner != "Lord_Radius" && $owner != $rlLegacyScopeTag && $owner != "Lord_Rdius-Cloud") do={ :error "API username belongs to another account" } }',
 ':local rlExistingInterface [/interface ovpn-client find where name=$ovpnName]',
 ':if ([:len $rlExistingInterface] > 1) do={ :error "OpenVPN interface is ambiguous" }',
 ':if ([:len $rlExistingInterface] = 1) do={ :local rlInterfaceId [:pick $rlExistingInterface 0]; :if ([/interface ovpn-client get $rlInterfaceId user] != '+ros(row.tunnel_username)+') do={ :error "OpenVPN interface belongs to another account" } }',
 ];
 const lines=[
  ':local rlStage "ownership checks"',
  ':do {',
  ':local rlScopeTag '+ros(nasComment),
  ':local rlLegacyScopeTag '+ros(legacyScopeTag),
  ':local rlApiRouteTag '+ros(legacyScopeTag+' | API-Route'),
  '# Lord Radius: NAS OpenVPN client and RADIUS | Realm '+radiusRealm+' | UDP/1812 + UDP/1813',
  '# Keep this file private; it contains device credentials.',
  ':local ovpnName '+ros(radiusRealm+'-N'+nasId),
  ...ownershipPreflight,
  ':set rlStage "device clock"',
  '/system clock set time-zone-name='+ros(networkTimezone)+' time-zone-autodetect=no',
  ':set rlStage "OVPN interface discovery"',
  ':local rlOvpnCipher "aes256-cbc"',
  ':if ([:pick [/system resource get version] 0 2] = "6.") do={ :set rlOvpnCipher "aes256" }',
  ':local rlOvpnIds [/interface ovpn-client find where user='+ros(row.tunnel_username)+' and (name=$ovpnName or name='+ros(name)+' or comment=$rlScopeTag or comment=$rlLegacyScopeTag or comment="Lord_Radius" or comment="Lord_Rdius-Cloud" or comment='+ros('Lord_Rdius-Cloud | network_N'+nasId)+' or comment='+ros('network_N'+nasId)+')]',
  ':if ([:len $rlOvpnIds] > 1) do={ :error "Lord Radius: more than one managed OVPN client" }',
  ':set rlStage "certificate import"',
  ':local rlCertIds [/certificate find where common-name='+ros(name)+' and private-key=yes]',
  ':if ([:len $rlCertIds] = 0 or [:len [/certificate find where fingerprint='+ros(c.caFingerprint)+']] = 0) do={',
 ];
 for(const [suffix,value] of [['ca',c.caCertificate],['client',c.clientCertificate],['key',decryptProvisioningSecret(row.client_private_key_encrypted)]]){const file=name+'_'+suffix;lines.push('# Lord_Radius: import managed OpenVPN certificate material','/file print file='+ros(file),':delay 1s','/file set [find where name='+ros(file+'.txt')+'] contents='+ros(value),'/certificate import file-name='+ros(file+'.txt')+' passphrase='+ros(suffix==='key'?decryptProvisioningSecret(c.keyPassphraseEncrypted):''),'/file remove [find where name='+ros(file+'.txt')+']');}
 lines.push(
  '}',
  ':set rlStage "certificate and private key verification"',
  ':local rlCaIds [/certificate find where fingerprint='+ros(c.caFingerprint)+']',
  ':if ([:len $rlCaIds] != 1) do={ :error "Lord Radius: OVPN CA certificate missing or ambiguous" }',
  '/certificate set [:pick $rlCaIds 0] trusted=yes',
  ':set rlCertIds [/certificate find where common-name='+ros(name)+' and private-key=yes]',
  ':if ([:len $rlCertIds] != 1) do={ :error "Lord Radius: OVPN client certificate or private key missing or ambiguous" }',
  ':local rlClientCert [:pick $rlCertIds 0]',
  ...tagClientCertificate('$rlClientCert'),
  ':set rlClientCert [/certificate get $rlClientCert name]',
 );
 const ovpnOptions=' name=$ovpnName connect-to='+ros(row.server_host)+' port='+Number(row.server_port)+' mode=ip protocol=tcp user='+ros(row.tunnel_username)+' password='+ros(decryptProvisioningSecret(row.tunnel_password_encrypted))+' profile=default certificate=$rlClientCert cipher=$rlOvpnCipher auth=sha1 verify-server-certificate=yes add-default-route=no use-peer-dns=no disabled=no comment=$rlScopeTag';
 lines.push(
  ':set rlStage "OVPN client setup"',
  ':if ([:len $rlOvpnIds] = 0) do={',
  '/interface ovpn-client add'+ovpnOptions,
  '} else={',
  '/interface ovpn-client set [:pick $rlOvpnIds 0]'+ovpnOptions,
  '}',
  ':set rlStage "return routes"', ...routeSetup,...apiRouteSetup,
  ':set rlStage "CoA setup"', ...coaUpdate,
  ':set rlStage "API access"', ...apiSetup,
  ':set rlStage "RADIUS and Realm"', ...radiusSetup,
  ':set rlStage "monitoring cleanup"', ...telemetrySetup,
  '} on-error={ :local msg ("LORD_RADIUS failed at " . $rlStage); :log error $msg; :error $msg }',
  ':put "Lord Radius: OpenVPN client and RADIUS configured."',
 );
 // One lexical scope is required when pasted into the RouterOS terminal.
 return '{\r\n'+lines.join('\r\n')+'\r\n}\r\n';
}
export async function activateNasRadiusForwarding(central:PoolConnection,app:mysql.Connection,scope:any,nasId:number,realm:string){
 const [rows]=await app.query<import('mysql2/promise').RowDataPacket[]>(
  'SELECT tunnel_address,radius_server_address,configuration_snapshot FROM nas_ovpn_connections WHERE nas_id=?',[nasId],
 );
 const row=rows[0];if(!row)return fail('NAS_CONNECTION_NOT_READY');
 const config=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;
 assertNasResourceScope(config,scope,nasId);
 if(!config.radiusConfigured)return fail('NAS_RADIUS_NOT_READY');
 await withGateway(central,Number(config.gatewayId),async api=>{
  await ensureNasRadiusNoNat(api,{networkName:realm,environmentId:Number(scope.environment_id),nasId,
   tunnelAddress:String(row.tunnel_address),radiusAddress:String(row.radius_server_address),gatewayAddress:String(config.serverAddress)});
 });
}

// Verify the RouterOS API over the NAS tunnel and refresh its resource snapshot.
// Tunnel presence alone is deliberately not treated as proof that API works.
async function readRadiusClientDiagnostics(api:RouterApi){
 const checkedAt=new Date().toISOString();
 let incoming:{accept:boolean;port:number;vrf:string|null}|null=null;
 try{
  const [row]=await api.command('/radius/incoming/print',{'.proplist':'accept,port,vrf'});
  if(row)incoming={accept:['yes','true'].includes(String(row.accept||'').toLowerCase()),port:Number(row.port)||1700,vrf:row.vrf||null};
 }catch{/* Older RouterOS releases or limited API policies may not expose this menu. */}
 let clients:any[]=[];
 try{clients=await api.command('/radius/print',{'.proplist':'.id,address,service,authentication-port,accounting-port,disabled,comment,realm'});}catch{return {status:'unavailable' as const,checkedAt,reason:'تعذر قراءة قائمة خوادم RADIUS عبر API.',incoming,clients:[]};}
 const readCount=(row:any,key:string):number|null=>{const value=Number(row?.[key]);return Number.isFinite(value)&&value>=0?value:null;};
 const results=[];
 const managed=clients.filter(client=>String(client.comment||'').toUpperCase()==='LORD_RADIUS');
 for(const client of managed){
  const id=String(client['.id']||'');
  let monitor:any=null,reason:string|undefined;
  if(!id)reason='معرّف خادم RADIUS غير متاح.';
  else if(['yes','true'].includes(String(client.disabled||'').toLowerCase()))reason='إعداد خادم RADIUS معطّل.';
  else try{
   const rows=await api.command('/radius/monitor',{numbers:id,once:''},[],5000);
   monitor=rows[0]||null;
   if(!monitor)reason='لم يُرجع RouterOS عدادات للمراقبة.';
  }catch(error){
   const message=String(error instanceof Error?error.message:error).toLowerCase();
   reason=/permission|not enough|not permitted|الصلاحيات/.test(message)?'صلاحية قراءة عدادات RADIUS غير متاحة لحساب API.':'أمر مراقبة RADIUS غير متاح في هذا الإصدار أو لم يُرجع بيانات.';
  }
  results.push({address:String(client.address||''),service:String(client.service||''),authenticationPort:Number(client['authentication-port'])||1812,accountingPort:Number(client['accounting-port'])||1813,comment:String(client.comment||''),realm:String(client.realm||'').trim().slice(0,128)||null,disabled:['yes','true'].includes(String(client.disabled||'').toLowerCase()),status:monitor?'ok' as const:'unavailable' as const,reason:reason||null,pending:readCount(monitor,'pending'),requests:readCount(monitor,'requests'),accepts:readCount(monitor,'accepts'),rejects:readCount(monitor,'rejects'),resends:readCount(monitor,'resends'),timeouts:readCount(monitor,'timeouts'),badReplies:readCount(monitor,'bad-replies'),lastRequestRtt:String(monitor?.['last-request-rtt']||'')||null});
 }
 return {status:results.some(item=>item.status==='ok')?'ok' as const:results.length?'unavailable' as const:'not_configured' as const,checkedAt,incoming,clients:results};
}
const deviceIdentities=new WeakMap<RouterApi,{name:string;expires:number}>();
async function readNasResources(api:RouterApi){
 const cached=deviceIdentities.get(api);
 if(!cached||cached.expires<Date.now()){
  let name='';
  try{
   const [identity]=await api.command('/system/identity/print',{'.proplist':'name'});
   name=String(identity?.name||'').slice(0,100);
  }catch{/* An account may only have access to resource data. */}
  deviceIdentities.set(api,{name,expires:Date.now()+60000});
 }
 const [resource]=await api.command('/system/resource/print',{'.proplist':'cpu-load,free-memory,total-memory,version,board-name,uptime'});
 if(!resource)fail('NAS_API_EMPTY_RESPONSE');
 let temperature:number|null=null;
 try{const health=await api.command('/system/health/print');const entry=health.find(item=>/temperature/i.test(item.name??''));const raw=entry?.value??health[0]?.temperature;const value=parseFloat(String(raw));if(Number.isFinite(value))temperature=value;}catch{/* Some RouterOS boards do not expose health data. */}
 const cpu=Number(resource['cpu-load']),freeMemory=Number(resource['free-memory']),totalMemory=Number(resource['total-memory']);
 if(!Number.isFinite(cpu)||!Number.isFinite(freeMemory)||!Number.isFinite(totalMemory)||totalMemory<=0||freeMemory<0||freeMemory>totalMemory)fail('NAS_API_INVALID_RESPONSE');
 return {identity:deviceIdentities.get(api)?.name,receivedAt:new Date().toISOString(),cpu,freeMemory,totalMemory,temperature,version:String(resource.version||'').slice(0,40),board:String(resource['board-name']||'').slice(0,100),uptime:String(resource.uptime||'').slice(0,40)};
}
async function readNasApiSample(api:RouterApi){
 const resources=await readNasResources(api);
 return {...resources,radiusClients:await readRadiusClientDiagnostics(api)};
}

async function syncNasTimezone(api:RouterApi,timezone:string){
 const configured=String(timezone||'Asia/Damascus').trim();
 try{new Intl.DateTimeFormat('en',{timeZone:configured}).format();}catch{return {status:'invalid' as const,configured,routerTimezone:null as string|null,autoDetect:null as string|null};}
 let routerTimezone:string|null=null,autoDetect:string|null=null;
 try{
  const [before]=await api.command('/system/clock/print',{'.proplist':'time-zone-name,time-zone-autodetect'});
  routerTimezone=before?.['time-zone-name']?String(before['time-zone-name']):null;
  autoDetect=before?.['time-zone-autodetect']?String(before['time-zone-autodetect']):null;
  if(routerTimezone!==configured||!['no','false'].includes(String(autoDetect||'').toLowerCase())){
   await api.command('/system/clock/set',{'time-zone-name':configured,'time-zone-autodetect':'no'});
   const [after]=await api.command('/system/clock/print',{'.proplist':'time-zone-name,time-zone-autodetect'});
   routerTimezone=after?.['time-zone-name']?String(after['time-zone-name']):null;
   autoDetect=after?.['time-zone-autodetect']?String(after['time-zone-autodetect']):null;
  }
  const synced=routerTimezone===configured&&['no','false'].includes(String(autoDetect||'').toLowerCase());
  return {status:synced?'synced' as const:'mismatch' as const,configured,routerTimezone,autoDetect};
 }catch{
  return {status:'failed' as const,configured,routerTimezone,autoDetect};
 }
}
async function addRadiusServerPing(api:RouterApi,sample:any,address:string|null|undefined){
 const target=address&&isIpv4(String(address))?String(address):null;
 const ping=await readPppoeClientPing(api,target);
 return {...sample,radiusPing:{...ping,targetAddress:target,checkedAt:new Date().toISOString()}};
}
async function recordNasActivity(app:mysql.Connection,nasId:number,action:string,before:any,after:any,result='success',failureCode:string|null=null){
 try{
  await app.query("INSERT INTO activity_log(actor_manager_id,actor_snapshot,actor_kind,action_code,target_type,target_id,before_data,after_data,result,failure_code,request_id) VALUES(NULL,?,'system',?,'nas',?,?,?,?,?,UUID())",[JSON.stringify({full_name:'النظام'}),action,nasId,before===null?null:JSON.stringify(before),JSON.stringify(after),result,failureCode]);
 }catch(error){console.error('[nas-activity]',{action,nasId,code:(error as any)?.code||'NAS_ACTIVITY_WRITE_FAILED'});}
}
function radiusCounters(client:any){return {requests:client.requests,accepts:client.accepts,rejects:client.rejects,resends:client.resends,timeouts:client.timeouts,badReplies:client.badReplies,pending:client.pending,lastRequestRtt:client.lastRequestRtt};}
function radiusCounterReset(previous:any,current:any){return ['requests','accepts','rejects','resends','timeouts','badReplies'].some(key=>Number.isFinite(Number(previous?.[key]))&&Number.isFinite(Number(current?.[key]))&&Number(current[key])<Number(previous[key]));}
function radiusClientKey(client:any){return createHash('sha256').update([client.address,client.service,client.authenticationPort].join('|')).digest('hex').slice(0,24);}
async function saveNasApiSample(app:mysql.Connection,nasId:number,port:number,sample:any,transport:string,gatewayId?:number){
 const table=(await readNetworkOvpn(app))?.connectionMode==='direct'?'nas_direct_connections':'nas_ovpn_connections';
 const [current]:any=await app.query('SELECT configuration_snapshot FROM '+table+' WHERE nas_id=?',[nasId]);
 const config=typeof current[0]?.configuration_snapshot==='string'?JSON.parse(current[0].configuration_snapshot):current[0]?.configuration_snapshot||{};
 if(!sample.radiusPing&&config.telemetryLatest?.radiusPing)sample.radiusPing=config.telemetryLatest.radiusPing;
 if(!sample.timezoneSync&&config.telemetryLatest?.timezoneSync)sample.timezoneSync=config.telemetryLatest.timezoneSync;
 const previousSample=config.telemetryLatest||{},previousClients=previousSample.radiusClients?.clients||[],radius=sample.radiusClients;
 if(radius&&Array.isArray(radius.clients)){
  const expectedRealm=sample.expectedRealm;
  radius.clients=radius.clients.filter((client:any)=>String(client.comment||'').toUpperCase()==='LORD_RADIUS');
  radius.status=radius.clients.some((client:any)=>client.status==='ok')?'ok':radius.clients.length||radius.reason?'unavailable':'not_configured';
  if(expectedRealm){
   const activeClients=radius.clients.filter((client:any)=>!client.disabled&&
    client.authenticationPort===1812&&client.accountingPort===1813&&matchesNasRadiusClient(client,config,false));
   const observed=[...new Set<string>(activeClients.map((client:any)=>client.realm).filter(Boolean))];
   const status=!activeClients.length?'unavailable':
    activeClients.every((client:any)=>client.realm===expectedRealm)?'match':
    observed.length?'mismatch':'missing';
   radius.realmCheck={expected:expectedRealm,observed,status};
  }

  const [nasRows]:any=await app.query('SELECT name FROM lord_nas WHERE id=?',[nasId]);const nasName=String(nasRows[0]?.name||'NAS #'+nasId);
  const oldByKey=new Map(previousClients.map((client:any)=>[radiusClientKey(client),client]));
  const stateMap=config.radiusDiagnosticStates&&typeof config.radiusDiagnosticStates==='object'?config.radiusDiagnosticStates:{};
  let observedRadiusState:'responding'|'timeout'|'bad_reply'|undefined;
  for(const client of radius.clients){
   const key=radiusClientKey(client),old:any=oldByKey.get(key),previousState=String(stateMap[key]||'');
   const details={resourceTag:nasResourceTag(Number(config.environmentId),nasId),nasName,radiusServer:client.address,service:client.service,authenticationPort:client.authenticationPort,counters:radiusCounters(client),disconnectIncoming:radius.incoming?{accept:radius.incoming.accept,port:radius.incoming.port,vrf:radius.incoming.vrf}:null};
   if(!old){
    const initialState=client.status==='ok'?'baseline':client.disabled?'disabled':'monitor_unavailable';stateMap[key]=initialState;
    await recordNasActivity(app,nasId,'nas.radius.diagnostics',null,{...details,responseState:initialState,observedAt:radius.checkedAt});
    continue;
   }
   if(client.disabled){stateMap[key]='disabled';continue;}
   if(client.status!=='ok'){
    if(previousState!=='monitor_unavailable')await recordNasActivity(app,nasId,'nas.radius.monitor_unavailable',{responseState:previousState||'unknown'}, {...details,responseState:'monitor_unavailable',reason:client.reason,observedAt:radius.checkedAt},'failed','RADIUS_MONITOR_UNAVAILABLE');
    stateMap[key]='monitor_unavailable';continue;
   }
   if(old.status==='ok'&&radiusCounterReset(radiusCounters(old),radiusCounters(client))){
    await recordNasActivity(app,nasId,'nas.radius.counters_reset',{counters:radiusCounters(old)}, {...details,responseState:'counter_reset',observedAt:radius.checkedAt});
    stateMap[key]='baseline';continue;
   }
   const increased=(name:string)=>client[name]!=null&&old[name]!=null&&Number.isFinite(Number(client[name]))&&Number.isFinite(Number(old[name]))&&Number(client[name])>Number(old[name]);
   const ownRadius=matchesNasRadiusClient(client,config,config.connectionMode==='direct');

   if(increased('badReplies')){
    if(ownRadius)observedRadiusState='bad_reply';
    if(previousState!=='bad_reply')await recordNasActivity(app,nasId,'nas.radius.bad_reply',{counters:radiusCounters(old)}, {...details,responseState:'bad_reply',observedAt:radius.checkedAt},'failed','RADIUS_BAD_REPLY');
    stateMap[key]='bad_reply';continue;
   }
   if(increased('timeouts')){
    if(ownRadius&&observedRadiusState!=='bad_reply')observedRadiusState='timeout';
    if(previousState!=='timeout')await recordNasActivity(app,nasId,'nas.radius.timeout',{counters:radiusCounters(old)}, {...details,responseState:'timeout',observedAt:radius.checkedAt},'failed','RADIUS_TIMEOUT');
    stateMap[key]='timeout';continue;
   }
   if(ownRadius&&old.status==='ok'&&increased('accepts'))config.radiusLastAcceptAt=sample.receivedAt;
   const receivedResponse=increased('requests')&&(increased('accepts')||increased('rejects'));
   if(receivedResponse&&ownRadius){config.radiusLastResponseAt=sample.receivedAt;if(!observedRadiusState)observedRadiusState='responding';}
   if(receivedResponse&&['timeout','bad_reply','monitor_unavailable'].includes(previousState)){
    await recordNasActivity(app,nasId,'nas.radius.response_restored',{responseState:previousState,counters:radiusCounters(old)}, {...details,responseState:'responding',observedAt:radius.checkedAt});
    stateMap[key]='responding';
   }else if(!previousState)stateMap[key]='baseline';
  }
  if(observedRadiusState)config.radiusResponseHealth={state:observedRadiusState,receivedAt:sample.receivedAt};
  const incoming=radius.incoming;
  if(incoming){
   const oldIncoming=config.radiusDiagnosticIncoming;
   if(oldIncoming&&Boolean(oldIncoming.accept)!==Boolean(incoming.accept)){
    await recordNasActivity(app,nasId,incoming.accept?'nas.radius.disconnect_enabled':'nas.radius.disconnect_disabled',
     {accept:Boolean(oldIncoming.accept),port:Number(oldIncoming.port)||null},
     {nasName,accept:incoming.accept,port:incoming.port,vrf:incoming.vrf,observedAt:radius.checkedAt});
   }
   config.radiusDiagnosticIncoming={accept:incoming.accept,port:incoming.port,vrf:incoming.vrf};
  }
  config.radiusDiagnosticStates=stateMap;
 }
 config.telemetrySamples=[...(Array.isArray(config.telemetrySamples)?config.telemetrySamples:[]),sample].slice(-36);config.telemetryLatest=sample;config.apiLastSuccessAt=sample.receivedAt;config.apiLastCheck={receivedAt:sample.receivedAt,ok:true,port,transport,...(sample.timezoneSync?{timezoneSync:sample.timezoneSync}:{}),...(gatewayId?{gatewayId}:{})};
 const keys=['telemetrySamples','telemetryLatest','apiLastSuccessAt','apiLastCheck','radiusLastAcceptAt','radiusLastResponseAt','radiusResponseHealth','radiusDiagnosticIncoming','radiusDiagnosticStates'].filter(key=>config[key]!==undefined);
 await app.query('UPDATE '+table+' SET configuration_snapshot=JSON_SET(configuration_snapshot,'+keys.map(()=>"?,CAST(? AS JSON)").join(',')+') WHERE nas_id=?',[...keys.flatMap(key=>['$.'+key,JSON.stringify(config[key])]),nasId]);
 if(sample.version)await app.query('UPDATE lord_nas SET routeros_version=? WHERE id=?',[sample.version,nasId]);
}
function routerOsTimeMs(raw:unknown):number|null{
 const value=String(raw??'').trim().toLowerCase();if(!value||value==='timeout'||value==='unreachable')return null;
 const clock=value.match(/^(\d+):(\d{2}):(\d{2})(?:\.(\d+))?$/);if(clock)return Number(clock[1])*3600000+Number(clock[2])*60000+Number(clock[3])*1000+Number('0.'+(clock[4]||'0'))*1000;
 let total=0,matched=false;for(const match of value.matchAll(/(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h)/g)){matched=true;const unit=match[2],factor=unit==='ns'?0.000001:unit==='us'||unit==='µs'?0.001:unit==='ms'?1:unit==='s'?1000:unit==='m'?60000:3600000;total+=Number(match[1])*factor;}
 if(matched)return Number.isFinite(total)?total:null;const number=Number(value);return Number.isFinite(number)&&number>=0?number:null;
}
async function readPppoeClientPing(api:RouterApi,address:string|null|undefined){
 const target=address&&isIpv4(String(address))?String(address):null;
 if(!target)return {status:'unavailable' as const,averageMs:null as number|null,packetLoss:null as number|null,reason:'address_missing' as const};
 try{
  const attrs={address:target,count:'3',interval:'300ms'};
  // Native RouterOS API exposes the CLI ping command as /ping (not /tool/ping).
  const rows:any[]=await api.command('/ping',attrs,[],9000);
  const summary=rows.find(row=>row['avg-rtt']!==undefined||row['packet-loss']!==undefined||row.received!==undefined)||{};
  const samples=rows.map(row=>routerOsTimeMs(row.time)).filter((value):value is number=>value!==null);
  const averageMs=routerOsTimeMs(summary['avg-rtt'])??(samples.length?samples.reduce((sum,value)=>sum+value,0)/samples.length:null);
  const receivedRaw=Number(summary.received),received=Number.isFinite(receivedRaw)?receivedRaw:samples.length||(averageMs!==null?1:0);
  const sentRaw=Number(summary.sent),sent=Number.isFinite(sentRaw)&&sentRaw>0?sentRaw:(samples.length?3:3);
  const lossRaw=summary['packet-loss']===undefined?null:Number.parseFloat(String(summary['packet-loss']));
  const packetLoss=lossRaw!==null&&Number.isFinite(lossRaw)?Math.max(0,Math.min(100,lossRaw)):Math.max(0,Math.min(100,((sent-received)/sent)*100));
  return {status:received>0&&averageMs!==null?'ok' as const:'timeout' as const,averageMs,packetLoss};
 }catch(error){
  const message=String(error instanceof Error?error.message:error).toLowerCase();
  const reason=/permission|not enough|not allowed|denied|policy|الصلاحيات اللازمة|لا يملك الصلاحيات/.test(message)?'permission' as const:/not available|unknown command|no such command|invalid command|غير متاح|غير معروف|لا يوجد أمر/.test(message)?'unsupported' as const:'command_failed' as const;
  return {status:'unavailable' as const,averageMs:null as number|null,packetLoss:null as number|null,reason};
 }
}
async function addPppoePing(api:RouterApi,traffic:any){
 const ping=traffic.connected?await readPppoeClientPing(api,traffic.framedIp):{status:'offline' as const,averageMs:null as number|null,packetLoss:100 as number};
 return {...traffic,ping};
}
async function readPppoeAppliedQueues(api:RouterApi,username:string){
 const rows=await api.command('/ppp/active/print',{'.proplist':'name,service,address'},['?name='+username]);
 const sessions=rows.filter(row=>row.name===username&&row.service==='pppoe');
 const queues=[];
 const properties={'.proplist':'.id,name,dynamic,target,max-limit,burst-limit,burst-threshold,burst-time,priority,limit-at'};
 const interfaceName='<pppoe-'+username+'>';
 const interfaceQueues=sessions.length===1
  ?await api.command('/queue/simple/print',properties,['?target='+interfaceName])
  :[];
 for(const session of sessions){
  const target=String(session.address??'');
  const matches=target?await api.command('/queue/simple/print',properties,['?target='+target+'/32']):[];
  const dynamic=[...matches,...interfaceQueues].filter(row=>String(row.dynamic)==='true'&&
   ((target&&row.target===target+'/32')||(row.name===interfaceName&&row.target===interfaceName)));
  const queue=dynamic.length===1?dynamic[0]:null;
  queues.push({address:target,maxLimit:queue?.['max-limit']??null,burstLimit:queue?.['burst-limit']??null,
   burstThreshold:queue?.['burst-threshold']??null,burstTime:queue?.['burst-time']??null,
   priority:queue?.priority??null,limitAt:queue?.['limit-at']??null});
 }
 return {queues};
}
async function readPppoeLiveTraffic(api:RouterApi,username:string,includePing:boolean){
 // Ask RouterOS for its version for diagnostics only. Capability checks below determine
 // the actual data path, so no release number is treated as a compatibility boundary.
 let routerosVersion='غير معروف';
 if(includePing)try{const [resource]=await api.command('/system/resource/print',{'.proplist':'version'});if(resource?.version)routerosVersion=String(resource.version).slice(0,80);}catch{/* Metadata permission is optional. */}
 const base='.id,name,service,bytes,uptime,address,caller-id';
 const attempts=[
  {source:'routeros_api_ppp_stats',attrs:{'.proplist':base,stats:''}},
  {source:'routeros_api_ppp_bytes',attrs:{'.proplist':base}}
 ] as const;
 let sessions:any[]=[];
 let lastError:unknown;
 for(const attempt of attempts){
  try{
   const rows=await api.command('/ppp/active/print',attempt.attrs,['?name='+username]);
   sessions=rows.filter(row=>row.name===username&&String(row.service||'').toLowerCase()==='pppoe');
   if(!sessions.length)return {connected:false,uploadBytes:'0',downloadBytes:'0',sessionCount:0,sessionSeconds:0,routerosVersion,counterSource:attempt.source};
   if(sessions.some(row=>/^\d+\/\d+$/.test(String(row.bytes||'')))){
    const traffic=buildPppoeTraffic(sessions,routerosVersion,attempt.source);
    return includePing?addPppoePing(api,traffic):traffic;
   }
  }catch(error){lastError=error;}
 }
 // Compatibility path: obtain the live PPPoE interface and its byte counters using
 // RouterOS API resources. This works even when /ppp/active does not expose "stats".
 try{
  let userInterfaces:any[]=[];
  try{
   const interfaces=await api.command('/interface/pppoe-server/print',{'.proplist':'.id,name,user,remote-address'});
   userInterfaces=interfaces.filter(row=>row['.id']&&(
    String(row.user||'')===username||
    String(row.name||'')===username||
    String(row.name||'')==='pppoe-'+username||
    String(row.name||'')==='<pppoe-'+username+'>'
   ));
  }catch(error){lastError=error;}
  // Older RouterOS builds may expose the dynamic PPPoE interface only in the
  // generic interface menu. Match its runtime name when the dedicated menu is absent.
  if(!userInterfaces.length){
   try{
    const interfaces=await api.command('/interface/print',{'.proplist':'.id,name,type'});
    userInterfaces=interfaces.filter(row=>row['.id']&&
     (String(row.type||'').toLowerCase().includes('pppoe')||/^<?pppoe-/i.test(String(row.name||'')))&&
     (String(row.name||'')===username||
      String(row.name||'')==='pppoe-'+username||
      String(row.name||'')==='<pppoe-'+username+'>')
    );
   }catch(error){lastError=error;}
  }
  const matched=userInterfaces.filter(iface=>sessions.some(session=>
   session['caller-id']&&String(iface['remote-address']||'').toLowerCase()===String(session['caller-id']).toLowerCase()
   ||String(iface.name||'')===username
   ||String(iface.name||'')==='pppoe-'+username
   ||String(iface.name||'')==='<pppoe-'+username+'>'
  ));
  const selected=matched.length?matched:(sessions.length===1&&userInterfaces.length===1?userInterfaces:[]);
  if(!selected.length)throw new Error('NAS_PPP_ACTIVE_COUNTERS_UNAVAILABLE');
  let upload=0n,download=0n,hasCounters=false;
  const asCounter=(value:unknown):bigint|undefined=>{
   const normalized=String(value??'').replace(/[,\s]/g,'');
   return /^\d+$/.test(normalized)?BigInt(normalized):undefined;
  };
  for(const iface of selected){
   let tx:bigint|undefined,rx:bigint|undefined;
   const modes:Array<{attrs:Record<string,string>}>=[
    {attrs:{'.proplist':'.id,name,bytes'}},
    {attrs:{'.proplist':'.id,name,tx-byte,rx-byte,bytes','stats-detail':''}},
    {attrs:{'.proplist':'.id,name,tx-byte,rx-byte,bytes',stats:''}}
   ];
   for(const mode of modes){
    try{
     const rows=await api.command('/interface/print',mode.attrs,['?.id='+iface['.id']]);
     const row=rows[0];if(!row)continue;
     tx=asCounter(row['tx-byte']);rx=asCounter(row['rx-byte']);
     if(tx===undefined||rx===undefined){
      const pair=String(row.bytes||'').split('/');
      if(pair.length===2){tx=asCounter(pair[0]);rx=asCounter(pair[1]);}
     }
     if(tx!==undefined&&rx!==undefined)break;
    }catch(error){lastError=error;}
   }
   if(tx===undefined||rx===undefined)continue;
   // tx from the router is subscriber download; rx is subscriber upload.
   download+=tx;upload+=rx;hasCounters=true;
  }
  if(!hasCounters)throw new Error('NAS_PPP_ACTIVE_COUNTERS_UNAVAILABLE');
  const traffic=buildPppoeTraffic(sessions,routerosVersion,'routeros_api_pppoe_interface',upload,download);
  return includePing?addPppoePing(api,traffic):traffic;
 }catch(error){if(error instanceof Error)throw error;throw new Error('NAS_PPP_ACTIVE_COUNTERS_UNAVAILABLE');}
}
function buildPppoeTraffic(sessions:any[],routerosVersion:string,counterSource:string,uploadValue?:bigint,downloadValue?:bigint){
 let upload=uploadValue??0n,download=downloadValue??0n;
 if(uploadValue===undefined||downloadValue===undefined){
  for(const session of sessions){const pair=String(session.bytes||'').split('/');if(pair.length===2&&pair.every(value=>/^\d+$/.test(value))){download+=BigInt(pair[0]);upload+=BigInt(pair[1]);}}
 }
 if(!sessions.length||uploadValue===undefined&&downloadValue===undefined&&sessions.every(session=>!/^\d+\/\d+$/.test(String(session.bytes||''))))throw new Error('NAS_PPP_ACTIVE_COUNTERS_UNAVAILABLE');
 const uptime=String(sessions[0].uptime||''),clock=uptime.match(/(?:^|d)(\d{1,3}):(\d{2}):(\d{2})$/),units=Array.from(uptime.matchAll(/(\d+)(w|d|h|m|s)/g));let sessionSeconds=clock?Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]):0;for(const match of units){const factor=match[2]==='w'?604800:match[2]==='d'?86400:match[2]==='h'?3600:match[2]==='m'?60:1;sessionSeconds+=Number(match[1])*factor;}
 return {connected:true,sampledAt:Date.now(),activeSessionId:sessions.map(session=>String(session['.id']??'')).filter(Boolean).sort().join(','),uploadBytes:upload.toString(),downloadBytes:download.toString(),sessionCount:sessions.length,sessionSeconds,uptime:uptime||null,framedIp:sessions[0].address||null,callingStation:sessions[0]['caller-id']||null,routerosVersion,counterSource};
}
type NasSessionAction={username:string;service:'ppp'|'hotspot';onLocated?:()=>void};

async function removeActiveNasSessions(api:RouterApi,action:NasSessionAction){
 const ppp=action.service==='ppp',path=ppp?'/ppp/active':'/ip/hotspot/active',key=ppp?'name':'user';
 const readMatches=async()=>{
  const active=await api.command(path+'/print',{'.proplist':ppp?'.id,name,service,session-id':'.id,user'});
  return active.filter((session:any)=>String(session[key]||'')===action.username&&(!ppp||String(session.service||'').toLowerCase()==='pppoe'));
 };
 const sessions=await readMatches();
 if(!sessions.length)return {attempted:0,acknowledged:0,remaining:0};
 // Discovery and removal share this authenticated connection and session snapshot.
 action.onLocated?.();
 let removalFailure:unknown;
 for(const session of sessions){
  const id=String(session['.id']||'');
  if(!id)throw new Error('NAS_ACTIVE_SESSION_ID_MISSING');
  try{await api.command(path+'/remove',{'.id':id});}catch(error){removalFailure??=error;}
 }
 // Verify by stable RouterOS session IDs. A fast client reconnect can create a
 // new ID, which must not hide that the original active session was removed.
 const sessionKey=(session:Record<string,string>)=>String(session['.id']||'')+'|'+String(session['session-id']||'');
 let remaining=await readMatches();
 // RouterOS can finish removing a session shortly after acknowledging the command.
 for(let retry=0;retry<3&&sessions.some(session=>remaining.some(row=>sessionKey(row)===sessionKey(session)));retry++){
  await new Promise(resolve=>setTimeout(resolve,150));remaining=await readMatches();
 }
 const remainingIds=new Set(remaining.map(sessionKey));
 const acknowledged=sessions.filter(session=>!remainingIds.has(sessionKey(session))).length;
 if(removalFailure&&acknowledged===0)throw removalFailure;
 return {attempted:sessions.length,acknowledged,remaining:remaining.length};
}
// Each entry is environment:NAS:CHR:RouterOS API port.
export function routedOvpnApiTargets(){
 const setting=process.env.NAS_OVPN_ROUTED_API?.trim();
 if(!setting)return [];
 const entries=setting.split(',');
 if(entries.length>20)fail('NAS_API_ROUTED_TARGETS_INVALID');
 const targets=new Map<string,{environmentId:number;nasId:number;gatewayId:number;port:number}>();
 for(const entry of entries){
  const parts=entry.trim().split(':');
  if(parts.length!==4||parts.some(part=>!/^[1-9][0-9]*$/.test(part)))fail('NAS_API_ROUTED_TARGETS_INVALID');
  const [environmentId,nasId,gatewayId,port]=parts.map(Number);
  if(![environmentId,nasId,gatewayId,port].every(Number.isSafeInteger)||port>65535)fail('NAS_API_ROUTED_TARGETS_INVALID');
  const key=environmentId+':'+nasId;
  if(targets.has(key))fail('NAS_API_ROUTED_TARGETS_INVALID');
  targets.set(key,{environmentId,nasId,gatewayId,port});
 }
 return [...targets.values()];
}

const routedOvpnSessions=new Map<string,{api:RouterApi;identity:string;elapsedMs:number}>();

export function routedOvpnSessionKey(scope:any,nasId:number,gatewayId:number){
 return [scope.tenant_id,scope.environment_id,scope.subscription_id,nasId,gatewayId].join(':');
}

export function reconcileRoutedOvpnSessions(activeKeys:ReadonlySet<string>){
 for(const key of routedOvpnSessions.keys()){
  if(!activeKeys.has(key))closeRoutedOvpnSession(key);
 }
}

function closeRoutedOvpnSession(key:string){
 routedOvpnSessions.get(key)?.api.close();
 routedOvpnSessions.delete(key);
}

async function checkRoutedOvpnApi(central:PoolConnection,app:mysql.Connection,scope:any,nasId:number,tunnel:any,row:any,port:number,monitorUsername:string|undefined,liveRead:boolean|'resources'|'diagnose',queueRead:boolean,includeMonitorPing:boolean,maintainRoutedSession:boolean,sessionAction?:NasSessionAction,expectedRealm?:string){
 const gatewayId=Number(tunnel.ovpn_gateway_id),key=routedOvpnSessionKey(scope,nasId,gatewayId);
 const host=String(tunnel.tunnel_address);
 if(!isPrivateIpv4(host))fail('NAS_API_ROUTED_PRIVATE_ADDRESS_REQUIRED');
 const identity=createHash('sha256').update(JSON.stringify([tunnel.id,tunnel.tunnel_username,host,port,row.username,row.password_encrypted])).digest('hex');
 let session=routedOvpnSessions.get(key);
 if(liveRead==='diagnose'||maintainRoutedSession||session?.identity!==identity||!session?.api.isOpen){
  const connected=await withGateway(central,gatewayId,async gatewayApi=>{
   const active=await gatewayApi.command('/ppp/active/print',{'.proplist':'name,address,service'});
   const matching=active.filter(entry=>entry.address===host);
   return matching.length===1&&matching[0].name===tunnel.tunnel_username&&matching[0].service==='ovpn';
  });
  if(!connected){closeRoutedOvpnSession(key);fail('NAS_OVPN_TUNNEL_NOT_CONNECTED');}
 }
 if(liveRead==='diagnose'||session?.identity!==identity||!session?.api.isOpen){
  const startedAt=Date.now();
  const password=decryptProvisioningSecret(row.password_encrypted);
  const api=await RouterApi.connect({host,port,username:String(row.username),password,secure:false}).catch(error=>{
   if(error instanceof Error&&error.message.startsWith('فشل تسجيل الدخول'))fail('NAS_API_LOGIN_FAILED');
   const code=(error as NodeJS.ErrnoException).code;
   if(code==='ECONNREFUSED')return fail('NAS_API_TCP_REFUSED');
   if(code==='ETIMEDOUT')return fail('NAS_API_TCP_TIMEOUT');
   if(code==='ENETUNREACH'||code==='EHOSTUNREACH')return fail('NAS_API_ROUTE_UNAVAILABLE');
   return fail('NAS_API_ROUTED_TCP_FAILED');
  });
  closeRoutedOvpnSession(key);
  api.enableKeepAlive();
  session={api,identity,elapsedMs:Date.now()-startedAt};
  routedOvpnSessions.set(key,session);
 }
 const api=session.api;
 const connection={sourceAddress:api.localAddress,targetAddress:host,elapsedMs:session.elapsedMs,transport:'ovpn_routed' as const,gatewayId,login:'ok' as const};
 try{
  if(sessionAction)return {...await removeActiveNasSessions(api,sessionAction),apiPort:port,connection};
  if(maintainRoutedSession){
   await api.command('/system/resource/print',{'.proplist':'uptime'},[],3000);
   return {apiPort:port,checkedAt:new Date().toISOString(),connection};
  }
  if(monitorUsername){
   const traffic=await (queueRead?readPppoeAppliedQueues(api,monitorUsername):readPppoeLiveTraffic(api,monitorUsername,includeMonitorPing));
   return {apiPort:port,checkedAt:new Date().toISOString(),traffic,connection};
  }
  if(liveRead==='resources')return {metrics:await readNasResources(api),apiPort:port,connection,checkedAt:new Date().toISOString()};
  const sample=liveRead===true?await readNasApiSample(api):await addRadiusServerPing(api,await readNasApiSample(api),row.ping_radius_server_address);
  await saveNasApiSample(app,nasId,port,{...sample,expectedRealm},connection.transport,gatewayId);
  return {apiPort:port,checkedAt:sample.receivedAt,metrics:sample,connection};
 }catch(error){
  closeRoutedOvpnSession(key);
  throw error;
 }
}

export async function checkNetworkNasApi(central:PoolConnection,app:mysql.Connection,nasId:number,scope:any,monitorUsername?:string,sessionAction?:NasSessionAction,liveRead:boolean|'resources'|'diagnose'=false,queueRead=false,includeMonitorPing=true,maintainRoutedSession=false){
 const key='nas-api:'+createHash('sha256').update([scope.tenant_id,scope.environment_id,scope.subscription_id,nasId].join(':')).digest('hex').slice(0,48);
 const [rows]:any=await central.query('SELECT GET_LOCK(?,?) acquired',[key,sessionAction||liveRead==='diagnose'?5:liveRead==='resources'?1:0]);
 if(!rows[0]?.acquired)fail('NAS_API_BUSY');
 try{return await checkNetworkNasApiLocked(central,app,nasId,scope,monitorUsername,sessionAction,liveRead,queueRead,includeMonitorPing,maintainRoutedSession);}
 finally{await central.query('SELECT RELEASE_LOCK(?)',[key]);}
}
async function checkNetworkNasApiLocked(central:PoolConnection,app:mysql.Connection,nasId:number,scope:any,monitorUsername?:string,sessionAction?:NasSessionAction,liveRead:boolean|'resources'|'diagnose'=false,queueRead=false,includeMonitorPing=true,maintainRoutedSession=false){
 const snapshot=await readNetworkOvpn(app);assertNasResourceScope(snapshot,scope,nasId);
 if(maintainRoutedSession&&snapshot.connectionMode==='direct')fail('NAS_CENTRAL_TUNNEL_MISMATCH');
 if(snapshot.connectionMode==='direct')return checkDirectNasApi(central,app,nasId,scope,monitorUsername,sessionAction,liveRead,queueRead,includeMonitorPing);
 const [rows]:any=await app.query("SELECT c.*,l.name,l.is_enabled,COALESCE(NULLIF(ns.radius_server_address,''),NULLIF(c.radius_server_address,'')) AS ping_radius_server_address,ns.timezone network_timezone,mc.username,mc.password_encrypted,ms.port,ms.is_enabled api_enabled FROM nas_ovpn_connections c JOIN lord_nas l ON l.id=c.nas_id LEFT JOIN network_settings ns ON ns.id=1 JOIN nas_management_credentials mc ON mc.lord_nas_id=l.id JOIN nas_management_services ms ON ms.lord_nas_id=l.id AND ms.service_type='api' WHERE c.nas_id=? AND l.archived_at IS NULL ORDER BY ms.id LIMIT 1",[nasId]);
 const row=rows[0];
 if(!row||Number(row.is_enabled)!==1||Number(row.api_enabled)!==1){
  closeRoutedOvpnSession(routedOvpnSessionKey(scope,nasId,Number(snapshot.gatewayId)));
  fail(row?'NAS_API_DISABLED':'NAS_API_NOT_CONFIGURED');
 }
 const port=Number(row.port);if(!Number.isInteger(port)||port<1||port>65535)fail('NAS_API_PORT_INVALID');
 const c=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;
 if(Number(c.environmentId)!==Number(scope.environment_id)||Number(c.tenantId)!==Number(scope.tenant_id)||Number(c.subscriptionId)!==Number(scope.subscription_id))fail('NAS_SNAPSHOT_SCOPE');
 const [tunnels]:any=await central.query('SELECT t.*,g.settings_json FROM nas_tunnels t JOIN ovpn_gateways g ON g.id=t.ovpn_gateway_id WHERE t.id=? AND t.environment_id=? AND t.tenant_nas_id=?',[row.central_tunnel_id,scope.environment_id,nasId]);
 const tunnel=tunnels[0];if(!tunnel)fail('NAS_CENTRAL_TUNNEL_NOT_FOUND');
 const gatewaySettings=typeof tunnel.settings_json==='string'?JSON.parse(tunnel.settings_json):tunnel.settings_json;
 if(Number(tunnel.ovpn_gateway_id)!==Number(c.gatewayId)||gatewaySettings.server_tunnel_address!==c.serverAddress||tunnel.tunnel_address!==row.tunnel_address||tunnel.tunnel_username!==row.tunnel_username)fail('NAS_CENTRAL_TUNNEL_MISMATCH');
 if(!isIpv4(String(c.serverAddress||''))||!isIpv4(String(tunnel.tunnel_address||'')))fail('NAS_OVPN_SERVER_ADDRESS_INVALID');
 const routedTarget=routedOvpnApiTargets().find(target=>target.environmentId===Number(scope.environment_id)&&target.nasId===nasId);
 if(routedTarget&&routedTarget.gatewayId!==Number(tunnel.ovpn_gateway_id))fail('NAS_CENTRAL_TUNNEL_MISMATCH');
 const sharedRealm=await readSharedOvpnRealm(central,Number(scope.environment_id));
 const routedPort=sharedRealm?port:(routedTarget?.port??0);
 if(routedPort&&(sharedRealm||!sessionAction)){
  if(routedPort!==port)fail('NAS_API_ROUTED_PORT_MISMATCH');
  try{
   return await checkRoutedOvpnApi(central,app,scope,nasId,tunnel,row,port,monitorUsername,liveRead,queueRead,includeMonitorPing,maintainRoutedSession,sessionAction,sharedRealm);
  }catch(error){
   const code=error instanceof Error?error.message:'';
   if(!monitorUsername&&!sessionAction&&code!=='OVPN_GATEWAY_BUSY'&&(liveRead!=='resources'||c.apiLastCheck?.ok!==false)){
    const check={receivedAt:new Date().toISOString(),ok:false,port,transport:'ovpn_routed',code:/^NAS_[A-Z_]+$/.test(code)?code:'NAS_API_READ_FAILED'};
    await app.query("UPDATE nas_ovpn_connections SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.apiLastCheck',CAST(? AS JSON)) WHERE nas_id=? AND central_tunnel_id=?",[JSON.stringify(check),nasId,tunnel.id]);
   }
   throw error;
  }
 }
 if(maintainRoutedSession||liveRead==='resources')fail('NAS_CENTRAL_TUNNEL_MISMATCH');
 const resourceName=nasLicenseName(await nasLicensePrefix(central,Number(scope.environment_id)),nasId),relayMarkers=nasRelayTags(Number(scope.environment_id),nasId,resourceName),marker=relayMarkers[0];
 let managedSourceNat:Awaited<ReturnType<typeof ensureNasApiSourceNat>>|undefined;
 let tcp:{sourceAddress:string;targetAddress:string;elapsedMs:number}|undefined,api:RouterApi|undefined,relayTargetPort=0,stage='gateway_api_connect',relaySourceAddress='',relayGatewayAddress='',relayOvpnInterface='';
 let relayRuleCounters:Array<{kind:string;comment:string;packets:string;bytes:string;chain?:string;action?:string;protocol?:string;srcAddress?:string;dstAddress?:string;dstPort?:string;toAddresses?:string;toPorts?:string;outInterface?:string}>=[];
 try{
  stage='gateway_api_connect';
  const result=await withGateway(central,Number(tunnel.ovpn_gateway_id),async(gatewayApi,g)=>{
   stage='gateway_api_preflight';
   relayTargetPort=Number(g.api_port);
   const gatewayHost=await radiusIpv4(String(g.api_host));
   const gatewayReachability=await probeNasApiTcp(gatewayHost,Number(g.api_port));
   // The application host can sit behind NAT. Use the peer address RouterOS
   // actually sees for this API account rather than the OS-local socket address.
   stage='identify_gateway_api_peer';
   const apiSessions=await gatewayApi.command('/user/active/print',{'.proplist':'name,address,via'});
   const gatewayApiPeers=Array.from(new Set(apiSessions
    .filter(session=>session.name===String(g.api_username)&&['api','api-ssl'].includes(String(session.via||'')))
    .map(session=>String(session.address||'').split('/')[0])
    .filter(isIpv4)));
   if(gatewayApiPeers.length!==1)fail('OVPN_GATEWAY_API_PEER_AMBIGUOUS');
   const sourceAddress=gatewayApiPeers[0];relaySourceAddress=sourceAddress;relayGatewayAddress=gatewayReachability.targetAddress;
   const active=await gatewayApi.command('/ppp/active/print',{'.proplist':'name,address,service'});
   const natRules=await gatewayApi.command('/ip/firewall/nat/print',{'.proplist':'.id,protocol,dst-port,comment'});
   const services=await gatewayApi.command('/ip/service/print',{'.proplist':'name,port'});
   stage='verify_ovpn_tunnel';
   const addressSessions=active.filter((entry:any)=>entry.address===tunnel.tunnel_address);
   const connected=addressSessions.length===1&&addressSessions[0].name===tunnel.tunnel_username&&addressSessions[0].service==='ovpn';
   await app.query("UPDATE lord_nas l JOIN nas_ovpn_connections c ON c.nas_id=l.id SET l.activity_status=?,l.last_seen_at=IF(?,NOW(6),l.last_seen_at),c.configuration_snapshot=JSON_SET(c.configuration_snapshot,'$.linkLastCheck',CAST(? AS JSON)) WHERE l.id=?",[connected?'recent':'stale',connected,JSON.stringify({receivedAt:new Date().toISOString(),ok:true,connected,environmentId:Number(scope.environment_id),nasId,gatewayId:Number(tunnel.ovpn_gateway_id)}),nasId]);
   if(!addressSessions.length)fail('NAS_OVPN_TUNNEL_NOT_CONNECTED');
   if(!connected)fail('NAS_OVPN_ADDRESS_CONFLICT');
   stage='verify_nas_tunnel_owner';
   const secretRows=await gatewayApi.command('/ppp/secret/print',{'.proplist':'.id,name,comment,service,profile,remote-address'},['?name='+tunnel.tunnel_username]);
   const secret=secretRows[0];
   const mismatches=secretRows.length!==1?['secret_count']:[
    ...(!ownsOvpnComment(secret.comment,tunnel.tunnel_username,Number(scope.environment_id),nasId,tunnel.reservation_slot)?['comment']:[]),
    ...(secret.service!=='ovpn'?['service']:[]),...(secret.profile!==c.profile?['profile']:[]),
    ...(secret['remote-address']!==tunnel.tunnel_address?['remote_address']:[])
   ];
   if(mismatches.length){console.warn('[nas-tunnel-owner]',{environmentId:Number(scope.environment_id),nasId,mismatches});fail('NAS_CENTRAL_TUNNEL_MISMATCH');}
   const fullTag=ovpnTunnelComment(String(tunnel.tunnel_username),Number(scope.environment_id),nasId,tunnel.reservation_slot);
   if(secretRows[0].comment!==fullTag)await gatewayApi.command('/ppp/secret/set',{'.id':secretRows[0]['.id'],comment:fullTag});

   stage='identify_nas_ovpn_interface';
   const ovpnInterfaces=await gatewayApi.command('/interface/print',{'.proplist':'name,type'});
   const matchingOvpnInterfaces=ovpnInterfaces.filter((item:any)=>item.type==='ovpn-in'&&String(item.name||'')==='<ovpn-'+String(tunnel.tunnel_username)+'>');
   const nasOvpnInterface=matchingOvpnInterfaces.length===1?String(matchingOvpnInterfaces[0].name):'';relayOvpnInterface=nasOvpnInterface;
   const occupied=new Set<number>();
   const addPorts=(raw:string)=>{for(const piece of String(raw||'').split(',')){const range=piece.trim().split('-').map(Number);if(range.length===1&&Number.isInteger(range[0]))occupied.add(range[0]);else if(range.length===2&&range.every(Number.isInteger)&&range[1]-range[0]<2048)for(let p=range[0];p<=range[1];p++)occupied.add(p);}};
   for(const rule of natRules)if(String(rule.protocol||'')==='tcp')addPorts(rule['dst-port']);
   for(const service of services)addPorts(service.port);
   let relayPort=0;for(let attempt=0;attempt<100;attempt++){const candidate=randomInt(45000,60000);if(!occupied.has(candidate)){relayPort=candidate;break;}}
   if(!relayPort)fail('NAS_API_RELAY_PORT_UNAVAILABLE');relayTargetPort=relayPort;
   const cleanup=async()=>{
    for(const [path,suffix] of [['/ip/firewall/filter','-allow'],['/ip/firewall/nat','-dst'],['/ip/firewall/nat','-src']] as const){
     const kind=path.endsWith('/filter')?'filter':'nat';
     stage='cleanup_'+kind+'_print';
     // Read the menu without RouterOS query words; match our exact managed comment locally.
     // This avoids RouterOS/API-version-specific behavior for comment query filters.
     const found=await gatewayApi.command(path+'/print',{'.proplist':'.id,comment'});
     for(const item of found.filter(row=>relayMarkers.some(tag=>row.comment===tag+suffix)))if(item['.id']){
      stage='cleanup_'+kind+'_remove';
      await gatewayApi.command(path+'/remove',{'.id':item['.id']});
     }
    }
   };
   const readRelayCounters=async()=>{
    const counters:Array<{kind:string;comment:string;packets:string;bytes:string;chain?:string;action?:string;protocol?:string;srcAddress?:string;dstAddress?:string;dstPort?:string;toAddresses?:string;toPorts?:string;outInterface?:string}>=[];
    for(const [path,kind] of [['/ip/firewall/nat','nat'],['/ip/firewall/filter','filter']] as const){
     const properties=kind==='nat'?'.proplist=.id,comment,packets,bytes,chain,action,protocol,src-address,dst-address,dst-port,to-addresses,to-ports,out-interface':'.proplist=.id,comment,packets,bytes';
     const rows=await gatewayApi.command(path+'/print',{'.proplist':properties.replace('.proplist=','')});
     for(const row of rows)if(typeof row.comment==='string'&&(relayMarkers.some(tag=>row.comment.startsWith(tag))||row.comment===managedSourceNat?.marker)){
      const value=(key:string)=>row[key]===undefined||row[key]===null||row[key]===''?undefined:String(row[key]);
      counters.push({kind,comment:row.comment,packets:String(row.packets??'0'),bytes:String(row.bytes??'0'),...(kind==='nat'?{chain:value('chain'),action:value('action'),protocol:value('protocol'),srcAddress:value('src-address'),dstAddress:value('dst-address'),dstPort:value('dst-port'),toAddresses:value('to-addresses'),toPorts:value('to-ports'),outInterface:value('out-interface')}:{})});
     }
    }
    return counters;
   };
   stage='prepare_relay_rules';
   await cleanup();
   stage='reconcile_nas_api_source_nat';
   const sourceNatInput={resourceName,environmentId:Number(scope.environment_id),nasId,sourceAddress,tunnelAddress:String(tunnel.tunnel_address),gatewayTunnelAddress:String(c.serverAddress),apiPort:port};
   managedSourceNat=await ensureNasApiSourceNat(gatewayApi,sourceNatInput);
   // RouterOS API place-before expects an internal item ID (for example *1), not
   // the CLI list position "0". Read IDs after cleanup so retries never refer to
   // one of the temporary rules that cleanup just removed.
   stage='read_nat_rule_order';
   const natOrder=await gatewayApi.command('/ip/firewall/nat/print',{'.proplist':'.id'});
   stage='read_filter_rule_order';
   const filterOrder=await gatewayApi.command('/ip/firewall/filter/print',{'.proplist':'.id'});
   const natPlaceBefore=natOrder[0]?.['.id'],filterPlaceBefore=filterOrder[0]?.['.id'];
   let relayRulesStarted=false;
   let relayFailureStage='';
   let relayOperationSucceeded=false;
   try{
    relayRulesStarted=true;
    stage='install_dstnat_rule';
    await gatewayApi.command('/ip/firewall/nat/add',{chain:'dstnat',protocol:'tcp','src-address':sourceAddress,'dst-address':gatewayReachability.targetAddress,'dst-port':String(relayPort),action:'dst-nat','to-addresses':String(tunnel.tunnel_address),'to-ports':String(port),comment:marker+'-dst',...(natPlaceBefore?{'place-before':natPlaceBefore}:{})});
    stage='install_forward_rule';
    await gatewayApi.command('/ip/firewall/filter/add',{chain:'forward',action:'accept',protocol:'tcp','src-address':sourceAddress,'dst-address':String(tunnel.tunnel_address),'dst-port':String(port),comment:marker+'-allow',...(filterPlaceBefore?{'place-before':filterPlaceBefore}:{})});
    stage='probe_nas_api_relay';
    tcp=await probeNasApiTcp(gatewayReachability.targetAddress,relayPort);
    stage='nas_api_login';
    api=await RouterApi.connect({host:gatewayReachability.targetAddress,port:relayPort,username:String(row.username),password:decryptProvisioningSecret(row.password_encrypted),secure:false});
    if(sessionAction){stage='disconnect_nas_active_session';const removed=await removeActiveNasSessions(api,sessionAction);relayOperationSucceeded=true;return {...removed,relayPort,sourceAddress,targetAddress:gatewayReachability.targetAddress,elapsedMs:tcp.elapsedMs,gatewayId:Number(tunnel.ovpn_gateway_id)};}
    if(monitorUsername){stage='read_pppoe_live_traffic';const traffic=await (queueRead?readPppoeAppliedQueues(api,monitorUsername):readPppoeLiveTraffic(api,monitorUsername,includeMonitorPing));relayOperationSucceeded=true;return {traffic,relayPort,sourceAddress,targetAddress:gatewayReachability.targetAddress,elapsedMs:tcp.elapsedMs,gatewayId:Number(tunnel.ovpn_gateway_id)};}
    stage='read_nas_api_resources';
    const timezoneSync=liveRead?undefined:await syncNasTimezone(api,String(row.network_timezone||'Asia/Damascus'));const sample:any=liveRead===true?await readNasApiSample(api):await addRadiusServerPing(api,await readNasApiSample(api),row.ping_radius_server_address);if(timezoneSync)sample.timezoneSync=timezoneSync;
    relayOperationSucceeded=true;
    return {sample,relayPort,sourceAddress,targetAddress:gatewayReachability.targetAddress,elapsedMs:tcp.elapsedMs,gatewayId:Number(tunnel.ovpn_gateway_id)};
   }catch(error){
    relayFailureStage=stage;
    throw error;
   }finally{
    api?.close();api=undefined;
    if(relayOperationSucceeded)try{await cleanupNasApiSourceNatTests(gatewayApi,sourceNatInput);}catch{console.warn('[nas-api-snat]',{environmentId:Number(scope.environment_id),nasId,code:'NAS_API_SNAT_TEST_CLEANUP_FAILED'});}
    if(relayRulesStarted){
     const operationStage=relayFailureStage||stage;
     if((!sessionAction&&!monitorUsername)||relayFailureStage)try{relayRuleCounters=await readRelayCounters();}catch{/* Preserve the original failure; always attempt to remove relay rules. */}
     await cleanup();
     // Cleanup uses stage for its own diagnostics; restore the failed operation
     // stage after successful cleanup so the UI/log identify where forwarding stopped.
     stage=operationStage;
    }
   }
  },true,sessionAction?5:0);
  if(sessionAction)return {...result,apiPort:port,connection:{sourceAddress:result.sourceAddress,targetAddress:result.targetAddress,elapsedMs:result.elapsedMs,transport:'ovpn_gateway_relay' as const,gatewayId:result.gatewayId,relayPort:result.relayPort,login:'ok' as const}};
  if(monitorUsername)return {apiPort:port,checkedAt:new Date().toISOString(),traffic:result.traffic,connection:{sourceAddress:result.sourceAddress,targetAddress:result.targetAddress,elapsedMs:result.elapsedMs,transport:'ovpn_gateway_relay' as const,gatewayId:result.gatewayId,relayPort:result.relayPort,login:'ok' as const}};
  const sample=result.sample;
  if(typeof sample==='undefined')throw new Error('NAS_API_INVALID_RESPONSE');
  await saveNasApiSample(app,nasId,port,sample,'ovpn_gateway_relay',result.gatewayId);
  return {apiPort:port,checkedAt:sample.receivedAt,metrics:sample,timezoneSync:sample.timezoneSync,connection:{sourceAddress:result.sourceAddress,targetAddress:result.targetAddress,elapsedMs:result.elapsedMs,transport:'ovpn_gateway_relay' as const,gatewayId:result.gatewayId,relayPort:result.relayPort,login:'ok' as const}};
 }catch(error){
  const [current]:any=await app.query('SELECT configuration_snapshot FROM nas_ovpn_connections WHERE nas_id=?',[nasId]);
  const raw=error instanceof Error?error.message:'NAS_API_UNKNOWN',osCode=String((error as NodeJS.ErrnoException)?.code||''),errorName=error instanceof Error?error.name:'UnknownError',code=raw.includes('حساب API لا يملك الصلاحيات')?'NAS_API_PERMISSION_DENIED':raw==='فشل تسجيل الدخول إلى API. تحقق من بيانات الدخول والصلاحيات.'?'NAS_API_LOGIN_FAILED':raw.startsWith('فشل الأمر /ppp/active/print:')?'NAS_PPP_ACTIVE_STATS_FAILED':/^[A-Z][A-Z0-9_]{1,63}$/.test(raw)?raw:'API_CONNECTION_FAILED',rawDiagnostics=tcp?{...tcp}:((error as Error&{diagnostics?:any}).diagnostics||{}),diagnostics={...rawDiagnostics,sourceAddress:relaySourceAddress||rawDiagnostics.sourceAddress,environmentId:Number(scope.environment_id),nasId,resourceTag:nasResourceTag(Number(scope.environment_id),nasId),gatewayId:Number(tunnel.ovpn_gateway_id),managedSourceNat,targetPort:relayTargetPort||undefined,relayPort:relayTargetPort||undefined,gatewayAddress:relayGatewayAddress||undefined,nasTunnelAddress:String(tunnel.tunnel_address),relaySourceAddress:relaySourceAddress||undefined,relayOvpnInterface:relayOvpnInterface||undefined,relayRuleCounters:relayRuleCounters.length?relayRuleCounters:undefined,transport:'ovpn_gateway_relay',stage,failureCode:code,errorName,...(raw.startsWith('فشل الأمر /ppp/active/print:')?{errorSummary:String((error as Error&{routerMessage?:string}).routerMessage||raw).slice(0,220)}:{}),...(/^[A-Z0-9_]{2,32}$/.test(osCode)?{osCode}:{}),login:code==='NAS_API_LOGIN_FAILED'?'failed':stage==='read_nas_api_resources'?'authenticated':'not-tested'};
  const safeErrorSummary=error instanceof Error&&/^فشل الأمر \/ip\/firewall\/(?:nat|filter)\/(?:add|remove|print): [^\r\n]{1,180}$/.test(error.message)?error.message:undefined;
  if(!monitorUsername&&!sessionAction)console.error('[nas-api-check]',{environmentId:Number(scope.environment_id),nasId,resourceTag:nasResourceTag(Number(scope.environment_id),nasId),stage,code,errorName,managedSourceNat,gatewayAddress:relayGatewayAddress||undefined,nasTunnelAddress:String(tunnel.tunnel_address),relaySourceAddress:relaySourceAddress||undefined,relayOvpnInterface:relayOvpnInterface||undefined,relayRuleCounters:relayRuleCounters.length?relayRuleCounters:undefined,...(safeErrorSummary?{errorSummary:safeErrorSummary}:{}),...(/^[A-Z0-9_]{2,32}$/.test(osCode)?{osCode}:{})});
  if(!monitorUsername&&!sessionAction&&current[0]&&code!=='OVPN_GATEWAY_BUSY'){const config=typeof current[0].configuration_snapshot==='string'?JSON.parse(current[0].configuration_snapshot):current[0].configuration_snapshot||{};config.apiLastCheck={receivedAt:new Date().toISOString(),ok:false,port,code,transport:'ovpn_gateway_relay',connection:diagnostics};await app.query("UPDATE nas_ovpn_connections SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.apiLastCheck',CAST(? AS JSON)) WHERE nas_id=?",[JSON.stringify(config.apiLastCheck),nasId]);}
  const failure=new Error(code);(failure as Error&{diagnostics?:typeof diagnostics}).diagnostics=diagnostics;throw failure;
 }finally{api?.close();}
}
export async function refreshNasLinks(central:PoolConnection,app:mysql.Connection,scope:any,snapshot:any){
 if(Number(snapshot.environmentId)!==Number(scope.environment_id)||Number(snapshot.tenantId)!==Number(scope.tenant_id)||Number(snapshot.subscriptionId)!==Number(scope.subscription_id))fail('NAS_SNAPSHOT_SCOPE');
 if(snapshot.connectionMode==='direct'){const [rows]:any=await app.query('SELECT nas_id FROM nas_direct_connections');return rows.length;}
 try{return await withGateway(central,snapshot.gatewayId,async(api)=>{
  const active=await api.command('/ppp/active/print',{'.proplist':'name,address,service'});
  const [rows]:any=await central.query('SELECT * FROM nas_tunnels WHERE environment_id=? AND ovpn_gateway_id=?',[scope.environment_id,snapshot.gatewayId]);
  for(const t of rows){
   if(!t.tenant_nas_id)continue;
   const connected=active.some(r=>r.name===t.tunnel_username&&r.address===t.tunnel_address&&r.service==='ovpn');
   if(!connected)closeRoutedOvpnSession(routedOvpnSessionKey(scope,Number(t.tenant_nas_id),Number(t.ovpn_gateway_id)));
   const wasConnected=String(t.status)==='connected';
   const nextStatus=connected?'connected':t.last_seen_at?'disconnected':'awaiting_link';
   if(connected!==wasConnected&&(connected||wasConnected)){
    const [nasRows]:any=await app.query('SELECT name FROM lord_nas WHERE id=?',[t.tenant_nas_id]);const nasName=String(nasRows[0]?.name||'NAS #'+t.tenant_nas_id);
    await recordNasActivity(app,Number(t.tenant_nas_id),connected?'nas.tunnel.connected':'nas.tunnel.disconnected',
     {status:wasConnected?'connected':String(t.status||'unknown')},
     {resourceTag:nasResourceTag(Number(scope.environment_id),Number(t.tenant_nas_id)),nasName,tunnelAddress:String(t.tunnel_address||''),status:nextStatus,observedAt:new Date().toISOString()});
   }
   await central.query("UPDATE nas_tunnels SET status=?,last_seen_at=IF(?,NOW(),last_seen_at) WHERE id=?",[nextStatus,connected,t.id]);
   await app.query("UPDATE lord_nas l JOIN nas_ovpn_connections c ON c.nas_id=l.id SET l.activity_status=?,l.last_seen_at=IF(?,NOW(6),l.last_seen_at),c.configuration_snapshot=JSON_SET(c.configuration_snapshot,'$.linkLastCheck',CAST(? AS JSON)) WHERE l.id=?",[connected?'recent':t.last_seen_at?'stale':'unknown',connected,JSON.stringify({receivedAt:new Date().toISOString(),ok:true,connected,environmentId:Number(scope.environment_id),nasId:Number(t.tenant_nas_id),gatewayId:Number(snapshot.gatewayId)}),t.tenant_nas_id]);
  }
  return rows.length;
 });}catch(error){
  const code=error instanceof Error&&/^[A-Z0-9_]+$/.test(error.message)?error.message:'OVPN_CHECK_UNAVAILABLE';
  await app.query("UPDATE nas_ovpn_connections SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.linkLastCheck',CAST(? AS JSON)) WHERE JSON_EXTRACT(configuration_snapshot,'$.environmentId')=?",[JSON.stringify({receivedAt:new Date().toISOString(),ok:false,code}),Number(scope.environment_id)]).catch(()=>{});
  throw error;
 }
}
export async function removeNetworkTunnels(central:PoolConnection,environmentId:number){
 const prefix=await nasLicensePrefix(central,environmentId);
 const [rows]:any=await central.query('SELECT * FROM nas_tunnels WHERE environment_id=?',[environmentId]);
 for(const t of rows){const name=String(t.tunnel_username),nasId=Number(t.tenant_nas_id||0),slot=Number(t.reservation_slot||0),reserved=!nasId&&(name==='rl_env_'+environmentId+'_slot_'+slot||slot>0&&ownsNamedNasOvpnName(name,environmentId,slot,'slot')||name===nasLicenseName(prefix,slot,'slot')),legacyReserved=!nasId&&slot>0&&/^lord_[0-9]{1,6}$/.test(name),newNas=nasId>0&&(ownsNamedNasOvpnName(name,environmentId,nasId)||name===nasLicenseName(prefix,nasId)||new RegExp('^lord_N'+nasId+'_[0-9]{1,6}$').test(name)),legacyLord=nasId>0&&/^lord_[0-9]{1,6}$/.test(name),legacyEnv=nasId>0&&name==='rl_env_'+environmentId+'_nas_'+nasId,marker=reserved?'Radius Lord env '+environmentId+' nas slot '+slot:legacyReserved?'Radius Lord OVPN '+name:newNas?'network_N'+nasId:legacyLord?'Radius Lord OVPN '+name:'Radius Lord env '+environmentId+' nas '+nasId;if((!reserved&&!legacyReserved&&!newNas&&!legacyLord&&!legacyEnv)||t.certificate_reference!==name||(reserved||legacyReserved)&&slot<1||!(reserved||legacyReserved)&&!nasId)fail('OVPN_CLEANUP_OWNERSHIP');
 await withGateway(central,Number(t.ovpn_gateway_id),async(api)=>{
 const secrets=await api.command('/ppp/secret/print',{'.proplist':'.id,name,comment'},['?name='+name]);if(secrets.some(r=>!ownsOvpnComment(r.comment,name,environmentId,nasId,slot)))fail('OVPN_CLEANUP_SECRET_CONFLICT');
 const certs=await api.command('/certificate/print',{'.proplist':'.id,name,common-name,key-usage'},['?name='+name]);if(certs.some(r=>r['common-name']!==name||!r['key-usage']?.includes('tls-client')))fail('OVPN_CLEANUP_CERT_CONFLICT');
 if(nasId>0)await removeNasApiGatewayRules(api,{environmentId,nasId,resourceName:nasLicenseName(prefix,nasId),tunnelAddress:String(t.tunnel_address)});
 for(const r of secrets)await api.command('/ppp/secret/remove',{'.id':r['.id']});
 for(const r of await api.command('/ppp/active/print',{'.proplist':'.id,name'},['?name='+name]))await api.command('/ppp/active/remove',{'.id':r['.id']});
 for(const r of certs)await api.command('/certificate/remove',{'.id':r['.id']});
 for(const file of [name+'_export.crt',name+'_export.key',name+'_ca_export.crt'])for(const r of await api.command('/file/print',{'.proplist':'.id,name'},['?name='+file]))await api.command('/file/remove',{'.id':r['.id']});
 },false);
 // Retain the reservation until the tenant DB has been dropped; otherwise an interrupted
 // cleanup could allow its address to be reused while its old RADIUS client still exists.
 await central.query("UPDATE nas_tunnels SET status='disabled' WHERE id=?",[t.id]);
 }
 // Endpoint fences outlive tunnel cleanup: a failed tenant DB deletion must not
 // release a reachable endpoint to another customer. Retain these ownership tombstones.
 await central.query("DELETE FROM platform_settings WHERE setting_group='nas_api_monitor' AND setting_key=?",['environment_'+environmentId]);
}
export async function radiusIpv4(host:string){return (await lookup(host,{family:4})).address;}





export function readGatewayOvpnSessions(central:PoolConnection,gatewayId:number){
 return withGateway(central,gatewayId,api=>api.command('/ppp/active/print',{'.proplist':'name,address,service'},['?service=ovpn']));
}

async function directNasRow(app:mysql.Connection,nasId:number){
 const [rows]:any=await app.query("SELECT d.*,l.name,l.radius_services,l.coa_port,l.is_enabled,n.secret,mc.username,mc.password_encrypted,ms.port,ms.is_enabled api_enabled,ns.timezone,ns.radius_server_address FROM nas_direct_connections d JOIN lord_nas l ON l.id=d.nas_id JOIN nas n ON n.id=l.radius_nas_id JOIN nas_management_credentials mc ON mc.lord_nas_id=l.id JOIN nas_management_services ms ON ms.lord_nas_id=l.id AND ms.service_type='api' LEFT JOIN network_settings ns ON ns.id=1 WHERE d.nas_id=? AND l.archived_at IS NULL ORDER BY ms.id LIMIT 1",[nasId]);
 if(!rows[0])fail('NAS_API_NOT_CONFIGURED');return rows[0];
}
export async function updateDirectNasSettings(app:mysql.Connection,nasId:number,input:any,managerId:number,central:any,scope:any){
 await app.beginTransaction();
 try{
  await app.query('SELECT id FROM platform_subscription WHERE id=1 FOR UPDATE');
  const row=await directNasRow(app,nasId);assertNasResourceScope(typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot,scope,nasId);
  const direct=validateNasLink({mode:'direct',managementAddress:input.managementAddress,radiusAddress:input.radiusAddress,apiSourceAddress:input.apiSourceAddress,apiUsername:input.apiUsername,apiPassword:input.apiPassword||decryptProvisioningSecret(row.password_encrypted),apiPort:input.apiPort??row.port});
  if(direct.mode!=='direct')throw new Error('NAS_LINK_MODE_INVALID');
  const [duplicates]:any=await app.query('SELECT n.id FROM nas n JOIN lord_nas l ON l.radius_nas_id=n.id WHERE n.nasname=? AND l.id<>?',[direct.radiusAddress,nasId]);
  if(duplicates.length)fail('NAS_DIRECT_ADDRESS_CONFLICT');
  await reserveDirectNasEndpoint(central,scope,nasId,direct.managementAddress,direct.apiPort);
  await app.query('UPDATE nas n JOIN lord_nas l ON l.radius_nas_id=n.id SET n.nasname=?,l.management_host=?,l.coa_host=? WHERE l.id=?',[direct.radiusAddress,direct.managementAddress,direct.managementAddress,nasId]);
  await app.query('UPDATE nas_management_credentials SET username=?,password_encrypted=?,updated_by=? WHERE lord_nas_id=?',[direct.apiUsername,encryptProvisioningSecret(direct.apiPassword),managerId,nasId]);
  await app.query("UPDATE nas_management_services SET host=?,port=?,is_enabled=1 WHERE lord_nas_id=? AND service_type='api'",[direct.managementAddress,direct.apiPort,nasId]);
  const config=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;
  delete config.apiLastCheck;delete config.telemetryLatest;config.telemetrySamples=[];config.radiusConfigured=false;
  await app.query("UPDATE lord_nas SET activity_status='unknown' WHERE id=?",[nasId]);
  await app.query('UPDATE nas_direct_connections SET management_address=?,radius_address=?,api_source_address=?,configuration_snapshot=?,synced_at=NOW(6) WHERE nas_id=?',[direct.managementAddress,direct.radiusAddress,direct.apiSourceAddress,JSON.stringify(config),nasId]);
  await app.commit();
 }catch(error){await app.rollback();throw error;}
}
async function directNasScript(app:mysql.Connection,nasId:number,scope:any){
 const row=await directNasRow(app,nasId),config=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;
 assertNasResourceScope(config,scope,nasId);
 const direct=validateNasLink({mode:'direct',managementAddress:row.management_address,radiusAddress:row.radius_address,apiSourceAddress:row.api_source_address,apiPort:row.port,apiUsername:row.username,apiPassword:decryptProvisioningSecret(row.password_encrypted)});
 if(direct.mode!=='direct')throw new Error('NAS_LINK_MODE_INVALID');
 if(!isIpv4(String(config.radiusAddress))||String(config.radiusAddress).startsWith('127.')||config.radiusAddress==='0.0.0.0')fail('NAS_RADIUS_ADDRESS_REQUIRED');
 const legacyOwner='Radius_Lord_Direct_N'+nasId,previousOwner='Lord_Rdius-Cloud | Direct NAS '+nasId,oldScope=nasResourceTag(Number(scope.environment_id),nasId,'Direct'),owner='Lord_Radius',source=direct.apiSourceAddress+'/32';
 const lines=[
 '# Private: RouterOS direct NAS configuration. No VPN, certificates, routes or NAT are created.',
 '# API source must be the backend address as seen by this NAS. Existing firewall restrictions still apply.',
 ':local ids [/user find where name='+ros(direct.apiUsername)+']',
 ':if ([:len $ids] > 1) do={ :error "API user is ambiguous" }',
 ':if ([:len $ids] = 1) do={ :if ([/user get [:pick $ids 0] comment] != '+ros(owner)+' && [/user get [:pick $ids 0] comment] != '+ros(oldScope)+' && [/user get [:pick $ids 0] comment] != '+ros(legacyOwner)+' && [/user get [:pick $ids 0] comment] != '+ros(previousOwner)+') do={ :error "API username belongs to another account; select a dedicated username" }; /user set [:pick $ids 0] password='+ros(direct.apiPassword)+' address='+ros(source)+' group=full comment='+ros(owner)+' } else={ /user add name='+ros(direct.apiUsername)+' password='+ros(direct.apiPassword)+' address='+ros(source)+' group=full comment='+ros(owner)+' }',
 '/system clock set time-zone-name='+ros(String(row.timezone||'Asia/Damascus'))+' time-zone-autodetect=no',
 '/ip service set [find where name="api"] disabled=no port='+direct.apiPort+' address='+ros(source),
 '/radius remove [find where comment='+ros(legacyOwner)+']','/radius remove [find where comment='+ros(previousOwner)+']','/radius remove [find where comment='+ros(oldScope)+']','/radius remove [find where comment='+ros(owner)+' and address='+ros(config.radiusAddress)+' and authentication-port='+Number(config.authPort)+' and accounting-port='+Number(config.accountingPort)+']',
 '/radius add service='+String(row.radius_services||'ppp')+' address='+ros(config.radiusAddress)+(direct.radiusAddress===direct.managementAddress?' src-address='+ros(direct.managementAddress):'')+' authentication-port='+Number(config.authPort)+' accounting-port='+Number(config.accountingPort)+' secret='+ros(row.secret)+' timeout=3s comment='+ros(owner),
 '/radius incoming set accept=yes port='+Number(row.coa_port||3799),
 ];
 // A translated source address is not necessarily assigned to an interface on the NAS.
 // Let routing choose src-address; radius_address is the source the RADIUS host observes.
 if(String(row.radius_services).split(',').includes('ppp'))lines.push('/ppp aaa set use-radius=yes accounting=yes interim-update=1m');
 if(String(row.radius_services).split(',').includes('hotspot'))lines.push('/ip hotspot profile set [find where default=no] use-radius=yes radius-accounting=yes radius-interim-update=1m');
 lines.push(':put "Direct NAS configured. Run API check from the dashboard and verify RADIUS reachability."');
 // One lexical scope is required when pasted into the RouterOS terminal.
 return '{\r\n'+lines.join('\r\n')+'\r\n}\r\n';
}
async function checkDirectNasApi(central:any,app:mysql.Connection,nasId:number,scope:any,monitorUsername?:string,sessionAction?:NasSessionAction,liveRead:boolean|'resources'|'diagnose'=false,queueRead=false,includeMonitorPing=true){
 const row=await directNasRow(app,nasId),port=Number(row.port);
 assertNasResourceScope(typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot,scope,nasId);
 await reserveDirectNasEndpoint(central,scope,nasId,row.management_address,port);
 if(Number(row.is_enabled)!==1||Number(row.api_enabled)!==1)fail('NAS_API_DISABLED');
 let api:RouterApi|undefined;
 try{
  const tcp=await probeNasApiTcp(row.management_address,port);
  api=await RouterApi.connect({host:row.management_address,port,username:row.username,password:decryptProvisioningSecret(row.password_encrypted),secure:false});
  if(sessionAction)return {...await removeActiveNasSessions(api,sessionAction),transport:'direct' as const};
  if(monitorUsername)return {traffic:await (queueRead?readPppoeAppliedQueues(api,monitorUsername):readPppoeLiveTraffic(api,monitorUsername,includeMonitorPing)),sourceAddress:tcp.sourceAddress,targetAddress:tcp.targetAddress,elapsedMs:tcp.elapsedMs};
  if(liveRead==='resources')return {metrics:await readNasResources(api),apiPort:port,connection:{...tcp,transport:'direct' as const,login:'ok' as const},checkedAt:new Date().toISOString()};
  const timezoneSync=liveRead?undefined:await syncNasTimezone(api,String(row.timezone||'Asia/Damascus'));
  const sample:any=liveRead===true?await readNasApiSample(api):await addRadiusServerPing(api,await readNasApiSample(api),row.radius_server_address);if(timezoneSync)sample.timezoneSync=timezoneSync;
  await saveNasApiSample(app,nasId,port,sample,'direct');
  await app.query("UPDATE lord_nas SET activity_status='recent',last_seen_at=NOW(6) WHERE id=?",[nasId]);
  return {apiPort:port,checkedAt:sample.receivedAt,metrics:sample,timezoneSync,connection:{...tcp,transport:'direct' as const,login:'ok' as const}};
 }catch(error){
  if(!monitorUsername&&!sessionAction&&liveRead!=='resources'){
   const config=typeof row.configuration_snapshot==='string'?JSON.parse(row.configuration_snapshot):row.configuration_snapshot;
   config.apiLastCheck={receivedAt:new Date().toISOString(),ok:false,port,transport:'direct',code:error instanceof Error?error.message:'NAS_API_TCP_FAILED'};
   await app.query("UPDATE nas_direct_connections SET configuration_snapshot=JSON_SET(configuration_snapshot,'$.apiLastCheck',CAST(? AS JSON)),synced_at=NOW(6) WHERE nas_id=?",[JSON.stringify(config.apiLastCheck),nasId]);
   await app.query("UPDATE lord_nas SET activity_status='stale' WHERE id=?",[nasId]);
  }
  throw error;
 }finally{api?.close();}
}

async function gatewayAddressInventory(central:PoolConnection,api:RouterApi,g:any,gatewayId:number){
 const settings=validateProvision({...g,certificate_mode:'existing',profile_mode:'existing',pool_mode:'existing'});
 const ranges=poolRanges(settings);
 const pools=await api.command('/ip/pool/print',{'.proplist':'name,ranges'},['?name='+settings.pool_name]);
 if(pools.length!==1||pools[0].ranges!==ranges)fail('OVPN_POOL_CONFIGURATION_CHANGED');
 const segments=ranges.split(',').map(range=>range.split('-').map(ipNumber));
 const inPool=(address:string)=>isIP(address)===4&&segments.some(([first,last])=>ipNumber(address)>=first&&ipNumber(address)<=last);
 const [tunnels]:any=await central.query(`SELECT t.id,t.environment_id,t.tenant_nas_id,t.reservation_slot,t.tunnel_username,t.tunnel_address,t.certificate_reference,t.status,n.name networkName
  FROM nas_tunnels t JOIN tenant_environments e ON e.id=t.environment_id JOIN tenants n ON n.id=e.tenant_id WHERE t.ovpn_gateway_id=?`,[gatewayId]);
 const secrets=await api.command('/ppp/secret/print',{'.proplist':'.id,name,comment,service,profile,remote-address,disabled'});
 const sessions=await api.command('/ppp/active/print',{'.proplist':'name,address,service'});
 const used=await api.command('/ip/pool/used/print',{'.proplist':'address,pool,owner'});
 return {settings,segments,inPool,tunnels,secrets,sessions,used};
}

export async function readGatewayAddressCapacity(central:PoolConnection,gatewayId:number){
 return withGateway(central,gatewayId,async(api,g)=>{
  const {segments,inPool,tunnels,secrets,sessions,used}=await gatewayAddressInventory(central,api,g,gatewayId);
  const total=segments.reduce((sum,[first,last])=>sum+last-first+1,0);
  const assigned=new Set<string>(),reserved=new Set<string>(),held=new Set<string>();
  for(const t of tunnels){
   if(!inPool(t.tunnel_address))continue;
   (t.tenant_nas_id?assigned:t.status==='reserved'?reserved:held).add(t.tunnel_address);
  }
  const occupied=new Set([...assigned,...reserved,...held,...[...secrets.map(x=>x['remote-address']),...sessions.map(x=>x.address),...used.map(x=>x.address)].filter(inPool)]);
  const reservations=tunnels.filter((t:any)=>t.status==='reserved'&&t.tenant_nas_id==null).map((t:any)=>({
   id:Number(t.id),networkName:String(t.networkName),environmentId:Number(t.environment_id),username:String(t.tunnel_username),address:String(t.tunnel_address),
  }));
  return {total,available:total-occupied.size,assigned:assigned.size,reserved:reserved.size,held:held.size,
   other:[...occupied].filter(address=>!assigned.has(address)&&!reserved.has(address)&&!held.has(address)).length,
   reservations,checkedAt:new Date().toISOString()};
 });
}

export async function releaseUnusedGatewayReservation(central:PoolConnection,gatewayId:number,reservationId:number){
 return withGateway(central,gatewayId,async(api,g)=>{
  const {settings,tunnels,secrets,sessions,used}=await gatewayAddressInventory(central,api,g,gatewayId);
  const t=tunnels.find((row:any)=>Number(row.id)===reservationId);
  if(!t||t.tenant_nas_id!=null||t.status!=='reserved')fail('OVPN_RESERVATION_CONFLICT');
  const username=String(t.tunnel_username),address=String(t.tunnel_address),environmentId=Number(t.environment_id),slot=Number(t.reservation_slot);
  if(!Number.isSafeInteger(slot)||slot<1||isIP(address)!==4||t.certificate_reference!==username
   ||!(ownsNamedNasOvpnName(username,environmentId,slot,'slot')||username===nasLicenseName(await nasLicensePrefix(central,environmentId),slot,'slot')
    ||username==='rl_env_'+environmentId+'_slot_'+slot||/^lord_[0-9]{1,6}$/.test(username)))fail('OVPN_RESERVATION_CONFLICT');
  const [claims]:any=await central.query("SELECT id FROM nas_tunnels WHERE ovpn_gateway_id=? AND id<>? AND (tunnel_address=? OR tunnel_username=?) LIMIT 1",[gatewayId,reservationId,address,username]);
  const own=secrets.filter(row=>row.name===username);
  if(claims.length||own.length>1||secrets.some(row=>row.name!==username&&row['remote-address']===address)
   ||sessions.some(row=>row.name===username||row.address===address)||used.some(row=>row.address===address)
   ||own.some(row=>!row['.id']||!ownsOvpnComment(row.comment,username,environmentId,0,slot)||row.service!=='ovpn'
      ||row['remote-address']!==address||row.profile!==settings.ppp_profile))fail('OVPN_RESERVATION_CONFLICT');
  const certs=await api.command('/certificate/print',{'.proplist':'.id,name,common-name,key-usage'},['?name='+username]);
  if(certs.length>1||certs.some(row=>!row['.id']||row['common-name']!==username||!row['key-usage']?.includes('tls-client')))fail('OVPN_RESERVATION_CONFLICT');
  if(own[0]&&!yes(own[0].disabled))await api.command('/ppp/secret/set',{'.id':own[0]['.id'],disabled:'yes'});
  const active=await api.command('/ppp/active/print',{'.proplist':'name,address'});
  const currentSecrets=await api.command('/ppp/secret/print',{'.proplist':'.id,name,remote-address'});
  const usedNow=await api.command('/ip/pool/used/print',{'.proplist':'address'});
  if(active.some(row=>row.name===username||row.address===address)
   ||currentSecrets.some(row=>row['.id']!==own[0]?.['.id']&&(row.name===username||row['remote-address']===address))
   ||usedNow.some(row=>row.address===address)){
   if(own[0]&&!yes(own[0].disabled))await api.command('/ppp/secret/set',{'.id':own[0]['.id'],disabled:'no'});
   fail('OVPN_RESERVATION_CONFLICT');
  }
  if(own[0])await api.command('/ppp/secret/remove',{'.id':own[0]['.id']});
  if(certs[0])await api.command('/certificate/remove',{'.id':certs[0]['.id']});
  const [removed]:any=await central.query("DELETE FROM nas_tunnels WHERE id=? AND ovpn_gateway_id=? AND tenant_nas_id IS NULL AND status='reserved'",[reservationId,gatewayId]);
  if(removed.affectedRows!==1)fail('OVPN_RESERVATION_CONFLICT');
  return {environmentId,address};
 });
}
