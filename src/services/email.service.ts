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

function buildVerificationEmail(name: string, code: string): string {
  const digits = code.split('');
  const digitCells = digits.map(d =>
    `<td style="width: 48px; height: 56px; background-color: #0f172a; border: 2px solid #7c3aed; border-radius: 10px; text-align: center; vertical-align: middle; font-size: 28px; font-weight: 700; color: #ffffff; letter-spacing: 0;">${d}</td>`
  ).join('\n                    <td style="width: 8px;"></td>\n                    ');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your verification code - LoadPulse</title>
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
                      <span style="font-size: 28px;">🔐</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 8px;">
                    <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff;">
                      Your verification code
                    </h1>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 32px;">
                    <p style="margin: 0; font-size: 16px; color: #94a3b8; line-height: 1.6;">
                      Hey ${name}, welcome to LoadPulse! Enter the code below in the app to verify your email.
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Verification Code -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-bottom: 16px;">
                    <table role="presentation" cellpadding="0" cellspacing="0">
                      <tr>
                        ${digitCells}
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 32px;">
                    <p style="margin: 0; font-size: 14px; color: #64748b;">
                      You can also copy and paste: <strong style="color: #a78bfa; letter-spacing: 2px;">${code}</strong>
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Expiry Notice -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-top: 8px;">
                    <p style="margin: 0; font-size: 13px; color: #64748b;">
                      This code expires in <strong style="color: #94a3b8;">10 minutes</strong>. If it expires, you can request a new one from the app.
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

interface TestRunEmailData {
  testName: string;
  runNumber: number;
  runId: string;
  duration?: number;
  totalRequests?: number;
  successfulRequests?: number;
  failedRequests?: number;
  errorMessage?: string;
}

function buildTestCompletedEmail(name: string, data: TestRunEmailData): string {
  const successRate = data.totalRequests && data.totalRequests > 0
    ? ((data.successfulRequests || 0) / data.totalRequests * 100).toFixed(1)
    : '0';
  const durationStr = data.duration ? `${Math.round(data.duration / 1000)}s` : 'N/A';
  const runUrl = `${config.frontendUrl}/dashboard/runs/${data.runId}`;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Test Completed - LoadPulse</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #0f172a; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width: 560px; width: 100%;">
          <tr>
            <td align="center" style="padding-bottom: 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background: linear-gradient(135deg, #9333ea 0%, #ec4899 100%); width: 44px; height: 44px; border-radius: 12px; text-align: center; vertical-align: middle;">
                    <span style="font-size: 24px; line-height: 44px;">⚡</span>
                  </td>
                  <td style="padding-left: 12px; font-size: 22px; font-weight: 700; color: #ffffff;">LoadPulse</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 48px 40px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-bottom: 24px;">
                    <div style="width: 64px; height: 64px; background-color: rgba(34, 197, 94, 0.2); border-radius: 50%; text-align: center; line-height: 64px;">
                      <span style="font-size: 28px;">✅</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 8px;">
                    <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ffffff;">Test Completed</h1>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 32px;">
                    <p style="margin: 0; font-size: 16px; color: #94a3b8; line-height: 1.6;">
                      Hey ${name}, your test <strong style="color: #ffffff;">${data.testName}</strong> (run #${data.runNumber}) has finished.
                    </p>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 32px;">
                <tr>
                  <td style="padding: 12px 16px; background-color: #0f172a; border-radius: 8px 8px 0 0; border-bottom: 1px solid #334155;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="color: #94a3b8; font-size: 14px;">Duration</td>
                        <td align="right" style="color: #ffffff; font-size: 14px; font-weight: 600;">${durationStr}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; background-color: #0f172a; border-bottom: 1px solid #334155;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="color: #94a3b8; font-size: 14px;">Total Requests</td>
                        <td align="right" style="color: #ffffff; font-size: 14px; font-weight: 600;">${(data.totalRequests || 0).toLocaleString()}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; background-color: #0f172a; border-radius: 0 0 8px 8px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="color: #94a3b8; font-size: 14px;">Success Rate</td>
                        <td align="right" style="color: ${Number(successRate) >= 99 ? '#22c55e' : Number(successRate) >= 95 ? '#eab308' : '#ef4444'}; font-size: 14px; font-weight: 600;">${successRate}%</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${runUrl}" style="display: inline-block; padding: 12px 32px; background: linear-gradient(135deg, #9333ea 0%, #ec4899 100%); color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600;">
                      View Results
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding-top: 32px;">
              <p style="margin: 0 0 8px 0; font-size: 13px; color: #475569;">You received this because you have test completion notifications enabled.</p>
              <p style="margin: 0; font-size: 12px; color: #334155;">© ${new Date().getFullYear()} LoadPulse. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildTestFailedEmail(name: string, data: TestRunEmailData): string {
  const runUrl = `${config.frontendUrl}/dashboard/runs/${data.runId}`;

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Test Failed - LoadPulse</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #0f172a; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width: 560px; width: 100%;">
          <tr>
            <td align="center" style="padding-bottom: 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background: linear-gradient(135deg, #9333ea 0%, #ec4899 100%); width: 44px; height: 44px; border-radius: 12px; text-align: center; vertical-align: middle;">
                    <span style="font-size: 24px; line-height: 44px;">⚡</span>
                  </td>
                  <td style="padding-left: 12px; font-size: 22px; font-weight: 700; color: #ffffff;">LoadPulse</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 48px 40px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding-bottom: 24px;">
                    <div style="width: 64px; height: 64px; background-color: rgba(239, 68, 68, 0.2); border-radius: 50%; text-align: center; line-height: 64px;">
                      <span style="font-size: 28px;">❌</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 8px;">
                    <h1 style="margin: 0; font-size: 24px; font-weight: 700; color: #ef4444;">Test Failed</h1>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom: 32px;">
                    <p style="margin: 0; font-size: 16px; color: #94a3b8; line-height: 1.6;">
                      Hey ${name}, your test <strong style="color: #ffffff;">${data.testName}</strong> (run #${data.runNumber}) has failed.
                    </p>
                  </td>
                </tr>
              </table>
              ${data.errorMessage ? `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 32px;">
                <tr>
                  <td style="padding: 16px; background-color: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 8px;">
                    <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; color: #ef4444; text-transform: uppercase;">Error</p>
                    <p style="margin: 0; font-size: 14px; color: #fca5a5; font-family: monospace;">${data.errorMessage}</p>
                  </td>
                </tr>
              </table>
              ` : ''}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <a href="${runUrl}" style="display: inline-block; padding: 12px 32px; background: linear-gradient(135deg, #9333ea 0%, #ec4899 100%); color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 600;">
                      View Details
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding-top: 32px;">
              <p style="margin: 0 0 8px 0; font-size: 13px; color: #475569;">You received this because you have test failure notifications enabled.</p>
              <p style="margin: 0; font-size: 12px; color: #334155;">© ${new Date().getFullYear()} LoadPulse. All rights reserved.</p>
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
  async sendVerificationEmail(to: string, name: string, code: string) {
    const html = buildVerificationEmail(name, code);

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

  async sendTestCompletedEmail(to: string, name: string, data: TestRunEmailData) {
    const html = buildTestCompletedEmail(name, data);

    const { error } = await getResendClient().emails.send({
      from: config.resendFromEmail,
      to,
      subject: `Test completed: ${data.testName} #${data.runNumber} - LoadPulse`,
      html,
    });

    if (error) {
      console.error('Failed to send test completed email:', error);
    }
  },

  async sendTestFailedEmail(to: string, name: string, data: TestRunEmailData) {
    const html = buildTestFailedEmail(name, data);

    const { error } = await getResendClient().emails.send({
      from: config.resendFromEmail,
      to,
      subject: `Test failed: ${data.testName} #${data.runNumber} - LoadPulse`,
      html,
    });

    if (error) {
      console.error('Failed to send test failed email:', error);
    }
  },
};
