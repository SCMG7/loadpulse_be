import { Resend } from 'resend';
import { config } from '../config/index.js';

let resend: Resend | null = null;

function getResendClient(): Resend {
  if (!resend) {
    if (!config.resendApiKey) {
      throw new Error('RESEND_API_KEY is not configured');
    }
    resend = new Resend(config.resendApiKey);
  }
  return resend;
}

function buildVerificationEmail(name: string, verificationUrl: string): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email - LoadPulse</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #0f172a; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width: 560px; width: 100%;">

          <!-- Logo & Brand -->
          <tr>
            <td align="center" style="padding-bottom: 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background: linear-gradient(135deg, #9333ea 0%, #ec4899 100%); width: 44px; height: 44px; border-radius: 12px; text-align: center; vertical-align: middle;">
                    <span style="font-size: 24px; line-height: 44px;">⚡</span>
                  </td>
                  <td style="padding-left: 12px; font-size: 22px; font-weight: 700; color: #ffffff;">
                    LoadPulse
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Card -->
          <tr>
            <td style="background-color: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 48px 40px;">

              <!-- Header -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-bottom: 24px;">
                    <div style="width: 64px; height: 64px; background: linear-gradient(135deg, rgba(147, 51, 234, 0.2) 0%, rgba(236, 72, 153, 0.2) 100%); border-radius: 50%; text-align: center; line-height: 64px;">
                      <span style="font-size: 28px;">✉️</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 8px;">
                    <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff;">
                      Verify your email address
                    </h1>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 32px;">
                    <p style="margin: 0; font-size: 16px; color: #94a3b8; line-height: 1.6;">
                      Hey ${name}, welcome to LoadPulse! Click the button below to verify your email and start load testing your APIs.
                    </p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-bottom: 32px;">
                    <a href="${verificationUrl}" target="_blank" style="display: inline-block; padding: 14px 40px; background: linear-gradient(135deg, #9333ea 0%, #ec4899 100%); color: #ffffff; font-size: 16px; font-weight: 600; text-decoration: none; border-radius: 10px; box-shadow: 0 4px 14px rgba(147, 51, 234, 0.4);">
                      Verify Email Address
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Fallback Link -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding: 20px; background-color: rgba(15, 23, 42, 0.5); border-radius: 10px; border: 1px solid #334155;">
                    <p style="margin: 0 0 8px 0; font-size: 13px; color: #64748b;">
                      If the button doesn't work, copy and paste this link into your browser:
                    </p>
                    <p style="margin: 0; font-size: 13px; word-break: break-all;">
                      <a href="${verificationUrl}" style="color: #a78bfa; text-decoration: none;">${verificationUrl}</a>
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Expiry Notice -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-top: 24px;">
                    <p style="margin: 0; font-size: 13px; color: #64748b;">
                      This link expires in <strong style="color: #94a3b8;">24 hours</strong>. If it expires, you can request a new one from your account.
                    </p>
                  </td>
                </tr>
              </table>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding-top: 32px;">
              <p style="margin: 0 0 8px 0; font-size: 13px; color: #475569;">
                You received this email because you signed up for LoadPulse.
              </p>
              <p style="margin: 0; font-size: 13px; color: #475569;">
                If you didn't create an account, you can safely ignore this email.
              </p>
              <p style="margin: 16px 0 0 0; font-size: 12px; color: #334155;">
                © ${new Date().getFullYear()} LoadPulse. All rights reserved.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export const emailService = {
  async sendVerificationEmail(to: string, name: string, token: string) {
    const verificationUrl = `${config.frontendUrl}/verify-email?token=${token}`;
    const html = buildVerificationEmail(name, verificationUrl);

    const { error } = await getResendClient().emails.send({
      from: config.resendFromEmail,
      to,
      subject: 'Verify your email - LoadPulse',
      html,
    });

    if (error) {
      console.error('Failed to send verification email:', error);
      throw new Error('Failed to send verification email');
    }
  },
};
