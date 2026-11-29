import {readFile} from 'fs/promises';
import {join} from 'path';
import {splitTenantTemplate} from './tenant-template.service';
import type {Connection, RowDataPacket} from 'mysql2/promise';

type TenantUpgrade = {
  version: string;
  paths: readonly string[];
  verify: (connection: Connection) => Promise<boolean>;
  apply: (connection: Connection) => Promise<void>;
};

// Keep entries in release order. An upgrade must support retry after partial DDL
// and preserve compatibility with the previous release.
export const tenantUpgrades: readonly TenantUpgrade[] = [{
  version: 'tenant-20261129-profile-queue',
  paths: ['src/app/backend/tenant-schema/create_tenant_database.sql'],
  async verify(connection) {
    const [rows] = await connection.query<RowDataPacket[]>(`
      SELECT DATA_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='package_service_policies'
        AND COLUMN_NAME='queue_settings'`);
    if (!rows.length) return false;
    if (rows[0].DATA_TYPE !== 'json' || rows[0].IS_NULLABLE !== 'YES') {
      throw new Error('TENANT_PROFILE_QUEUE_COLUMN_MISMATCH');
    }
    return true;
  },
  async apply(connection) {
    await connection.query('ALTER TABLE package_service_policies ADD COLUMN queue_settings JSON NULL');
  },
},{
  version: 'tenant-20261129-line-sessions',
  paths: ['src/app/backend/tenant-schema/create_tenant_database.sql'],
  async verify(connection) {
    const [columns] = await connection.query<RowDataPacket[]>(`SELECT COLUMN_TYPE,IS_NULLABLE
      FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pppoe_accounts'
      AND COLUMN_NAME='simultaneous_sessions_override'`);
    if (!columns.length) return false;
    if (columns[0].COLUMN_TYPE !== 'smallint unsigned' || columns[0].IS_NULLABLE !== 'YES') {
      throw new Error('TENANT_LINE_SESSION_COLUMN_MISMATCH');
    }
    return true;
  },
  async apply(connection) {
    const [columns] = await connection.query<RowDataPacket[]>(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pppoe_accounts' AND COLUMN_NAME='simultaneous_sessions_override'`);
    if (!columns.length) await connection.query('ALTER TABLE pppoe_accounts ADD COLUMN simultaneous_sessions_override SMALLINT UNSIGNED NULL');

  },
},{
  version: 'tenant-20261129-pppoe-session-checks',
  paths: ['src/app/backend/tenant-schema/20261129-pppoe-session-checks.sql'],
  async verify(connection) {
    const [groups] = await connection.query<RowDataPacket[]>(`
      SELECT c.id FROM radgroupcheck c
      LEFT JOIN pppoe_package_versions v ON v.radius_group_name=c.groupname
      LEFT JOIN pppoe_subscriptions s ON c.groupname=CONCAT('rlr_', s.id)
      WHERE c.attribute='Simultaneous-Use' AND (v.id IS NOT NULL OR s.id IS NOT NULL) LIMIT 1`);
    if (groups.length) return false;
    const [missing] = await connection.query<RowDataPacket[]>(`
      SELECT a.id FROM pppoe_accounts a
      JOIN radius_identities r ON r.id=a.radius_identity_id AND r.service_kind='pppoe'
      WHERE a.archived_at IS NULL AND r.current_username IS NOT NULL
        AND EXISTS (SELECT 1 FROM pppoe_subscriptions s WHERE s.account_id=a.id AND s.service_role='base')
        AND NOT EXISTS (SELECT 1 FROM radcheck c WHERE c.username=r.current_username AND c.attribute='Simultaneous-Use')
      LIMIT 1`);
    return !missing.length;
  },
  async apply(connection) {
    const sql = await readFile(join(__dirname, '../tenant-schema/20261129-pppoe-session-checks.sql'), 'utf8');
    await connection.beginTransaction();
    try {
      for (const statement of splitTenantTemplate(sql)) await connection.query(statement);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  },
}];

export const tenantSchemaVersion = tenantUpgrades[tenantUpgrades.length - 1]?.version ?? 'tenant-20261106-v1';

export async function upgradeTenantSchema(connection: Connection) {
  const applied: string[] = [];
  for (const upgrade of tenantUpgrades) {
    if (await upgrade.verify(connection)) continue;
    await upgrade.apply(connection);
    if (!await upgrade.verify(connection)) throw new Error('TENANT_SCHEMA_UPGRADE_VERIFICATION_FAILED');
    applied.push(upgrade.version);
  }
  return applied;
}
