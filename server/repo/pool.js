/** The last days, oldest first. @param {import('../db.js').Sql} sql @param {number} days */
export const poolHistory = (sql, days) => sql`
  SELECT day::text AS day, total_assets, principal, utilization_bps, share_price
  FROM (SELECT * FROM pool_daily ORDER BY day DESC LIMIT ${days}) latest
  ORDER BY latest.day`;
