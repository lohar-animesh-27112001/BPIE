require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('./db');

async function seedAdmins() {
  const defaultAdmins = [
    { department: 'BTech', username: 'admin_btech', password: 'ChangeMe@BTech1' },
    { department: 'Polytechnic', username: 'admin_poly', password: 'ChangeMe@Poly1' },
    { department: 'ITI', username: 'admin_iti', password: 'ChangeMe@ITI1' }
  ];

  const notifyEmail = process.env.ADMIN_NOTIFY_EMAIL || 'principalbpiebtech@gmail.com';

  for (const admin of defaultAdmins) {
    const hash = await bcrypt.hash(admin.password, 10);
    await pool.query(
      `INSERT INTO admins (department, username, password_hash, notification_email)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           department = EXCLUDED.department,
           notification_email = EXCLUDED.notification_email`,
      [admin.department, admin.username, hash, notifyEmail]
    );
    console.log(`Seeded ${admin.department} admin -> username: ${admin.username}`);
  }

  await pool.end();
}

seedAdmins().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});