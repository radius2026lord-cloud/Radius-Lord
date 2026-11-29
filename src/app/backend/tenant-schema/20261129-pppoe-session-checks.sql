-- Keep the effective limit on the PPPoE user so group checks cannot suppress the profile reply.
INSERT INTO radcheck (username, attribute, op, value)
SELECT r.current_username, 'Simultaneous-Use', ':=',
       COALESCE(a.simultaneous_sessions_override,
                CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(s.effective_service_snapshot, '$.simultaneous_sessions')), 'null') AS UNSIGNED),
                CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(v.service_snapshot, '$.simultaneous_sessions')), 'null') AS UNSIGNED),
                1)
FROM pppoe_accounts a
JOIN radius_identities r ON r.id = a.radius_identity_id AND r.service_kind = 'pppoe'
JOIN pppoe_subscriptions s ON s.id = (
  SELECT MAX(latest.id) FROM pppoe_subscriptions latest
  WHERE latest.account_id = a.id AND latest.service_role = 'base'
)
JOIN pppoe_package_versions v ON v.id = s.package_version_id
WHERE a.archived_at IS NULL AND r.current_username IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM radcheck c
    WHERE c.username = r.current_username AND c.attribute = 'Simultaneous-Use'
  );

DELETE c FROM radgroupcheck c
LEFT JOIN pppoe_package_versions v ON v.radius_group_name = c.groupname
LEFT JOIN pppoe_subscriptions s ON c.groupname = CONCAT('rlr_', s.id)
WHERE c.attribute = 'Simultaneous-Use'
  AND (v.id IS NOT NULL OR s.id IS NOT NULL);
