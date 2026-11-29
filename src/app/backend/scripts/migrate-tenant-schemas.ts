import {readFile, rename, writeFile} from 'fs/promises';
import mysql, {type Connection, type RowDataPacket} from 'mysql2/promise';
import 'dotenv/config';
import {provisioningDatabaseOptions} from '../services/database-server-connection.service';
import {isManagedTenantDatabaseName} from '../services/nas-resource-identity.service';
import {tenantSchemaFingerprint} from '../services/tenant-schema-fingerprint.service';
import {tenantSchemaVersion, tenantUpgrades, upgradeTenantSchema} from '../services/tenant-schema-upgrades.service';

const lockName = 'radius-lord:database-provisioner';
type Target = RowDataPacket & {
  id: number;
  tenantId: number;
  name: string;
  dbName: string;
  serverHost: string | null;
};
type Receipt = {
  tenantId: number;
  name: string;
  database: string;
  status: 'succeeded' | 'failed' | 'pending';
  schemaVersion?: string;
  outcome?: 'upgraded' | 'already_current';
  error?: string;
};

function errorCode(error: unknown) {
  const value = (error as {code?: string})?.code || (error as Error)?.message;
  return value && /^[A-Z0-9_]{1,100}$/.test(value) ? value : 'TENANT_SCHEMA_MIGRATION_FAILED';
}

async function migrate(manifestPath: string, resultPath: string) {
  const networks: Receipt[] = [];
  const connections: Connection[] = [];
  const backwardCompatible = true;
  let fingerprint = '';
  let failure: string | undefined;
  let central: mysql.PoolConnection | undefined;
  let pool: mysql.Pool | undefined;
  let locked = false;
  try {
    const {schemaChanges, backupMysqlServerUuid} = JSON.parse(await readFile(manifestPath, 'utf8'));
    const registered = new Set(tenantUpgrades.flatMap(upgrade => upgrade.paths));
    if (!Array.isArray(schemaChanges) || schemaChanges.length === 0 ||
        schemaChanges.some(path => !registered.has(path))) {
      throw new Error('UNREGISTERED_SCHEMA_CHANGE');
    }
    if (typeof backupMysqlServerUuid !== 'string' || !/^[a-f0-9-]{36}$/i.test(backupMysqlServerUuid)) {
      throw new Error('DATABASE_BACKUP_COVERAGE_REQUIRED');
    }
    const {DB_HOST, DB_USER, DB_PASS, DB_NAME, DB_PORT} = process.env;
    if (!DB_HOST || !DB_USER || DB_PASS == null || !DB_NAME) throw new Error('CENTRAL_DATABASE_CONFIG_REQUIRED');
    pool = mysql.createPool({host: DB_HOST, user: DB_USER, password: DB_PASS, database: DB_NAME,
      port: Number(DB_PORT || 3306), connectionLimit: 1, connectTimeout: 10000});
    central = await pool.getConnection();
    const [[lock]] = await central.query<RowDataPacket[]>('SELECT GET_LOCK(?, 30) acquired', [lockName]);
    locked = Number(lock?.acquired) === 1;
    if (!locked) throw new Error('TENANT_SCHEMA_MIGRATION_LOCK_TIMEOUT');

    const [[source]] = await central.query<RowDataPacket[]>('SELECT @@server_uuid uuid');
    const [targets] = await central.query<Target[]>(`
      SELECT d.id, d.tenant_id tenantId, t.name, d.db_name dbName,
             s.host serverHost, s.port, s.provisioning_username,
             s.provisioning_password_encrypted, s.tls_required, s.tls_ca_reference
      FROM tenant_databases d JOIN tenants t ON t.id=d.tenant_id
      LEFT JOIN database_servers s ON s.id=d.database_server_id AND s.archived_at IS NULL
      WHERE d.status='active' OR EXISTS (
        SELECT 1 FROM tenant_environments e WHERE e.tenant_database_id=d.id
          AND e.ready_at IS NOT NULL
      )
      ORDER BY d.tenant_id, d.id`);
    if (!targets.length) throw new Error('TENANT_SCHEMA_REFERENCE_REQUIRED');

    for (const target of targets) {
      networks.push({tenantId: Number(target.tenantId), name: target.name, database: target.dbName, status: 'pending'});
    }
    if (new Set(networks.map(row => row.tenantId)).size !== networks.length ||
        new Set(networks.map(row => row.database.toLowerCase())).size !== networks.length) {
      throw new Error('AMBIGUOUS_TENANT_DATABASE_SCOPE');
    }
    // Check every target before changing any of them. The host backup covers
    // the central MySQL instance and its local databases.
    for (const [index, target] of targets.entries()) {
      const receipt = networks[index];
      try {
        if (!target.serverHost || !isManagedTenantDatabaseName(target.dbName)) {
          throw new Error('INVALID_TENANT_DATABASE_SCOPE');
        }
        const connection = await mysql.createConnection({
          ...provisioningDatabaseOptions({...target, host: target.serverHost}),
          database: target.dbName,
        });
        connections.push(connection);
        const [[server]] = await connection.query<RowDataPacket[]>('SELECT @@server_uuid uuid, DATABASE() dbName');
        if (!source?.uuid || server.uuid !== source.uuid || server.uuid !== backupMysqlServerUuid) throw new Error('REMOTE_DATABASE_BACKUP_COVERAGE_REQUIRED');
        if (server.dbName !== target.dbName) throw new Error('INVALID_TENANT_DATABASE_SCOPE');
      } catch (error) {
        receipt.status = 'failed';
        receipt.error = errorCode(error);
        throw error;
      }
    }

    for (const [index, target] of targets.entries()) {
      const receipt = networks[index];
      const connection = connections[index];
      try {
        const applied = await upgradeTenantSchema(connection);
        const actual = await tenantSchemaFingerprint(connection, target.dbName);
        if (fingerprint && fingerprint !== actual) throw new Error('TENANT_SCHEMA_MISMATCH');
        fingerprint = actual;
        await central.beginTransaction();
        try {
          await central.query(`
            INSERT INTO schema_versions (tenant_id,version,status,applied_at)
            SELECT ?,?,'success',CURRENT_TIMESTAMP FROM DUAL WHERE NOT EXISTS (
              SELECT 1 FROM schema_versions WHERE tenant_id=? AND version=? AND status='success'
            )`, [target.tenantId, tenantSchemaVersion, target.tenantId, tenantSchemaVersion]);
          await central.query('UPDATE tenant_databases SET schema_version=? WHERE id=?', [tenantSchemaVersion, target.id]);
          await central.commit();
        } catch (error) {
          await central.rollback();
          throw error;
        }
        receipt.status = 'succeeded';
        receipt.schemaVersion = tenantSchemaVersion;
        receipt.outcome = applied.length ? 'upgraded' : 'already_current';
        console.log(JSON.stringify(receipt));
      } catch (error) {
        receipt.status = 'failed';
        receipt.error = errorCode(error);
        console.error(JSON.stringify(receipt));
      }
    }
  } catch (error) {
    failure = errorCode(error);
    console.error(failure);
  } finally {
    await Promise.allSettled(connections.map(connection => connection.end()));
    try {
      if (locked) await central?.query('SELECT RELEASE_LOCK(?)', [lockName]);
    } finally {
      central?.release();
      await pool?.end();
    }
  }
  const success = !failure && networks.every(row => row.status === 'succeeded');
  const temporary = resultPath + '.tmp';
  await writeFile(temporary, JSON.stringify({
    status: success ? 'succeeded' : 'failed',
    error: failure,
    central: {status: failure ? 'failed' : 'succeeded'},
    backwardCompatible,
    expectedNetworkCount: networks.length,
    tenantSchemaVersion,
    tenantSchemaFingerprint: fingerprint,
    networks,
  }), {mode: 0o600});
  await rename(temporary, resultPath);
  if (!success) process.exitCode = 1;
}

const manifest = process.env.RADIUS_RELEASE_MANIFEST;
const result = process.env.RADIUS_RELEASE_RESULT;
if (!manifest || !result) {
  console.error('TENANT_SCHEMA_RELEASE_CONTEXT_REQUIRED');
  process.exitCode = 1;
} else {
  void migrate(manifest, result).catch(error => {
    console.error(errorCode(error));
    process.exitCode = 1;
  });
}
