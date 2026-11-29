import type {Connection} from 'mysql2/promise';

type TenantUpgrade = {
  version: string;
  paths: readonly string[];
  verify: (connection: Connection) => Promise<boolean>;
  apply: (connection: Connection) => Promise<void>;
};

// Keep entries in release order. An upgrade must support retry after partial DDL
// and preserve compatibility with the previous release.
export const tenantUpgrades: readonly TenantUpgrade[] = [];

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
