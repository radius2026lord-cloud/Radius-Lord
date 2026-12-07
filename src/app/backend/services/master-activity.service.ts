import type { RowDataPacket } from 'mysql2';
import { db } from '../config/db';
import { collectionPage, collectionStatusCounts, readCollectionPagination } from './collection-pagination';

const sources = [
  {
    limit: 20,
    sql: `SELECT 1 AS source_rank, id AS source_id, id AS customer_id, full_name, username,
                 'account_created' AS event_type, NULL AS status, NULL AS payment_code,
                 NULL AS total_amount, NULL AS currency_code,
                 'أنشأ حسابًا جديدًا في Radius Lord' AS description, created_at
          FROM customers`,
  },
  {
    limit: 30,
    sql: `SELECT 2 AS source_rank, o.id AS source_id, o.customer_id, c.full_name, c.username,
                 'payment_order_created' AS event_type, o.status, o.payment_code,
                 o.total_amount, o.currency_code,
                 CONCAT('اختار خطة ', o.plan_name_snapshot,
                        IF(COALESCE(o.deployment_name_snapshot, '') = '', '', CONCAT(' — ', o.deployment_name_snapshot))) AS description,
                 o.created_at
          FROM payment_orders o JOIN customers c ON c.id = o.customer_id
          WHERE o.status <> 'manual_authorized'`,
  },
  {
    limit: 30,
    sql: `SELECT 3 AS source_rank, e.id AS source_id, o.customer_id, c.full_name, c.username,
                 e.event_type, e.to_status AS status, o.payment_code, NULL AS total_amount,
                 NULL AS currency_code,
                 CONCAT('طلب الدفع ', o.payment_code) AS description, e.created_at
          FROM payment_order_events e JOIN payment_orders o ON o.id = e.payment_order_id
          JOIN customers c ON c.id = o.customer_id
          WHERE e.event_type <> 'created'`,
  },
];

const activityOrder = 'created_at DESC, source_rank, source_id DESC';
const activityStatus = "CASE WHEN source_rank = 1 THEN 'account' ELSE COALESCE(NULLIF(status, ''), 'pending') END";

interface ActivityRow extends RowDataPacket {
  source_rank: number;
  source_id: number;
  customer_id: number;
  full_name: string;
  username: string | null;
  event_type: string;
  status: string | null;
  payment_code: string | null;
  total_amount: string | number | null;
  currency_code: string | null;
  description: string;
  created_at: Date;
}

function mapActivity(row: ActivityRow) {
  const fields = {
    customerId: row.customer_id,
    customerName: row.full_name,
    username: row.username,
    type: row.event_type,
    description: row.description,
    createdAt: row.created_at,
  };

  if (row.source_rank === 1) {
    return { ...fields, id: `customer-${row.source_id}`, title: 'إنشاء حساب جديد' };
  }
  const payment = { paymentCode: row.payment_code, status: row.status };
  if (row.source_rank === 2) {
    return {
      ...fields, ...payment,
      id: `order-${row.source_id}`,
      title: 'اختيار خطة وتوليد كود دفع',
      totalAmount: Number(row.total_amount),
      currency: row.currency_code,
    };
  }
  const title = row.event_type === 'sent_to_whatsapp' ? 'انتقل العميل إلى WhatsApp'
    : row.event_type === 'confirmed_paid' ? 'تم تأكيد الدفع' : 'تحديث طلب الدفع';
  return { ...fields, ...payment, id: `event-${row.source_id}`, title };
}

export async function listMasterActivity(query: Record<string, unknown>) {
  const { requested, page, pageSize, search, status } = readCollectionPagination(query);

  if (!requested) {
    const recent = sources.map(({ sql, limit }) => `SELECT * FROM (${sql} ORDER BY created_at DESC, source_id DESC LIMIT ${limit}) AS recent`).join(' UNION ALL ');
    const [rows] = await db.query(`SELECT * FROM (${recent}) AS activity ORDER BY ${activityOrder} LIMIT 40`);
    return { activity: (rows as ActivityRow[]).map(mapActivity) };
  }

  const searchFields = ['full_name', 'username', 'payment_code', 'description'];
  const conditions = search ? [`(${searchFields.map((column) => `LOCATE(LOWER(?), LOWER(${column})) > 0`).join(' OR ')})`] : [];
  const searchParams = search ? searchFields.map(() => search) : [];
  const searchWhere = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const statusTotals = sources.map(({ sql }) =>
    `SELECT ${activityStatus} AS activity_status, COUNT(*) AS count
     FROM (${sql}) AS activity_source ${searchWhere} GROUP BY activity_status`,
  ).join(' UNION ALL ');
  const [statusRows] = await db.query(
    `SELECT activity_status AS status, SUM(count) AS count FROM (${statusTotals}) AS totals GROUP BY activity_status`,
    sources.flatMap(() => searchParams),
  );
  const counts = collectionStatusCounts(statusRows as Array<{ status: string; count: number | string }>);
  const total = Object.prototype.hasOwnProperty.call(counts, status) ? counts[status] : 0;
  const pagination = collectionPage(page, pageSize, total);
  if (total === 0) return { activity: [], counts, pagination };

  const rowParams: (string | number)[] = [...searchParams];
  if (status !== 'all') {
    conditions.push(`${activityStatus} = ?`);
    rowParams.push(status);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (pagination.page - 1) * pageSize;
  const batch = sources.map(({ sql }) =>
    `SELECT * FROM (SELECT * FROM (${sql}) AS activity_source ${where}
      ORDER BY created_at DESC, source_id DESC LIMIT ?) AS batch`,
  ).join(' UNION ALL ');
  const batchParams = sources.flatMap(() => [...rowParams, offset + pageSize]);
  const [rows] = await db.query(
    `SELECT * FROM (${batch}) AS activity ORDER BY ${activityOrder} LIMIT ? OFFSET ?`,
    [...batchParams, pageSize, offset],
  );
  return { activity: (rows as ActivityRow[]).map(mapActivity), counts, pagination };
}
