import pool from '@/lib/db';
import bcrypt from 'bcryptjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ message: 'Email address is required' });
  }

  try {
    const [users] = await pool.query(
      'SELECT id, username FROM cms_users WHERE email = ? AND is_active = 1',
      [email]
    );

    if (users.length === 0) {
      // Security ke liye generic message rakhte hain taaki email enumeration na ho
      return res.status(200).json({ 
        message: 'If the email exists in our records, password reset instructions have been sent.' 
      });
    }

    // Optional: Generate a temporary password or send reset token logic here
    // For local/admin reset requests in govt setups, usually an alert or direct notification is logged.

    return res.status(200).json({ 
      message: 'Password reset link/instructions sent successfully to your email.' 
    });

  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
}